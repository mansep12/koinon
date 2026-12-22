import { Address, Keypair, nativeToScVal, StrKey, xdr } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';

import {
  decodeAssembly,
  decodeAssemblyAddresses,
  decodeProposal,
  decodeProposalId,
  decodeProposals,
  decodeProposalState,
  PROPOSAL_STATES,
} from '../src';

const account = () => Keypair.random().publicKey();
const contract = (fill: number) => StrKey.encodeContract(Buffer.alloc(32, fill));
const symbol = (name: string) => xdr.ScVal.scvSymbol(name);
const address = (value: string) => new Address(value).toScVal();
const u32 = (value: number) => xdr.ScVal.scvU32(value);

const proposer = account();
const recipient = account();

/** A contract struct: a map with symbol keys, sorted as the host sorts them. */
function struct(fields: Record<string, xdr.ScVal>): xdr.ScVal {
  return xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((key) => new xdr.ScMapEntry({ key: symbol(key), val: fields[key]! })),
  );
}

function proposalView(overrides: Record<string, xdr.ScVal> = {}): xdr.ScVal {
  return struct({
    id: xdr.ScVal.scvBytes(Buffer.alloc(32, 0xab)),
    number: u32(3),
    action: xdr.ScVal.scvVec([
      symbol('Payment'),
      address(recipient),
      nativeToScVal(250n, { type: 'i128' }),
    ]),
    proposer: address(proposer),
    reason: nativeToScVal('Techo de la sede', { type: 'string' }),
    state: u32(1),
    votes_for: u32(3),
    votes_against: u32(1),
    votes_abstain: u32(1),
    vote_start: u32(1001),
    vote_end: u32(1012),
    members_at_snapshot: u32(5),
    quorum_votes: u32(3),
    eta: u32(0),
    created_ledger: u32(1000),
    executed_ledger: u32(0),
    ...overrides,
  });
}

describe('proposal states', () => {
  it('follow the numbers of the contract', () => {
    expect(PROPOSAL_STATES).toEqual([
      'Pending',
      'Active',
      'Defeated',
      'Canceled',
      'Succeeded',
      'Queued',
      'Expired',
      'Executed',
    ]);
    expect(decodeProposalState(u32(5))).toBe('Queued');
    expect(() => decodeProposalState(8)).toThrow(RangeError);
  });
});

describe('decodeProposal', () => {
  it('reads an open payment proposal', () => {
    expect(decodeProposal(proposalView())).toEqual({
      id: 'ab'.repeat(32),
      number: 3,
      kind: 'payment',
      proposer,
      reason: 'Techo de la sede',
      recipient,
      amount: 250n,
      state: 'Active',
      votes: { for: 3, against: 1, abstain: 1 },
      voteStartLedger: 1001,
      voteEndLedger: 1012,
      membersAtSnapshot: 5,
      quorumVotes: 3,
      createdLedger: 1000,
    });
  });

  it('sets the execution ledgers once they exist', () => {
    const executed = decodeProposal(
      proposalView({ state: u32(7), eta: u32(1019), executed_ledger: u32(1020) }),
    );
    expect(executed).toMatchObject({ state: 'Executed', etaLedger: 1019, executedLedger: 1020 });
  });

  it('reads membership proposals', () => {
    const member = account();
    const add = decodeProposal(
      proposalView({ action: xdr.ScVal.scvVec([symbol('AddMember'), address(member)]) }),
    );
    const remove = decodeProposal(
      proposalView({ action: xdr.ScVal.scvVec([symbol('RemoveMember'), address(member)]) }),
    );
    expect(add).toMatchObject({ kind: 'add_member', member });
    expect(remove).toMatchObject({ kind: 'remove_member', member });
    expect(add.amount).toBeUndefined();
    expect(add.recipient).toBeUndefined();
  });

  it('reads a list', () => {
    const list = decodeProposals(
      xdr.ScVal.scvVec([proposalView({ number: u32(1) }), proposalView({ number: u32(2) })]),
    );
    expect(list.map((proposal) => proposal.number)).toEqual([1, 2]);
  });
});

describe('other return values', () => {
  it('a proposal id is hex', () => {
    expect(decodeProposalId(xdr.ScVal.scvBytes(Buffer.alloc(32, 1)))).toBe('01'.repeat(32));
  });

  it('assembly addresses', () => {
    const value = struct({
      governor: address(contract(1)),
      membership: address(contract(2)),
      treasury: address(contract(3)),
    });
    expect(decodeAssemblyAddresses(value)).toEqual({
      governor: contract(1),
      membership: contract(2),
      treasury: contract(3),
    });
  });

  it('assembly information', () => {
    const value = struct({
      name: nativeToScVal('Junta', { type: 'string' }),
      governor: address(contract(1)),
      membership: address(contract(2)),
      treasury: address(contract(3)),
      token: address(contract(4)),
      voting_period: u32(12),
      quorum_bps: u32(5000),
      execution_delay: u32(6),
      member_count: u32(5),
      treasury_balance: nativeToScVal(600_000_0000000n, { type: 'i128' }),
      proposal_count: u32(7),
    });
    expect(decodeAssembly(value)).toEqual({
      name: 'Junta',
      governor: contract(1),
      membership: contract(2),
      treasury: contract(3),
      token: contract(4),
      votingPeriodLedgers: 12,
      quorumBps: 5000,
      executionDelayLedgers: 6,
      memberCount: 5,
      treasuryBalance: 600_000_0000000n,
      proposalCount: 7,
    });
  });
});
