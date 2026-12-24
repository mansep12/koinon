import { describe, expect, it } from 'vitest';
import { fillTransactions, lacksTransactions } from '../src/chain/recorded';
import type { ProposalTransaction } from '../src/sponsor/api';

const ID = 'ab'.repeat(32);
const recorded: ProposalTransaction[] = [
  { proposal: ID, step: 'created', hash: 'created-recorded', ledger: 10 },
  { proposal: ID, step: 'queued', hash: 'queued-recorded', ledger: 20 },
  { proposal: ID, step: 'executed', hash: 'executed-recorded', ledger: 30 },
  { proposal: 'cd'.repeat(32), step: 'created', hash: 'someone-else', ledger: 11 },
];

describe('transaction hashes the node no longer has', () => {
  it('come from the record, for the steps the proposal went through', () => {
    const old = { id: ID, etaLedger: 26, executedLedger: 30 };
    expect(lacksTransactions(old)).toBe(true);
    expect(fillTransactions(old, recorded)).toMatchObject({
      createdTx: 'created-recorded',
      queuedTx: 'queued-recorded',
      executedTx: 'executed-recorded',
    });
  });

  it('never replace what the node itself said', () => {
    const recent = { id: ID, etaLedger: 26, executedLedger: 30, createdTx: 'from-node', executedTx: 'from-node-too' };
    expect(fillTransactions(recent, recorded)).toMatchObject({
      createdTx: 'from-node',
      queuedTx: 'queued-recorded',
      executedTx: 'from-node-too',
    });
  });

  it('are not given to a step the proposal has not reached', () => {
    const voting = { id: ID };
    const filled = fillTransactions(voting, recorded);
    expect(filled.createdTx).toBe('created-recorded');
    expect(filled.queuedTx).toBeUndefined();
    expect(filled.executedTx).toBeUndefined();
  });

  it('stay absent when nothing was recorded for that proposal', () => {
    const unknown = { id: 'ef'.repeat(32), executedLedger: 30 };
    expect(fillTransactions(unknown, recorded)).toMatchObject({ createdTx: undefined, executedTx: undefined });
    expect(lacksTransactions({ id: ID, createdTx: 'a' })).toBe(false);
  });
});
