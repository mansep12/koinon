import type { Signer } from '../wallet/types';

/**
 * What the app needs from the chain. Two implementations:
 *  - `mock.ts`: a simulated chain kept in this browser, for development and for running the
 *    app before the contracts are deployed. Everything it returns is marked simulated.
 *  - `real.ts`: the deployed contracts on testnet, through the SDK and the sponsor.
 * `index.ts` picks one. Pages only ever see this interface.
 *
 * The data types follow docs/SPEC.md section 7, with a few optional fields the contracts
 * also expose (proposal number, quorum, snapshot size).
 */

export type ProposalKind = 'payment' | 'add_member' | 'remove_member';

export type ProposalState =
  | 'Pending'
  | 'Active'
  | 'Defeated'
  | 'Canceled'
  | 'Succeeded'
  | 'Queued'
  | 'Expired'
  | 'Executed';

export interface Assembly {
  name: string;
  governor: string;
  membership: string;
  treasury: string;
  token: string;
  votingPeriodLedgers: number;
  quorumBps: number;
  executionDelayLedgers: number;
  memberCount: number;
  treasuryBalance: bigint;
}

export interface Proposal {
  id: string; // hex
  /** Sequential number inside the assembly, starting at 1. */
  number?: number;
  kind: ProposalKind;
  proposer: string;
  reason: string;
  recipient?: string; // payment
  amount?: bigint; // payment
  member?: string; // add_member / remove_member
  state: ProposalState;
  votes: { for: number; against: number; abstain: number };
  voteStartLedger: number;
  voteEndLedger: number;
  etaLedger?: number;
  /** Votes needed for the result to count. */
  quorumVotes?: number;
  /** Members when the proposal was created; only they can vote on it. */
  membersAtSnapshot?: number;
  createdTx?: string;
  executedTx?: string;
}

export type Support = 'for' | 'against' | 'abstain';

export interface TokenInfo {
  symbol: string;
  decimals: number;
  /** True for money that has no value: testnet tokens and simulated balances. */
  test: boolean;
}

/** Where the chain is now, and how fast it moves, to turn ledgers into clock time. */
export interface Clock {
  ledger: number;
  /** Local time (ms) when `ledger` was observed. */
  at: number;
  secondsPerLedger: number;
}

/** A transaction the app can point at. Simulated ones have no explorer page. */
export interface TxRef {
  hash: string;
  simulated: boolean;
}

export interface NewAssembly {
  name: string;
  founders: string[];
  votingPeriodLedgers: number;
  quorumBps: number;
  executionDelayLedgers: number;
}

export interface ContractRef {
  role: 'governor' | 'membership' | 'treasury' | 'token' | 'factory' | 'account_code';
  id: string;
  /** WASM hash, when known. */
  wasmHash?: string;
  deployTx?: string;
}

export type ChainErrorCode =
  | 'NOT_MEMBER'
  | 'NOT_MEMBER_AT_SNAPSHOT'
  | 'ALREADY_MEMBER'
  | 'ALREADY_VOTED'
  | 'VOTING_CLOSED'
  | 'NOT_READY'
  | 'INSUFFICIENT_BALANCE'
  | 'INVALID_AMOUNT'
  | 'REASON_TOO_LONG'
  | 'LAST_MEMBER'
  | 'NOT_FOUND'
  | 'NOT_AVAILABLE'
  | 'UNKNOWN';

/** A rejection by the contracts (or by the mock standing in for them). */
export class ChainError extends Error {
  constructor(
    readonly code: ChainErrorCode,
    message: string,
    /** Contract error number, when the rejection came from a contract. */
    readonly contractError?: number,
  ) {
    super(message);
    this.name = 'ChainError';
  }
}

export interface ChainClient {
  readonly mode: 'mock' | 'testnet';

  /** Governor of the showcase assembly shown on the landing page, if there is one. */
  showcase(): Promise<string | null>;

  getAssembly(governor: string): Promise<Assembly>;
  tokenInfo(token: string): Promise<TokenInfo>;
  listMembers(governor: string): Promise<string[]>;
  isMember(governor: string, address: string): Promise<boolean>;
  /** Newest first. */
  listProposals(governor: string): Promise<Proposal[]>;
  getProposal(governor: string, id: string): Promise<Proposal>;
  hasVoted(governor: string, id: string, address: string): Promise<boolean>;
  clock(): Promise<Clock>;
  /** Contracts behind an assembly, for the "how to verify" page. */
  contracts(governor: string): Promise<ContractRef[]>;

  createAssembly(input: NewAssembly, signer: Signer): Promise<{ governor: string; tx: TxRef }>;
  /** Whether this client can put test funds in a treasury that holds `token`. */
  canFund(token: string): boolean;
  /** Put test funds in the treasury. Only exists because this runs on testnet. */
  fundTreasury(governor: string): Promise<{ amount: bigint; tx: TxRef }>;
  proposePayment(
    governor: string,
    signer: Signer,
    input: { recipient: string; amount: bigint; reason: string },
  ): Promise<{ proposalId: string; tx: TxRef }>;
  proposeAddMember(
    governor: string,
    signer: Signer,
    input: { member: string; reason: string },
  ): Promise<{ proposalId: string; tx: TxRef }>;
  proposeRemoveMember(
    governor: string,
    signer: Signer,
    input: { member: string; reason: string },
  ): Promise<{ proposalId: string; tx: TxRef }>;
  castVote(governor: string, signer: Signer, proposalId: string, support: Support): Promise<TxRef>;
  /** Start the waiting period of an approved proposal. Anyone can. */
  queue(governor: string, proposalId: string): Promise<TxRef>;
  /** Carry out a proposal whose waiting period is over. Anyone can. */
  execute(governor: string, proposalId: string): Promise<TxRef>;
}
