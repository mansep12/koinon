import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockClient } from '../src/chain/mock';
import { ChainError, type ChainClient } from '../src/chain/types';
import type { Signer } from '../src/wallet/types';

/**
 * The simulation has to refuse what the contracts refuse, or the app would be built
 * against rules that do not exist.
 */
const person = (address: string): Signer => ({
  kind: 'simulated',
  address,
  signAuth: async (entry) => entry,
  prove: async () => ({ type: 'ed25519', signature: '' }),
});
const rosa = person('GSIMROSA');
const pedro = person('GSIMPEDRO');
const ana = person('GSIMANA');
const UNIT = 10_000_000n;
const VOTING = 12; // ledgers
const DELAY = 6;
const LEDGER_MS = 5000;

let chain: ChainClient;
let governor: string;

const advance = (ledgers: number) => vi.setSystemTime(Date.now() + ledgers * LEDGER_MS);
const rejects = async (run: Promise<unknown>, code: string) => {
  const err = await run.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ChainError);
  expect((err as ChainError).code).toBe(code);
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-22T12:00:00Z'));
  localStorage.clear();
  chain = createMockClient({ latencyMs: 0 });
  ({ governor } = await chain.createAssembly(
    { name: 'Comité', founders: [rosa.address, pedro.address], votingPeriodLedgers: VOTING, quorumBps: 5000, executionDelayLedgers: DELAY },
    rosa,
  ));
  await chain.fundTreasury(governor);
});
afterEach(() => vi.useRealTimers());

const payment = (amount = 250n * UNIT) =>
  chain.proposePayment(governor, rosa, { recipient: ana.address, amount, reason: 'Clorador' });

describe('simulated chain', () => {
  it('pays only after vote, queue and waiting period', async () => {
    const { proposalId } = await payment();
    await rejects(chain.queue(governor, proposalId), 'NOT_READY');
    await chain.castVote(governor, rosa, proposalId, 'for');
    await rejects(chain.queue(governor, proposalId), 'NOT_READY');

    advance(VOTING + 1);
    expect((await chain.getProposal(governor, proposalId)).state).toBe('Succeeded');
    await rejects(chain.execute(governor, proposalId), 'NOT_READY');
    await chain.queue(governor, proposalId);
    await rejects(chain.execute(governor, proposalId), 'NOT_READY');

    advance(DELAY);
    await chain.execute(governor, proposalId);
    expect((await chain.getProposal(governor, proposalId)).state).toBe('Executed');
    expect((await chain.getAssembly(governor)).treasuryBalance).toBe(750n * UNIT);
    await rejects(chain.execute(governor, proposalId), 'NOT_READY');
  });

  it('counts one vote per member', async () => {
    const { proposalId } = await payment();
    await chain.castVote(governor, rosa, proposalId, 'for');
    await rejects(chain.castVote(governor, rosa, proposalId, 'against'), 'ALREADY_VOTED');
    expect(await chain.hasVoted(governor, proposalId, rosa.address)).toBe(true);
    expect((await chain.getProposal(governor, proposalId)).votes).toEqual({ for: 1, against: 0, abstain: 0 });
  });

  it('keeps people who are not members out', async () => {
    await rejects(chain.proposePayment(governor, ana, { recipient: ana.address, amount: UNIT, reason: 'x' }), 'NOT_MEMBER');
    const { proposalId } = await payment();
    await rejects(chain.castVote(governor, ana, proposalId, 'for'), 'NOT_MEMBER_AT_SNAPSHOT');
  });

  it('rejects when too few vote, and when votes against win', async () => {
    const quiet = await payment();
    const lost = await chain.proposePayment(governor, pedro, { recipient: ana.address, amount: UNIT, reason: 'Otra' });
    await chain.castVote(governor, rosa, lost.proposalId, 'against');
    await chain.castVote(governor, pedro, lost.proposalId, 'for');
    advance(VOTING + 1);
    expect((await chain.getProposal(governor, quiet.proposalId)).state).toBe('Defeated');
    expect((await chain.getProposal(governor, lost.proposalId)).state).toBe('Defeated');
    await rejects(chain.castVote(governor, pedro, quiet.proposalId, 'for'), 'VOTING_CLOSED');
  });

  it('counts abstentions for turnout but not for the result', async () => {
    const { proposalId } = await payment();
    await chain.castVote(governor, rosa, proposalId, 'abstain');
    advance(VOTING + 1);
    // Turnout reached (1 of 2 at 50%), but nobody voted for.
    expect((await chain.getProposal(governor, proposalId)).state).toBe('Defeated');
  });

  it('does not pay more than the treasury holds', async () => {
    const { proposalId } = await payment(5000n * UNIT);
    await chain.castVote(governor, rosa, proposalId, 'for');
    advance(VOTING + 1);
    await chain.queue(governor, proposalId);
    advance(DELAY);
    await rejects(chain.execute(governor, proposalId), 'INSUFFICIENT_BALANCE');
    expect((await chain.getAssembly(governor)).treasuryBalance).toBe(1000n * UNIT);
  });

  it('admits a member only by vote, and only for later proposals', async () => {
    await rejects(chain.proposeAddMember(governor, rosa, { member: pedro.address, reason: 'x' }), 'ALREADY_MEMBER');
    const open = await payment();
    const admit = await chain.proposeAddMember(governor, rosa, { member: ana.address, reason: 'Que entre Ana' });
    expect(await chain.isMember(governor, ana.address)).toBe(false);
    await chain.castVote(governor, rosa, admit.proposalId, 'for');
    advance(VOTING + 1);
    await chain.queue(governor, admit.proposalId);
    advance(DELAY);
    await chain.execute(governor, admit.proposalId);
    expect(await chain.isMember(governor, ana.address)).toBe(true);
    expect(await chain.listMembers(governor)).toHaveLength(3);
    // Ana was not a member when the earlier proposal was created.
    await rejects(chain.castVote(governor, ana, open.proposalId, 'for'), 'VOTING_CLOSED');
    const next = await payment(UNIT);
    await chain.castVote(governor, ana, next.proposalId, 'for');
    expect((await chain.getProposal(governor, next.proposalId)).membersAtSnapshot).toBe(3);
  });

  it('refuses a non-positive amount', async () => {
    await rejects(payment(0n), 'INVALID_AMOUNT');
  });
});
