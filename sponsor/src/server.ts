import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http';
import type { Config } from './config.ts';
import { type AccountKeys, createInvitation, describeInvitation, recordJoinRequest } from './invitations.ts';
import { type Catalog, FACTORY_FUNCTIONS, MEMBER_FUNCTIONS, ONBOARDING, OPEN_FUNCTIONS } from './policy.ts';
import type { Sponsor } from './sponsor.ts';
import type { Store } from './store.ts';
import { REFUSAL_CODES, RefusalError, type Refusal, httpStatusFor, refuse } from './types.ts';

export interface ServerDeps {
  config: Config;
  sponsor: Sponsor;
  store: Store;
  catalog: Catalog;
  accountKeys: AccountKeys;
  sponsorAddress: string;
  /** Sponsor account balance in stroops, for the public info endpoint. */
  balance: () => Promise<string | null>;
  now?: () => Date;
}

const MAX_BODY_BYTES = 256 * 1024;

class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private readonly perMinute: number) {}
  allow(key: string, nowMs: number): boolean {
    if (this.perMinute === 0) return true;
    const recent = (this.hits.get(key) ?? []).filter((t) => nowMs - t < 60_000);
    if (recent.length >= this.perMinute) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(nowMs);
    this.hits.set(key, recent);
    return true;
  }
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) refuse('BAD_REQUEST', 'Request body is too large.');
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    refuse('BAD_REQUEST', 'Request body must be JSON.');
  }
}

export function buildServer(deps: ServerDeps): Server {
  const { config, sponsor, store } = deps;
  const limiter = new RateLimiter(config.rateLimitPerMinute);
  const now = deps.now ?? (() => new Date());
  const { limits } = config.policy;

  const policyView = () => ({
    network: config.networkPassphrase,
    paysFor: {
      governorMemberFunctions: MEMBER_FUNCTIONS,
      governorOpenFunctions: OPEN_FUNCTIONS,
      factory: config.policy.factory,
      factoryFunctions: FACTORY_FUNCTIONS,
      accountWasmHashes: config.policy.accountWasmHashes,
      developmentOnly: config.policy.labAllow,
    },
    limits: {
      dailyOperationsPerMember: limits.dailyOpsPerMember,
      monthlyBudgetStroopsPerAssembly: limits.monthlyBudgetStroops.toString(),
      onboardingOperationsPerDay: limits.onboardingPerDay,
      maxFeeStroopsPerTransaction: limits.maxFeeStroops.toString(),
    },
    refusalCodes: REFUSAL_CODES,
  });

  const spendFor = (assembly: string) => {
    const at = now();
    const view = store.spendView(assembly, at);
    const limit = limits.monthlyBudgetStroops;
    const spent = BigInt(view.spentStroops);
    return {
      assembly,
      ...view,
      budgetStroops: limit.toString(),
      remainingStroops: (limit > spent ? limit - spent : 0n).toString(),
      dailyOperationsPerMember: limits.dailyOpsPerMember,
      recent: store.log(assembly, 50),
    };
  };

  async function route(req: IncomingMessage, url: URL): Promise<{ status: number; body: unknown }> {
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = req.method ?? 'GET';
    const segments = path.split('/').filter(Boolean);

    if (method === 'GET' && (path === '/' || path === '/health')) {
      return { status: 200, body: { ok: true, service: 'sponsor', docs: '/v1/policy' } };
    }
    if (method === 'GET' && path === '/v1/info') {
      return {
        status: 200,
        body: {
          network: config.networkPassphrase,
          rpcUrl: config.rpcUrl,
          sponsorAddress: deps.sponsorAddress,
          sponsorBalanceStroops: await deps.balance(),
          factory: config.policy.factory,
          accountWasmHashes: config.policy.accountWasmHashes,
        },
      };
    }
    if (method === 'GET' && path === '/v1/policy') return { status: 200, body: policyView() };

    if (method === 'GET' && path === '/v1/spend') {
      const assemblies = store.assembliesWithSpend().map((a) => {
        const { recent: _recent, ...summary } = spendFor(a);
        return summary;
      });
      return { status: 200, body: { assemblies, onboardingToday: store.onboardingToday(now()), onboardingKey: ONBOARDING } };
    }
    if (method === 'GET' && segments[0] === 'v1' && segments[1] === 'spend' && segments[2] && segments.length === 3) {
      return { status: 200, body: spendFor(segments[2]) };
    }

    if (method === 'POST' && path === '/v1/sponsor') {
      const result = await sponsor.handle(await readJson(req));
      return { status: result.ok ? 200 : httpStatusFor(result.code), body: result };
    }

    // Same policy, in the request/response shape the Smart Account Kit relayer client speaks.
    // The kit uses it when it deploys a new passkey account.
    if (method === 'POST' && path === '/v1/relay') {
      const body = (await readJson(req)) as Record<string, unknown>;
      const invitation = url.searchParams.get('invitation');
      const result = await sponsor.handle({ ...body, ...(invitation ? { invitation } : {}) });
      if (result.ok) return { status: 200, body: { success: true, hash: result.hash, status: 'confirmed' } };
      return {
        status: httpStatusFor(result.code),
        body: { success: false, message: result.message, code: result.code, hash: result.hash },
      };
    }

    if (method === 'POST' && path === '/v1/invitations') {
      const created = await createInvitation(await readJson(req), {
        networkPassphrase: config.networkPassphrase,
        config: config.policy,
        catalog: deps.catalog,
        accountKeys: deps.accountKeys,
        store,
        allowedOrigins: config.allowedOrigins,
        now: now(),
      });
      return { status: 201, body: { ok: true, ...created } };
    }
    if (segments[0] === 'v1' && segments[1] === 'invitations' && segments[2]) {
      const token = decodeURIComponent(segments[2]);
      if (method === 'GET' && segments.length === 3) {
        return { status: 200, body: { ok: true, ...describeInvitation(token, store, now()) } };
      }
      if (method === 'POST' && segments[3] === 'join' && segments.length === 4) {
        return { status: 201, body: { ok: true, request: recordJoinRequest(token, await readJson(req), store, now()) } };
      }
    }
    if (
      method === 'GET' &&
      segments[0] === 'v1' &&
      segments[1] === 'assemblies' &&
      segments[2] &&
      segments[3] === 'join-requests' &&
      segments.length === 4
    ) {
      return { status: 200, body: { ok: true, requests: store.joinRequests(segments[2]) } };
    }

    return { status: 404, body: { ok: false, code: 'BAD_REQUEST', message: 'No such endpoint.' } };
  }

  return createServer((req, res) => {
    void handle(req, res);
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const origin = req.headers.origin;
    const allowAll = config.allowedOrigins.includes('*');
    if (origin && (allowAll || config.allowedOrigins.includes(origin))) {
      res.setHeader('Access-Control-Allow-Origin', allowAll ? '*' : origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Client-Name, X-Client-Version');
    res.setHeader('Access-Control-Max-Age', '600');
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }

    const send = (status: number, body: unknown) => {
      const text = JSON.stringify(body);
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(text);
    };

    try {
      if (req.method === 'POST') {
        const client = req.socket.remoteAddress ?? 'unknown';
        if (!limiter.allow(client, Date.now())) refuse('RATE_LIMITED', 'Too many requests. Wait a minute and try again.');
      }
      const url = new URL(req.url ?? '/', 'http://localhost');
      const { status, body } = await route(req, url);
      send(status, body);
    } catch (err) {
      if (err instanceof RefusalError) {
        send(httpStatusFor(err.refusal.code), err.refusal);
        return;
      }
      const refusal: Refusal = {
        ok: false,
        code: 'SPONSOR_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Unexpected error.',
      };
      send(503, refusal);
    }
  }
}
