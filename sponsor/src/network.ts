import { BASE_FEE, Keypair, Operation, TransactionBuilder, rpc, type xdr } from '@stellar/stellar-sdk';
import type { Network, SendOutcome, Simulation } from './sponsor.ts';

const CONTRACT_ERROR = /Error\(Contract, #(\d+)\)/;

export function contractErrorIn(text: string | undefined): number | undefined {
  const m = text ? CONTRACT_ERROR.exec(text) : null;
  return m ? Number(m[1]) : undefined;
}

/** First useful line of a simulation error: the host error, without the event dump. */
function shortError(text: string): string {
  const line = text.split('\n').find((l) => l.trim().length > 0) ?? text;
  return line.length > 300 ? `${line.slice(0, 300)}…` : line;
}

/**
 * Talks to Stellar RPC with the sponsor's own account as transaction source.
 * The sponsor signs the transaction envelope only: it pays the fee and provides the
 * sequence number. Every authorisation inside comes from the member.
 */
export class RpcNetwork implements Network {
  readonly server: rpc.Server;

  constructor(
    rpcUrl: string,
    private readonly networkPassphrase: string,
    private readonly keypair: Keypair,
  ) {
    this.server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith('http://') });
  }

  get publicKey(): string {
    return this.keypair.publicKey();
  }

  async simulate(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]): Promise<Simulation> {
    const source = await this.server.getAccount(this.publicKey);
    const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: this.networkPassphrase })
      .addOperation(Operation.invokeHostFunction({ func, auth }))
      .setTimeout(60)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      return { ok: false, message: shortError(sim.error), contractError: contractErrorIn(sim.error) };
    }
    if (rpc.Api.isSimulationRestore(sim)) {
      return { ok: false, message: 'Some contract data is archived and must be restored first.' };
    }

    const prepared = rpc.assembleTransaction(tx, sim).build();
    prepared.sign(this.keypair);
    const feeStroops = BigInt(prepared.fee);

    return { ok: true, feeStroops, send: () => this.send(prepared) };
  }

  private async send(tx: ReturnType<TransactionBuilder['build']>): Promise<SendOutcome> {
    const sent = await this.server.sendTransaction(tx);
    if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
      const detail = sent.errorResult ? ` (${sent.errorResult.result.type})` : '';
      return { status: 'not_sent', message: `The network did not accept the transaction: ${sent.status}${detail}` };
    }

    const hash = sent.hash;
    const result = await this.server.pollTransaction(hash, { attempts: 40, sleepStrategy: () => 1000 });

    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return {
        status: 'success',
        hash,
        ledger: result.ledger,
        feeCharged: BigInt(result.resultXdr.feeCharged),
        returnValue: result.returnValue?.toXDR('base64'),
      };
    }
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
      const events = (result.diagnosticEventsXdr ?? []).map((e) => JSON.stringify(e.toXdrObject?.() ?? '')).join(' ');
      return {
        status: 'failed',
        hash,
        feeCharged: BigInt(result.resultXdr.feeCharged),
        message: 'The transaction was included in a ledger and failed.',
        contractError: contractErrorIn(events),
      };
    }
    // Still unknown after the polling window: report it with the hash so it can be checked later.
    return { status: 'failed', hash, feeCharged: 0n, message: 'The transaction was sent but not confirmed in time.' };
  }
}
