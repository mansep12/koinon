/**
 * Runtime configuration. Everything here is public: it ships to the browser.
 * See app/.env.example for the variables.
 */
const env = import.meta.env;

export type ChainMode = 'mock' | 'testnet';

export const config = {
  /** `mock` runs against a simulated chain kept in this browser; `testnet` uses the deployed contracts. */
  chainMode: (env.VITE_CHAIN === 'testnet' ? 'testnet' : 'mock') as ChainMode,
  rpcUrl: env.VITE_RPC_URL ?? 'https://soroban-testnet.stellar.org',
  networkPassphrase: env.VITE_NETWORK_PASSPHRASE ?? 'Test SDF Network ; September 2015',
  sponsorUrl: (env.VITE_SPONSOR_URL ?? 'http://localhost:8787').replace(/\/+$/, ''),
  explorerUrl: (env.VITE_EXPLORER_URL ?? 'https://stellar.expert/explorer/testnet').replace(/\/+$/, ''),
  friendbotUrl: env.VITE_FRIENDBOT_URL ?? 'https://friendbot.stellar.org',
  /** Smart account code (stellar-accounts v0.8.0) and WebAuthn verifier, as deployed on testnet. */
  accountWasmHash: env.VITE_ACCOUNT_WASM_HASH ?? 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1',
  webauthnVerifier: env.VITE_WEBAUTHN_VERIFIER ?? 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F',
  /** Overrides for `deployments/testnet.json`, for running against a private test deployment. */
  factoryOverride: (env.VITE_FACTORY as string | undefined) || undefined,
  showcaseOverride: (env.VITE_SHOWCASE as string | undefined) || undefined,
  /** Token of assemblies created in the app. Default: the native asset contract, fundable from friendbot. */
  newAssemblyToken: (env.VITE_NEW_ASSEMBLY_TOKEN as string | undefined) || undefined,
  /** Development page that exercises passkey signing and fee sponsorship against a stand-in contract. */
  labEnabled: env.DEV || env.VITE_LAB === '1',
} as const;

export const explorer = {
  tx: (hash: string) => `${config.explorerUrl}/tx/${hash}`,
  contract: (id: string) => `${config.explorerUrl}/contract/${id}`,
  account: (id: string) => `${config.explorerUrl}/account/${id}`,
  address: (id: string) => (id.startsWith('C') ? explorer.contract(id) : explorer.account(id)),
};
