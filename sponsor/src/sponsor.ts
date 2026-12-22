import type { xdr } from '@stellar/stellar-sdk';
import { decodeRequest } from './decode.ts';
import { type Catalog, type Charge, type PolicyConfig, assertBudgetRoom, evaluate } from './policy.ts';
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
  simulate(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]): Promise<Simulation>;
}

export interface SponsorDeps {
  networkPassphrase: string;
  config: PolicyConfig;
  catalog: Catalog;
  store: Store;
  network: Network;
  now?: () => Date;
}

export class Sponsor {
  /** One transaction at a time: the sponsor account has a single sequence number. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: SponsorDeps) {}

  handle(body: unknown): Promise<SponsorResult> {
    const run = this.queue.then(() => this.handleNow(body));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async handleNow(body: unknown): Promise<SponsorResult> {
    const { config, catalog, store, network, networkPassphrase } = this.deps;
    const now = (this.deps.now ?? (() => new Date()))();
    try {
      const decoded = decodeRequest(body, networkPassphrase);
      const invitation = (body as SponsorRequest).invitation;
      if (invitation !== undefined && typeof invitation !== 'string') {
        refuse('BAD_REQUEST', '`invitation` must be a string.');
      }
      const charge = await evaluate(decoded, invitation, { config, catalog, store, now });

      const sim = await network.simulate(decoded.func, decoded.auth);
      if (!sim.ok) {
        refuse('SIMULATION_FAILED', sim.message, { contractError: sim.contractError });
      }
      if (sim.feeStroops > config.limits.maxFeeStroops) {
        refuse('FEE_TOO_HIGH', 'This transaction would cost more than the sponsor pays for a single operation.', {
          detail: { feeStroops: sim.feeStroops.toString(), limitStroops: config.limits.maxFeeStroops.toString() },
        });
      }
      assertBudgetRoom(store, config, charge.assembly, now, sim.feeStroops);

      return await this.pay(charge, sim.feeStroops, sim.send, now);
    } catch (err) {
      if (err instanceof RefusalError) return err.refusal;
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, code: 'SPONSOR_UNAVAILABLE', message } satisfies Refusal;
    }
  }

  /** Reserve the caps, send, then settle with what the network actually charged. */
  private async pay(charge: Charge, fee: bigint, send: () => Promise<SendOutcome>, now: Date): Promise<SponsorResult> {
    const { store } = this.deps;
    store.reserve(charge.assembly, fee, now);
    if (charge.member) store.countMemberOp(charge.assembly, charge.member, now);
    if (charge.onboarding) store.countOnboarding(now);
    if (charge.invitationHash && charge.createdAddress) {
      store.markInvitationUsed(charge.invitationHash, charge.createdAddress);
    }

    const release = () => {
      store.settle(charge.assembly, fee, 0n, now);
      if (charge.member) store.uncountMemberOp(charge.assembly, charge.member, now);
      if (charge.onboarding) store.countOnboarding(now, -1);
      if (charge.invitationHash && charge.createdAddress) {
        store.unmarkInvitationUsed(charge.invitationHash, charge.createdAddress);
      }
    };

    let outcome: SendOutcome;
    try {
      outcome = await send();
    } catch (err) {
      release();
      throw err;
    }

    if (outcome.status === 'not_sent') {
      release();
      return { ok: false, code: 'SPONSOR_UNAVAILABLE', message: outcome.message };
    }

    // The network took a fee whether the call succeeded or not: account for it either way.
    store.settle(charge.assembly, fee, outcome.feeCharged, now);
    store.appendLog({
      at: now.toISOString(),
      assembly: charge.assembly,
      member: charge.member,
      action: charge.action,
      hash: outcome.hash,
      feeStroops: outcome.feeCharged.toString(),
      outcome: outcome.status === 'success' ? 'paid' : 'failed_on_chain',
    });

    if (outcome.status === 'failed') {
      if (charge.invitationHash && charge.createdAddress) {
        store.unmarkInvitationUsed(charge.invitationHash, charge.createdAddress);
      }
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
