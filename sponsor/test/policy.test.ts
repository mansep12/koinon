import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { xdr } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { hashToken, ONBOARDING } from '../src/policy.ts';
import { Sponsor } from '../src/sponsor.ts';
import { Store } from '../src/store.ts';
import { REFUSAL_CODES, type Refusal, type SponsorResult } from '../src/types.ts';
import {
  FACTORY,
  FakeNetwork,
  GOVERNOR,
  MEMBER,
  MEMBER_G,
  OUTSIDER,
  PASSPHRASE,
  XLM,
  addr,
  authBy,
  body,
  call,
  createAccount,
  defaultPolicy,
  randomAccount,
  randomContract,
  setup,
  sourceAccountAuth,
  u32,
  vote,
} from './helpers.ts';

function refused(result: SponsorResult): Refusal {
  expect(result.ok).toBe(false);
  return result as Refusal;
}

const NOW = new Date('2026-12-22T15:00:00Z');

function invite(store: Store, token: string, over: Partial<{ expiresAt: string; maxUses: number; usedBy: string[] }> = {}) {
  store.putInvitation(hashToken(token), {
    assembly: GOVERNOR,
    inviter: MEMBER,
    createdAt: NOW.toISOString(),
    expiresAt: '2026-12-29T15:00:00.000Z',
    maxUses: 1,
    usedBy: [],
    ...over,
  });
}

describe('what the sponsor pays for', () => {
  it('pays a vote signed by a member and charges the assembly and the member', async () => {
    const { sponsor, store, network } = setup();
    const result = await sponsor.handle(vote());
    expect(result).toMatchObject({ ok: true, ledger: 123, feeStroops: '99000' });
    expect(network.sent).toBe(1);
    expect(store.spent(GOVERNOR, NOW)).toBe(99_000n);
    expect(store.committed(GOVERNOR, NOW)).toBe(99_000n); // reservation released
    expect(store.memberOpsToday(GOVERNOR, MEMBER, NOW)).toBe(1);
    expect(store.log(GOVERNOR)[0]).toMatchObject({ action: 'cast_vote', member: MEMBER, outcome: 'paid' });
  });

  it.each(['propose_payment', 'propose_add_member', 'propose_remove_member'])('pays %s from a member', async (fn) => {
    const { sponsor } = setup();
    const func = call(GOVERNOR, fn, [addr(MEMBER_G), addr(OUTSIDER)]);
    expect((await sponsor.handle(body(func, [authBy(MEMBER_G, func)]))).ok).toBe(true);
  });

  it.each(['queue', 'execute'])('pays %s from anyone, with no member counted', async (fn) => {
    const { sponsor, store } = setup();
    const result = await sponsor.handle(body(call(GOVERNOR, fn, [u32(1)]), []));
    expect(result.ok).toBe(true);
    expect(store.log(GOVERNOR)[0]).toMatchObject({ action: fn, member: null });
  });

  it('pays the creation of a new assembly through the factory, from the onboarding allowance', async () => {
    const { sponsor, store } = setup();
    const result = await sponsor.handle(body(call(FACTORY, 'create_assembly', []), []));
    expect(result.ok).toBe(true);
    expect(store.onboardingToday(NOW)).toBe(1);
    expect(store.spent(ONBOARDING, NOW)).toBe(99_000n);
  });

  it('pays a new smart account for an invited person and charges the inviting assembly', async () => {
    const { sponsor, store } = setup();
    invite(store, 'tok-1');
    const func = createAccount();
    const result = await sponsor.handle(body(func, [authBy(OUTSIDER, func)], 'tok-1'));
    expect(result).toMatchObject({ ok: true });
    expect((result as { createdAddress?: string }).createdAddress).toMatch(/^C[A-Z2-7]{55}$/);
    expect(store.spent(GOVERNOR, NOW)).toBe(99_000n);
    expect(store.onboardingToday(NOW)).toBe(0);
    expect(store.getInvitation(hashToken('tok-1'))?.usedBy).toHaveLength(1);
  });

  it('pays a new smart account without invitation from the onboarding allowance', async () => {
    const { sponsor, store } = setup();
    const func = createAccount();
    expect((await sponsor.handle(body(func, [authBy(OUTSIDER, func)]))).ok).toBe(true);
    expect(store.onboardingToday(NOW)).toBe(1);
  });
});

describe('refusals', () => {
  it('BAD_REQUEST: body is not a request', async () => {
    const { sponsor, network } = setup();
    for (const bad of [null, 'x', {}, { func: 42, auth: [] }, { func: 'AAAA', auth: 'no' }, { func: 'not-xdr!!', auth: [] }]) {
      expect(refused(await sponsor.handle(bad)).code).toBe('BAD_REQUEST');
    }
    const tooMany = body(call(GOVERNOR, 'queue'), Array.from({ length: 9 }, () => authBy(MEMBER, call(GOVERNOR, 'queue'))));
    expect(refused(await sponsor.handle(tooMany)).code).toBe('BAD_REQUEST');
    expect(network.simulated).toBe(0);
  });

  it('UNSUPPORTED_OPERATION: uploading code is not sponsored', async () => {
    const { sponsor } = setup();
    const upload = xdr.HostFunction.hostFunctionTypeUploadContractWasm(randomBytes(64));
    expect(refused(await sponsor.handle(body(upload, []))).code).toBe('UNSUPPORTED_OPERATION');
  });

  it('UNKNOWN_CONTRACT: the target is not the governor of a known assembly', async () => {
    const { sponsor, network } = setup();
    const stranger = randomContract();
    const func = call(stranger, 'cast_vote', [addr(MEMBER), u32(1), u32(1)]);
    expect(refused(await sponsor.handle(body(func, [authBy(MEMBER, func)]))).code).toBe('UNKNOWN_CONTRACT');
    expect(network.simulated).toBe(0);
  });

  it('FUNCTION_NOT_ALLOWED: a governor function outside the allow list', async () => {
    const { sponsor } = setup();
    const func = call(GOVERNOR, 'upgrade', [addr(MEMBER)]);
    expect(refused(await sponsor.handle(body(func, [authBy(MEMBER, func)]))).code).toBe('FUNCTION_NOT_ALLOWED');
  });

  it('FUNCTION_NOT_ALLOWED: a factory function other than creating an assembly', async () => {
    const { sponsor } = setup();
    expect(refused(await sponsor.handle(body(call(FACTORY, 'set_admin', []), []))).code).toBe('FUNCTION_NOT_ALLOWED');
  });

  it('FUNCTION_NOT_ALLOWED: deploying code that is not the known smart account', async () => {
    const { sponsor } = setup();
    const func = createAccount('ab'.repeat(32));
    expect(refused(await sponsor.handle(body(func, [authBy(OUTSIDER, func)]))).code).toBe('FUNCTION_NOT_ALLOWED');
  });

  it('SOURCE_ACCOUNT_AUTH: the sponsor never authorises anything with its own account', async () => {
    const { sponsor, network } = setup();
    const func = call(GOVERNOR, 'cast_vote', [addr(MEMBER), u32(1), u32(1)]);
    const result = await sponsor.handle(body(func, [authBy(MEMBER, func), sourceAccountAuth(func)]));
    expect(refused(result).code).toBe('SOURCE_ACCOUNT_AUTH');
    // also on the paths that need no member
    expect(refused(await sponsor.handle(body(call(GOVERNOR, 'execute'), [sourceAccountAuth(call(GOVERNOR, 'execute'))]))).code).toBe(
      'SOURCE_ACCOUNT_AUTH',
    );
    const create = createAccount();
    expect(refused(await sponsor.handle(body(create, [sourceAccountAuth(create)]))).code).toBe('SOURCE_ACCOUNT_AUTH');
    expect(network.simulated).toBe(0);
  });

  it('AUTH_MISMATCH: signed by someone other than the member named in the call', async () => {
    const { sponsor } = setup();
    expect(refused(await sponsor.handle(vote(MEMBER, OUTSIDER))).code).toBe('AUTH_MISMATCH');
  });

  it('AUTH_MISMATCH: no authorisation at all', async () => {
    const { sponsor } = setup();
    const func = call(GOVERNOR, 'cast_vote', [addr(MEMBER), u32(1), u32(1)]);
    expect(refused(await sponsor.handle(body(func, []))).code).toBe('AUTH_MISMATCH');
  });

  it('AUTH_MISMATCH: the authorisation is for a different call', async () => {
    const { sponsor } = setup();
    const func = call(GOVERNOR, 'cast_vote', [addr(MEMBER), u32(1), u32(1)]);
    const other = call(GOVERNOR, 'cast_vote', [addr(MEMBER), u32(2), u32(1)]);
    expect(refused(await sponsor.handle(body(func, [authBy(MEMBER, other)]))).code).toBe('AUTH_MISMATCH');
  });

  it('AUTH_MISMATCH: first argument is not an address', async () => {
    const { sponsor } = setup();
    const func = call(GOVERNOR, 'cast_vote', [u32(1)]);
    expect(refused(await sponsor.handle(body(func, [authBy(MEMBER, func)]))).code).toBe('AUTH_MISMATCH');
  });

  it('AUTH_MISMATCH: account creation whose authorisation is for another deployment', async () => {
    const { sponsor } = setup();
    const func = createAccount();
    expect(refused(await sponsor.handle(body(func, [authBy(OUTSIDER, createAccount())]))).code).toBe('AUTH_MISMATCH');
    expect(refused(await sponsor.handle(body(func, []))).code).toBe('AUTH_MISMATCH');
  });

  it('NOT_MEMBER: the signer is not a member on chain', async () => {
    const { sponsor, network } = setup();
    expect(refused(await sponsor.handle(vote(OUTSIDER))).code).toBe('NOT_MEMBER');
    expect(network.simulated).toBe(0);
  });

  it('INVITATION_INVALID: unknown, expired or used up', async () => {
    const { sponsor, store } = setup();
    const attempt = (token: string) => {
      const func = createAccount();
      return sponsor.handle(body(func, [authBy(OUTSIDER, func)], token));
    };
    expect(refused(await attempt('nope')).code).toBe('INVITATION_INVALID');
    invite(store, 'old', { expiresAt: '2026-12-22T14:59:59.000Z' });
    expect(refused(await attempt('old')).code).toBe('INVITATION_INVALID');
    invite(store, 'full', { maxUses: 1, usedBy: [randomContract()] });
    expect(refused(await attempt('full')).code).toBe('INVITATION_INVALID');
  });

  it('DAILY_CAP: a member runs out of sponsored operations for the day, and gets them back the next day', async () => {
    const { sponsor, clock } = setup({ limits: { dailyOpsPerMember: 2 } });
    expect((await sponsor.handle(vote())).ok).toBe(true);
    expect((await sponsor.handle(vote())).ok).toBe(true);
    const third = refused(await sponsor.handle(vote()));
    expect(third.code).toBe('DAILY_CAP');
    expect(third.detail).toMatchObject({ used: 2, limit: 2 });
    // another member of the same assembly is not affected
    expect((await sponsor.handle(vote(MEMBER_G))).ok).toBe(true);
    clock.now = new Date('2026-12-23T00:00:01Z');
    expect((await sponsor.handle(vote())).ok).toBe(true);
  });

  it('BUDGET_EXHAUSTED: the assembly used its monthly budget, and gets a new one next month', async () => {
    const { sponsor, network, clock } = setup({ limits: { monthlyBudgetStroops: 250_000n, dailyOpsPerMember: 100 } });
    network.fee = 101_000n; // each success is charged 100_000
    expect((await sponsor.handle(vote())).ok).toBe(true);
    expect((await sponsor.handle(vote())).ok).toBe(true);
    // 200_000 spent; the next fee (101_000) does not fit in 250_000
    const third = refused(await sponsor.handle(vote()));
    expect(third.code).toBe('BUDGET_EXHAUSTED');
    expect(network.sent).toBe(2);
    // queue and execute are bound by the same budget
    expect(refused(await sponsor.handle(body(call(GOVERNOR, 'execute'), []))).code).toBe('BUDGET_EXHAUSTED');
    clock.now = new Date('2027-01-01T00:00:01Z');
    expect((await sponsor.handle(vote())).ok).toBe(true);
  });

  it('BUDGET_EXHAUSTED: refuses before simulating once nothing is left', async () => {
    const { sponsor, network, store } = setup({ limits: { monthlyBudgetStroops: 1000n } });
    store.reserve(GOVERNOR, 1000n, NOW);
    expect(refused(await sponsor.handle(vote())).code).toBe('BUDGET_EXHAUSTED');
    expect(network.simulated).toBe(0);
  });

  it('ONBOARDING_CAP: new accounts and assemblies share a daily allowance', async () => {
    const { sponsor } = setup({ limits: { onboardingPerDay: 2 } });
    const create = () => {
      const func = createAccount();
      return sponsor.handle(body(func, [authBy(OUTSIDER, func)]));
    };
    expect((await create()).ok).toBe(true);
    expect((await sponsor.handle(body(call(FACTORY, 'create_assembly', []), []))).ok).toBe(true);
    expect(refused(await create()).code).toBe('ONBOARDING_CAP');
    expect(refused(await sponsor.handle(body(call(FACTORY, 'create_assembly', []), []))).code).toBe('ONBOARDING_CAP');
  });

  it('FEE_TOO_HIGH: one transaction above the ceiling is not sent', async () => {
    const { sponsor, network, store } = setup({ limits: { maxFeeStroops: 50_000n } });
    const result = refused(await sponsor.handle(vote()));
    expect(result.code).toBe('FEE_TOO_HIGH');
    expect(network.sent).toBe(0);
    expect(store.memberOpsToday(GOVERNOR, MEMBER, NOW)).toBe(0);
  });

  it('SIMULATION_FAILED: the contract rejects the call, nothing is sent or charged', async () => {
    const { sponsor, network, store } = setup();
    network.simulationError = { message: 'HostError: Error(Contract, #12)', contractError: 12 };
    const result = refused(await sponsor.handle(vote()));
    expect(result).toMatchObject({ code: 'SIMULATION_FAILED', contractError: 12 });
    expect(network.sent).toBe(0);
    expect(store.committed(GOVERNOR, NOW)).toBe(0n);
    expect(store.memberOpsToday(GOVERNOR, MEMBER, NOW)).toBe(0);
  });

  it('TX_FAILED: a transaction that fails on chain is reported with its hash and still accounted', async () => {
    const { sponsor, network, store } = setup();
    network.next = 'failed';
    const result = refused(await sponsor.handle(vote()));
    expect(result).toMatchObject({ code: 'TX_FAILED', contractError: 7 });
    expect(result.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(store.spent(GOVERNOR, NOW)).toBe(50_000n); // the network charged a fee anyway
    expect(store.memberOpsToday(GOVERNOR, MEMBER, NOW)).toBe(1);
    expect(store.log(GOVERNOR)[0]).toMatchObject({ outcome: 'failed_on_chain' });
  });

  it('TX_FAILED on account creation gives the invitation use back', async () => {
    const { sponsor, network, store } = setup();
    invite(store, 'tok');
    network.next = 'failed';
    const func = createAccount();
    expect(refused(await sponsor.handle(body(func, [authBy(OUTSIDER, func)], 'tok'))).code).toBe('TX_FAILED');
    expect(store.getInvitation(hashToken('tok'))?.usedBy).toHaveLength(0);
  });

  it('SPONSOR_UNAVAILABLE: when the network does not take the transaction, every cap is given back', async () => {
    const { sponsor, network, store } = setup();
    for (const mode of ['not_sent', 'throw'] as const) {
      network.next = mode;
      expect(refused(await sponsor.handle(vote())).code).toBe('SPONSOR_UNAVAILABLE');
    }
    expect(store.committed(GOVERNOR, NOW)).toBe(0n);
    expect(store.memberOpsToday(GOVERNOR, MEMBER, NOW)).toBe(0);
    network.next = 'not_sent';
    const func = createAccount();
    expect(refused(await sponsor.handle(body(func, [authBy(OUTSIDER, func)]))).code).toBe('SPONSOR_UNAVAILABLE');
    expect(store.onboardingToday(NOW)).toBe(0);
  });

  it('every refusal code is produced by a test or by the HTTP layer', () => {
    // Guard against adding a code without deciding how it is reached.
    expect([...REFUSAL_CODES].sort()).toEqual(
      [
        'AUTH_MISMATCH',
        'BAD_REQUEST',
        'BUDGET_EXHAUSTED',
        'DAILY_CAP',
        'FEE_TOO_HIGH',
        'FUNCTION_NOT_ALLOWED',
        'INVITATION_INVALID',
        'INVITATION_PROOF_INVALID',
        'NOT_MEMBER',
        'ONBOARDING_CAP',
        'RATE_LIMITED',
        'SIMULATION_FAILED',
        'SOURCE_ACCOUNT_AUTH',
        'SPONSOR_UNAVAILABLE',
        'TX_FAILED',
        'UNKNOWN_CONTRACT',
        'UNSUPPORTED_OPERATION',
      ].sort(),
    );
  });
});

describe('development allow list', () => {
  it('is empty by default and only widens what is listed', async () => {
    const lab = randomContract();
    const { sponsor, config } = setup();
    const func = call(lab, 'approve', [addr(OUTSIDER)]);
    expect(refused(await sponsor.handle(body(func, [authBy(OUTSIDER, func)]))).code).toBe('UNKNOWN_CONTRACT');
    config.labAllow.push({ contract: lab, fn: 'approve' });
    expect((await sponsor.handle(body(func, [authBy(OUTSIDER, func)]))).ok).toBe(true);
    const other = call(lab, 'transfer', [addr(OUTSIDER)]);
    expect(refused(await sponsor.handle(body(other, [authBy(OUTSIDER, other)]))).code).toBe('FUNCTION_NOT_ALLOWED');
  });
});

describe('state', () => {
  it('survives a restart: spend, caps and invitations are read back from disk', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'sponsor-')), 'sponsor.sqlite');
    const first = setup({ storePath: path, limits: { dailyOpsPerMember: 2 } });
    invite(first.store, 'tok', { maxUses: 2 });
    expect((await first.sponsor.handle(vote())).ok).toBe(true);
    expect((await first.sponsor.handle(vote())).ok).toBe(true);

    // a new process: new Store on the same file, new Sponsor
    const store = new Store(path);
    const network = new FakeNetwork();
    const second = new Sponsor({
      networkPassphrase: PASSPHRASE,
      config: defaultPolicy({ dailyOpsPerMember: 2 }),
      catalog: first.catalog,
      store,
      network,
      now: () => NOW,
    });
    expect(store.spent(GOVERNOR, NOW)).toBe(198_000n);
    expect(store.getInvitation(hashToken('tok'))?.maxUses).toBe(2);
    expect(refused(await second.handle(vote())).code).toBe('DAILY_CAP');
    expect(store.log(GOVERNOR)).toHaveLength(2);
  });

  it('forgets amounts in flight when the process restarts: nothing is in flight after one', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'sponsor-')), 'sponsor.sqlite');
    const before = new Store(path);
    before.reserve(GOVERNOR, 5n * XLM, NOW);
    expect(before.committed(GOVERNOR, NOW)).toBe(5n * XLM);
    before.close();
    const after = new Store(path);
    expect(after.committed(GOVERNOR, NOW)).toBe(0n);
  });

  it('counts two in-flight requests against the budget, not just finished ones', async () => {
    const { store, config } = setup({ limits: { monthlyBudgetStroops: 150_000n } });
    store.reserve(GOVERNOR, 100_000n, NOW);
    const { assertBudgetRoom } = await import('../src/policy.ts');
    expect(() => assertBudgetRoom(store, config, GOVERNOR, NOW, 100_000n)).toThrowError(/budget/);
    expect(() => assertBudgetRoom(store, config, GOVERNOR, NOW, 50_000n)).not.toThrow();
  });
});

describe('several requests at once', () => {
  it('sends for different members at the same time', async () => {
    const { sponsor, network } = setup();
    network.delayMs = 15;
    const results = await Promise.all([sponsor.handle(vote(MEMBER)), sponsor.handle(vote(MEMBER_G))]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(network.log.slice(0, 2)).toEqual(['start:cast_vote', 'start:cast_vote']);
    expect(network.peak).toBe(2);
  });

  it('offers a vote more resource fee than simulated, because other votes change what it costs', async () => {
    const { sponsor, network } = setup();
    await sponsor.handle(vote());
    await sponsor.handle(body(call(GOVERNOR, 'execute', [u32(1)]), []));
    expect(network.margins).toEqual([3n, 1n]);
  });

  it('sends the votes of one member one after another, in arrival order', async () => {
    const { sponsor, network } = setup({ limits: { dailyOpsPerMember: 10 } });
    network.delayMs = 15;
    await Promise.all([sponsor.handle(vote()), sponsor.handle(vote())]);
    expect(network.log).toEqual(['start:cast_vote', 'end:cast_vote', 'start:cast_vote', 'end:cast_vote']);
  });

  it('sends what changes an assembly one at a time, in arrival order, whoever asks', async () => {
    const { sponsor, network } = setup();
    network.delayMs = 15;
    const propose = call(GOVERNOR, 'propose_add_member', [addr(MEMBER_G), addr(OUTSIDER)]);
    await Promise.all([
      sponsor.handle(body(propose, [authBy(MEMBER_G, propose)])),
      sponsor.handle(body(call(GOVERNOR, 'queue', [u32(1)]), [])),
      sponsor.handle(body(call(GOVERNOR, 'execute', [u32(1)]), [])),
      sponsor.handle(body(call(GOVERNOR, 'execute', [u32(1)]), [])),
    ]);
    expect(network.log).toEqual([
      'start:propose_add_member',
      'end:propose_add_member',
      'start:queue',
      'end:queue',
      'start:execute',
      'end:execute',
      'start:execute',
      'end:execute',
    ]);
  });

  it('does not make one assembly wait for another, nor a vote wait for a proposal', async () => {
    const { sponsor, network, catalog } = setup();
    network.delayMs = 15;
    const other = randomContract();
    catalog.assemblies.add(other);
    const results = await Promise.all([
      sponsor.handle(body(call(GOVERNOR, 'execute', [u32(1)]), [])),
      sponsor.handle(body(call(other, 'execute', [u32(1)]), [])),
      sponsor.handle(vote()),
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(network.peak).toBe(3);
  });

  it('BUDGET_EXHAUSTED: requests in flight together cannot spend past the budget', async () => {
    // Room for two fees of 100,000. Five members ask at the same moment.
    const { sponsor, network, catalog, store } = setup({ limits: { monthlyBudgetStroops: 250_000n } });
    network.delayMs = 15;
    const members = Array.from({ length: 5 }, () => randomContract());
    for (const m of members) catalog.members.get(GOVERNOR)!.add(m);
    const results = await Promise.all(members.map((m) => sponsor.handle(vote(m))));
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.filter((r) => !r.ok).map((r) => refused(r).code)).toEqual(['BUDGET_EXHAUSTED', 'BUDGET_EXHAUSTED', 'BUDGET_EXHAUSTED']);
    expect(network.sent).toBe(2);
    expect(store.committed(GOVERNOR, NOW)).toBe(198_000n);
  });

  it('ONBOARDING_CAP: new accounts created together cannot go past the daily allowance', async () => {
    const { sponsor, network, store } = setup({ limits: { onboardingPerDay: 2 } });
    network.delayMs = 15;
    const results = await Promise.all(
      Array.from({ length: 4 }, () => {
        const deployer = randomAccount();
        const func = createAccount(undefined, deployer);
        return sponsor.handle(body(func, [authBy(deployer, func)]));
      }),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.filter((r) => !r.ok).map((r) => refused(r).code)).toEqual(['ONBOARDING_CAP', 'ONBOARDING_CAP']);
    expect(store.onboardingToday(NOW)).toBe(2);
  });

  it('INVITATION_INVALID: one use left cannot pay for two accounts created together', async () => {
    const { sponsor, network, store } = setup();
    network.delayMs = 15;
    invite(store, 'tok', { maxUses: 1 });
    const create = (deployer: string) => {
      const func = createAccount(undefined, deployer);
      return sponsor.handle(body(func, [authBy(deployer, func)], 'tok'));
    };
    const results = await Promise.all([create(OUTSIDER), create(MEMBER_G)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(refused(results.find((r) => !r.ok)!).code).toBe('INVITATION_INVALID');
    expect(store.getInvitation(hashToken('tok'))?.usedBy).toHaveLength(1);
  });

  it('a failed creation does not take back a use the address already had', async () => {
    const { sponsor, network, store } = setup();
    invite(store, 'tok', { maxUses: 1 });
    const func = createAccount();
    const request = body(func, [authBy(OUTSIDER, func)], 'tok');
    expect((await sponsor.handle(request)).ok).toBe(true);
    network.next = 'failed';
    expect(refused(await sponsor.handle(request)).code).toBe('TX_FAILED');
    expect(store.getInvitation(hashToken('tok'))?.usedBy).toHaveLength(1);
  });
});
