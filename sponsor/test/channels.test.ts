import { Account, Address, BASE_FEE, Keypair, Operation, SorobanDataBuilder, TransactionBuilder, rpc, xdr } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { Pool, PoolBusyError, channelKeypair } from '../src/channels.ts';
import { contractErrorInEvents, maxFeeFor } from '../src/network.ts';
import { PASSPHRASE, randomContract } from './helpers.ts';

describe('channel accounts', () => {
  it('are always the same for one sponsor key, and different from each other and from the sponsor', () => {
    const sponsor = Keypair.random();
    const keys = [0, 1, 2].map((i) => channelKeypair(sponsor, i).publicKey());
    expect(new Set([...keys, sponsor.publicKey()]).size).toBe(4);
    expect([0, 1, 2].map((i) => channelKeypair(Keypair.fromSecret(sponsor.secret()), i).publicKey())).toEqual(keys);
    expect(channelKeypair(Keypair.random(), 0).publicKey()).not.toBe(keys[0]);
  });

  it('the fee announced before sending is the most the sponsor account can be charged', () => {
    const sponsor = Keypair.random();
    const channel = channelKeypair(sponsor, 0);
    const func = xdr.HostFunction.hostFunctionTypeInvokeContract(
      new xdr.InvokeContractArgs({ contractAddress: new Address(randomContract()).toScAddress(), functionName: 'cast_vote', args: [] }),
    );
    const sim = {
      _parsed: true,
      latestLedger: 1,
      events: [],
      minResourceFee: '123456',
      transactionData: new SorobanDataBuilder().setResourceFee('123456'),
      result: { auth: [], retval: xdr.ScVal.scvVoid() },
    } as unknown as rpc.Api.SimulateTransactionSuccessResponse;

    // Built the way the service builds it: a channel as source, the sponsor paying around it.
    const raw = new TransactionBuilder(new Account(channel.publicKey(), '7'), { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
      .addOperation(Operation.invokeHostFunction({ func, auth: [] }))
      .setTimeout(60)
      .build();
    const inner = rpc.assembleTransaction(raw, sim).build();
    inner.sign(channel);
    const bump = TransactionBuilder.buildFeeBumpTransaction(sponsor, BASE_FEE, inner, PASSPHRASE);

    expect(maxFeeFor(sim)).toBe(123_656n);
    expect(BigInt(bump.fee)).toBe(maxFeeFor(sim));
    expect(bump.feeSource).toBe(sponsor.publicKey());
    expect(bump.innerTransaction.source).toBe(channel.publicKey());
  });
});

describe('a transaction that failed on chain', () => {
  /** A diagnostic event carrying an error value, as an RPC node returns it. */
  const errorEvent = (error: Record<string, string | number>) =>
    xdr.DiagnosticEvent.fromJson({
      in_successful_contract_call: false,
      event: {
        ext: 'v0',
        contract_id: null,
        type: 'diagnostic',
        body: { v0: { topics: [{ symbol: 'error' }, { error }], data: { u64: '18446744073709551615' } } },
      },
    });

  it('names the contract error when there is one', () => {
    expect(contractErrorInEvents([errorEvent({ budget: 'exceeded_limit' }), errorEvent({ contract: 4216 })])).toBe(4216);
    expect(contractErrorInEvents([errorEvent({ budget: 'exceeded_limit' })])).toBeUndefined();
    expect(contractErrorInEvents(undefined)).toBeUndefined();
  });

  it('is still reported when an event cannot be read', () => {
    const unreadable = { toJson: () => { throw new Error('unknown XDR'); } } as unknown as xdr.DiagnosticEvent;
    expect(contractErrorInEvents([unreadable, errorEvent({ contract: 7 })])).toBe(7);
  });
});

describe('the pool', () => {
  it('lends each item to one holder at a time and serves those waiting in order', async () => {
    const pool = new Pool(['a', 'b']);
    const first = await pool.acquire();
    const second = await pool.acquire();
    expect([first, second].sort()).toEqual(['a', 'b']);

    const order: string[] = [];
    const third = pool.acquire().then((item) => order.push(`third:${item}`));
    const fourth = pool.acquire().then((item) => order.push(`fourth:${item}`));
    expect(pool.size).toEqual({ free: 0, waiting: 2 });
    pool.release('b');
    pool.release('a');
    await Promise.all([third, fourth]);
    expect(order).toEqual(['third:b', 'fourth:a']);
  });

  it('tells a caller to try again instead of making it wait without end', async () => {
    const pool = new Pool(['a'], 20);
    await pool.acquire();
    await expect(pool.acquire()).rejects.toBeInstanceOf(PoolBusyError);
    expect(pool.size.waiting).toBe(0);
  });

  it('keeps an item out of use while it rests', async () => {
    const pool = new Pool(['a']);
    pool.release(await pool.acquire(), 40);
    const started = Date.now();
    expect(pool.size.free).toBe(0);
    await pool.acquire();
    expect(Date.now() - started).toBeGreaterThanOrEqual(35);
  });
});

