import { randomBytes } from 'node:crypto';
import { Address, Keypair, StrKey, xdr } from '@stellar/stellar-sdk';
import type { AccountKeys } from '../src/invitations.ts';
import type { Catalog, PolicyConfig } from '../src/policy.ts';
import { type Network, type SendOutcome, type Simulation, Sponsor } from '../src/sponsor.ts';
import { Store } from '../src/store.ts';

export const PASSPHRASE = 'Test SDF Network ; September 2015';
export const ACCOUNT_WASM = 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1';
export const XLM = 10_000_000n;

export const randomContract = () => StrKey.encodeContract(randomBytes(32));
export const randomAccount = () => Keypair.random().publicKey();

export const GOVERNOR = randomContract();
export const FACTORY = randomContract();
export const MEMBER = randomContract(); // a passkey smart account
export const MEMBER_G = randomAccount(); // a demo key
export const OUTSIDER = randomAccount();

export function call(contract: string, fn: string, args: xdr.ScVal[] = []): xdr.HostFunction {
  return xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: fn, args }),
  );
}

export const addr = (a: string) => new Address(a).toScVal();
export const u32 = (n: number) => xdr.ScVal.scvU32(n);

function rootFor(func: xdr.HostFunction): xdr.SorobanAuthorizedFunction {
  if (func.type === 'hostFunctionTypeInvokeContract') {
    return xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(func.invokeContract);
  }
  if (func.type === 'hostFunctionTypeCreateContractV2') {
    return xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(func.createContractV2);
  }
  throw new Error('unsupported in tests');
}

/** An authorisation entry by `signer` for exactly `func`. The fake network does not check signatures. */
export function authBy(signer: string, func: xdr.HostFunction): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
      new xdr.SorobanAddressCredentials({
        address: new Address(signer).toScAddress(),
        nonce: BigInt(Math.floor(Math.random() * 1e15)),
        signatureExpirationLedger: 1000,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: rootFor(func), subInvocations: [] }),
  });
}

export function sourceAccountAuth(func: xdr.HostFunction): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: rootFor(func), subInvocations: [] }),
  });
}

export function createAccount(wasmHashHex = ACCOUNT_WASM, deployer = randomAccount()): xdr.HostFunction {
  return xdr.HostFunction.hostFunctionTypeCreateContractV2(
    new xdr.CreateContractArgsV2({
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({ address: new Address(deployer).toScAddress(), salt: randomBytes(32) }),
      ),
      executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(wasmHashHex, 'hex')),
      constructorArgs: [],
    }),
  );
}

export function body(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], invitation?: string) {
  return { func: func.toXDR('base64'), auth: auth.map((a) => a.toXDR('base64')), ...(invitation ? { invitation } : {}) };
}

export class FakeCatalog implements Catalog, AccountKeys {
  assemblies = new Set<string>([GOVERNOR]);
  members = new Map<string, Set<string>>([[GOVERNOR, new Set([MEMBER, MEMBER_G])]]);
  passkeys = new Map<string, Uint8Array[]>();
  async isKnownAssembly(contract: string) {
    return this.assemblies.has(contract);
  }
  async isMember(governor: string, address: string) {
    return this.members.get(governor)?.has(address) ?? false;
  }
  async passkeysOf(account: string) {
    return this.passkeys.get(account) ?? [];
  }
}

/** A network that charges what it is told and records what it was asked to send. */
export class FakeNetwork implements Network {
  fee = 100_000n;
  next: 'success' | 'failed' | 'not_sent' | 'throw' = 'success';
  simulationError: { message: string; contractError?: number } | null = null;
  sent = 0;
  simulated = 0;
  /** Most transactions that were on their way at the same time. */
  peak = 0;
  private flying = 0;
  /** Optional delay to observe ordering. */
  delayMs = 0;
  log: string[] = [];

  /** Resource fee margin asked for each simulation, in order. */
  margins: bigint[] = [];

  async simulate(func: xdr.HostFunction, _auth: xdr.SorobanAuthorizationEntry[] = [], resourceFeeMargin = 1n): Promise<Simulation> {
    this.simulated += 1;
    this.margins.push(resourceFeeMargin);
    const label = func.type === 'hostFunctionTypeInvokeContract' ? func.invokeContract.functionName.toString() : 'create';
    if (this.simulationError) return { ok: false, ...this.simulationError };
    const fee = this.fee;
    const outcome = this.next;
    return {
      ok: true,
      feeStroops: fee,
      send: async (): Promise<SendOutcome> => {
        this.log.push(`start:${label}`);
        this.flying += 1;
        this.peak = Math.max(this.peak, this.flying);
        if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
        this.flying -= 1;
        this.log.push(`end:${label}`);
        if (outcome === 'throw') throw new Error('RPC connection reset');
        if (outcome === 'not_sent') return { status: 'not_sent', message: 'TRY_AGAIN_LATER' };
        this.sent += 1;
        const hash = randomBytes(32).toString('hex');
        if (outcome === 'failed') {
          return { status: 'failed', hash, feeCharged: fee / 2n, message: 'failed on chain', contractError: 7 };
        }
        return { status: 'success', hash, ledger: 123, feeCharged: fee - 1000n };
      },
    };
  }
}

export function defaultPolicy(overrides: Partial<PolicyConfig['limits']> = {}): PolicyConfig {
  return {
    limits: {
      dailyOpsPerMember: 3,
      monthlyBudgetStroops: 10n * XLM,
      onboardingPerDay: 2,
      maxFeeStroops: 5n * XLM,
      ...overrides,
    },
    factory: FACTORY,
    accountWasmHashes: [ACCOUNT_WASM],
    labAllow: [],
  };
}

export function setup(opts: { limits?: Partial<PolicyConfig['limits']>; storePath?: string | null; now?: Date } = {}) {
  const store = new Store(opts.storePath ?? null);
  const catalog = new FakeCatalog();
  const network = new FakeNetwork();
  const config = defaultPolicy(opts.limits);
  const clock = { now: opts.now ?? new Date('2026-12-22T15:00:00Z') };
  const sponsor = new Sponsor({
    networkPassphrase: PASSPHRASE,
    config,
    catalog,
    store,
    network,
    now: () => clock.now,
  });
  return { store, catalog, network, config, sponsor, clock };
}

/** A vote by `member`, signed by `signer` (the member unless said otherwise). */
export function vote(member = MEMBER, signer = member) {
  const func = call(GOVERNOR, 'cast_vote', [addr(member), u32(1), u32(1)]);
  return body(func, [authBy(signer, func)]);
}
