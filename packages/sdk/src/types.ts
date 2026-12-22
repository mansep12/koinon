import type { xdr } from '@stellar/stellar-sdk';

export type ProposalKind = 'payment' | 'add_member' | 'remove_member';

/** Proposal states, with the numbers the contract uses (0 to 7). */
export type ProposalState =
  'Pending' | 'Active' | 'Defeated' | 'Canceled' | 'Succeeded' | 'Queued' | 'Expired' | 'Executed';

export type Support = 'for' | 'against' | 'abstain';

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
  /** Proposals ever created. Proposal numbers run from 1 to this value. */
  proposalCount: number;
}

export interface Proposal {
  /** 32 bytes, lowercase hex. */
  id: string;
  /** Sequential number inside the assembly, starting at 1. */
  number: number;
  kind: ProposalKind;
  proposer: string;
  reason: string;
  /** Payment only. */
  recipient?: string;
  /** Payment only, in the token's smallest unit. */
  amount?: bigint;
  /** add_member and remove_member only. */
  member?: string;
  state: ProposalState;
  votes: { for: number; against: number; abstain: number };
  /** First ledger in which votes are accepted. */
  voteStartLedger: number;
  /** Last ledger in which votes are accepted. */
  voteEndLedger: number;
  /** First ledger in which it can be executed. Set once queued. */
  etaLedger?: number;
  /** Members when the proposal was created; only they can vote on it. */
  membersAtSnapshot: number;
  /** Votes (for + against + abstain) needed for the result to count. */
  quorumVotes: number;
  createdLedger: number;
  /** Set once executed. */
  executedLedger?: number;
  /** Filled by `AssemblyReader.withTransactions` while the RPC node still has the events. */
  createdTx?: string;
  queuedTx?: string;
  executedTx?: string;
}

export interface AssemblyAddresses {
  governor: string;
  membership: string;
  treasury: string;
}

export interface NewAssembly {
  name: string;
  /** Founding members: `G...` accounts or `C...` smart accounts. At most 25. */
  founders: string[];
  /** Any SEP-41 token contract, for example a Stellar Asset Contract. */
  token: string;
  votingPeriodLedgers: number;
  /** 1 to 10000. */
  quorumBps: number;
  executionDelayLedgers: number;
}

/**
 * A contract call that has not been signed, simulated or sent. Every write
 * operation of the SDK returns one, so the caller decides who signs and who
 * pays: a keypair, a passkey smart account, a sponsor service.
 */
export interface Invocation {
  /** Contract address, `C...`. */
  contract: string;
  method: string;
  args: xdr.ScVal[];
  /**
   * Addresses whose authorisation the contract will ask for. Empty for calls
   * that anyone can make (`queue`, `execute`, `create_assembly`).
   */
  signers: string[];
}

/** Where the chain is, to turn ledger numbers into clock time. */
export interface Clock {
  ledger: number;
  /** Local time in milliseconds when `ledger` was observed. */
  observedAt: number;
}

/** Shape of `deployments/testnet.json`. */
export interface Deployment {
  network: 'testnet';
  networkPassphrase: string;
  rpcUrl: string;
  explorer: string;
  deployedAt: string;
  deployedLedger: number;
  deployer: string;
  versions: Record<string, string>;
  factory: { contractId: string; wasmHash: string; deployTx: string };
  wasm: Record<
    'membership' | 'governor' | 'treasury' | 'factory',
    { hash: string; uploadTx: string; file: string; bytes: number }
  >;
  /** Test token used by the showcase assembly. It has no value. */
  token: {
    contractId: string;
    assetCode: string;
    issuer: string;
    decimals: number;
    deployTx: string;
  };
  showcase: AssemblyAddresses & {
    name: string;
    token: string;
    createTx: string;
    members: string[];
    votingPeriodLedgers: number;
    quorumBps: number;
    executionDelayLedgers: number;
  };
}
