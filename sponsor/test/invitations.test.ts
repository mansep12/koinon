import { createHash, generateKeyPairSync, sign as cryptoSign } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import {
  INVITATIONS_PER_INVITER_PER_DAY,
  type InvitationProof,
  createInvitation,
  describeInvitation,
  invitationMessage,
  recordJoinRequest,
  verifyWebAuthnAssertion,
} from '../src/invitations.ts';
import { RefusalError } from '../src/types.ts';
import { GOVERNOR, MEMBER, OUTSIDER, PASSPHRASE, defaultPolicy, randomContract, setup } from './helpers.ts';

const NOW = new Date('2026-12-22T15:00:00Z');
const EXPIRES = '2026-12-29T15:00:00.000Z';
const ORIGIN = 'https://app.example.org';

/** A software passkey: a P-256 key that signs WebAuthn assertions the way an authenticator does. */
function softwarePasskey() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const raw = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, 'base64url'), Buffer.from(jwk.y!, 'base64url')]);
  const assert = (challenge: Buffer, opts: { origin?: string; type?: string; rpId?: string; flags?: number } = {}) => {
    const origin = opts.origin ?? ORIGIN;
    const clientData = Buffer.from(
      JSON.stringify({ type: opts.type ?? 'webauthn.get', challenge: challenge.toString('base64url'), origin, crossOrigin: false }),
    );
    const rpIdHash = createHash('sha256').update(opts.rpId ?? new URL(origin).hostname).digest();
    const authData = Buffer.concat([rpIdHash, Buffer.from([opts.flags ?? 0x05]), Buffer.from([0, 0, 0, 1])]);
    const signature = cryptoSign('sha256', Buffer.concat([authData, createHash('sha256').update(clientData).digest()]), privateKey);
    return {
      type: 'webauthn' as const,
      authenticatorData: authData.toString('base64url'),
      clientDataJSON: clientData.toString('base64url'),
      signature: signature.toString('base64url'),
    };
  };
  return { raw: new Uint8Array(raw), assert };
}

function env() {
  const s = setup({ now: NOW });
  const deps = {
    networkPassphrase: PASSPHRASE,
    config: defaultPolicy(),
    catalog: s.catalog,
    accountKeys: s.catalog,
    store: s.store,
    allowedOrigins: [ORIGIN],
    now: NOW,
  };
  return { ...s, deps };
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'OK';
  } catch (err) {
    if (err instanceof RefusalError) return err.refusal.code;
    throw err;
  }
}

describe('creating an invitation', () => {
  it('accepts a member with a demo key (ed25519 signature) and returns a token', async () => {
    const { deps, catalog, store } = env();
    const inviter = Keypair.random();
    catalog.members.get(GOVERNOR)!.add(inviter.publicKey());
    const req = { assembly: GOVERNOR, inviter: inviter.publicKey(), nonce: 'nonce-000001', expiresAt: EXPIRES };
    const proof: InvitationProof = {
      type: 'ed25519',
      signature: Buffer.from(inviter.sign(invitationMessage(PASSPHRASE, req))).toString('base64'),
    };
    const created = await createInvitation({ ...req, proof }, deps);
    expect(created.token.length).toBeGreaterThan(20);
    expect(describeInvitation(created.token, store, NOW)).toMatchObject({
      assembly: GOVERNOR,
      inviter: inviter.publicKey(),
      usesLeft: 5,
      valid: true,
    });
    // the same signed proof cannot mint a second invitation
    expect(await code(createInvitation({ ...req, proof }, deps))).toBe('INVITATION_PROOF_INVALID');
  });

  it('accepts a member with a passkey account, checked against the key stored on chain', async () => {
    const { deps, catalog } = env();
    const passkey = softwarePasskey();
    catalog.passkeys.set(MEMBER, [passkey.raw]);
    const req = { assembly: GOVERNOR, inviter: MEMBER, nonce: 'nonce-000002', expiresAt: EXPIRES };
    const created = await createInvitation({ ...req, proof: passkey.assert(invitationMessage(PASSPHRASE, req)) }, deps);
    expect(created).toMatchObject({ assembly: GOVERNOR, maxUses: 5 });
  });

  it('INVITATION_PROOF_INVALID: signature by a different key, or for a different invitation', async () => {
    const { deps, catalog } = env();
    const passkey = softwarePasskey();
    const stranger = softwarePasskey();
    catalog.passkeys.set(MEMBER, [passkey.raw]);
    const req = { assembly: GOVERNOR, inviter: MEMBER, nonce: 'nonce-000003', expiresAt: EXPIRES };
    const challenge = invitationMessage(PASSPHRASE, req);
    expect(await code(createInvitation({ ...req, proof: stranger.assert(challenge) }, deps))).toBe('INVITATION_PROOF_INVALID');
    const otherChallenge = invitationMessage(PASSPHRASE, { ...req, nonce: 'nonce-other' });
    expect(await code(createInvitation({ ...req, proof: passkey.assert(otherChallenge) }, deps))).toBe('INVITATION_PROOF_INVALID');
    // an ed25519 proof cannot stand in for a passkey account
    const kp = Keypair.random();
    const ed: InvitationProof = { type: 'ed25519', signature: Buffer.from(kp.sign(challenge)).toString('base64') };
    expect(await code(createInvitation({ ...req, proof: ed }, deps))).toBe('INVITATION_PROOF_INVALID');
  });

  it('NOT_MEMBER and UNKNOWN_CONTRACT: only members of known assemblies invite', async () => {
    const { deps } = env();
    const outsider = Keypair.random();
    const sign = (r: { assembly: string; inviter: string; nonce: string; expiresAt: string }): InvitationProof => ({
      type: 'ed25519',
      signature: Buffer.from(outsider.sign(invitationMessage(PASSPHRASE, r))).toString('base64'),
    });
    const r1 = { assembly: GOVERNOR, inviter: outsider.publicKey(), nonce: 'nonce-000004', expiresAt: EXPIRES };
    expect(await code(createInvitation({ ...r1, proof: sign(r1) }, deps))).toBe('NOT_MEMBER');
    const r2 = { ...r1, assembly: randomContract() };
    expect(await code(createInvitation({ ...r2, proof: sign(r2) }, deps))).toBe('UNKNOWN_CONTRACT');
  });

  it('BAD_REQUEST: expiry in the past, too far ahead, or malformed', async () => {
    const { deps } = env();
    const base = { assembly: GOVERNOR, inviter: MEMBER, nonce: 'nonce-000005', proof: { type: 'ed25519', signature: '' } };
    for (const expiresAt of ['2026-12-22T14:00:00.000Z', '2027-03-01T00:00:00.000Z', 'tomorrow', '2026-12-29']) {
      expect(await code(createInvitation({ ...base, expiresAt }, deps))).toBe('BAD_REQUEST');
    }
    expect(await code(createInvitation({ ...base, expiresAt: EXPIRES, maxUses: 500 }, deps))).toBe('BAD_REQUEST');
    expect(await code(createInvitation({ assembly: GOVERNOR }, deps))).toBe('BAD_REQUEST');
  });

  it('DAILY_CAP: a member cannot mint invitations without limit', async () => {
    const { deps, catalog } = env();
    const inviter = Keypair.random();
    catalog.members.get(GOVERNOR)!.add(inviter.publicKey());
    const make = (i: number) => {
      const req = { assembly: GOVERNOR, inviter: inviter.publicKey(), nonce: `nonce-cap-${i}`, expiresAt: EXPIRES };
      const proof: InvitationProof = {
        type: 'ed25519',
        signature: Buffer.from(inviter.sign(invitationMessage(PASSPHRASE, req))).toString('base64'),
      };
      return createInvitation({ ...req, proof }, deps);
    };
    for (let i = 0; i < INVITATIONS_PER_INVITER_PER_DAY; i++) await make(i);
    expect(await code(make(99))).toBe('DAILY_CAP');
  });
});

describe('WebAuthn assertion checks', () => {
  const challenge = Buffer.alloc(32, 7);
  it('accepts a genuine assertion', () => {
    const p = softwarePasskey();
    expect(verifyWebAuthnAssertion(p.assert(challenge), challenge, [p.raw], [ORIGIN])).toBe(true);
    expect(verifyWebAuthnAssertion(p.assert(challenge), challenge, [softwarePasskey().raw, p.raw], ['*'])).toBe(true);
  });
  it('rejects a wrong origin, a wrong ceremony type, a foreign relying party and a missing user-presence flag', () => {
    const p = softwarePasskey();
    const bad = [
      p.assert(challenge, { origin: 'https://evil.example' }),
      p.assert(challenge, { type: 'webauthn.create' }),
      p.assert(challenge, { rpId: 'evil.example' }),
      p.assert(challenge, { flags: 0x00 }),
    ];
    for (const proof of bad) expect(verifyWebAuthnAssertion(proof, challenge, [p.raw], [ORIGIN])).toBe(false);
  });
  it('rejects garbage without throwing', () => {
    const p = softwarePasskey();
    const garbage = { type: 'webauthn' as const, authenticatorData: '!!', clientDataJSON: 'e30', signature: 'AA' };
    expect(verifyWebAuthnAssertion(garbage, challenge, [p.raw], ['*'])).toBe(false);
    expect(verifyWebAuthnAssertion(p.assert(challenge), challenge, [new Uint8Array(65)], ['*'])).toBe(false);
  });
  it('accepts a relying party that is a parent domain of the origin', () => {
    const p = softwarePasskey();
    const proof = p.assert(challenge, { origin: 'https://app.example.org', rpId: 'example.org' });
    expect(verifyWebAuthnAssertion(proof, challenge, [p.raw], ['https://app.example.org'])).toBe(true);
  });
});

describe('join requests', () => {
  it('records who asks to join, once per address, until the invitation is used up', async () => {
    const { deps, catalog, store } = env();
    const inviter = Keypair.random();
    catalog.members.get(GOVERNOR)!.add(inviter.publicKey());
    const req = { assembly: GOVERNOR, inviter: inviter.publicKey(), nonce: 'nonce-000006', expiresAt: EXPIRES, maxUses: 1 };
    const proof: InvitationProof = {
      type: 'ed25519',
      signature: Buffer.from(inviter.sign(invitationMessage(PASSPHRASE, req))).toString('base64'),
    };
    const { token } = await createInvitation({ ...req, proof }, deps);

    recordJoinRequest(token, { address: OUTSIDER, alias: '  Rosa  ' }, store, NOW);
    recordJoinRequest(token, { address: OUTSIDER, alias: 'Rosa M.' }, store, NOW); // same person, updated name
    expect(store.joinRequests(GOVERNOR)).toEqual([
      { assembly: GOVERNOR, address: OUTSIDER, alias: 'Rosa M.', invitedBy: inviter.publicKey(), at: NOW.toISOString() },
    ]);
    expect(describeInvitation(token, store, NOW)).toMatchObject({ usesLeft: 0, valid: false });

    const second = Keypair.random().publicKey();
    expect(() => recordJoinRequest(token, { address: second, alias: 'Pedro' }, store, NOW)).toThrowError(/used up/);
    expect(() => recordJoinRequest(token, { address: 'nope', alias: 'x' }, store, NOW)).toThrowError(/address/);
    expect(() => recordJoinRequest(token, { address: OUTSIDER, alias: '' }, store, NOW)).toThrowError(/alias/);
    expect(() => recordJoinRequest('missing', { address: OUTSIDER, alias: 'x' }, store, NOW)).toThrowError(/does not exist/);
    const later = new Date('2027-01-05T00:00:00Z');
    expect(() => recordJoinRequest(token, { address: OUTSIDER, alias: 'x' }, store, later)).toThrowError(/expired/);
  });
});
