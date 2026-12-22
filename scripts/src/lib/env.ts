import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { rpc } from '@stellar/stellar-sdk';
import { type Chain, withRetry } from 'assembly-sdk';

/** Repository root, whatever directory the script is started from. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';
const DEFAULT_RPC_URL = 'https://soroban-testnet.stellar.org';
const DEFAULT_FRIENDBOT_URL = 'https://friendbot.stellar.org';

export interface Network extends Chain {
  rpcUrl: string;
  friendbotUrl: string;
  explorer: string;
}

/** Reads `KEY=value` lines from the optional `.env` at the repository root. */
function dotenv(): Record<string, string> {
  try {
    const entries = readFileSync(resolve(ROOT, '.env'), 'utf8')
      .split('\n')
      .map((line) => /^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/.exec(line))
      .filter((match): match is RegExpExecArray => match !== null)
      .map((match) => [match[1], match[2]] as const);
    return Object.fromEntries(entries);
  } catch {
    return {};
  }
}

export function network(): Network {
  const file = dotenv();
  const setting = (key: string, fallback: string) => process.env[key] ?? file[key] ?? fallback;
  const networkPassphrase = setting('STELLAR_NETWORK_PASSPHRASE', TESTNET_PASSPHRASE);
  if (networkPassphrase !== TESTNET_PASSPHRASE) {
    throw new Error('These scripts only run on testnet.');
  }
  const rpcUrl = setting('STELLAR_RPC_URL', DEFAULT_RPC_URL);
  return {
    server: new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith('http://') }),
    networkPassphrase,
    rpcUrl,
    friendbotUrl: setting('STELLAR_FRIENDBOT_URL', DEFAULT_FRIENDBOT_URL),
    explorer: 'https://stellar.expert/explorer/testnet',
  };
}

export const txLink = (net: Network, hash: string) => `${net.explorer}/tx/${hash}`;
export const contractLink = (net: Network, id: string) => `${net.explorer}/contract/${id}`;

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const started = Date.now();

/** Progress line with the seconds since the script started. */
export function log(message: string): void {
  const seconds = ((Date.now() - started) / 1000).toFixed(0).padStart(3, ' ');
  console.log(`[${seconds}s] ${message}`);
}

export const elapsedSeconds = () => Math.round((Date.now() - started) / 1000);

export async function latestLedger(net: Network): Promise<number> {
  return (await withRetry('Reading the latest ledger', () => net.server.getLatestLedger()))
    .sequence;
}

/** Waits until the network has closed ledger `target`. */
export async function waitForLedger(net: Network, target: number, why: string): Promise<void> {
  let current = await latestLedger(net);
  if (current >= target) return;
  log(`waiting ${target - current} ledgers (about ${(target - current) * 5}s): ${why}`);
  while (current < target) {
    await sleep(1000);
    current = await latestLedger(net);
  }
}
