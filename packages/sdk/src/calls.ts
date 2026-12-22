/**
 * Write operations. Each function returns an {@link Invocation}: the contract,
 * the method and the encoded arguments, plus the addresses that must sign.
 * Nothing here touches the network or a key.
 */
import { Address, nativeToScVal, xdr } from '@stellar/stellar-sdk';

import type { Invocation, NewAssembly, Support } from './types';

/** Numbers the contract uses for a vote. */
export const SUPPORT_VALUE: Record<Support, number> = { against: 0, for: 1, abstain: 2 };

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new TypeError(`Not a hex string: ${hex}`);
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export const scv = {
  address: (value: string): xdr.ScVal => new Address(value).toScVal(),
  u32: (value: number): xdr.ScVal => xdr.ScVal.scvU32(value),
  i128: (value: bigint): xdr.ScVal => nativeToScVal(value, { type: 'i128' }),
  string: (value: string): xdr.ScVal => nativeToScVal(value, { type: 'string' }),
  /** A proposal identifier: 32 bytes given as hex. */
  proposalId: (hex: string): xdr.ScVal => {
    const bytes = hexToBytes(hex);
    if (bytes.length !== 32) throw new TypeError('A proposal id is 32 bytes (64 hex characters).');
    return xdr.ScVal.scvBytes(bytes);
  },
  addresses: (values: string[]): xdr.ScVal => xdr.ScVal.scvVec(values.map(scv.address)),
};

/**
 * `factory.create_assembly(founders, name, token, params)`. Anyone can call it;
 * nobody has to sign. The transaction returns the three new addresses, see
 * `decodeAssemblyAddresses`.
 */
export function createAssembly(factory: string, input: NewAssembly): Invocation {
  const params = nativeToScVal(
    {
      voting_period: input.votingPeriodLedgers,
      quorum_bps: input.quorumBps,
      execution_delay: input.executionDelayLedgers,
    },
    {
      type: {
        voting_period: ['symbol', 'u32'],
        quorum_bps: ['symbol', 'u32'],
        execution_delay: ['symbol', 'u32'],
      },
    },
  );
  return {
    contract: factory,
    method: 'create_assembly',
    args: [scv.addresses(input.founders), scv.string(input.name), scv.address(input.token), params],
    signers: [],
  };
}

/**
 * `governor.propose_payment(proposer, recipient, amount, reason)`. Signed by
 * the proposer. The transaction returns the proposal id, see `decodeProposalId`.
 */
export function proposePayment(
  governor: string,
  input: { proposer: string; recipient: string; amount: bigint; reason: string },
): Invocation {
  return {
    contract: governor,
    method: 'propose_payment',
    args: [
      scv.address(input.proposer),
      scv.address(input.recipient),
      scv.i128(input.amount),
      scv.string(input.reason),
    ],
    signers: [input.proposer],
  };
}

/** `governor.propose_add_member(proposer, member, reason)`. Signed by the proposer. */
export function proposeAddMember(
  governor: string,
  input: { proposer: string; member: string; reason: string },
): Invocation {
  return {
    contract: governor,
    method: 'propose_add_member',
    args: [scv.address(input.proposer), scv.address(input.member), scv.string(input.reason)],
    signers: [input.proposer],
  };
}

/** `governor.propose_remove_member(proposer, member, reason)`. Signed by the proposer. */
export function proposeRemoveMember(
  governor: string,
  input: { proposer: string; member: string; reason: string },
): Invocation {
  return {
    contract: governor,
    method: 'propose_remove_member',
    args: [scv.address(input.proposer), scv.address(input.member), scv.string(input.reason)],
    signers: [input.proposer],
  };
}

/** `governor.cast_vote(voter, proposal_id, support)`. Signed by the voter. */
export function castVote(
  governor: string,
  input: { voter: string; proposalId: string; support: Support },
): Invocation {
  return {
    contract: governor,
    method: 'cast_vote',
    args: [
      scv.address(input.voter),
      scv.proposalId(input.proposalId),
      scv.u32(SUPPORT_VALUE[input.support]),
    ],
    signers: [input.voter],
  };
}

/**
 * `governor.queue(proposal_id)`: starts the waiting period of a proposal that
 * passed its vote. Anyone can call it. Returns the first ledger of execution.
 */
export function queue(governor: string, proposalId: string): Invocation {
  return { contract: governor, method: 'queue', args: [scv.proposalId(proposalId)], signers: [] };
}

/**
 * `governor.execute(proposal_id)`: runs a queued proposal once its waiting
 * period is over. Anyone can call it.
 */
export function execute(governor: string, proposalId: string): Invocation {
  return { contract: governor, method: 'execute', args: [scv.proposalId(proposalId)], signers: [] };
}

/**
 * A deposit is a plain SEP-41 `transfer(from, treasury, amount)` on the token
 * contract. Signed by `from`.
 */
export function deposit(
  token: string,
  input: { from: string; treasury: string; amount: bigint },
): Invocation {
  return {
    contract: token,
    method: 'transfer',
    args: [scv.address(input.from), scv.address(input.treasury), scv.i128(input.amount)],
    signers: [input.from],
  };
}

/**
 * Direct `treasury.pay(recipient, amount)`. This always fails: the treasury
 * only accepts the call from its governor. It exists so the rejection can be
 * shown.
 */
export function payDirectly(
  treasury: string,
  input: { recipient: string; amount: bigint },
): Invocation {
  return {
    contract: treasury,
    method: 'pay',
    args: [scv.address(input.recipient), scv.i128(input.amount)],
    signers: [],
  };
}

/** Keeps a contract alive. Anyone can call it. */
export function extendTtl(contract: string, kind: 'governor' | 'treasury' | 'factory'): Invocation;
export function extendTtl(
  contract: string,
  kind: 'membership',
  page: { start: number; limit: number },
): Invocation;
export function extendTtl(
  contract: string,
  kind: 'governor' | 'treasury' | 'factory' | 'membership',
  page?: { start: number; limit: number },
): Invocation {
  const args = kind === 'membership' ? [scv.u32(page?.start ?? 0), scv.u32(page?.limit ?? 50)] : [];
  return { contract, method: 'extend_ttl', args, signers: [] };
}
