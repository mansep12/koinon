import { config } from '../config';
import { sponsorApi } from '../sponsor/api';
import type { Signer } from '../wallet/types';

/**
 * Invitations and join requests. They are not on chain: an invitation is a signed permission
 * for the sponsor to pay a newcomer's account creation out of the inviting assembly's budget,
 * and a join request is a note ("this address, this name") for the members to act on.
 * Membership itself only changes through a proposal and a vote.
 */
export interface Invitation {
  token: string;
  assembly: string;
  expiresAt: string;
  maxUses: number;
}

export interface InvitationStatus {
  assembly: string;
  valid: boolean;
  expiresAt: string;
}

export interface JoinNote {
  address: string;
  alias: string;
  at: string;
}

export interface Invites {
  create(assembly: string, signer: Signer): Promise<Invitation>;
  status(token: string): Promise<InvitationStatus>;
  join(token: string, address: string, alias: string): Promise<void>;
  requests(assembly: string): Promise<JoinNote[]>;
}

const DAY = 86_400_000;
const TTL_DAYS = 7;
const USES = 5;

const randomHex = (bytes: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');

/** The exact message the sponsor expects the inviter to sign. Mirror of sponsor/src/invitations.ts. */
async function invitationMessage(r: { assembly: string; inviter: string; nonce: string; expiresAt: string }) {
  const text = ['sponsor-invitation:v1', config.networkPassphrase, r.assembly, r.inviter, r.nonce, r.expiresAt].join('\n');
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

const real: Invites = {
  async create(assembly, signer) {
    const request = {
      assembly,
      inviter: signer.address,
      nonce: randomHex(16),
      expiresAt: new Date(Date.now() + TTL_DAYS * DAY).toISOString(),
    };
    const proof = await signer.prove(await invitationMessage(request));
    return sponsorApi.createInvitation({ ...request, maxUses: USES, proof });
  },
  async status(token) {
    const s = await sponsorApi.invitation(token);
    return { assembly: s.assembly, valid: s.valid, expiresAt: s.expiresAt };
  },
  async join(token, address, alias) {
    await sponsorApi.join(token, { address, alias });
  },
  async requests(assembly) {
    const { requests } = await sponsorApi.joinRequests(assembly);
    return requests.map((r) => ({ address: r.address, alias: r.alias, at: r.at }));
  },
};

/** The simulation's version: the "token" names the assembly, and notes stay in this browser. */
const MOCK_KEY = 'mock-join-requests/v1';
const readNotes = (): Record<string, JoinNote[]> => {
  try {
    return JSON.parse(localStorage.getItem(MOCK_KEY) ?? '{}') as Record<string, JoinNote[]>;
  } catch {
    return {};
  }
};

const mock: Invites = {
  async create(assembly) {
    return {
      token: `sim-${assembly}`,
      assembly,
      expiresAt: new Date(Date.now() + TTL_DAYS * DAY).toISOString(),
      maxUses: USES,
    };
  },
  async status(token) {
    const assembly = token.startsWith('sim-') ? token.slice(4) : '';
    return { assembly, valid: assembly.length > 0, expiresAt: new Date(Date.now() + TTL_DAYS * DAY).toISOString() };
  },
  async join(token, address, alias) {
    const assembly = token.slice(4);
    const all = readNotes();
    all[assembly] = [
      { address, alias, at: new Date().toISOString() },
      ...(all[assembly] ?? []).filter((n) => n.address !== address),
    ];
    localStorage.setItem(MOCK_KEY, JSON.stringify(all));
  },
  async requests(assembly) {
    return readNotes()[assembly] ?? [];
  },
};

export const invites: Invites = config.chainMode === 'testnet' ? real : mock;

export const invitationUrl = (token: string) => `${window.location.origin}/unirse/${encodeURIComponent(token)}`;
