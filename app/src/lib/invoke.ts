import { Address, BASE_FEE, Operation, TransactionBuilder, rpc, xdr } from '@stellar/stellar-sdk';
import { config } from '../config';
import { type Sponsored, sponsorApi } from '../sponsor/api';
import type { Signer } from '../wallet/types';

/** A contract call described without saying who signs or who pays. */
export interface Invocation {
  contract: string;
  fn: string;
  args: xdr.ScVal[];
}

/** The network rejected the call before anything was sent. */
export class ContractRejection extends Error {
  constructor(
    message: string,
    readonly contractError?: number,
  ) {
    super(message);
    this.name = 'ContractRejection';
  }
}

/** How long a signature stays valid: about five minutes of ledgers. */
const SIGNATURE_LEDGERS = 60;

let server: rpc.Server | null = null;
export function rpcServer(): rpc.Server {
  server ??= new rpc.Server(config.rpcUrl, { allowHttp: config.rpcUrl.startsWith('http://') });
  return server;
}

const CONTRACT_ERROR = /Error\(Contract, #(\d+)\)/;

/**
 * Run a contract call with sponsored fees:
 *  1. simulate it to learn which authorisations it needs;
 *  2. the signer signs those (and nothing else);
 *  3. the sponsor service builds, pays and submits the transaction.
 * `signer` may be null for calls anyone can trigger (queue, execute).
 */
export async function invokeSponsored(invocation: Invocation, signer: Signer | null): Promise<Sponsored> {
  const rpcSrv = rpcServer();
  const info = await sponsorApi.info();
  const source = await rpcSrv.getAccount(info.sponsorAddress);
  const op = Operation.invokeContractFunction({
    contract: invocation.contract,
    function: invocation.fn,
    args: invocation.args,
  });
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
    .addOperation(op)
    .setTimeout(60)
    .build();

  const sim = await rpcSrv.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    const m = CONTRACT_ERROR.exec(sim.error);
    throw new ContractRejection(sim.error.split('\n')[0] ?? sim.error, m ? Number(m[1]) : undefined);
  }

  const func = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({
      contractAddress: new Address(invocation.contract).toScAddress(),
      functionName: invocation.fn,
      args: invocation.args,
    }),
  );

  const entries = sim.result?.auth ?? [];
  const validUntil = sim.latestLedger + SIGNATURE_LEDGERS;
  const signed: xdr.SorobanAuthorizationEntry[] = [];
  for (const entry of entries) {
    if (entry.credentials.type === 'sorobanCredentialsSourceAccount') {
      throw new Error('This call would need the sponsor itself to authorise something; it only pays fees.');
    }
    if (!signer) throw new Error('This call needs a signature. Sign in first.');
    signed.push(await signer.signAuth(entry, validUntil));
  }

  return sponsorApi.submit({ func: func.toXDR('base64'), auth: signed.map((e) => e.toXDR('base64')) });
}
