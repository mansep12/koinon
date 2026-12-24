import { createHash } from 'node:crypto';
import { type Decoded, firstAddressArg, rootMatches, signerOf } from './decode.ts';
import type { Store } from './store.ts';
import { refuse } from './types.ts';

/** Functions of an assembly's governor that need a member's signature. */
export const MEMBER_FUNCTIONS = ['propose_payment', 'propose_add_member', 'propose_remove_member', 'cast_vote'];
/** Functions of an assembly's governor that anyone may trigger once the rules allow it. */
export const OPEN_FUNCTIONS = ['queue', 'execute'];
/**
 * Functions that different members can have on their way at the same time. A vote writes
 * only the tally of its proposal and the voter's own mark, so two votes never need each
 * other's result. Every other call changes something the next one of that contract is built
 * on (the proposal counter, a proposal's state, the member list): sent together, the later
 * one would be prepared against data that is gone by the time it runs, and fail on chain.
 */
export const PARALLEL_FUNCTIONS = ['cast_vote'];
/**
 * The resource fee offered for those functions, as a multiple of what the simulation asked.
 * The storage rent a vote pays depends on the votes that land just before it: measured on
 * testnet, about 1.6 times the simulated rent when another vote on the same proposal is in
 * the same ledger, and the transaction fails if the fee does not cover it. What is offered
 * and not used is refunded, so the margin costs nothing; the caps are checked against the
 * full offer and settled with what was charged.
 */
export const PARALLEL_RESOURCE_FEE_MARGIN = 3n;
/** Functions of the factory that create a new assembly. */
export const FACTORY_FUNCTIONS = ['create_assembly'];

/** Pseudo-assembly that accounts for spend before an assembly exists. */
export const ONBOARDING = 'onboarding';

export interface Limits {
  /** Sponsored operations per member, per assembly, per UTC day. */
  dailyOpsPerMember: number;
  /** Fee budget per assembly per UTC month, in stroops. */
  monthlyBudgetStroops: bigint;
  /** New accounts without invitation plus new assemblies, per UTC day, all visitors together. */
  onboardingPerDay: number;
  /** Ceiling for the fee of one transaction, in stroops. */
  maxFeeStroops: bigint;
}

/** Read-only facts the policy needs from the chain. */
export interface Catalog {
  /** True when `contract` is the governor of an assembly this sponsor serves. */
  isKnownAssembly(contract: string): Promise<boolean>;
  /** True when `address` is a member of the assembly governed by `governor`, on chain, now. */
  isMember(governor: string, address: string): Promise<boolean>;
}

export interface PolicyConfig {
  limits: Limits;
  /** Factory contract id; null until the contracts are deployed. */
  factory: string | null;
  /** WASM hashes (hex) of the smart account code new members may deploy. */
  accountWasmHashes: string[];
  /**
   * Development only: extra `contract:function` pairs to sponsor without a membership check.
   * Empty in any real deployment; the list is published by GET /v1/policy.
   */
  labAllow: { contract: string; fn: string }[];
}

/** What gets charged if the transaction goes through. */
export interface Charge {
  /** Budget that pays: a governor address, or ONBOARDING, or 'lab'. */
  assembly: string;
  /** Member counted against the daily cap, when the call has one. */
  member: string | null;
  /** Short label for the audit log, e.g. `cast_vote` or `create_account`. */
  action: string;
  /** Counts against the onboarding allowance. */
  onboarding: boolean;
  /** Invitation consumed by this operation. */
  invitationHash: string | null;
  /** Address created by this operation. */
  createdAddress: string | null;
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

function assertNoSourceAccountAuth(decoded: Decoded) {
  for (const entry of decoded.auth) {
    if (signerOf(entry) === null) {
      refuse(
        'SOURCE_ACCOUNT_AUTH',
        'An authorisation entry uses the transaction source account. The sponsor only pays fees; it never signs for anyone.',
      );
    }
  }
}

/**
 * Decide whether to pay, and who is charged. Throws a typed refusal otherwise.
 * Caps that depend on the fee (budget, fee ceiling) are checked again after simulation.
 */
export async function evaluate(
  decoded: Decoded,
  invitationToken: string | undefined,
  deps: { config: PolicyConfig; catalog: Catalog; store: Store; now: Date },
): Promise<Charge> {
  const { config, catalog, store, now } = deps;
  assertNoSourceAccountAuth(decoded);

  if (decoded.kind === 'create') return evaluateCreate(decoded, invitationToken, deps);

  const { contract, fn } = decoded;

  // Factory: creating a new assembly.
  if (config.factory && contract === config.factory) {
    if (!FACTORY_FUNCTIONS.includes(fn)) {
      refuse('FUNCTION_NOT_ALLOWED', `\`${fn}\` on the factory is not sponsored.`);
    }
    assertOnboardingRoom(store, config, now);
    assertBudgetRoom(store, config, ONBOARDING, now);
    return { assembly: ONBOARDING, member: null, action: fn, onboarding: true, invitationHash: null, createdAddress: null };
  }

  // Development-only allowances.
  const lab = config.labAllow.find((l) => l.contract === contract);
  if (lab) {
    if (!config.labAllow.some((l) => l.contract === contract && l.fn === fn)) {
      refuse('FUNCTION_NOT_ALLOWED', `\`${fn}\` is not on the allow list.`);
    }
    const signer = singleSigner(decoded);
    assertDailyRoom(store, config, 'lab', signer, now);
    assertBudgetRoom(store, config, 'lab', now);
    return { assembly: 'lab', member: signer, action: `lab:${fn}`, onboarding: false, invitationHash: null, createdAddress: null };
  }

  if (!(await catalog.isKnownAssembly(contract))) {
    refuse('UNKNOWN_CONTRACT', 'The target contract is not the governor of a known assembly.');
  }

  if (OPEN_FUNCTIONS.includes(fn)) {
    assertBudgetRoom(store, config, contract, now);
    return { assembly: contract, member: null, action: fn, onboarding: false, invitationHash: null, createdAddress: null };
  }

  if (!MEMBER_FUNCTIONS.includes(fn)) {
    refuse('FUNCTION_NOT_ALLOWED', `\`${fn}\` is not on the allow list.`);
  }

  const member = firstAddressArg(decoded.args);
  if (!member) refuse('AUTH_MISMATCH', `\`${fn}\` must name the member as its first argument.`);
  const signer = singleSigner(decoded);
  if (signer !== member) {
    refuse('AUTH_MISMATCH', 'The authorisation is signed by a different address than the member named in the call.');
  }
  if (!(await catalog.isMember(contract, member))) {
    refuse('NOT_MEMBER', 'The signer is not a member of this assembly.');
  }
  assertDailyRoom(store, config, contract, member, now);
  assertBudgetRoom(store, config, contract, now);
  return { assembly: contract, member, action: fn, onboarding: false, invitationHash: null, createdAddress: null };
}

function evaluateCreate(
  decoded: Extract<Decoded, { kind: 'create' }>,
  invitationToken: string | undefined,
  deps: { config: PolicyConfig; store: Store; now: Date },
): Charge {
  const { config, store, now } = deps;
  if (!config.accountWasmHashes.includes(decoded.wasmHash)) {
    refuse('FUNCTION_NOT_ALLOWED', 'Only the known smart account code can be deployed with sponsored fees.');
  }
  if (decoded.auth.length === 0) refuse('AUTH_MISMATCH', 'Account creation needs the deployer authorisation.');
  for (const entry of decoded.auth) {
    if (!rootMatches(entry, decoded.func)) {
      refuse('AUTH_MISMATCH', 'An authorisation entry does not match the account being created.');
    }
  }

  if (invitationToken !== undefined) {
    const tokenHash = hashToken(invitationToken);
    const invitation = assertInvitationRoom(store, tokenHash, decoded.newAddress, now);
    assertBudgetRoom(store, config, invitation.assembly, now);
    return {
      assembly: invitation.assembly,
      member: null,
      action: 'create_account',
      onboarding: false,
      invitationHash: tokenHash,
      createdAddress: decoded.newAddress,
    };
  }

  assertOnboardingRoom(store, config, now);
  assertBudgetRoom(store, config, ONBOARDING, now);
  return {
    assembly: ONBOARDING,
    member: null,
    action: 'create_account',
    onboarding: true,
    invitationHash: null,
    createdAddress: decoded.newAddress,
  };
}

/** The one address that signed every entry; each entry must authorise exactly this call. */
function singleSigner(decoded: Extract<Decoded, { kind: 'call' }>): string {
  if (decoded.auth.length === 0) refuse('AUTH_MISMATCH', 'The call carries no authorisation from the member.');
  let signer: string | null = null;
  for (const entry of decoded.auth) {
    const s = signerOf(entry);
    if (!rootMatches(entry, decoded.func)) {
      refuse('AUTH_MISMATCH', 'An authorisation entry authorises a different call than the one submitted.');
    }
    if (signer !== null && s !== signer) {
      refuse('AUTH_MISMATCH', 'Authorisation entries are signed by more than one address.');
    }
    signer = s;
  }
  return signer!;
}

function assertDailyRoom(store: Store, config: PolicyConfig, assembly: string, member: string, now: Date) {
  const used = store.memberOpsToday(assembly, member, now);
  if (used >= config.limits.dailyOpsPerMember) {
    refuse('DAILY_CAP', `This member already used the ${config.limits.dailyOpsPerMember} sponsored operations of the day.`, {
      detail: { used, limit: config.limits.dailyOpsPerMember, resets: 'next UTC day' },
    });
  }
}

/** Budget check with an optional amount about to be committed. */
export function assertBudgetRoom(store: Store, config: PolicyConfig, assembly: string, now: Date, adding = 0n) {
  const committed = store.committed(assembly, now);
  const limit = config.limits.monthlyBudgetStroops;
  if (committed >= limit || committed + adding > limit) {
    refuse('BUDGET_EXHAUSTED', 'The monthly fee budget of this assembly is used up.', {
      detail: { committedStroops: committed.toString(), limitStroops: limit.toString(), resets: 'next UTC month' },
    });
  }
}

function assertOnboardingRoom(store: Store, config: PolicyConfig, now: Date) {
  const used = store.onboardingToday(now);
  if (used >= config.limits.onboardingPerDay) {
    refuse('ONBOARDING_CAP', 'The daily allowance for new accounts and new assemblies is used up. Try again tomorrow.', {
      detail: { used, limit: config.limits.onboardingPerDay },
    });
  }
}

function assertInvitationRoom(store: Store, tokenHash: string, address: string, now: Date) {
  const invitation = store.getInvitation(tokenHash);
  if (!invitation) refuse('INVITATION_INVALID', 'This invitation does not exist.');
  if (new Date(invitation.expiresAt) <= now) refuse('INVITATION_INVALID', 'This invitation has expired.');
  if (!invitation.usedBy.includes(address) && invitation.usedBy.length >= invitation.maxUses) {
    refuse('INVITATION_INVALID', 'This invitation has been used up.');
  }
  return invitation;
}

/** What `commit` took, so it can be given back if the transaction is never charged. */
export interface Hold {
  charge: Charge;
  feeStroops: bigint;
  /** False when the address had already used the invitation before this operation. */
  tookInvitationUse: boolean;
}

/**
 * Check every cap again and take the room in one step. Several requests are handled at the
 * same time, and `evaluate` waits on the network between its checks and this point, so only
 * what is checked here, with nothing awaited in between, is guaranteed to hold.
 */
export function commit(charge: Charge, feeStroops: bigint, deps: { config: PolicyConfig; store: Store; now: Date }): Hold {
  const { config, store, now } = deps;
  return store.transaction(() => {
    if (charge.member) assertDailyRoom(store, config, charge.assembly, charge.member, now);
    if (charge.onboarding) assertOnboardingRoom(store, config, now);
    if (charge.invitationHash && charge.createdAddress) assertInvitationRoom(store, charge.invitationHash, charge.createdAddress, now);
    assertBudgetRoom(store, config, charge.assembly, now, feeStroops);

    store.reserve(charge.assembly, feeStroops, now);
    if (charge.member) store.countMemberOp(charge.assembly, charge.member, now);
    if (charge.onboarding) store.countOnboarding(now);
    const tookInvitationUse =
      charge.invitationHash && charge.createdAddress ? store.markInvitationUsed(charge.invitationHash, charge.createdAddress) : false;
    return { charge, feeStroops, tookInvitationUse };
  });
}

/** Give back everything `commit` took: the transaction was not sent, so nothing was spent. */
export function release(hold: Hold, deps: { store: Store; now: Date }) {
  const { store, now } = deps;
  const { charge } = hold;
  store.transaction(() => {
    store.settle(charge.assembly, hold.feeStroops, 0n, now);
    if (charge.member) store.uncountMemberOp(charge.assembly, charge.member, now);
    if (charge.onboarding) store.countOnboarding(now, -1);
    releaseInvitationUse(hold, store);
  });
}

/** An account that was not created has not used its invitation. */
export function releaseInvitationUse(hold: Hold, store: Store) {
  const { charge } = hold;
  if (hold.tookInvitationUse && charge.invitationHash && charge.createdAddress) {
    store.unmarkInvitationUsed(charge.invitationHash, charge.createdAddress);
  }
}
