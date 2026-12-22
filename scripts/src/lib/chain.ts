/** Network plumbing the scripts need on top of the SDK: accounts, the test token, deployment. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  Address,
  Asset,
  BASE_FEE,
  Contract,
  type Keypair,
  Operation,
  scValToNative,
  type Transaction,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import { bytesToHex, ChainError, submit, type TxResult, withRetry } from 'assembly-sdk';

import { type Network, ROOT, sleep } from './env';

export const WASM_NAMES = ['membership', 'governor', 'treasury', 'factory'] as const;
export type WasmName = (typeof WASM_NAMES)[number];

export interface WasmFile {
  name: WasmName;
  /** Path relative to the repository root. */
  file: string;
  bytes: Buffer;
  /** SHA-256 of the file, which is also its identifier on chain. */
  hash: string;
}

/** The committed WebAssembly files. `scripts/build-contracts.sh` rebuilds them. */
export function wasmFiles(): Record<WasmName, WasmFile> {
  const entries = WASM_NAMES.map((name) => {
    const file = `deployments/wasm/assembly_${name}.wasm`;
    const bytes = readFileSync(resolve(ROOT, file));
    const hash = createHash('sha256').update(bytes).digest('hex');
    return [name, { name, file, bytes, hash }] as const;
  });
  return Object.fromEntries(entries) as Record<WasmName, WasmFile>;
}

/** Asks friendbot to create and fund a testnet account. */
export async function friendbot(net: Network, publicKey: string): Promise<void> {
  let lastError = '';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const response = await fetch(`${net.friendbotUrl}/?addr=${publicKey}`);
      if (response.ok) return;
      lastError = `${response.status} ${(await response.text()).slice(0, 200)}`;
    } catch (error) {
      lastError = String(error);
    }
    await sleep(2000 * (attempt + 1));
  }
  throw new ChainError(`Friendbot could not fund the account: ${lastError}`);
}

async function mustSucceed(net: Network, tx: Transaction, what: string): Promise<TxResult> {
  const result = await submit(net, tx);
  if (result.status !== 'SUCCESS') {
    throw result.error ?? new ChainError(`${what} failed on chain (${result.hash}).`);
  }
  return result;
}

/**
 * Sends classic operations (create account, trustline, payment) in one
 * transaction. Stellar RPC accepts them; Horizon is not involved.
 */
export async function sendClassic(
  net: Network,
  payer: Keypair,
  operations: xdr.Operation[],
  extraSigners: Keypair[] = [],
): Promise<TxResult> {
  const account = await withRetry('Reading the account', () =>
    net.server.getAccount(payer.publicKey()),
  );
  const builder = new TransactionBuilder(account, {
    fee: String(Number(BASE_FEE) * 10),
    networkPassphrase: net.networkPassphrase,
  });
  for (const operation of operations) builder.addOperation(operation);
  const tx = builder.setTimeout(120).build();
  tx.sign(payer, ...extraSigners);
  return mustSucceed(net, tx, 'Classic transaction');
}

/** Sends one contract-related operation that only the payer has to authorise. */
export async function sendOperation(
  net: Network,
  payer: Keypair,
  operation: xdr.Operation,
  what: string,
): Promise<TxResult> {
  const account = await withRetry('Reading the account', () =>
    net.server.getAccount(payer.publicKey()),
  );
  const draft = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: net.networkPassphrase,
  })
    .addOperation(operation)
    .setTimeout(120)
    .build();
  const prepared = await withRetry('Simulation', () => net.server.prepareTransaction(draft));
  prepared.sign(payer);
  return mustSucceed(net, prepared, what);
}

/** Whether a contract exists on the network right now. */
export async function contractExists(net: Network, contractId: string): Promise<boolean> {
  const found = await net.server.getLedgerEntries(new Contract(contractId).getFootprint());
  return found.entries.length > 0;
}

export interface FactoryDeployment {
  contractId: string;
  deployTx: string;
  wasm: Record<WasmName, { hash: string; uploadTx: string; file: string; bytes: number }>;
}

/** Uploads the four WebAssembly files and creates the factory. */
export async function deployFactory(
  net: Network,
  deployer: Keypair,
  onStep: (message: string) => void,
): Promise<FactoryDeployment> {
  const files = wasmFiles();
  const wasm = {} as FactoryDeployment['wasm'];
  for (const name of WASM_NAMES) {
    const file = files[name];
    const uploaded = await sendOperation(
      net,
      deployer,
      Operation.uploadContractWasm({ wasm: file.bytes }),
      `Upload of ${file.file}`,
    );
    const onChain = uploaded.returnValue
      ? bytesToHex(scValToNative(uploaded.returnValue) as Uint8Array)
      : '';
    if (onChain !== file.hash) {
      throw new ChainError(
        `Hash mismatch for ${file.file}: ${onChain} on chain, ${file.hash} here.`,
      );
    }
    wasm[name] = {
      hash: file.hash,
      uploadTx: uploaded.hash,
      file: file.file,
      bytes: file.bytes.length,
    };
    onStep(`uploaded ${name} (${file.bytes.length} bytes) ${file.hash}`);
  }

  const hashArg = (name: WasmName) => bytes32(files[name].hash);
  const created = await sendOperation(
    net,
    deployer,
    Operation.createCustomContract({
      address: new Address(deployer.publicKey()),
      wasmHash: Buffer.from(files.factory.hash, 'hex'),
      constructorArgs: [hashArg('membership'), hashArg('governor'), hashArg('treasury')],
    }),
    'Factory creation',
  );
  if (!created.returnValue) throw new ChainError('Factory creation returned no address.');
  const contractId = String(scValToNative(created.returnValue));
  onStep(`created factory ${contractId}`);
  return { contractId, deployTx: created.hash, wasm };
}

function bytes32(hex: string): xdr.ScVal {
  return xdr.ScVal.scvBytes(Buffer.from(hex, 'hex'));
}

export interface TestToken {
  asset: Asset;
  contractId: string;
  deployTx: string;
  ledger: number;
}

/** Creates the Stellar Asset Contract of a classic asset. */
export async function deployAssetContract(
  net: Network,
  payer: Keypair,
  asset: Asset,
): Promise<TestToken> {
  const deployed = await sendOperation(
    net,
    payer,
    Operation.createStellarAssetContract({ asset }),
    'Token contract creation',
  );
  return {
    asset,
    contractId: asset.contractId(net.networkPassphrase),
    deployTx: deployed.hash,
    ledger: deployed.ledger,
  };
}
