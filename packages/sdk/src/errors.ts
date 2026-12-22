import type { xdr } from '@stellar/stellar-sdk';

/** Which contract code raises an error. `oz-*` are OpenZeppelin library modules. */
export type ErrorSource =
  | 'token'
  | 'governor'
  | 'membership'
  | 'treasury'
  | 'factory'
  | 'oz-governor'
  | 'oz-timelock'
  | 'oz-votes';

export interface ErrorInfo {
  code: number;
  name: string;
  source: ErrorSource;
  /** Plain-language explanation, in English. */
  message: string;
}

function table(source: ErrorSource, rows: [number, string, string][]): ErrorInfo[] {
  return rows.map(([code, name, message]) => ({ code, name, source, message }));
}

/**
 * Every error code the contracts can return. Codes are unique across the four
 * contracts, the library modules and the token, so a code means the same thing
 * whichever contract raised it.
 */
export const CONTRACT_ERRORS: readonly ErrorInfo[] = [
  // Codes of the Stellar Asset Contract, the token the treasuries here hold.
  // A payment that the token refuses fails with one of these.
  ...table('token', [
    [1, 'TokenInternalError', 'The token contract failed internally.'],
    [2, 'TokenOperationNotSupported', 'The token does not support this operation.'],
    [3, 'TokenAlreadyInitialized', 'The token is already initialised.'],
    [4, 'TokenUnauthorized', 'The token did not authorise this operation.'],
    [5, 'TokenAuthenticationError', 'The token could not authenticate the caller.'],
    [6, 'TokenAccountMissing', 'The account does not exist on the network.'],
    [7, 'TokenAccountIsNotClassic', 'The account is not a classic account.'],
    [8, 'TokenNegativeAmount', 'The amount cannot be negative.'],
    [9, 'TokenAllowanceError', 'The allowance is not enough.'],
    [10, 'TokenBalanceError', 'The balance is not enough.'],
    [11, 'TokenBalanceDeauthorized', 'The issuer has frozen this balance.'],
    [12, 'TokenOverflow', 'The balance would overflow.'],
    [13, 'TokenTrustlineMissing', 'The account has not opted in to this token (no trustline).'],
  ]),
  ...table('governor', [
    [100, 'InvalidQuorum', 'Quorum must be between 1 and 10000 basis points.'],
    [101, 'InvalidExecutionDelay', 'The execution delay must be between 1 and 518400 ledgers.'],
    [102, 'InvalidVotingPeriod', 'The voting period must be between 1 and 518400 ledgers.'],
    [103, 'InvalidName', 'The assembly name must be between 1 and 64 bytes.'],
    [110, 'InvalidAmount', 'The amount must be greater than zero.'],
    [111, 'ReasonTooLong', 'The reason is longer than 500 bytes.'],
    [112, 'NotMemberAtSnapshot', 'The voter was not a member when the proposal was created.'],
  ]),
  ...table('membership', [
    [200, 'AlreadyMember', 'The address is already a member.'],
    [201, 'NotMember', 'The address is not a member.'],
    [202, 'DelegationDisabled', 'Votes cannot be delegated: one member, one vote.'],
    [203, 'NoFounders', 'An assembly needs at least one founder.'],
    [204, 'TooManyFounders', 'The founding list is longer than 25.'],
    [205, 'LastMember', 'The last member cannot be removed.'],
  ]),
  ...table('treasury', [
    [300, 'InsufficientBalance', 'The treasury does not hold enough to make this payment.'],
  ]),
  ...table('factory', [[400, 'AssemblyNotFound', 'No assembly has this number.']]),
  ...table('oz-timelock', [
    [4000, 'OperationAlreadyScheduled', 'The operation is already scheduled.'],
    [4001, 'InsufficientDelay', 'The delay is shorter than the minimum.'],
    [4002, 'DelayNotElapsed', 'The waiting period is not over yet.'],
    [4003, 'UnexecutedPredecessor', 'A predecessor operation has not been executed.'],
    [4004, 'Unauthorized', 'The caller is not authorised.'],
    [4005, 'MinDelayNotSet', 'The minimum delay is not set.'],
    [4006, 'OperationNotScheduled', 'The operation is not scheduled.'],
  ]),
  ...table('oz-votes', [
    [4100, 'FutureLookup', 'Voting power can only be read for a ledger that has closed.'],
    [4101, 'VotesMathOverflow', 'Arithmetic overflow in the votes module.'],
    [4102, 'InsufficientVotingUnits', 'Not enough voting units.'],
    [4103, 'SameDelegate', 'The delegate did not change.'],
    [4104, 'CheckpointNotFound', 'A voting power checkpoint is missing.'],
  ]),
  ...table('oz-governor', [
    [4200, 'ProposalNotFound', 'There is no proposal with this identifier.'],
    [4201, 'ProposalAlreadyExists', 'An identical proposal already exists.'],
    [
      4202,
      'ProposerNotMember',
      'Only someone who was a member on the previous ledger can propose.',
    ],
    [4203, 'EmptyProposal', 'The proposal contains no action.'],
    [4204, 'InvalidProposalLength', 'The proposal is malformed.'],
    [4205, 'VotingNotOpen', 'Votes are only accepted while voting is open.'],
    [4206, 'ProposalNotSuccessful', 'Only a proposal that passed its vote can be queued.'],
    [4207, 'ProposalNotQueued', 'Only a queued proposal can be executed.'],
    [4208, 'ProposalAlreadyExecuted', 'The proposal was already executed.'],
    [4209, 'ProposalNotCancellable', 'The proposal cannot be cancelled.'],
    [4210, 'VotingDelayNotSet', 'The voting delay is not set.'],
    [4211, 'VotingPeriodNotSet', 'The voting period is not set.'],
    [4212, 'ProposalThresholdNotSet', 'The proposal threshold is not set.'],
    [4213, 'NameNotSet', 'The name is not set.'],
    [4214, 'VersionNotSet', 'The version is not set.'],
    [4215, 'GovernorMathOverflow', 'Arithmetic overflow in the governor module.'],
    [4216, 'AlreadyVoted', 'This member already voted on this proposal.'],
    [4217, 'InvalidVoteType', 'The vote must be 0 (against), 1 (for) or 2 (abstain).'],
    [4218, 'QuorumNotSet', 'The quorum is not set.'],
    [4219, 'TokenContractAlreadySet', 'The votes contract is already set.'],
    [4220, 'TokenContractNotSet', 'The votes contract is not set.'],
    [4221, 'DescriptionTooLong', 'The description is too long.'],
    [4222, 'QueueNotEnabled', 'Queueing is not enabled.'],
    [4223, 'ZeroVotingPeriod', 'The voting period cannot be zero.'],
  ]),
];

const BY_CODE = new Map(CONTRACT_ERRORS.map((info) => [info.code, info]));

/** Looks an error code up. Unknown codes get a generic entry. */
export function errorInfo(code: number): ErrorInfo {
  return (
    BY_CODE.get(code) ?? {
      code,
      name: 'UnknownContractError',
      source: 'governor',
      message: `Contract error ${code}.`,
    }
  );
}

/** A rejection by contract code, with its stable error code. */
export class ContractError extends Error {
  readonly code: number;
  /** Stable name of the error, for example `AlreadyVoted`. */
  readonly errorName: string;
  readonly source: ErrorSource;
  /** Raw text from the RPC node or the transaction result, for debugging. */
  readonly detail?: string;

  constructor(code: number, detail?: string) {
    const info = errorInfo(code);
    super(`${info.name} (${code}): ${info.message}`);
    this.name = 'ContractError';
    this.code = code;
    this.errorName = info.name;
    this.source = info.source;
    this.detail = detail;
  }
}

/**
 * A rejection by the network itself because a required authorisation is
 * missing. This is what a direct call to the treasury gets: the treasury asks
 * for the governor's authorisation and nobody else can provide it.
 */
export class AuthorizationError extends Error {
  readonly detail?: string;

  constructor(detail?: string) {
    super('Unauthorized: the call needs an authorisation the caller cannot give.');
    this.name = 'AuthorizationError';
    this.detail = detail;
  }
}

/** Any other failure: network trouble, resource limits, malformed input. */
export class ChainError extends Error {
  readonly detail?: string;

  constructor(message: string, detail?: string) {
    super(message);
    this.name = 'ChainError';
    this.detail = detail;
  }
}

export type AssemblyError = ContractError | AuthorizationError | ChainError;

const CONTRACT_PATTERN = /Error\(Contract, #(\d+)\)/;
const AUTH_PATTERN = /Error\(Auth, \w+\)/;

/**
 * Turns the error of a failed simulation into a typed error.
 *
 * A contract error in the text wins. When a constructor fails inside
 * `create_assembly` the text only carries a host error, and the contract error
 * that caused it is in the diagnostic events, so those are read next.
 */
export function errorFromSimulation(
  text: string,
  events: readonly xdr.DiagnosticEvent[] | undefined,
): AssemblyError {
  const fromText = errorFromText(text);
  if (fromText instanceof ContractError) return fromText;
  const fromEvents = errorFromDiagnosticEvents(events);
  if (fromEvents instanceof ContractError) return fromEvents;
  return fromText instanceof AuthorizationError ? fromText : (fromEvents ?? fromText);
}

/** Turns error text into a typed error. The first contract error in the text wins. */
export function errorFromText(text: string): AssemblyError {
  const contract = CONTRACT_PATTERN.exec(text);
  if (contract) return new ContractError(Number(contract[1]), text);
  if (AUTH_PATTERN.test(text)) return new AuthorizationError(text);
  const firstLine = text.split('\n').find((line) => line.trim().length > 0) ?? 'Unknown error';
  return new ChainError(firstLine.trim(), text);
}

/**
 * Turns the diagnostic events of a transaction that failed on chain into a
 * typed error. Returns `undefined` when the events carry no error value.
 */
export function errorFromDiagnosticEvents(
  events: readonly xdr.DiagnosticEvent[] | undefined,
): ContractError | AuthorizationError | undefined {
  let unauthorized = false;
  for (const event of events ?? []) {
    const json = JSON.stringify(event.toJson());
    const contract = /"error":\{"contract":(\d+)\}/.exec(json);
    if (contract) return new ContractError(Number(contract[1]), json);
    if (/"error":\{"auth":/.test(json)) unauthorized = true;
  }
  return unauthorized ? new AuthorizationError() : undefined;
}
