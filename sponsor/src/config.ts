import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Keypair } from '@stellar/stellar-sdk';
import type { PolicyConfig } from './policy.ts';

const here = dirname(fileURLToPath(import.meta.url));
export const packageDir = resolve(here, '..');
export const repoRoot = resolve(packageDir, '..');

const STROOPS_PER_XLM = 10_000_000n;
export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';

/** Smart account code from stellar-accounts v0.8.0, as uploaded to testnet by the Smart Account Kit maintainers. */
export const DEFAULT_ACCOUNT_WASM_HASH = 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1';

export interface Config {
  port: number;
  rpcUrl: string;
  networkPassphrase: string;
  dataDir: string;
  allowedOrigins: string[];
  /** Requests per minute per client address on the paying endpoints. */
  rateLimitPerMinute: number;
  /**
   * Reverse proxies between the internet and this service that add the caller's address to
   * `X-Forwarded-For`. 0 means clients connect directly and the header is ignored.
   */
  trustedProxies: number;
  /** Channel accounts: how many transactions can be on their way at the same time. */
  channels: number;
  deploymentsFile: string;
  policy: PolicyConfig;
}

function loadEnvFiles() {
  for (const file of [resolve(repoRoot, '.env'), resolve(packageDir, '.env')]) {
    if (existsSync(file)) process.loadEnvFile(file);
  }
}

function xlm(name: string, fallback: string): bigint {
  const raw = process.env[name] ?? fallback;
  const [whole, frac = ''] = raw.split('.');
  return BigInt(whole || '0') * STROOPS_PER_XLM + BigInt((frac + '0000000').slice(0, 7));
}

function int(name: string, fallback: number): number {
  const n = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer`);
  return n;
}

function list(name: string, fallback: string): string[] {
  return (process.env[name] ?? fallback)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** One createAccount operation per channel must fit in a single transaction. */
const MAX_CHANNELS = 50;

function channelCount(): number {
  const n = int('SPONSOR_CHANNELS', 4);
  if (n < 1 || n > MAX_CHANNELS) throw new Error(`SPONSOR_CHANNELS must be between 1 and ${MAX_CHANNELS}`);
  return n;
}

export function loadConfig(): Config {
  loadEnvFiles();
  const networkPassphrase = process.env.STELLAR_NETWORK_PASSPHRASE ?? TESTNET_PASSPHRASE;
  if (networkPassphrase !== TESTNET_PASSPHRASE && process.env.SPONSOR_ALLOW_NON_TESTNET !== 'yes') {
    throw new Error('This service is set up for testnet only. Refusing to start on another network.');
  }
  const deploymentsFile = resolve(packageDir, process.env.DEPLOYMENTS_FILE ?? '../deployments/testnet.json');
  const deployments = readDeployments(deploymentsFile);

  return {
    port: int('SPONSOR_PORT', 8787),
    rpcUrl: process.env.STELLAR_RPC_URL ?? 'https://soroban-testnet.stellar.org',
    networkPassphrase,
    dataDir: resolve(packageDir, process.env.SPONSOR_DATA_DIR ?? 'data'),
    allowedOrigins: list('SPONSOR_ALLOWED_ORIGINS', '*'),
    rateLimitPerMinute: int('SPONSOR_RATE_LIMIT_PER_MINUTE', 60),
    trustedProxies: int('SPONSOR_TRUSTED_PROXIES', 0),
    channels: channelCount(),
    deploymentsFile,
    policy: {
      limits: {
        dailyOpsPerMember: int('SPONSOR_DAILY_OPS_PER_MEMBER', 30),
        monthlyBudgetStroops: xlm('SPONSOR_MONTHLY_BUDGET_XLM', '100'),
        onboardingPerDay: int('SPONSOR_ONBOARDING_PER_DAY', 60),
        maxFeeStroops: xlm('SPONSOR_MAX_FEE_XLM', '20'),
      },
      factory: process.env.SPONSOR_FACTORY ?? deployments?.factory ?? null,
      accountWasmHashes: list('SPONSOR_ACCOUNT_WASM_HASHES', DEFAULT_ACCOUNT_WASM_HASH).map((h) => h.toLowerCase()),
      labAllow: list('SPONSOR_LAB_ALLOW', '').map((pair) => {
        const [contract, fn] = pair.split(':');
        if (!contract || !fn) throw new Error('SPONSOR_LAB_ALLOW entries look like <contract>:<function>');
        return { contract, fn };
      }),
    },
  };
}

/** The contracts session writes this file. Until it exists the sponsor knows no assembly. */
/** Reads the factory address from `deployments/testnet.json` (`factory.contractId`), if the file exists. */
export function readDeployments(file: string): { factory?: string } | null {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { factory?: { contractId?: unknown } };
    const id = parsed.factory?.contractId;
    return { factory: typeof id === 'string' ? id : undefined };
  } catch {
    return null;
  }
}

/**
 * The sponsor's own key. From SPONSOR_SECRET when set; otherwise a key generated once
 * and kept in the data directory (ignored by git), which is enough for local testnet use.
 */
export function loadOrCreateKeypair(config: Config): { keypair: Keypair; generated: boolean } {
  if (process.env.SPONSOR_SECRET) {
    return { keypair: Keypair.fromSecret(process.env.SPONSOR_SECRET), generated: false };
  }
  const file = resolve(config.dataDir, 'sponsor-key.json');
  if (existsSync(file)) {
    const { secret } = JSON.parse(readFileSync(file, 'utf8')) as { secret: string };
    return { keypair: Keypair.fromSecret(secret), generated: false };
  }
  const keypair = Keypair.random();
  mkdirSync(config.dataDir, { recursive: true });
  writeFileSync(file, JSON.stringify({ publicKey: keypair.publicKey(), secret: keypair.secret() }, null, 1), {
    mode: 0o600,
  });
  return { keypair, generated: true };
}
