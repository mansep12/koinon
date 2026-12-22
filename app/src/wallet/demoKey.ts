import { Keypair, authorizeEntry } from '@stellar/stellar-sdk';
import { config } from '../config';
import type { Signer } from './types';

/**
 * Fallback for browsers without passkeys: a test key generated in this browser and kept
 * in localStorage. Anyone with access to this browser profile can use it, which is why
 * the UI labels it as a demo key and why it only ever exists on testnet.
 */
const STORAGE_KEY = 'demo-key/v1';

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

function signerFor(keypair: Keypair): Signer {
  return {
    kind: 'demo',
    address: keypair.publicKey(),
    signAuth: (entry, validUntilLedger) => authorizeEntry(entry, keypair, validUntilLedger, config.networkPassphrase),
    prove: async (challenge) => ({ type: 'ed25519', signature: toBase64(keypair.sign(challenge)) }),
  };
}

export function restoreDemoKey(): Signer | null {
  try {
    const secret = localStorage.getItem(STORAGE_KEY);
    return secret ? signerFor(Keypair.fromSecret(secret)) : null;
  } catch {
    return null;
  }
}

/**
 * Create the key and the testnet account behind it. A `G...` address can only sign
 * contract authorisations once its account exists, so friendbot creates it.
 */
export async function createDemoKey(): Promise<Signer> {
  const keypair = Keypair.random();
  const res = await fetch(`${config.friendbotUrl}?addr=${keypair.publicKey()}`);
  if (!res.ok) throw new Error(`Friendbot answered HTTP ${res.status}`);
  localStorage.setItem(STORAGE_KEY, keypair.secret());
  return signerFor(keypair);
}

export function forgetDemoKey() {
  localStorage.removeItem(STORAGE_KEY);
}
