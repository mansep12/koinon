import { xdr } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';

import {
  AuthorizationError,
  ChainError,
  CONTRACT_ERRORS,
  ContractError,
  errorFromDiagnosticEvents,
  errorFromSimulation,
  errorFromText,
  errorInfo,
} from '../src';

/** A diagnostic event carrying an error value, as an RPC node returns it. */
function errorEvent(error: Record<string, string | number>): xdr.DiagnosticEvent {
  return xdr.DiagnosticEvent.fromJson({
    in_successful_contract_call: false,
    event: {
      ext: 'v0',
      contract_id: null,
      type: 'diagnostic',
      body: { v0: { topics: [{ symbol: 'error' }, { error }], data: 'void' } },
    },
  });
}

describe('error codes', () => {
  it('are unique across contracts, library modules and the token', () => {
    const codes = CONTRACT_ERRORS.map((info) => info.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('keep the numbers the contracts use', () => {
    const name = (code: number) => errorInfo(code).name;
    expect(name(110)).toBe('InvalidAmount');
    expect(name(112)).toBe('NotMemberAtSnapshot');
    expect(name(202)).toBe('DelegationDisabled');
    expect(name(300)).toBe('InsufficientBalance');
    expect(name(4002)).toBe('DelayNotElapsed');
    expect(name(4200)).toBe('ProposalNotFound');
    expect(name(4207)).toBe('ProposalNotQueued');
    expect(name(4208)).toBe('ProposalAlreadyExecuted');
    expect(name(4216)).toBe('AlreadyVoted');
  });

  it('describe an unknown code without failing', () => {
    expect(errorInfo(99999)).toMatchObject({ code: 99999, name: 'UnknownContractError' });
  });
});

describe('errorFromText', () => {
  it('reads a contract error', () => {
    const error = errorFromText('HostError: Error(Contract, #4216)\n\nEvent log (newest first):');
    expect(error).toBeInstanceOf(ContractError);
    expect(error).toMatchObject({ code: 4216, errorName: 'AlreadyVoted', source: 'oz-governor' });
    expect(error.message).toContain('already voted');
  });

  it('reads a missing authorisation', () => {
    expect(errorFromText('HostError: Error(Auth, InvalidAction)')).toBeInstanceOf(
      AuthorizationError,
    );
  });

  it('keeps anything else as a chain error with its first line', () => {
    const error = errorFromText('\nHostError: Error(Budget, ExceededLimit)\nmore');
    expect(error).toBeInstanceOf(ChainError);
    expect(error.message).toBe('HostError: Error(Budget, ExceededLimit)');
  });
});

describe('errorFromDiagnosticEvents', () => {
  it('finds the contract error of a failed transaction', () => {
    const error = errorFromDiagnosticEvents([errorEvent({ contract: 300 })]);
    expect(error).toBeInstanceOf(ContractError);
    expect(error).toMatchObject({ code: 300, errorName: 'InsufficientBalance' });
  });

  it('reports a refused authorisation', () => {
    const events = [errorEvent({ auth: 'invalid_action' })];
    expect(errorFromDiagnosticEvents(events)).toBeInstanceOf(AuthorizationError);
  });

  it('returns nothing when the failure is not a rule: fees, resources', () => {
    expect(errorFromDiagnosticEvents([errorEvent({ budget: 'exceeded_limit' })])).toBeUndefined();
    expect(errorFromDiagnosticEvents(undefined)).toBeUndefined();
  });
});

describe('errorFromSimulation', () => {
  it('finds the contract error behind a failed constructor', () => {
    // What `create_assembly` returns when the governor constructor refuses the rules.
    const error = errorFromSimulation('HostError: Error(Context, InvalidAction)', [
      errorEvent({ contract: 100 }),
      errorEvent({ context: 'invalid_action' }),
    ]);
    expect(error).toMatchObject({ code: 100, errorName: 'InvalidQuorum' });
  });

  it('prefers the contract error in the text', () => {
    const error = errorFromSimulation('HostError: Error(Contract, #112)', [
      errorEvent({ contract: 4205 }),
    ]);
    expect(error).toMatchObject({ code: 112 });
  });
});
