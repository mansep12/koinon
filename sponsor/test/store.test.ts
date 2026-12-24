import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Store } from '../src/store.ts';
import { GOVERNOR, MEMBER, MEMBER_G, XLM } from './helpers.ts';

const NOW = new Date('2026-12-22T15:00:00Z');
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

describe('the database', () => {
  it('keeps amounts exact beyond what a JavaScript number holds', () => {
    const store = new Store(null);
    const huge = 9_000_000_000n * XLM + 1n;
    store.settle(GOVERNOR, 0n, huge, NOW);
    store.settle(GOVERNOR, 0n, 1n, NOW);
    expect(store.spent(GOVERNOR, NOW)).toBe(huge + 1n);
    expect(store.spendView(GOVERNOR, NOW)).toMatchObject({ spentStroops: (huge + 1n).toString(), sponsoredTransactions: 2 });
  });

  it('undoes everything when one step of a change fails', () => {
    const store = new Store(null);
    expect(() =>
      store.transaction(() => {
        store.countMemberOp(GOVERNOR, MEMBER, NOW);
        store.countOnboarding(NOW);
        throw new Error('refused half way');
      }),
    ).toThrowError('refused half way');
    expect(store.memberOpsToday(GOVERNOR, MEMBER, NOW)).toBe(0);
    expect(store.onboardingToday(NOW)).toBe(0);
  });

  it('never counts below zero', () => {
    const store = new Store(null);
    store.uncountMemberOp(GOVERNOR, MEMBER, NOW);
    store.countOnboarding(NOW, -1);
    store.countMemberOp(GOVERNOR, MEMBER, NOW);
    store.uncountMemberOp(GOVERNOR, MEMBER, NOW);
    store.uncountMemberOp(GOVERNOR, MEMBER, NOW);
    expect(store.memberOpsToday(GOVERNOR, MEMBER, NOW)).toBe(0);
    expect(store.onboardingToday(NOW)).toBe(0);
    expect(store.spendView(GOVERNOR, NOW).membersToday).toEqual({});
  });

  it('lets a proof be claimed once', () => {
    const store = new Store(null);
    expect(store.claimProof('p1', days(7).toISOString(), NOW)).toBe(true);
    expect(store.claimProof('p1', days(7).toISOString(), NOW)).toBe(false);
    expect(store.proofUsed('p1')).toBe(true);
  });

  it('keeps the whole audit log and answers with the newest entries first', () => {
    const store = new Store(null);
    for (let i = 0; i < 2500; i++) {
      store.appendLog({ at: NOW.toISOString(), assembly: GOVERNOR, member: MEMBER, action: `a${i}`, hash: null, feeStroops: '1', outcome: 'paid' });
    }
    expect(store.log(GOVERNOR, 3).map((l) => l.action)).toEqual(['a2499', 'a2498', 'a2497']);
    expect(store.log(GOVERNOR, 5000)).toHaveLength(2500);
  });

  it('replaces an earlier join request from the same person and lists them in order of arrival', () => {
    const store = new Store(null);
    const request = (address: string, alias: string) => ({ assembly: GOVERNOR, address, alias, invitedBy: MEMBER, at: NOW.toISOString() });
    store.addJoinRequest(request(MEMBER, 'Rosa'));
    store.addJoinRequest(request(MEMBER_G, 'Luis'));
    store.addJoinRequest(request(MEMBER, 'Rosa M.'));
    expect(store.joinRequests(GOVERNOR).map((r) => r.alias)).toEqual(['Luis', 'Rosa M.']);
  });

  it('keeps the first transaction recorded for each step of a proposal', () => {
    const store = new Store(null);
    const proposal = 'ab'.repeat(32);
    store.recordProposalTransaction(GOVERNOR, { proposal, step: 'executed', hash: 'e1', ledger: 30 });
    store.recordProposalTransaction(GOVERNOR, { proposal, step: 'created', hash: 'c1', ledger: 10 });
    store.recordProposalTransaction(GOVERNOR, { proposal, step: 'created', hash: 'other', ledger: 11 });
    expect(store.proposalTransactions(GOVERNOR).map((t) => `${t.step}:${t.hash}`)).toEqual(['created:c1', 'executed:e1']);
    expect(store.proposalTransactions(MEMBER)).toEqual([]);
  });
});

describe('housekeeping', () => {
  it('drops old counters, expired proofs and long-expired invitations, and nothing that still counts', () => {
    const store = new Store(null);
    const invitation = (expiresAt: Date) => ({
      assembly: GOVERNOR,
      inviter: MEMBER,
      createdAt: days(-40).toISOString(),
      expiresAt: expiresAt.toISOString(),
      maxUses: 2,
      usedBy: [MEMBER_G],
    });
    store.countMemberOp(GOVERNOR, MEMBER, days(-30));
    store.countMemberOp(GOVERNOR, MEMBER, NOW);
    store.countOnboarding(days(-30));
    store.countOnboarding(NOW);
    store.claimProof('expired', days(-1).toISOString(), days(-5));
    store.claimProof('live', days(3).toISOString(), NOW);
    store.putInvitation('long-gone', invitation(days(-31)));
    store.putInvitation('just-expired', invitation(days(-2)));
    store.putInvitation('live', invitation(days(5)));
    store.settle(GOVERNOR, 0n, 5n, days(-400));

    store.prune(NOW);

    expect(store.memberOpsToday(GOVERNOR, MEMBER, days(-30))).toBe(0);
    expect(store.memberOpsToday(GOVERNOR, MEMBER, NOW)).toBe(1);
    expect(store.onboardingToday(days(-30))).toBe(0);
    expect(store.onboardingToday(NOW)).toBe(1);
    expect(store.proofUsed('expired')).toBe(false);
    expect(store.proofUsed('live')).toBe(true);
    expect(store.getInvitation('long-gone')).toBeUndefined();
    expect(store.getInvitation('just-expired')?.usedBy).toEqual([MEMBER_G]);
    expect(store.getInvitation('live')).toBeDefined();
    // Spend is the record of what was paid: it is never dropped.
    expect(store.spent(GOVERNOR, days(-400))).toBe(5n);
  });
});

describe('the state file of earlier versions', () => {
  const legacy = {
    version: 1,
    assemblies: { [GOVERNOR]: { '2026-12': { spentStroops: '198000', reservedStroops: '100000', txCount: 2 } } },
    members: { [`${GOVERNOR}|${MEMBER}`]: { '2026-12-22': 2 } },
    onboarding: { '2026-12-22': 1 },
    invitations: {
      hash1: { assembly: GOVERNOR, inviter: MEMBER, createdAt: NOW.toISOString(), expiresAt: days(7).toISOString(), maxUses: 5, usedBy: [MEMBER_G] },
    },
    usedProofs: { proof1: NOW.toISOString() },
    joinRequests: [{ assembly: GOVERNOR, address: MEMBER_G, alias: 'Luis', invitedBy: MEMBER, at: NOW.toISOString() }],
    log: [
      { at: NOW.toISOString(), assembly: GOVERNOR, member: MEMBER, action: 'cast_vote', hash: 'h1', feeStroops: '99000', outcome: 'paid' },
      { at: NOW.toISOString(), assembly: GOVERNOR, member: MEMBER, action: 'cast_vote', hash: 'h2', feeStroops: '99000', outcome: 'paid' },
    ],
  };

  it('is read into the database once, without what was in flight', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sponsor-'));
    const file = join(dir, 'state.json');
    writeFileSync(file, JSON.stringify(legacy));
    const store = new Store(join(dir, 'sponsor.sqlite'));
    expect(store.isEmpty()).toBe(true);
    expect(store.importLegacy(file, NOW)).toBe(true);

    expect(store.isEmpty()).toBe(false);
    expect(store.spent(GOVERNOR, NOW)).toBe(198_000n);
    expect(store.committed(GOVERNOR, NOW)).toBe(198_000n);
    expect(store.spendView(GOVERNOR, NOW)).toMatchObject({ sponsoredTransactions: 2, membersToday: { [MEMBER]: 2 } });
    expect(store.onboardingToday(NOW)).toBe(1);
    expect(store.getInvitation('hash1')).toMatchObject({ maxUses: 5, usedBy: [MEMBER_G] });
    expect(store.proofUsed('proof1')).toBe(true);
    expect(store.joinRequests(GOVERNOR)).toHaveLength(1);
    expect(store.log(GOVERNOR).map((l) => l.hash)).toEqual(['h2', 'h1']);
  });

  it('is not there: nothing happens', () => {
    expect(new Store(null).importLegacy('/nonexistent/state.json', NOW)).toBe(false);
  });
});
