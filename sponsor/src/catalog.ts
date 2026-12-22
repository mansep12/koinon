import { Account, Address, BASE_FEE, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from '@stellar/stellar-sdk';
import type { Config } from './config.ts';
import type { AccountKeys } from './invitations.ts';
import type { Catalog } from './policy.ts';

/** Any existing-looking account works as the source of a read-only simulation. */
const READ_SOURCE = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

/**
 * Facts read from the chain through Stellar RPC. Answers are cached briefly so a burst of
 * requests from one meeting does not turn into a burst of RPC calls.
 */
export class RpcCatalog implements Catalog, AccountKeys {
  private cache = new Map<string, { at: number; value: unknown }>();
  private memberships = new Map<string, string>();

  constructor(
    private readonly server: rpc.Server,
    private readonly config: Config,
    private readonly ttlMs = 15_000,
  ) {}

  private async cached<T>(key: string, load: () => Promise<T>, ttlMs = this.ttlMs): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
    const value = await load();
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  /** Simulate a read-only contract call and return its value, or null when the call fails. */
  async read(contract: string, fn: string, args: xdr.ScVal[] = []): Promise<xdr.ScVal | null> {
    const tx = new TransactionBuilder(new Account(READ_SOURCE, '0'), {
      fee: BASE_FEE,
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(Operation.invokeContractFunction({ contract, function: fn, args }))
      .setTimeout(30)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim)) return null;
    return sim.result?.retval ?? null;
  }

  /**
   * An assembly is known when the factory says it created that governor.
   * The factory keeps the list in contract storage, so this does not depend on event history.
   */
  isKnownAssembly(contract: string): Promise<boolean> {
    const factory = this.config.policy.factory;
    if (!factory) return Promise.resolve(false);
    return this.cached(
      `assembly:${contract}`,
      async () => {
        const val = await this.read(factory, 'is_assembly', [new Address(contract).toScVal()]);
        return val?.type === 'scvBool' && val.value === true;
      },
      // A governor that the factory created stays created; a negative answer may change soon.
      60_000,
    );
  }

  /**
   * Membership lives in its own contract. The governor's `info()` names it, and that
   * address never changes for an assembly, so it is looked up once.
   */
  private async membershipOf(governor: string): Promise<string | null> {
    const known = this.memberships.get(governor);
    if (known) return known;
    const info = await this.read(governor, 'info', []);
    if (!info) return null;
    const membership = (scValToNative(info) as { membership?: unknown }).membership;
    if (typeof membership !== 'string') return null;
    this.memberships.set(governor, membership);
    return membership;
  }

  isMember(governor: string, address: string): Promise<boolean> {
    return this.cached(`member:${governor}:${address}`, async () => {
      const membership = await this.membershipOf(governor);
      if (!membership) return false;
      const val = await this.read(membership, 'is_member', [new Address(address).toScVal()]);
      return val?.type === 'scvBool' && val.value === true;
      // Short cache: someone admitted a moment ago should be able to vote right away.
    }, 3_000);
  }

  /**
   * Passkey public keys of a smart account: the `External(verifier, key_data)` signers of its
   * default rule, where key_data starts with a 65-byte uncompressed P-256 point.
   */
  passkeysOf(account: string): Promise<Uint8Array[]> {
    return this.cached(`passkeys:${account}`, async () => {
      const rule = await this.read(account, 'get_context_rule', [nativeToScVal(0, { type: 'u32' })]);
      const keys: Uint8Array[] = [];
      const walk = (v: xdr.ScVal) => {
        if (v.type === 'scvVec' && v.value) {
          const items = v.value;
          const [tag, , data] = items;
          if (
            items.length === 3 &&
            tag?.type === 'scvSymbol' &&
            tag.value.toString() === 'External' &&
            data?.type === 'scvBytes'
          ) {
            const bytes = data.value.toBytes();
            if (bytes.length > 65 && bytes[0] === 0x04) keys.push(Uint8Array.from(bytes.subarray(0, 65)));
            return;
          }
          items.forEach(walk);
        } else if (v.type === 'scvMap' && v.value) {
          for (const entry of v.value) walk(entry.val);
        }
      };
      if (rule) walk(rule);
      return keys;
    });
  }
}
