/**
 * From an {@link Invocation} to a transaction on chain.
 *
 * The steps are separate on purpose, because different callers stop at
 * different points:
 *
 * - a script with keypairs uses {@link send}, which does everything;
 * - an app whose members sign with a passkey and whose fees are paid by a
 *   sponsor service uses {@link toOperation} or {@link prepare} and hands the
 *   result over.
 */
import {
  Account,
  Address,
  authorizeEntry,
  BASE_FEE,
  type Keypair,
  Operation,
  rpc,
  StrKey,
  type Transaction,
  TransactionBuilder,
  type xdr,
} from '@stellar/stellar-sdk';

import {
  AuthorizationError,
  ChainError,
  ContractError,
  errorFromDiagnosticEvents,
  errorFromSimulation,
} from './errors';
import type { Invocation } from './types';

export interface Chain {
  server: rpc.Server;
  networkPassphrase: string;
}

/** Signs one authorisation entry for one address and returns the signed copy. */
export type AuthSigner = (
  entry: xdr.SorobanAuthorizationEntry,
  validUntilLedger: number,
) => Promise<xdr.SorobanAuthorizationEntry>;

export interface TxResult {
  hash: string;
  status: 'SUCCESS' | 'FAILED';
  ledger: number;
  /** Return value of the contract call, when it succeeded. */
  returnValue?: xdr.ScVal;
  /** Why it failed on chain, when it did and the node kept the diagnostics. */
  error?: ContractError | AuthorizationError;
}

/** The all-zero account: the source of read-only simulations, which need no real account. */
const READ_ONLY_SOURCE = StrKey.encodeEd25519PublicKey(new Uint8Array(32));
/** How many ledgers a signed authorisation stays valid (about five minutes). */
const AUTH_VALIDITY_LEDGERS = 60;
const TX_TIMEOUT_SECONDS = 120;
/**
 * The resource fee offered is this many times what the simulation asked for.
 *
 * The storage rent a call pays depends on what other transactions did just
 * before it. Measured on testnet: a vote that lands in the same ledger as
 * another vote on the same proposal pays about 1.6 times the rent its
 * simulation predicted, and fails if the fee does not cover it. The part of
 * the fee that is not used is refunded, so a generous offer costs nothing.
 */
export const RESOURCE_FEE_MARGIN = 3n;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null) return JSON.stringify(error);
  return String(error);
}

/**
 * Runs a request to the RPC node, trying again a few times when the node or
 * the connection fails. Public nodes drop a request now and then.
 */
export async function withRetry<T>(what: string, request: () => Promise<T>): Promise<T> {
  const attempts = 4;
  let last: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await request();
    } catch (error) {
      last = error;
      if (attempt < attempts) await sleep(400 * attempt);
    }
  }
  throw new ChainError(`${what} failed: ${describe(last)}`);
}

/** The `InvokeHostFunction` operation for an invocation, without authorisation entries. */
export function toOperation(invocation: Invocation): xdr.Operation {
  return Operation.invokeContractFunction({
    contract: invocation.contract,
    function: invocation.method,
    args: invocation.args,
  });
}

function draft(chain: Chain, source: Account, operation: xdr.Operation): Transaction {
  return new TransactionBuilder(source, {
    fee: BASE_FEE,
    networkPassphrase: chain.networkPassphrase,
  })
    .addOperation(operation)
    .setTimeout(TX_TIMEOUT_SECONDS)
    .build();
}

/** Applies the simulation's resources to a transaction, with the fee margin. */
function assemble(tx: Transaction, simulation: rpc.Api.SimulateTransactionSuccessResponse) {
  const resourceFee = BigInt(simulation.minResourceFee) * RESOURCE_FEE_MARGIN;
  const data = simulation.transactionData.setResourceFee(resourceFee.toString()).build();
  return rpc.assembleTransaction(tx, simulation).setSorobanData(data).build();
}

function failure(simulation: rpc.Api.SimulateTransactionErrorResponse) {
  return errorFromSimulation(simulation.error, simulation.events);
}

/**
 * Runs an invocation against the current ledger without sending anything.
 * Returns the value the contract would return, or throws the typed error it
 * would fail with. This is how every read works, and it is also the way to
 * ask "would this be rejected?" before requesting a signature.
 */
export async function simulate(
  chain: Chain,
  invocation: Invocation,
): Promise<{ returnValue: xdr.ScVal; auth: xdr.SorobanAuthorizationEntry[] }> {
  const tx = draft(chain, new Account(READ_ONLY_SOURCE, '0'), toOperation(invocation));
  const simulation = await withRetry('Simulation', () => chain.server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(simulation)) throw failure(simulation);
  if (!simulation.result) throw new ChainError('The simulation returned no result.');
  return { returnValue: simulation.result.retval, auth: simulation.result.auth };
}

/**
 * Builds the transaction for an invocation: simulates it, has every required
 * authorisation entry signed, simulates again with the signatures in place to
 * size the resources, and returns the transaction ready for the payer's
 * envelope signature.
 *
 * `payer` is the account that pays the fee. It does not have to be one of the
 * signers; with a sponsor it never is.
 *
 * @throws ContractError | AuthorizationError | ChainError when the simulation fails.
 */
export async function prepare(
  chain: Chain,
  invocation: Invocation,
  options: {
    payer: string;
    /** One signer per address in `invocation.signers` that is not the payer. */
    signers?: Record<string, AuthSigner>;
  },
): Promise<Transaction> {
  const operation = toOperation(invocation);
  const account = await withRetry('Reading the payer account', () =>
    chain.server.getAccount(options.payer),
  );
  const sequence = account.sequenceNumber();
  const first = draft(chain, account, operation);
  const recorded = await withRetry('Simulation', () => chain.server.simulateTransaction(first));
  if (rpc.Api.isSimulationError(recorded)) throw failure(recorded);

  const entries = recorded.result?.auth ?? [];
  const needsSignature = entries.some((entry) => addressOf(entry) !== undefined);
  if (!needsSignature) {
    return assemble(first, recorded);
  }

  const validUntil = recorded.latestLedger + AUTH_VALIDITY_LEDGERS;
  const signed: xdr.SorobanAuthorizationEntry[] = [];
  for (const entry of entries) {
    const address = addressOf(entry);
    if (!address) {
      signed.push(entry);
      continue;
    }
    const signer = options.signers?.[address];
    // An entry nobody here can sign is sent as it is. The network rejects it,
    // which is the point when demonstrating a call that is not allowed.
    signed.push(signer ? await signer(entry, validUntil) : entry);
  }

  const hostFunction = first.operations[0];
  if (hostFunction?.type !== 'invokeHostFunction') {
    throw new ChainError('Expected a contract invocation.');
  }
  const withAuth = Operation.invokeHostFunction({ func: hostFunction.func, auth: signed });
  const second = draft(chain, new Account(options.payer, sequence), withAuth);
  const enforced = await withRetry('Simulation', () => chain.server.simulateTransaction(second));
  if (rpc.Api.isSimulationError(enforced)) {
    // The network would refuse the authorisations. When the caller gave
    // signers, that is an error. When it gave none, the refusal is what it is
    // after: keep the first simulation's resources so the transaction can be
    // sent and fail on chain.
    const unsigned = Object.keys(options.signers ?? {}).length === 0;
    if (!unsigned) throw failure(enforced);
    return assemble(second, recorded);
  }
  return assemble(second, enforced);
}

/** The address an authorisation entry is for, or `undefined` for the transaction source. */
export function addressOf(entry: xdr.SorobanAuthorizationEntry): string | undefined {
  const credentials = entry.credentials;
  switch (credentials.type) {
    case 'sorobanCredentialsAddress':
      return Address.fromScAddress(credentials.address.address).toString();
    case 'sorobanCredentialsAddressV2':
      return Address.fromScAddress(credentials.addressV2.address).toString();
    case 'sorobanCredentialsAddressWithDelegates':
      return Address.fromScAddress(
        credentials.addressWithDelegates.addressCredentials.address,
      ).toString();
    default:
      return undefined;
  }
}

/** An {@link AuthSigner} backed by a keypair. */
export function keypairSigner(keypair: Keypair, networkPassphrase: string): AuthSigner {
  return (entry, validUntilLedger) =>
    authorizeEntry(entry, keypair, validUntilLedger, networkPassphrase);
}

/**
 * Sends a signed transaction and waits until it is in a ledger.
 *
 * A transaction that fails on chain is returned with `status: 'FAILED'` and,
 * when the node provides diagnostics, the typed `error`. It still has a hash
 * and can be looked up in an explorer.
 *
 * @throws ChainError when the network does not accept the transaction at all.
 */
export async function submit(chain: Chain, tx: Transaction): Promise<TxResult> {
  // Sending the same transaction again is safe: the network takes it once.
  const sendOnce = () =>
    withRetry('Sending the transaction', () => chain.server.sendTransaction(tx));
  let sent = await sendOnce();
  for (let attempt = 0; sent.status === 'TRY_AGAIN_LATER' && attempt < 10; attempt += 1) {
    await sleep(1500);
    sent = await sendOnce();
  }
  if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
    const detail = sent.errorResult ? JSON.stringify(sent.errorResult.toJson()) : undefined;
    throw new ChainError(`The network did not accept the transaction (${sent.status}).`, detail);
  }

  const deadline = Date.now() + TX_TIMEOUT_SECONDS * 1000;
  while (Date.now() < deadline) {
    const found = await withRetry('Reading the transaction', () =>
      chain.server.getTransaction(sent.hash),
    );
    if (found.status === 'SUCCESS') {
      return {
        hash: sent.hash,
        status: 'SUCCESS',
        ledger: found.ledger,
        returnValue: found.returnValue,
      };
    }
    if (found.status === 'FAILED') {
      return {
        hash: sent.hash,
        status: 'FAILED',
        ledger: found.ledger,
        error: errorFromDiagnosticEvents(found.diagnosticEventsXdr),
      };
    }
    await sleep(1000);
  }
  throw new ChainError(`Transaction ${sent.hash} was not included in time.`);
}

/**
 * Everything in one call, for callers that hold keypairs: prepare, sign,
 * submit, and throw the typed error if the transaction failed.
 *
 * A transaction is prepared against the ledger as it is at that moment. If
 * another transaction changes what it reads before it is included (a second
 * proposal in the same ledger, a membership change), it fails without a
 * contract error and nothing happens. That case is prepared and sent again,
 * up to `attempts` times. A rejection by a contract rule is never retried.
 */
export async function send(
  chain: Chain,
  invocation: Invocation,
  options: { payer: Keypair; signers?: Keypair[]; attempts?: number },
): Promise<TxResult & { status: 'SUCCESS'; returnValue: xdr.ScVal }> {
  const signers: Record<string, AuthSigner> = {};
  for (const keypair of options.signers ?? []) {
    signers[keypair.publicKey()] = keypairSigner(keypair, chain.networkPassphrase);
  }
  const attempts = options.attempts ?? 3;
  let result: TxResult | undefined;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const tx = await prepare(chain, invocation, { payer: options.payer.publicKey(), signers });
    tx.sign(options.payer);
    result = await submit(chain, tx);
    if (result.status === 'SUCCESS') {
      if (!result.returnValue) {
        throw new ChainError(`Transaction ${result.hash} returned no value.`);
      }
      return { ...result, status: 'SUCCESS', returnValue: result.returnValue };
    }
    if (result.error) throw result.error;
  }
  throw new ChainError(`Transaction ${result?.hash} failed on chain.`);
}
