import { type ServerType, createAdaptorServer } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { RateLimiter, clientAddress } from './clients.ts';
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

/** Every answer is JSON and none of it may be cached: balances and caps change with each request. */
function reply(c: Context, status: number, body: unknown): Response {
  return c.newResponse(JSON.stringify(body), {
    status: status as 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    refuse('BAD_REQUEST', 'Request body must be JSON.');
  }
}

/** Address of the other end of the connection; absent when the app is called without a socket. */
function socketAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    return undefined;
  }
}

export function buildApp(deps: ServerDeps): Hono {
  const { config, sponsor, store } = deps;
  const limiter = new RateLimiter(config.rateLimitPerMinute);
  const now = deps.now ?? (() => new Date());
  const { limits } = config.policy;
  const allowAll = config.allowedOrigins.includes('*');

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

  // `strict: false`: a trailing slash names the same endpoint.
  const app = new Hono({ strict: false });

  app.use(
    cors({
      origin: allowAll ? '*' : (origin) => (config.allowedOrigins.includes(origin) ? origin : null),
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'X-Client-Name', 'X-Client-Version'],
      maxAge: 600,
    }),
  );

  // Every POST can cost money or storage: count it against the caller before reading the body.
  app.post('*', async (c, next) => {
    const client = clientAddress(socketAddress(c), c.req.header('x-forwarded-for'), config.trustedProxies);
    if (!limiter.allow(client, Date.now())) refuse('RATE_LIMITED', 'Too many requests. Wait a minute and try again.');
    await next();
  });
  app.post(
    '*',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => reply(c, 400, { ok: false, code: 'BAD_REQUEST', message: 'Request body is too large.' } satisfies Refusal),
    }),
  );

  const health = (c: Context) => reply(c, 200, { ok: true, service: 'sponsor', docs: '/v1/policy' });
  app.get('/', health);
  app.get('/health', health);

  app.get('/v1/info', async (c) =>
    reply(c, 200, {
      network: config.networkPassphrase,
      rpcUrl: config.rpcUrl,
      sponsorAddress: deps.sponsorAddress,
      sponsorBalanceStroops: await deps.balance(),
      factory: config.policy.factory,
      accountWasmHashes: config.policy.accountWasmHashes,
      channels: config.channels,
    }),
  );

  app.get('/v1/policy', (c) => reply(c, 200, policyView()));

  app.get('/v1/spend', (c) => {
    const assemblies = store.assembliesWithSpend().map((a) => {
      const { recent: _recent, ...summary } = spendFor(a);
      return summary;
    });
    return reply(c, 200, { assemblies, onboardingToday: store.onboardingToday(now()), onboardingKey: ONBOARDING });
  });
  app.get('/v1/spend/:assembly', (c) => reply(c, 200, spendFor(c.req.param('assembly'))));

  app.post('/v1/sponsor', async (c) => {
    const result = await sponsor.handle(await readJson(c));
    return reply(c, result.ok ? 200 : httpStatusFor(result.code), result);
  });

  // Same policy, in the request/response shape the Smart Account Kit relayer client speaks.
  // The kit uses it when it deploys a new passkey account.
  app.post('/v1/relay', async (c) => {
    const body = (await readJson(c)) as Record<string, unknown>;
    const invitation = c.req.query('invitation');
    const result = await sponsor.handle({ ...body, ...(invitation ? { invitation } : {}) });
    if (result.ok) return reply(c, 200, { success: true, hash: result.hash, status: 'confirmed' });
    return reply(c, httpStatusFor(result.code), { success: false, message: result.message, code: result.code, hash: result.hash });
  });

  app.post('/v1/invitations', async (c) => {
    const created = await createInvitation(await readJson(c), {
      networkPassphrase: config.networkPassphrase,
      config: config.policy,
      catalog: deps.catalog,
      accountKeys: deps.accountKeys,
      store,
      allowedOrigins: config.allowedOrigins,
      now: now(),
    });
    return reply(c, 201, { ok: true, ...created });
  });
  app.get('/v1/invitations/:token', (c) => reply(c, 200, { ok: true, ...describeInvitation(c.req.param('token'), store, now()) }));
  app.post('/v1/invitations/:token/join', async (c) =>
    reply(c, 201, { ok: true, request: recordJoinRequest(c.req.param('token'), await readJson(c), store, now()) }),
  );

  app.get('/v1/assemblies/:governor/join-requests', (c) =>
    reply(c, 200, { ok: true, requests: store.joinRequests(c.req.param('governor')) }),
  );

  // Which transaction created, queued and executed each proposal, kept after the network
  // node has forgotten its events.
  app.get('/v1/assemblies/:governor/transactions', (c) =>
    reply(c, 200, { ok: true, transactions: store.proposalTransactions(c.req.param('governor')) }),
  );

  app.notFound((c) => reply(c, 404, { ok: false, code: 'BAD_REQUEST', message: 'No such endpoint.' } satisfies Refusal));

  app.onError((err, c) => {
    if (err instanceof RefusalError) return reply(c, httpStatusFor(err.refusal.code), err.refusal);
    const refusal: Refusal = {
      ok: false,
      code: 'SPONSOR_UNAVAILABLE',
      message: err instanceof Error ? err.message : 'Unexpected error.',
    };
    return reply(c, 503, refusal);
  });

  return app;
}

/** The app behind a Node HTTP server, not yet listening. */
export function buildServer(deps: ServerDeps): ServerType {
  return createAdaptorServer({ fetch: buildApp(deps).fetch });
}
