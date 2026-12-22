/** Turns contract return values into the SDK types. */
import { scValToNative, type xdr } from '@stellar/stellar-sdk';

import { bytesToHex } from './calls';
import type { Assembly, AssemblyAddresses, Proposal, ProposalKind, ProposalState } from './types';

/** Position is the number the contract uses for the state. */
export const PROPOSAL_STATES: readonly ProposalState[] = [
  'Pending',
  'Active',
  'Defeated',
  'Canceled',
  'Succeeded',
  'Queued',
  'Expired',
  'Executed',
];

const KIND_BY_ACTION: Record<string, ProposalKind> = {
  Payment: 'payment',
  AddMember: 'add_member',
  RemoveMember: 'remove_member',
};

type Native = Record<string, unknown>;

function native(value: xdr.ScVal): Native {
  return scValToNative(value) as Native;
}

export function decodeProposalState(value: xdr.ScVal | number): ProposalState {
  const index = typeof value === 'number' ? value : Number(scValToNative(value));
  const state = PROPOSAL_STATES[index];
  if (!state) throw new RangeError(`Unknown proposal state ${index}`);
  return state;
}

/** Return value of the `propose_*` methods: the proposal id as hex. */
export function decodeProposalId(value: xdr.ScVal): string {
  return bytesToHex(scValToNative(value) as Uint8Array);
}

/** Return value of `factory.create_assembly` and `factory.assembly`. */
export function decodeAssemblyAddresses(value: xdr.ScVal): AssemblyAddresses {
  const raw = native(value);
  return {
    governor: String(raw.governor),
    membership: String(raw.membership),
    treasury: String(raw.treasury),
  };
}

/** Return value of `governor.info`. */
export function decodeAssembly(value: xdr.ScVal): Assembly {
  const raw = native(value);
  return {
    name: String(raw.name),
    governor: String(raw.governor),
    membership: String(raw.membership),
    treasury: String(raw.treasury),
    token: String(raw.token),
    votingPeriodLedgers: Number(raw.voting_period),
    quorumBps: Number(raw.quorum_bps),
    executionDelayLedgers: Number(raw.execution_delay),
    memberCount: Number(raw.member_count),
    treasuryBalance: BigInt(raw.treasury_balance as bigint),
    proposalCount: Number(raw.proposal_count),
  };
}

function fromNativeProposal(raw: Native): Proposal {
  const [action, first, second] = raw.action as [string, string, bigint | undefined];
  const kind = KIND_BY_ACTION[action];
  if (!kind) throw new RangeError(`Unknown proposal action ${action}`);
  const eta = Number(raw.eta);
  const executed = Number(raw.executed_ledger);
  const proposal: Proposal = {
    id: bytesToHex(raw.id as Uint8Array),
    number: Number(raw.number),
    kind,
    proposer: String(raw.proposer),
    reason: String(raw.reason),
    state: decodeProposalState(Number(raw.state)),
    votes: {
      for: Number(raw.votes_for),
      against: Number(raw.votes_against),
      abstain: Number(raw.votes_abstain),
    },
    voteStartLedger: Number(raw.vote_start),
    voteEndLedger: Number(raw.vote_end),
    membersAtSnapshot: Number(raw.members_at_snapshot),
    quorumVotes: Number(raw.quorum_votes),
    createdLedger: Number(raw.created_ledger),
  };
  if (kind === 'payment') {
    proposal.recipient = first;
    proposal.amount = BigInt(second ?? 0n);
  } else {
    proposal.member = first;
  }
  if (eta > 0) proposal.etaLedger = eta;
  if (executed > 0) proposal.executedLedger = executed;
  return proposal;
}

/** Return value of `governor.proposal`. */
export function decodeProposal(value: xdr.ScVal): Proposal {
  return fromNativeProposal(native(value));
}

/** Return value of `governor.proposals`. */
export function decodeProposals(value: xdr.ScVal): Proposal[] {
  return (scValToNative(value) as Native[]).map(fromNativeProposal);
}
