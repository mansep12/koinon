import { Account, BASE_FEE, type FeeBumpTransaction, type Keypair, Operation, TransactionBuilder, rpc, xdr } from '@stellar/stellar-sdk';
import { Pool, PoolBusyError, channelKeypair } from './channels.ts';
import type { Network, SendOutcome, Simulation } from './sponsor.ts';

const CONTRACT_ERROR = /Error\(Contract, #(\d+)\)/;
/** Seconds a transaction stays valid after it is built. */
const TX_TIMEOUT_SECONDS = 60;
/** What a channel account is created with: the minimum balance of an account with nothing in it. */
const CHANNEL_STARTING_BALANCE = '1';

export function contractErrorIn(text: string | undefined): number | undefined {
  const m = text ? CONTRACT_ERROR.exec(text) : null;
  return m ? Number(m[1]) : undefined;
}

/** Contract error number in the diagnostic events of a transaction that failed on chain. */
export function contractErrorInEvents(events: readonly xdr.DiagnosticEvent[] | undefined): number | undefined {
  for (const event of events ?? []) {
    try {
      const m = /"error":\{"contract":(\d+)\}/.exec(JSON.stringify(event.toJson()));
      if (m) return Number(m[1]);
    } catch {
      // An event that cannot be read is no reason to lose the result of a transaction.
    }
  }
  return undefined;
}

/** First useful line of a simulation error: the host error, without the event dump. */
function shortError(text: string): string {
  const line = text.split('\n').find((l) => l.trim().length > 0) ?? text;
  return line.length > 300 ? `${line.slice(0, 300)}…` : line;
}

/**
 * The most the sponsor account can be charged for a call: the resource fee the simulation
 * asked for, plus the base fee once for the call and once for the fee bump around it.
 */
export function maxFeeFor(sim: rpc.Api.SimulateTransactionSuccessResponse): bigint {
  return BigInt(sim.transactionData.build().resourceFee.toString()) + 2n * BigInt(BASE_FEE);
}

/**
 * Talks to Stellar RPC. Each transaction has a channel account as its source, which gives
 * the sequence number, wrapped in a fee bump signed by the sponsor account, which pays.
 * Neither signs for anyone: every authorisation inside comes from the member.
 */
export class RpcNetwork implements Network {
  readonly server: rpc.Server;
  private readonly channels: Keypair[];
  private readonly pool: Pool<Keypair>;
  private ready: Promise<void> | null = null;

  constructor(
    rpcUrl: string,
    private readonly networkPassphrase: string,
    private readonly keypair: Keypair,
    channelCount: number,
  ) {
    this.server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith('http://') });
    this.channels = Array.from({ length: channelCount }, (_, i) => channelKeypair(keypair, i));
    this.pool = new Pool(this.channels);
  }

  get publicKey(): string {
    return this.keypair.publicKey();
  }

  get channelAddresses(): string[] {
    return this.channels.map((c) => c.publicKey());
  }

  /**
   * Create the channel accounts that do not exist yet, in one transaction paid by the
   * sponsor account. Runs once; a failure is forgotten so the next request tries again.
   */
  ensureChannels(): Promise<void> {
    this.ready ??= this.createMissingChannels().catch((err) => {
      this.ready = null;
      throw err;
    });
    return this.ready;
  }

  private async createMissingChannels() {
    // One read for all of them. A network error throws here instead of looking like "missing".
    const keys = this.channels.map((c) => xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: c.xdrPublicKey() })));
    const found = await this.server.getLedgerEntries(...keys);
    const existing = new Set(found.entries.map((entry) => entry.key.toXDR('base64')));
    const missing = this.channels.filter((_, i) => !existing.has(keys[i]!.toXDR('base64')));
    if (missing.length === 0) return;

    const source = await this.server.getAccount(this.publicKey);
    const builder = new TransactionBuilder(source, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    });
    for (const channel of missing) {
      builder.addOperation(Operation.createAccount({ destination: channel.publicKey(), startingBalance: CHANNEL_STARTING_BALANCE }));
    }
    const tx = builder.setTimeout(TX_TIMEOUT_SECONDS).build();
    tx.sign(this.keypair);
    const sent = await this.server.sendTransaction(tx);
    if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
      throw new Error(`Could not create the channel accounts: ${sent.status}`);
    }
    const result = await this.server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1000 });
    if (result.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      throw new Error(`Could not create the channel accounts: transaction ${sent.hash} ${result.status}`);
    }
  }

  /**
   * Ask the network what the call needs. A simulation does not use a sequence number, so no
   * channel is held while the policy decides; a refused request never takes one.
   */
  async simulate(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], resourceFeeMargin = 1n): Promise<Simulation> {
    const probe = this.build(new Account(this.publicKey, '0'), func, auth);
    const sim = await this.server.simulateTransaction(probe);
    if (rpc.Api.isSimulationError(sim)) {
      return { ok: false, message: shortError(sim.error), contractError: contractErrorIn(sim.error) };
    }
    if (rpc.Api.isSimulationRestore(sim)) {
      return { ok: false, message: 'Some contract data is archived and must be restored first.' };
    }
    // What is offered above the simulated resource fee and not used is refunded by the network.
    sim.transactionData.setResourceFee((BigInt(sim.minResourceFee) * resourceFeeMargin).toString());
    const feeStroops = maxFeeFor(sim);
    return { ok: true, feeStroops, send: () => this.send(func, auth, sim, feeStroops) };
  }

  private build(source: Account, func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]) {
    return new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: this.networkPassphrase })
      .addOperation(Operation.invokeHostFunction({ func, auth }))
      .setTimeout(TX_TIMEOUT_SECONDS)
      .build();
  }

  private async send(
    func: xdr.HostFunction,
    auth: xdr.SorobanAuthorizationEntry[],
    sim: rpc.Api.SimulateTransactionSuccessResponse,
    announcedFee: bigint,
  ): Promise<SendOutcome> {
    await this.ensureChannels();
    let channel: Keypair;
    try {
      channel = await this.pool.acquire();
    } catch (err) {
      if (err instanceof PoolBusyError) return { status: 'not_sent', message: err.message };
      throw err;
    }

    // A channel that may still have a transaction pending rests until that one has expired.
    let restMs = 0;
    try {
      const source = await this.server.getAccount(channel.publicKey());
      const inner = rpc.assembleTransaction(this.build(source, func, auth), sim).build();
      inner.sign(channel);
      const tx = TransactionBuilder.buildFeeBumpTransaction(this.keypair, BASE_FEE, inner, this.networkPassphrase);
      tx.sign(this.keypair);
      // The caps were checked against the announced fee. Never sign for more than that.
      if (BigInt(tx.fee) > announcedFee) {
        throw new Error(`The transaction would cost ${tx.fee} stroops, more than the ${announcedFee} announced.`);
      }

      const { outcome, pending } = await this.submit(tx);
      if (pending) restMs = TX_TIMEOUT_SECONDS * 1000;
      return outcome;
    } finally {
      this.pool.release(channel, restMs);
    }
  }

  /** `pending` is true when the network took the transaction and its result is still unknown. */
  private async submit(tx: FeeBumpTransaction): Promise<{ outcome: SendOutcome; pending: boolean }> {
    const sent = await this.server.sendTransaction(tx);
    if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
      const detail = sent.errorResult ? ` (${sent.errorResult.result.type})` : '';
      return {
        outcome: { status: 'not_sent', message: `The network did not accept the transaction: ${sent.status}${detail}` },
        pending: false,
      };
    }

    const hash = sent.hash;
    // From here on the network has the transaction. Whatever goes wrong while asking about
    // it, the answer is "sent, result unknown", never "not sent".
    const unknown = {
      outcome: { status: 'failed', hash, feeCharged: 0n, message: 'The transaction was sent but not confirmed in time.' },
      pending: true,
    } satisfies { outcome: SendOutcome; pending: boolean };
    let result: rpc.Api.GetTransactionResponse;
    try {
      result = await this.server.pollTransaction(hash, { attempts: 40, sleepStrategy: () => 1000 });
    } catch {
      return unknown;
    }

    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return {
        outcome: {
          status: 'success',
          hash,
          ledger: result.ledger,
          feeCharged: BigInt(result.resultXdr.feeCharged),
          returnValue: result.returnValue?.toXDR('base64'),
        },
        pending: false,
      };
    }
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
      return {
        outcome: {
          status: 'failed',
          hash,
          feeCharged: BigInt(result.resultXdr.feeCharged),
          message: 'The transaction was included in a ledger and failed.',
          contractError: contractErrorInEvents(result.diagnosticEventsXdr),
        },
        pending: false,
      };
    }
    // Still unknown after the polling window: report it with the hash so it can be checked later.
    return unknown;
  }
}
