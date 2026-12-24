import { type QueryClient, type QueryKey, queryOptions, skipToken } from '@tanstack/react-query';
import { chain } from '../chain';
import { sponsorApi } from '../sponsor/api';
import { invites } from './invites';
import { aliases } from './local';

/**
 * Every read the app makes, and the key its answer is kept under. One read, one key,
 * whichever page asks: pages share the answer, and a write names what it changed
 * (`afterWrite`, at the end).
 *
 * A key carries everything its read depends on, so one assembly, proposal or account is
 * never shown for another. Everything about an assembly sits under `['assembly', governor]`.
 * A read whose subject is not known yet (no governor, nobody signed in) is skipped, not sent.
 */
export const keys = {
  showcase: ['showcase'],
  clock: ['clock'],
  token: (token: string) => ['token', token],
  invitation: (token: string) => ['invitation', token],
  assembly: (governor: string) => ['assembly', governor, 'info'],
  members: (governor: string) => ['assembly', governor, 'members'],
  /** Under `members`, so a change of membership reaches it too. */
  isMember: (governor: string, address: string) => ['assembly', governor, 'members', address],
  proposals: (governor: string) => ['assembly', governor, 'proposals'],
  proposal: (governor: string, id: string) => ['assembly', governor, 'proposal', id],
  /** Under `proposal`, so whatever touches the proposal reaches it too. */
  hasVoted: (governor: string, id: string, address: string) => ['assembly', governor, 'proposal', id, 'voted', address],
  contracts: (governor: string) => ['assembly', governor, 'contracts'],
  joinRequests: (governor: string) => ['assembly', governor, 'join-requests'],
  spend: (governor: string) => ['assembly', governor, 'spend'],
} as const;

export const queries = {
  /** Governor of the showcase assembly, or null when there is none. */
  showcase: () => queryOptions({ queryKey: keys.showcase, queryFn: () => chain.showcase() }),

  clock: () => queryOptions({ queryKey: keys.clock, queryFn: () => chain.clock() }),

  /** A token's symbol and decimals never change, so they are read once. */
  token: (token: string | undefined) =>
    queryOptions({
      queryKey: keys.token(token ?? ''),
      queryFn: token ? () => chain.tokenInfo(token) : skipToken,
      staleTime: Number.POSITIVE_INFINITY,
    }),

  assembly: (governor: string) =>
    queryOptions({
      queryKey: keys.assembly(governor),
      queryFn: governor ? () => chain.getAssembly(governor) : skipToken,
    }),

  members: (governor: string) =>
    queryOptions({
      queryKey: keys.members(governor),
      queryFn: governor ? () => chain.listMembers(governor) : skipToken,
    }),

  isMember: (governor: string, address: string | undefined) =>
    queryOptions({
      queryKey: keys.isMember(governor, address ?? ''),
      queryFn: governor && address ? () => chain.isMember(governor, address) : skipToken,
    }),

  /** Newest first. Carries no transaction hashes; `proposal` looks them up. */
  proposals: (governor: string) =>
    queryOptions({
      queryKey: keys.proposals(governor),
      queryFn: governor ? () => chain.listProposals(governor) : skipToken,
    }),

  proposal: (governor: string, id: string) =>
    queryOptions({
      queryKey: keys.proposal(governor, id),
      queryFn: governor && id ? () => chain.getProposal(governor, id) : skipToken,
    }),

  hasVoted: (governor: string, id: string, address: string | undefined) =>
    queryOptions({
      queryKey: keys.hasVoted(governor, id, address ?? ''),
      queryFn: governor && id && address ? () => chain.hasVoted(governor, id, address) : skipToken,
    }),

  contracts: (governor: string) =>
    queryOptions({
      queryKey: keys.contracts(governor),
      queryFn: governor ? () => chain.contracts(governor) : skipToken,
    }),

  /** Notes from people asking to join. No answer from the sponsor reads as no notes. */
  joinRequests: (governor: string) =>
    queryOptions({
      queryKey: keys.joinRequests(governor),
      queryFn: governor
        ? async () => {
            const notes = await invites.requests(governor).catch(() => []);
            // The name someone gave when asking to join is the only name the others have for them.
            for (const note of notes) if (!aliases.get(note.address)) aliases.set(note.address, note.alias);
            return notes;
          }
        : skipToken,
    }),

  /** What the sponsor paid for this assembly; null when it does not answer. Testnet only. */
  spend: (governor: string) =>
    queryOptions({
      queryKey: keys.spend(governor),
      queryFn: governor && chain.mode === 'testnet' ? () => sponsorApi.spend(governor).catch(() => null) : skipToken,
    }),

  invitation: (token: string) =>
    queryOptions({
      queryKey: keys.invitation(token),
      queryFn: token ? () => invites.status(token) : skipToken,
    }),
};

/**
 * These answers are out of date. The page on screen keeps what it shows and reads again;
 * anything kept for another page is dropped, so that page loads it fresh instead of first
 * showing what the write just changed.
 */
function invalidate(client: QueryClient, queryKeys: QueryKey[]) {
  for (const queryKey of queryKeys) {
    client.removeQueries({ queryKey, type: 'inactive' });
    void client.invalidateQueries({ queryKey });
  }
}

/**
 * What each write changes. Proposing, voting, queueing and executing are paid by the
 * sponsor, so they also change what it has spent for the assembly.
 */
export const afterWrite = {
  /** Test funds: the treasury balance. */
  fund: (client: QueryClient, governor: string) => invalidate(client, [keys.assembly(governor)]),

  propose: (client: QueryClient, governor: string) => invalidate(client, [keys.proposals(governor), keys.spend(governor)]),

  /** The tally, and through the proposal's key, who has voted. */
  vote: (client: QueryClient, governor: string, id: string) =>
    invalidate(client, [keys.proposal(governor, id), keys.proposals(governor), keys.spend(governor)]),

  queue: (client: QueryClient, governor: string, id: string) =>
    invalidate(client, [keys.proposal(governor, id), keys.proposals(governor), keys.spend(governor)]),

  /** A payment moves the treasury balance; a membership change moves the members and their count. */
  execute: (client: QueryClient, governor: string, id: string) =>
    invalidate(client, [
      keys.proposal(governor, id),
      keys.proposals(governor),
      keys.assembly(governor),
      keys.members(governor),
      keys.spend(governor),
    ]),

  /** A note for the members; an account created with the invitation is paid from the assembly's budget. */
  joinRequest: (client: QueryClient, governor: string) =>
    invalidate(client, [keys.joinRequests(governor), keys.spend(governor)]),

  /** A write the chain refused: what the page showed about the proposal was out of date. */
  refused: (client: QueryClient, governor: string, id: string) => invalidate(client, [keys.proposal(governor, id)]),
};
