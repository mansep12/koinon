import type { ProposalTransaction } from '../sponsor/api';

/** The part of a proposal that says which transactions it should have and which it has. */
interface Steps {
  id: string;
  etaLedger?: number;
  executedLedger?: number;
  createdTx?: string;
  queuedTx?: string;
  executedTx?: string;
}

/** True when a step the proposal went through has no transaction hash. */
export function lacksTransactions(proposal: Steps): boolean {
  return !proposal.createdTx || (!!proposal.etaLedger && !proposal.queuedTx) || (!!proposal.executedLedger && !proposal.executedTx);
}

/**
 * Fill in the transaction hashes the node no longer has, from what the sponsor recorded.
 * A hash from the node is never replaced, and a step the proposal has not reached gets none.
 * A hash from the record is only a pointer: the explorer it links to shows whether that
 * transaction is what the page says it is.
 */
export function fillTransactions<P extends Steps>(proposal: P, recorded: ProposalTransaction[]): P & Steps {
  const mine = recorded.filter((t) => t.proposal === proposal.id);
  const hashOf = (step: ProposalTransaction['step']) => mine.find((t) => t.step === step)?.hash;
  return {
    ...proposal,
    createdTx: proposal.createdTx ?? hashOf('created'),
    queuedTx: proposal.queuedTx ?? (proposal.etaLedger ? hashOf('queued') : undefined),
    executedTx: proposal.executedTx ?? (proposal.executedLedger ? hashOf('executed') : undefined),
  };
}
