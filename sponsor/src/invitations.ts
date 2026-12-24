import { createHash, createPublicKey, randomBytes, verify as cryptoVerify } from 'node:crypto';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { type Catalog, type PolicyConfig, hashToken } from './policy.ts';
import type { Store } from './store.ts';
import { refuse } from './types.ts';

/**
 * Invitations let a member bring a new person in: the invited person may create a smart
 * account with sponsored fees (charged to the assembly's budget) and leave a request to
 * join. Becoming a member still takes a vote on chain; an invitation only pays for the
 * new account and tells the members who is asking.
 *
 * To create one, the inviter proves control of a member account by signing a message:
 *  - a `G...` account signs it with its ed25519 key;
 *  - a passkey smart account signs it with the passkey (a WebAuthn assertion), checked
 *    against the passkey public key stored in the account contract on chain.
 */

export interface InvitationRequest {
  assembly: string;
  inviter: string;
  /** Random client value, makes each proof single-use. */
  nonce: string;
  /** ISO timestamp, at most MAX_TTL_DAYS ahead. */
  expiresAt: string;
  maxUses?: number;
  proof: InvitationProof;
}

export type InvitationProof =
  | { type: 'ed25519'; signature: string }
  | { type: 'webauthn'; authenticatorData: string; clientDataJSON: string; signature: string };

/** Looks up the passkey public keys (65-byte uncompressed P-256 points) that control a smart account. */
export interface AccountKeys {
  passkeysOf(account: string): Promise<Uint8Array[]>;
}

export const MAX_TTL_DAYS = 30;
export const MAX_USES = 20;
export const DEFAULT_USES = 5;
export const INVITATIONS_PER_INVITER_PER_DAY = 10;

/** The exact bytes the inviter signs (sha256 of this text). */
export function invitationMessage(networkPassphrase: string, r: Pick<InvitationRequest, 'assembly' | 'inviter' | 'nonce' | 'expiresAt'>): Buffer {
  const text = ['sponsor-invitation:v1', networkPassphrase, r.assembly, r.inviter, r.nonce, r.expiresAt].join('\n');
  return createHash('sha256').update(text).digest();
}

const b64url = (buf: Uint8Array) => Buffer.from(buf).toString('base64url');

export function verifyWebAuthnAssertion(
  proof: Extract<InvitationProof, { type: 'webauthn' }>,
  challenge: Buffer,
  publicKeys: Uint8Array[],
  allowedOrigins: string[],
): boolean {
  let authData: Buffer;
  let clientDataRaw: Buffer;
  let signature: Buffer;
  let clientData: { type?: string; challenge?: string; origin?: string };
  try {
    authData = Buffer.from(proof.authenticatorData, 'base64url');
    clientDataRaw = Buffer.from(proof.clientDataJSON, 'base64url');
    signature = Buffer.from(proof.signature, 'base64url');
    clientData = JSON.parse(clientDataRaw.toString('utf8'));
  } catch {
    return false;
  }
  if (clientData.type !== 'webauthn.get') return false;
  if (clientData.challenge !== b64url(challenge)) return false;
  if (typeof clientData.origin !== 'string') return false;
  if (!allowedOrigins.includes('*') && !allowedOrigins.includes(clientData.origin)) return false;

  // authenticatorData: rpIdHash (32) | flags (1) | signCount (4) | ...
  if (authData.length < 37) return false;
  let host: string;
  try {
    host = new URL(clientData.origin).hostname;
  } catch {
    return false;
  }
  const rpIdHash = authData.subarray(0, 32);
  const hostMatches = rpIdCandidates(host).some((rp) => createHash('sha256').update(rp).digest().equals(rpIdHash));
  if (!hostMatches) return false;
  const userPresent = (authData[32]! & 0x01) === 0x01;
  if (!userPresent) return false;

  const signed = Buffer.concat([authData, createHash('sha256').update(clientDataRaw).digest()]);
  for (const raw of publicKeys) {
    if (raw.length !== 65 || raw[0] !== 0x04) continue;
    try {
      const key = createPublicKey({
        format: 'jwk',
        key: { kty: 'EC', crv: 'P-256', x: b64url(raw.subarray(1, 33)), y: b64url(raw.subarray(33, 65)) },
      });
      if (cryptoVerify('sha256', signed, { key, dsaEncoding: 'der' }, signature)) return true;
    } catch {
      // try the next key
    }
  }
  return false;
}

/** A relying party id may be the host or any parent domain of it. */
function rpIdCandidates(host: string): string[] {
  const parts = host.split('.');
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) out.push(parts.slice(i).join('.'));
  return out;
}

export async function createInvitation(
  body: unknown,
  deps: {
    networkPassphrase: string;
    config: PolicyConfig;
    catalog: Catalog;
    accountKeys: AccountKeys;
    store: Store;
    allowedOrigins: string[];
    now: Date;
  },
): Promise<{ token: string; assembly: string; expiresAt: string; maxUses: number }> {
  const { store, catalog, now } = deps;
  const r = body as Partial<InvitationRequest>;
  if (
    !r ||
    typeof r.assembly !== 'string' ||
    typeof r.inviter !== 'string' ||
    typeof r.nonce !== 'string' ||
    r.nonce.length < 8 ||
    r.nonce.length > 128 ||
    typeof r.expiresAt !== 'string' ||
    !r.proof ||
    typeof r.proof !== 'object'
  ) {
    refuse('BAD_REQUEST', 'Expected { assembly, inviter, nonce, expiresAt, proof }.');
  }
  const expires = new Date(r.expiresAt);
  if (Number.isNaN(expires.getTime()) || expires.toISOString() !== r.expiresAt) {
    refuse('BAD_REQUEST', '`expiresAt` must be an ISO timestamp as produced by Date.toISOString().');
  }
  if (expires <= now || expires.getTime() - now.getTime() > MAX_TTL_DAYS * 86_400_000) {
    refuse('BAD_REQUEST', `\`expiresAt\` must be in the future and at most ${MAX_TTL_DAYS} days ahead.`);
  }
  const maxUses = r.maxUses ?? DEFAULT_USES;
  if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > MAX_USES) {
    refuse('BAD_REQUEST', `\`maxUses\` must be between 1 and ${MAX_USES}.`);
  }

  if (!(await catalog.isKnownAssembly(r.assembly))) {
    refuse('UNKNOWN_CONTRACT', 'The assembly is not known to this sponsor.');
  }
  if (!(await catalog.isMember(r.assembly, r.inviter))) {
    refuse('NOT_MEMBER', 'Only a member of the assembly can invite.');
  }

  const request = { assembly: r.assembly, inviter: r.inviter, nonce: r.nonce, expiresAt: r.expiresAt };
  const challenge = invitationMessage(deps.networkPassphrase, request);
  const proofId = challenge.toString('hex');
  if (store.proofUsed(proofId)) {
    refuse('INVITATION_PROOF_INVALID', 'This proof was already used. Sign a new one.');
  }

  let valid = false;
  if (r.proof.type === 'ed25519' && StrKey.isValidEd25519PublicKey(r.inviter)) {
    try {
      valid = Keypair.fromPublicKey(r.inviter).verify(challenge, Buffer.from(r.proof.signature, 'base64'));
    } catch {
      valid = false;
    }
  } else if (r.proof.type === 'webauthn' && StrKey.isValidContract(r.inviter)) {
    const keys = await deps.accountKeys.passkeysOf(r.inviter);
    valid = verifyWebAuthnAssertion(r.proof, challenge, keys, deps.allowedOrigins);
  }
  if (!valid) {
    refuse('INVITATION_PROOF_INVALID', 'The invitation is not signed by the member account it names.');
  }

  const token = randomBytes(18).toString('base64url');
  const record = {
    assembly: request.assembly,
    inviter: request.inviter,
    createdAt: now.toISOString(),
    expiresAt: request.expiresAt,
    maxUses,
    usedBy: [],
  };
  // Checked and written in one step: two requests with the same proof cannot both get here.
  store.transaction(() => {
    if (store.invitationsCreatedToday(request.assembly, request.inviter, now) >= INVITATIONS_PER_INVITER_PER_DAY) {
      refuse('DAILY_CAP', `A member can create ${INVITATIONS_PER_INVITER_PER_DAY} invitations per day.`);
    }
    if (!store.claimProof(proofId, request.expiresAt, now)) {
      refuse('INVITATION_PROOF_INVALID', 'This proof was already used. Sign a new one.');
    }
    store.putInvitation(hashToken(token), record);
  });
  return { token, assembly: request.assembly, expiresAt: request.expiresAt, maxUses };
}

/** What anyone holding the link may know about an invitation. */
export function describeInvitation(token: string, store: Store, now: Date) {
  const inv = store.getInvitation(hashToken(token));
  if (!inv) refuse('INVITATION_INVALID', 'This invitation does not exist.');
  const expired = new Date(inv.expiresAt) <= now;
  return {
    assembly: inv.assembly,
    inviter: inv.inviter,
    expiresAt: inv.expiresAt,
    usesLeft: Math.max(0, inv.maxUses - inv.usedBy.length),
    valid: !expired && inv.usedBy.length < inv.maxUses,
  };
}

/** The invited person leaves their address and a name, so members know who is asking to join. */
export function recordJoinRequest(token: string, body: unknown, store: Store, now: Date) {
  const tokenHash = hashToken(token);
  const inv = store.getInvitation(tokenHash);
  if (!inv) refuse('INVITATION_INVALID', 'This invitation does not exist.');
  if (new Date(inv.expiresAt) <= now) refuse('INVITATION_INVALID', 'This invitation has expired.');

  const { address, alias } = (body ?? {}) as { address?: unknown; alias?: unknown };
  if (typeof address !== 'string' || !(StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address))) {
    refuse('BAD_REQUEST', '`address` must be a Stellar account or contract address.');
  }
  if (typeof alias !== 'string' || alias.trim().length === 0 || alias.length > 40) {
    refuse('BAD_REQUEST', '`alias` must be a name of 1 to 40 characters.');
  }
  if (!inv.usedBy.includes(address)) {
    if (inv.usedBy.length >= inv.maxUses) refuse('INVITATION_INVALID', 'This invitation has been used up.');
    store.markInvitationUsed(tokenHash, address);
  }
  const request = { assembly: inv.assembly, address, alias: alias.trim(), invitedBy: inv.inviter, at: now.toISOString() };
  store.addJoinRequest(request);
  return request;
}
