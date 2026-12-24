import { describe, expect, it } from 'vitest';
import { Archive, type EventPage, type EventSource, type ProposalEvent, cursorLedger } from '../src/archive.ts';
import { Store } from '../src/store.ts';
import { FakeCatalog, GOVERNOR, randomContract } from './helpers.ts';

const cursorAt = (ledger: number) => `${(BigInt(ledger) << 32n).toString().padStart(19, '0')}-0000000000`;
const id = (n: number) => n.toString(16).padStart(64, '0');

/** A node that keeps events from `oldest` on and hands them out `pageLedgers` at a time. */
class FakeEvents implements EventSource {
  events: ProposalEvent[] = [];
  oldest = 100;
  latest = 400;
  pageLedgers = 100;
  asked: string[] = [];
  failing = false;

  async oldestLedger() {
    return this.oldest;
  }

  async page(from: { cursor: string } | { startLedger: number }): Promise<EventPage> {
    if (this.failing) throw new Error('RPC connection reset');
    const start = 'cursor' in from ? cursorLedger(from.cursor) + 1 : from.startLedger;
    this.asked.push('cursor' in from ? `cursor:${start - 1}` : `ledger:${start}`);
    if (start < this.oldest) throw new Error('startLedger must be within the ledger range');
    const end = Math.min(start + this.pageLedgers - 1, this.latest);
    return {
      events: this.events.filter((e) => e.ledger >= start && e.ledger <= end),
      cursor: cursorAt(end),
      latestLedger: this.latest,
    };
  }
}

const event = (ledger: number, step: ProposalEvent['step'], proposal: string | null, contract = GOVERNOR): ProposalEvent => ({
  contract,
  step,
  proposal,
  hash: `tx-${ledger}`,
  ledger,
});

function setup() {
  const source = new FakeEvents();
  const store = new Store(null);
  const catalog = new FakeCatalog();
  const archive = new Archive({ source, catalog, store });
  return { source, store, catalog, archive };
}

describe('the record of proposal transactions', () => {
  it('reads everything the node still has, page by page, and keeps it', async () => {
    const { source, store, archive } = setup();
    source.events = [event(150, 'created', id(1)), event(260, 'queued', id(1)), event(390, 'executed', id(1))];
    expect(await archive.sync()).toBe(3);
    expect(source.asked).toEqual(['ledger:120', 'cursor:219', 'cursor:319']);
    expect(store.proposalTransactions(GOVERNOR)).toEqual([
      { proposal: id(1), step: 'created', hash: 'tx-150', ledger: 150 },
      { proposal: id(1), step: 'queued', hash: 'tx-260', ledger: 260 },
      { proposal: id(1), step: 'executed', hash: 'tx-390', ledger: 390 },
    ]);

    // The node forgets; the record stays.
    source.oldest = 395;
    source.events = [];
    expect(await archive.sync()).toBe(0);
    expect(store.proposalTransactions(GOVERNOR)).toHaveLength(3);
  });

  it('continues where it stopped, also after a restart', async () => {
    const { source, store, catalog, archive } = setup();
    source.events = [event(150, 'created', id(1))];
    await archive.sync();
    source.asked = [];
    source.latest = 450;
    source.events.push(event(430, 'executed', id(1)));

    const restarted = new Archive({ source, catalog, store });
    expect(await restarted.sync()).toBe(1);
    expect(source.asked).toEqual(['cursor:400']);
  });

  it('only keeps events of assemblies the factory created', async () => {
    const { source, store, catalog, archive } = setup();
    const foreign = randomContract();
    source.events = [event(150, 'created', id(1), foreign), event(151, 'created', id(2))];
    expect(await archive.sync()).toBe(1);
    expect(store.proposalTransactions(foreign)).toEqual([]);
    // Asked once: the answer for a contract that is not ours is remembered for a while.
    const asked = { n: 0 };
    const isKnown = catalog.isKnownAssembly.bind(catalog);
    catalog.isKnownAssembly = async (c) => {
      asked.n += 1;
      return isKnown(c);
    };
    source.latest = 500;
    source.events.push(event(450, 'executed', id(1), foreign), event(451, 'executed', id(2)));
    expect(await archive.sync()).toBe(1);
    expect(asked.n).toBe(0);
  });

  it('skips events whose proposal id is not one of ours', async () => {
    const { source, store, archive } = setup();
    source.events = [event(150, 'executed', null)];
    expect(await archive.sync()).toBe(0);
    expect(store.proposalTransactions(GOVERNOR)).toEqual([]);
  });

  it('after a stop longer than the node remembers, carries on from the oldest ledger there is', async () => {
    const { source, store, archive } = setup();
    source.events = [event(150, 'created', id(1))];
    await archive.sync();
    source.oldest = 1000;
    source.latest = 1100;
    source.events = [event(1050, 'created', id(2))];
    source.asked = [];
    expect(await archive.sync()).toBe(1);
    // It asks from where it stopped, is told that is too far back, and starts from what is left.
    expect(source.asked).toEqual(['cursor:400', 'ledger:1020']);
    expect(store.proposalTransactions(GOVERNOR).map((t) => t.proposal)).toEqual([id(1), id(2)]);
  });

  it('passes on a failure that is not about how far back the node remembers, and loses nothing', async () => {
    const { source, store, archive } = setup();
    source.events = [event(150, 'created', id(1))];
    await archive.sync();
    source.failing = true;
    await expect(archive.sync()).rejects.toThrowError('RPC connection reset');
    source.failing = false;
    source.latest = 500;
    source.events.push(event(450, 'executed', id(1)));
    expect(await archive.sync()).toBe(1);
    expect(store.proposalTransactions(GOVERNOR)).toHaveLength(2);
  });

  it('runs one reading at a time', async () => {
    const { source, archive } = setup();
    source.events = [event(150, 'created', id(1))];
    const [a, b] = await Promise.all([archive.sync(), archive.sync()]);
    expect([a, b]).toEqual([1, 1]);
    expect(source.asked.filter((q) => q === 'ledger:120')).toHaveLength(1);
  });
});
