import { defineConfig } from '@playwright/test';

/**
 * End-to-end checks in a real Chromium at phone width.
 *
 *  - `flow.spec.ts` runs the whole product flow. By default against the simulated chain
 *    (`pnpm --filter app dev`). With E2E_CHAIN=testnet it runs against testnet: start the
 *    sponsor and the app with VITE_CHAIN=testnet first. Passkeys come from a virtual
 *    authenticator (Chrome DevTools Protocol, WebAuthn domain): real P-256 keys and
 *    signatures, with the fingerprint gesture answered automatically.
 *  - `lab.spec.ts` is the plumbing check against a stand-in contract (testnet only).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.APP_URL ?? 'http://localhost:5173',
    viewport: { width: 390, height: 844 },
    locale: 'es-CL',
  },
});
