/**
 * Wire types shared by the sponsor service and its clients.
 * The app keeps a copy of the request/response shapes in `app/src/sponsor/api.ts`.
 */

/** Every reason the sponsor can decline to pay. Stable strings: clients switch on them. */
export const REFUSAL_CODES = [
  'BAD_REQUEST', // body is not a decodable request
  'UNSUPPORTED_OPERATION', // host function is neither a contract call nor an account creation
  'UNKNOWN_CONTRACT', // target contract is not the governor of a known assembly
  'FUNCTION_NOT_ALLOWED', // function is not on the allow list
  'SOURCE_ACCOUNT_AUTH', // an authorisation would be signed by the sponsor's own account
  'AUTH_MISMATCH', // authorisations do not match the call (wrong signer, wrong invocation, missing)
  'NOT_MEMBER', // signer is not a member of the assembly on chain
  'INVITATION_INVALID', // invitation unknown, expired or used up
  'INVITATION_PROOF_INVALID', // inviter did not prove control of a member account
  'DAILY_CAP', // member reached the daily number of sponsored operations
  'BUDGET_EXHAUSTED', // assembly reached its monthly budget
  'ONBOARDING_CAP', // daily allowance for new accounts and new assemblies is used up
  'RATE_LIMITED', // too many requests from one origin
  'FEE_TOO_HIGH', // simulated fee is above the per-transaction ceiling
  'SIMULATION_FAILED', // the network rejected the call before it was sent (contract error inside)
  'TX_FAILED', // the transaction was sent and failed on chain
  'SPONSOR_UNAVAILABLE', // sponsor account or RPC is not usable right now
] as const;

export type RefusalCode = (typeof REFUSAL_CODES)[number];

export interface Refusal {
  ok: false;
  code: RefusalCode;
  message: string;
  /** Contract error number when the network rejected the call, e.g. 12 for `Error(Contract, #12)`. */
  contractError?: number;
  /** Transaction hash when a failed transaction was recorded on chain. */
  hash?: string;
  detail?: Record<string, unknown>;
}

export interface Sponsored {
  ok: true;
  hash: string;
  ledger: number;
  /** Fee actually charged to the sponsor account, in stroops. */
  feeStroops: string;
  /** Return value of the call as base64 ScVal XDR, when there is one. */
  returnValue?: string;
  /** Address of the contract created, for account creation. */
  createdAddress?: string;
}

export type SponsorResult = Sponsored | Refusal;

export interface SponsorRequest {
  /** base64 XDR of the HostFunction to run. */
  func: string;
  /** base64 XDR of each signed SorobanAuthorizationEntry. */
  auth: string[];
  /** Invitation token, only for account creation by an invited person. */
  invitation?: string;
}

export class RefusalError extends Error {
  readonly refusal: Refusal;
  constructor(code: RefusalCode, message: string, extra: Partial<Omit<Refusal, 'ok' | 'code' | 'message'>> = {}) {
    super(message);
    this.name = 'RefusalError';
    this.refusal = { ok: false, code, message, ...extra };
  }
}

export function refuse(
  code: RefusalCode,
  message: string,
  extra: Partial<Omit<Refusal, 'ok' | 'code' | 'message'>> = {},
): never {
  throw new RefusalError(code, message, extra);
}

/** HTTP status for each refusal, so plain HTTP clients also get a sensible signal. */
export function httpStatusFor(code: RefusalCode): number {
  switch (code) {
    case 'BAD_REQUEST':
      return 400;
    case 'RATE_LIMITED':
    case 'DAILY_CAP':
    case 'BUDGET_EXHAUSTED':
    case 'ONBOARDING_CAP':
      return 429;
    case 'SIMULATION_FAILED':
    case 'TX_FAILED':
    case 'FEE_TOO_HIGH':
      return 422;
    case 'SPONSOR_UNAVAILABLE':
      return 503;
    default:
      return 403;
  }
}
