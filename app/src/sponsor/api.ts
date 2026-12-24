import { config } from '../config';

/** Mirror of sponsor/src/types.ts. Keep the two in step. */
export type RefusalCode =
  | 'BAD_REQUEST'
  | 'UNSUPPORTED_OPERATION'
  | 'UNKNOWN_CONTRACT'
  | 'FUNCTION_NOT_ALLOWED'
  | 'SOURCE_ACCOUNT_AUTH'
  | 'AUTH_MISMATCH'
  | 'NOT_MEMBER'
  | 'INVITATION_INVALID'
  | 'INVITATION_PROOF_INVALID'
  | 'DAILY_CAP'
  | 'BUDGET_EXHAUSTED'
  | 'ONBOARDING_CAP'
  | 'RATE_LIMITED'
  | 'FEE_TOO_HIGH'
  | 'SIMULATION_FAILED'
  | 'TX_FAILED'
  | 'SPONSOR_UNAVAILABLE';

export interface Refusal {
  ok: false;
  code: RefusalCode;
  message: string;
  contractError?: number;
  hash?: string;
  detail?: Record<string, unknown>;
}

export interface Sponsored {
  ok: true;
  hash: string;
  ledger: number;
  feeStroops: string;
  returnValue?: string;
  createdAddress?: string;
}

export interface SponsorInfo {
  network: string;
  rpcUrl: string;
  sponsorAddress: string;
  sponsorBalanceStroops: string | null;
  factory: string | null;
  accountWasmHashes: string[];
}

export interface SpendView {
  assembly: string;
  month: string;
  spentStroops: string;
  sponsoredTransactions: number;
  membersToday: Record<string, number>;
  budgetStroops: string;
  remainingStroops: string;
  dailyOperationsPerMember: number;
  recent: {
    at: string;
    member: string | null;
    action: string;
    hash: string | null;
    feeStroops: string;
    outcome: 'paid' | 'failed_on_chain';
  }[];
}

export type InvitationProof =
  | { type: 'ed25519'; signature: string }
  | { type: 'webauthn'; authenticatorData: string; clientDataJSON: string; signature: string };

/** A transaction the sponsor recorded for one step of a proposal. */
export interface ProposalTransaction {
  /** Proposal id, hex. */
  proposal: string;
  step: 'created' | 'queued' | 'executed';
  hash: string;
  ledger: number;
}

export interface JoinRequest {
  assembly: string;
  address: string;
  alias: string;
  invitedBy: string;
  at: string;
}

/** Thrown when the sponsor declines, with the typed reason. */
export class SponsorRefusal extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.message);
    this.name = 'SponsorRefusal';
  }
  get code() {
    return this.refusal.code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${config.sponsorUrl}${path}`, {
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    });
  } catch {
    throw new SponsorRefusal({
      ok: false,
      code: 'SPONSOR_UNAVAILABLE',
      message: `The sponsor service at ${config.sponsorUrl} did not answer.`,
    });
  }
  const body = (await res.json().catch(() => null)) as (T & { ok?: boolean }) | Refusal | null;
  if (!res.ok || (body && (body as Refusal).ok === false)) {
    throw new SponsorRefusal(
      (body as Refusal) ?? { ok: false, code: 'SPONSOR_UNAVAILABLE', message: `Sponsor answered HTTP ${res.status}.` },
    );
  }
  return body as T;
}

let infoPromise: Promise<SponsorInfo> | null = null;

export const sponsorApi = {
  info(): Promise<SponsorInfo> {
    infoPromise ??= request<SponsorInfo>('/v1/info').catch((err) => {
      infoPromise = null;
      throw err;
    });
    return infoPromise;
  },
  submit(body: { func: string; auth: string[]; invitation?: string }) {
    return request<Sponsored>('/v1/sponsor', { method: 'POST', body: JSON.stringify(body) });
  },
  spend(assembly: string) {
    return request<SpendView>(`/v1/spend/${assembly}`);
  },
  createInvitation(body: {
    assembly: string;
    inviter: string;
    nonce: string;
    expiresAt: string;
    maxUses?: number;
    proof: InvitationProof;
  }) {
    return request<{ token: string; assembly: string; expiresAt: string; maxUses: number }>('/v1/invitations', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  invitation(token: string) {
    return request<{ assembly: string; inviter: string; expiresAt: string; usesLeft: number; valid: boolean }>(
      `/v1/invitations/${encodeURIComponent(token)}`,
    );
  },
  join(token: string, body: { address: string; alias: string }) {
    return request<{ request: JoinRequest }>(`/v1/invitations/${encodeURIComponent(token)}/join`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  joinRequests(assembly: string) {
    return request<{ requests: JoinRequest[] }>(`/v1/assemblies/${assembly}/join-requests`);
  },
  /** Which transaction created, queued and executed each proposal, kept after the node forgets its events. */
  proposalTransactions(assembly: string) {
    return request<{ transactions: ProposalTransaction[] }>(`/v1/assemblies/${assembly}/transactions`);
  },
  relayUrl(invitation?: string) {
    return `${config.sponsorUrl}/v1/relay${invitation ? `?invitation=${encodeURIComponent(invitation)}` : ''}`;
  },
};
