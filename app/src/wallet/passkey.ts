import { startAuthentication } from '@simplewebauthn/browser';
import { IndexedDBStorage, SmartAccountKit } from 'smart-account-kit';
import { brand } from '../brand';
import { config } from '../config';
import { sponsorApi } from '../sponsor/api';
import type { Signer } from './types';

/**
 * Passkey smart accounts through Smart Account Kit (OpenZeppelin smart account contracts).
 * The kit is unaudited integration software; see the "how to verify" page for what that
 * means here. Account creation and every later call go through our sponsor service, so
 * the person never needs XLM.
 */

/** Rule 0 is the account's default rule: the passkey that created it. */
const DEFAULT_RULE = [0];

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

function makeKit(invitation?: string): SmartAccountKit {
  return new SmartAccountKit({
    rpcUrl: config.rpcUrl,
    networkPassphrase: config.networkPassphrase,
    accountWasmHash: config.accountWasmHash,
    webauthnVerifierAddress: config.webauthnVerifier,
    storage: new IndexedDBStorage(),
    rpName: brand.name,
    relayerUrl: sponsorApi.relayUrl(invitation),
    indexerUrl: false,
  });
}

export async function passkeysAvailable(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

function signerFor(kit: SmartAccountKit): Signer {
  const address = kit.contractId;
  const credentialId = kit.credentialId;
  if (!address || !credentialId) throw new Error('The passkey account is not connected.');
  return {
    kind: 'passkey',
    address,
    signAuth: (entry, validUntilLedger) =>
      kit.signAuthEntry(entry, { contextRuleIds: DEFAULT_RULE, expiration: validUntilLedger }),
    prove: async (challenge) => {
      const assertion = await startAuthentication({
        optionsJSON: {
          challenge: toBase64Url(challenge),
          userVerification: 'required',
          allowCredentials: [{ id: credentialId, type: 'public-key' }],
        },
      });
      return {
        type: 'webauthn',
        authenticatorData: assertion.response.authenticatorData,
        clientDataJSON: assertion.response.clientDataJSON,
        signature: assertion.response.signature,
      };
    },
  };
}

/** Reconnect the account created earlier in this browser, without prompting. */
export async function restorePasskey(): Promise<Signer | null> {
  try {
    const kit = makeKit();
    const restored = await kit.connectWallet();
    return restored ? signerFor(kit) : null;
  } catch {
    return null;
  }
}

/**
 * Create a passkey and deploy its smart account. The deployment is paid by the sponsor:
 * from the assembly's budget when an invitation is given, from the onboarding allowance
 * otherwise.
 */
export async function createPasskeyAccount(
  displayName: string,
  invitation?: string,
): Promise<{ signer: Signer; hash: string }> {
  const kit = makeKit(invitation);
  const created = await kit.createWallet(brand.name, displayName, { autoSubmit: true });
  const submit = created.submitResult;
  if (!submit?.success) {
    throw new Error(submit ? submit.error.message : 'The account was not deployed.');
  }
  return { signer: signerFor(kit), hash: submit.hash };
}

export async function forgetPasskey() {
  await makeKit().disconnect();
}
