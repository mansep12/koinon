import { type rpc, xdr } from '@stellar/stellar-sdk';
import type { Catalog } from './policy.ts';
import type { ProposalStep, Store } from './store.ts';

/**
 * Keeps the link between a proposal and the transactions that created, queued and executed
 * it. The contracts announce each step with an event, and the event carries the transaction
 * hash, but a network node only keeps about a week of events. This reads them while they
 * are there and writes them down, for every assembly of the factory, whoever paid for the
 * transaction.
 *
 * What it stores can be checked by anyone: a hash either is that transaction on chain or
 * it is not.
 */

export interface ProposalEvent {
  contract: string;
  step: ProposalStep;
  /** Proposal id as hex, or null when the event does not carry a 32-byte id. */
  proposal: string | null;
  hash: string;
  ledger: number;
}

export interface EventPage {
  events: ProposalEvent[];
  /** Where the next page starts. */
  cursor: string;
  latestLedger: number;
}

/** Where proposal events come from. Faked in tests. */
export interface EventSource {
  /** The oldest ledger the node still has events for. */
  oldestLedger(): Promise<number>;
  page(from: { cursor: string } | { startLedger: number }): Promise<EventPage>;
}

const STEPS: Record<string, ProposalStep> = {
  proposal_created: 'created',
  proposal_queued: 'queued',
  proposal_executed: 'executed',
};

const CURSOR = 'proposal-events';
/** A page covers about ten thousand ledgers, so a full week of history is a dozen pages. */
const MAX_PAGES_PER_SYNC = 60;
/** The oldest ledger moves forward while the request travels; start a little after it. */
const START_MARGIN_LEDGERS = 20;
const NOT_OURS_FOR_MS = 60 * 60 * 1000;

/** Ledger a paging cursor points at. A cursor is `<ledger * 2^32 + position>-<index>`. */
export function cursorLedger(cursor: string): number {
  return Number(BigInt(cursor.split('-')[0] ?? '0') >> 32n);
}

export class Archive {
  private readonly ours = new Set<string>();
  private readonly notOurs = new Map<string, number>();
  private running: Promise<number> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastError: string | null = null;

  constructor(
    private readonly deps: {
      source: EventSource;
      catalog: Catalog;
      store: Store;
      log?: (message: string) => void;
    },
  ) {}

  /** Read now, then every `everyMs`. Problems are reported when they start and when they end. */
  start(everyMs = 30_000) {
    const tick = () => {
      this.sync().then(
        () => {
          if (this.lastError) this.deps.log?.('Proposal transactions are being recorded again.');
          this.lastError = null;
        },
        (err: unknown) => {
          const message = err instanceof Error ? err.message : String(err);
          if (message !== this.lastError) this.deps.log?.(`Could not read proposal events: ${message}`);
          this.lastError = message;
        },
      );
    };
    tick();
    this.timer = setInterval(tick, everyMs);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Read every event since the last one seen. Returns how many transactions were recorded. */
  sync(): Promise<number> {
    this.running ??= this.read().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async read(): Promise<number> {
    const { source, store } = this.deps;
    let recorded = 0;
    let cursor = store.cursor(CURSOR);
    let restarted = false;

    for (let pages = 0; pages < MAX_PAGES_PER_SYNC; pages++) {
      let page: EventPage;
      try {
        page = await source.page(cursor ? { cursor } : { startLedger: (await source.oldestLedger()) + START_MARGIN_LEDGERS });
      } catch (err) {
        // After a long stop the place we left off is older than anything the node keeps.
        // What happened in between is lost; carry on from the oldest ledger there is.
        if (!cursor || restarted || cursorLedger(cursor) >= (await source.oldestLedger())) throw err;
        cursor = undefined;
        restarted = true;
        continue;
      }

      for (const event of page.events) {
        if (!event.proposal || !(await this.isOurs(event.contract))) continue;
        store.recordProposalTransaction(event.contract, {
          proposal: event.proposal,
          step: event.step,
          hash: event.hash,
          ledger: event.ledger,
        });
        recorded += 1;
      }
      store.setCursor(CURSOR, page.cursor);
      cursor = page.cursor;
      if (cursorLedger(page.cursor) >= page.latestLedger) break;
    }
    return recorded;
  }

  /**
   * Other projects' contracts emit events with the same names. A contract that the factory
   * made stays one of ours; one that is not is asked about again after a while, in case the
   * answer came from a failed read.
   */
  private async isOurs(contract: string): Promise<boolean> {
    if (this.ours.has(contract)) return true;
    const refusedAt = this.notOurs.get(contract);
    if (refusedAt !== undefined && Date.now() - refusedAt < NOT_OURS_FOR_MS) return false;
    if (await this.deps.catalog.isKnownAssembly(contract)) {
      this.ours.add(contract);
      this.notOurs.delete(contract);
      return true;
    }
    this.notOurs.set(contract, Date.now());
    return false;
  }
}

/** Proposal events of every contract on the network, read from Stellar RPC. */
export class RpcEvents implements EventSource {
  private readonly filters: rpc.Api.EventFilter[];

  constructor(private readonly server: rpc.Server) {
    const topic = (name: string) => xdr.ScVal.scvSymbol(name).toXDR('base64');
    this.filters = [
      {
        type: 'contract',
        topics: [
          // [name, proposal id, proposer]
          [topic('proposal_created'), '*', '*'],
          // [name, proposal id]
          [topic('proposal_queued'), '*'],
          [topic('proposal_executed'), '*'],
        ],
      },
    ];
  }

  async oldestLedger(): Promise<number> {
    return (await this.server.getHealth()).oldestLedger;
  }

  async page(from: { cursor: string } | { startLedger: number }): Promise<EventPage> {
    const response = await this.server.getEvents({ ...from, filters: this.filters, limit: 200 });
    const events: ProposalEvent[] = [];
    for (const event of response.events) {
      const [name, id] = event.topic;
      const step = name?.type === 'scvSymbol' ? STEPS[name.value.toString()] : undefined;
      const contract = event.contractId?.toString();
      if (!step || !contract) continue;
      const bytes = id?.type === 'scvBytes' ? id.value.toBytes() : null;
      events.push({
        contract,
        step,
        proposal: bytes && bytes.length === 32 ? Buffer.from(bytes).toString('hex') : null,
        hash: event.txHash,
        ledger: event.ledger,
      });
    }
    return { events, cursor: response.cursor, latestLedger: response.latestLedger };
  }
}
