import type { Page } from '@playwright/test';

/**
 * Attach a virtual platform authenticator to the page, so `navigator.credentials` creates
 * and uses real P-256 passkeys without a fingerprint reader. Signatures are genuine; only
 * the user-verification gesture is automatic.
 */
export async function addVirtualAuthenticator(page: Page) {
  const client = await page.context().newCDPSession(page);
  await client.send('WebAuthn.enable');
  const { authenticatorId } = await client.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { client, authenticatorId };
}
