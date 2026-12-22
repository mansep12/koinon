import { Keypair, scValToNative, StrKey } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';

import { bytesToHex, calls, hexToBytes, toOperation } from '../src';

const member = Keypair.random().publicKey();
const other = Keypair.random().publicKey();
const contract = StrKey.encodeContract(Buffer.alloc(32, 7));
const proposalId = 'ab'.repeat(32);

describe('hex helpers', () => {
  it('round-trip', () => {
    expect(bytesToHex(hexToBytes(proposalId))).toBe(proposalId);
    expect(bytesToHex(hexToBytes('0x00ff'))).toBe('00ff');
  });

  it('refuse what is not hex', () => {
    expect(() => hexToBytes('xyz')).toThrow(TypeError);
    expect(() => hexToBytes('abc')).toThrow(TypeError);
  });
});

describe('write operations', () => {
  it('a vote is signed by the voter and carries the contract numbers', () => {
    const numbers = (['against', 'for', 'abstain'] as const).map((support) => {
      const call = calls.castVote(contract, { voter: member, proposalId, support });
      expect(call).toMatchObject({ contract, method: 'cast_vote', signers: [member] });
      expect(scValToNative(call.args[0]!)).toBe(member);
      expect(bytesToHex(scValToNative(call.args[1]!))).toBe(proposalId);
      return scValToNative(call.args[2]!);
    });
    expect(numbers).toEqual([0, 1, 2]);
  });

  it('a proposal id must be 32 bytes', () => {
    expect(() => calls.queue(contract, 'abcd')).toThrow(/32 bytes/);
  });

  it('a payment proposal is signed by the proposer', () => {
    const call = calls.proposePayment(contract, {
      proposer: member,
      recipient: other,
      amount: 1_500_0000000n,
      reason: 'Techo de la sede',
    });
    expect(call).toMatchObject({ method: 'propose_payment', signers: [member] });
    expect(call.args.map((arg) => scValToNative(arg))).toEqual([
      member,
      other,
      1_500_0000000n,
      'Techo de la sede',
    ]);
    expect(call.args[2]!.type).toBe('scvI128');
  });

  it('membership proposals name the member and carry a reason', () => {
    const add = calls.proposeAddMember(contract, { proposer: member, member: other, reason: 'a' });
    const remove = calls.proposeRemoveMember(contract, {
      proposer: member,
      member: other,
      reason: 'b',
    });
    expect([add.method, remove.method]).toEqual(['propose_add_member', 'propose_remove_member']);
    expect(add.args.map((arg) => scValToNative(arg))).toEqual([member, other, 'a']);
    expect(remove.signers).toEqual([member]);
  });

  it('queue, execute and creation need no signature', () => {
    expect(calls.queue(contract, proposalId).signers).toEqual([]);
    expect(calls.execute(contract, proposalId).signers).toEqual([]);
    const create = calls.createAssembly(contract, {
      name: 'Junta',
      founders: [member, other],
      token: contract,
      votingPeriodLedgers: 12,
      quorumBps: 5000,
      executionDelayLedgers: 6,
    });
    expect(create.signers).toEqual([]);
    expect(scValToNative(create.args[0]!)).toEqual([member, other]);
    expect(scValToNative(create.args[3]!)).toEqual({
      voting_period: 12,
      quorum_bps: 5000,
      execution_delay: 6,
    });
    expect(create.args[3]!.type).toBe('scvMap');
  });

  it('a deposit is a token transfer signed by the sender', () => {
    const call = calls.deposit(contract, { from: member, treasury: contract, amount: 5n });
    expect(call).toMatchObject({ method: 'transfer', signers: [member] });
  });

  it('becomes one contract invocation operation', () => {
    const operation = toOperation(calls.execute(contract, proposalId));
    expect(operation.body.type).toBe('invokeHostFunction');
  });
});
