import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { Config } from '../src/config.ts';
import { buildServer } from '../src/server.ts';
import { GOVERNOR, MEMBER, PASSPHRASE, defaultPolicy, setup, vote } from './helpers.ts';

const NOW = new Date('2026-12-22T15:00:00Z');
let close: (() => void) | null = null;

async function start(opts: { rateLimitPerMinute?: number; allowedOrigins?: string[] } = {}) {
  const s = setup({ now: NOW });
  const config: Config = {
    port: 0,
    rpcUrl: 'http://rpc.invalid',
    networkPassphrase: PASSPHRASE,
    dataDir: '/nonexistent',
    allowedOrigins: opts.allowedOrigins ?? ['*'],
    rateLimitPerMinute: opts.rateLimitPerMinute ?? 0,
    deploymentsFile: '/nonexistent',
    policy: s.config,
  };
  const server = buildServer({
    config,
    sponsor: s.sponsor,
    store: s.store,
    catalog: s.catalog,
    accountKeys: s.catalog,
    sponsorAddress: 'GSPONSOR',
    balance: async () => '1230000000',
    now: () => NOW,
  });
  await new Promise<void>((r) => server.listen(0, r));
  close = () => server.close();
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { ...s, base, post };
}

afterEach(() => {
  close?.();
  close = null;
});

describe('HTTP API', () => {
  it('publishes who it is and what it pays for', async () => {
    const { base } = await start();
    const info = await (await fetch(`${base}/v1/info`)).json();
    expect(info).toMatchObject({ network: PASSPHRASE, sponsorAddress: 'GSPONSOR', sponsorBalanceStroops: '1230000000' });
    const policy = await (await fetch(`${base}/v1/policy`)).json();
    expect(policy.paysFor.governorMemberFunctions).toContain('cast_vote');
    expect(policy.paysFor.developmentOnly).toEqual([]);
    expect(policy.limits).toMatchObject({ dailyOperationsPerMember: 3 });
    expect(policy.refusalCodes).toContain('NOT_MEMBER');
  });

  it('sponsors over HTTP and shows the spend of the assembly to anyone', async () => {
    const { base, post } = await start();
    const res = await post('/v1/sponsor', vote());
    expect(res.status).toBe(200);
    const paid = await res.json();
    expect(paid).toMatchObject({ ok: true, feeStroops: '99000' });

    const spend = await (await fetch(`${base}/v1/spend/${GOVERNOR}`)).json();
    expect(spend).toMatchObject({
      assembly: GOVERNOR,
      month: '2026-12',
      spentStroops: '99000',
      sponsoredTransactions: 1,
      budgetStroops: '100000000',
      remainingStroops: '99901000',
      membersToday: { [MEMBER]: 1 },
    });
    expect(spend.recent[0]).toMatchObject({ action: 'cast_vote', hash: paid.hash, outcome: 'paid' });

    const all = await (await fetch(`${base}/v1/spend`)).json();
    expect(all.assemblies).toHaveLength(1);
  });

  it('maps refusals to HTTP statuses and keeps the typed body', async () => {
    const { post, network } = await start();
    const notMember = await post('/v1/sponsor', vote('GBZXN7PIRZGNMHGA7MUUUF4GWPY5AYPV6LY4UV2GL6VJGIQRXFDNMADI'));
    expect(notMember.status).toBe(403);
    expect(await notMember.json()).toMatchObject({ ok: false, code: 'NOT_MEMBER' });

    const bad = await fetch(`${(notMember.url as string).replace('/v1/sponsor', '')}/v1/sponsor`, { method: 'POST', body: '{not json' });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ code: 'BAD_REQUEST' });

    network.simulationError = { message: 'HostError: Error(Contract, #3)', contractError: 3 };
    const rejected = await post('/v1/sponsor', vote());
    expect(rejected.status).toBe(422);
    expect(await rejected.json()).toMatchObject({ code: 'SIMULATION_FAILED', contractError: 3 });
  });

  it('RATE_LIMITED: too many paying requests from one client in a minute', async () => {
    const { post } = await start({ rateLimitPerMinute: 2 });
    expect((await post('/v1/sponsor', vote())).status).toBe(200);
    expect((await post('/v1/sponsor', vote())).status).toBe(200);
    const third = await post('/v1/sponsor', vote());
    expect(third.status).toBe(429);
    expect(await third.json()).toMatchObject({ ok: false, code: 'RATE_LIMITED' });
  });

  it('speaks the Smart Account Kit relayer shape on /v1/relay, with the same policy', async () => {
    const { post } = await start();
    const ok = await post('/v1/relay', vote());
    expect(await ok.json()).toMatchObject({ success: true, status: 'confirmed' });
    const no = await post('/v1/relay', vote('GBZXN7PIRZGNMHGA7MUUUF4GWPY5AYPV6LY4UV2GL6VJGIQRXFDNMADI'));
    expect(no.status).toBe(403);
    expect(await no.json()).toMatchObject({ success: false, code: 'NOT_MEMBER' });
  });

  it('answers CORS preflights and limits origins when configured', async () => {
    const { base } = await start({ allowedOrigins: ['https://app.example.org'] });
    const pre = await fetch(`${base}/v1/sponsor`, { method: 'OPTIONS', headers: { origin: 'https://app.example.org' } });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('https://app.example.org');
    const other = await fetch(`${base}/v1/info`, { headers: { origin: 'https://evil.example' } });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('404s unknown paths with a typed body', async () => {
    const { base } = await start();
    const res = await fetch(`${base}/v1/nope`);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ ok: false });
  });

  it('lists join requests of an assembly', async () => {
    const { base, store } = await start();
    store.addJoinRequest({ assembly: GOVERNOR, address: MEMBER, alias: 'Rosa', invitedBy: MEMBER, at: NOW.toISOString() });
    const res = await (await fetch(`${base}/v1/assemblies/${GOVERNOR}/join-requests`)).json();
    expect(res.requests).toHaveLength(1);
  });
});

// Keep the unused import meaningful: the default policy is what /v1/policy publishes.
void defaultPolicy;
