/**
 * assembly-sdk: TypeScript client for the community treasury contracts.
 *
 * - `calls`: write operations as unsigned invocations.
 * - `AssemblyReader`: reads over Stellar RPC.
 * - `prepare`, `submit`, `send`: from an invocation to a transaction.
 * - `ContractError` and friends: typed errors with stable codes.
 */
export * as calls from './calls';
export { bytesToHex, hexToBytes, scv, SUPPORT_VALUE } from './calls';
export {
  decodeAssembly,
  decodeAssemblyAddresses,
  decodeProposal,
  decodeProposalId,
  decodeProposals,
  decodeProposalState,
  PROPOSAL_STATES,
} from './decode';
export {
  type AssemblyError,
  AuthorizationError,
  ChainError,
  CONTRACT_ERRORS,
  ContractError,
  errorFromDiagnosticEvents,
  errorFromSimulation,
  errorFromText,
  errorInfo,
  type ErrorInfo,
  type ErrorSource,
} from './errors';
export { AssemblyReader, type ReaderOptions } from './reader';
export {
  addressOf,
  type AuthSigner,
  type Chain,
  keypairSigner,
  prepare,
  RESOURCE_FEE_MARGIN,
  send,
  simulate,
  submit,
  toOperation,
  type TxResult,
  withRetry,
} from './tx';
export type {
  Assembly,
  AssemblyAddresses,
  Clock,
  Deployment,
  Invocation,
  NewAssembly,
  Proposal,
  ProposalKind,
  ProposalState,
  Support,
} from './types';
