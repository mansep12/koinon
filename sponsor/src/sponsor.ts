import type { xdr } from '@stellar/stellar-sdk';
import { type Decoded, decodeRequest, signerOf } from './decode.ts';
import { type Catalog, type Hold, PARALLEL_FUNCTIONS, PARALLEL_RESOURCE_FEE_MARGIN, type PolicyConfig, commit, evaluate, release, releaseInvitationUse } from './policy.ts';
import type { Store } from './store.ts';
import { RefusalError, type Refusal, type SponsorRequest, type SponsorResult, refuse } from './types.ts';

/** Result of asking the network what a call would cost. */
export type Simulation =
  | { ok: true; feeStroops: bigint; send: () => Promise<SendOutcome> }
  | { ok: false; message: string; contractError?: number };

export type SendOutcome =
  | { status: 'success'; hash: string; ledger: number; feeCharged: bigint; returnValue?: string }
  | { status: 'failed'; hash: string; feeCharged: bigint; message: string; contractError?: number }
  | { status: 'not_sent'; message: string };

/** The part of the service that talks to the network. Faked in tests. */
export interface Network {
  /**
   * `resourceFeeMargin` multiplies the resource fee offered. The network refunds what is not
   * used; `feeStroops` in the answer is the most that can be charged, margin included.
   */
  simulate(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], resourceFeeMargin?: bigint): Promise<Simulation>;
}

export interface SponsorDeps {
  networkPassphrase: string;
  config: PolicyConfig;
  catalog: Catalog;
  store: Store;
  network: Network;
  now?: () => Date;
}

/**
 * Requests in the same lane are sent one after another, in arrival order; lanes run at the
 * same time. Whatever is second in a lane is simulated against the result of the first, so
 * a repeated or conflicting request is refused before it costs a fee instead of failing on
 * chain.
 *  - A vote: one lane per voter and assembly. Members vote at the same time.
 *  - Any other call: one lane per contract. See PARALLEL_FUNCTIONS for why.
 *  - A new account: one lane per account. Different people join at the same time.
 */
function laneOf(decoded: Decoded): string {
  if (decoded.kind === 'create') return decoded.newAddress;
  if (PARALLEL_FUNCTIONS.includes(decoded.fn)) {
    const signer = decoded.auth.map(signerOf).find((s) => s !== null);
    if (signer) return `${decoded.contract}|${signer}`;
  }
  return decoded.contract;
}

export class Sponsor {
  /** Tail of each lane's queue. Different lanes run at the same time. */
  private readonly lanes = new Map<string, Promise<unknown>>();

  constructor(private readonly deps: SponsorDeps) {}

  async handle(body: unknown): Promise<SponsorResult> {
    let decoded: Decoded;
    let invitation: string | undefined;
    try {
      decoded = decodeRequest(body, this.deps.networkPassphrase);
      const given = (body as SponsorRequest).invitation;
      if (given !== undefined && typeof given !== 'string') refuse('BAD_REQUEST', '`invitation` must be a string.');
      invitation = given;
    } catch (err) {
      return asRefusal(err);
    }

    const lane = laneOf(decoded);
    const run = (this.lanes.get(lane) ?? Promise.resolve()).then(() => this.handleNow(decoded, invitation));
    const tail = run.catch(() => undefined);
    this.lanes.set(lane, tail);
    void tail.then(() => {
      if (this.lanes.get(lane) === tail) this.lanes.delete(lane);
    });
    return run;
  }

  private async handleNow(decoded: Decoded, invitation: string | undefined): Promise<SponsorResult> {
    const { config, catalog, store, network } = this.deps;
    const now = (this.deps.now ?? (() => new Date()))();
    try {
      // A first look at the caps, so most refusals cost no network call.
      const charge = await evaluate(decoded, invitation, { config, catalog, store, now });

      const margin = decoded.kind === 'call' && PARALLEL_FUNCTIONS.includes(decoded.fn) ? PARALLEL_RESOURCE_FEE_MARGIN : 1n;
      const sim = await network.simulate(decoded.func, decoded.auth, margin);
      if (!sim.ok) {
        refuse('SIMULATION_FAILED', sim.message, { contractError: sim.contractError });
      }
      if (sim.feeStroops > config.limits.maxFeeStroops) {
        refuse('FEE_TOO_HIGH', 'This transaction would cost more than the sponsor pays for a single operation.', {
          detail: { feeStroops: sim.feeStroops.toString(), limitStroops: config.limits.maxFeeStroops.toString() },
        });
      }

      // The check that counts: caps are verified and taken in one step, with the real fee.
      const hold = commit(charge, sim.feeStroops, { config, store, now });
      return await this.pay(hold, sim.send, now);
    } catch (err) {
      return asRefusal(err);
    }
  }

  /** Send, then settle with what the network actually charged. */
  private async pay(hold: Hold, send: () => Promise<SendOutcome>, now: Date): Promise<SponsorResult> {
    const { store } = this.deps;
    const { charge } = hold;

    let outcome: SendOutcome;
    try {
      outcome = await send();
    } catch (err) {
      release(hold, { store, now });
      throw err;
    }

    if (outcome.status === 'not_sent') {
      release(hold, { store, now });
      return { ok: false, code: 'SPONSOR_UNAVAILABLE', message: outcome.message };
    }

    // The network took a fee whether the call succeeded or not: account for it either way.
    store.transaction(() => {
      store.settle(charge.assembly, hold.feeStroops, outcome.feeCharged, now);
      store.appendLog({
        at: now.toISOString(),
        assembly: charge.assembly,
        member: charge.member,
        action: charge.action,
        hash: outcome.hash,
        feeStroops: outcome.feeCharged.toString(),
        outcome: outcome.status === 'success' ? 'paid' : 'failed_on_chain',
      });
      if (outcome.status === 'failed') releaseInvitationUse(hold, store);
    });

    if (outcome.status === 'failed') {
      return {
        ok: false,
        code: 'TX_FAILED',
        message: outcome.message,
        hash: outcome.hash,
        contractError: outcome.contractError,
      };
    }

    return {
      ok: true,
      hash: outcome.hash,
      ledger: outcome.ledger,
      feeStroops: outcome.feeCharged.toString(),
      returnValue: outcome.returnValue,
      createdAddress: charge.createdAddress ?? undefined,
    };
  }
}

function asRefusal(err: unknown): Refusal {
  if (err instanceof RefusalError) return err.refusal;
  return { ok: false, code: 'SPONSOR_UNAVAILABLE', message: err instanceof Error ? err.message : String(err) };
}
