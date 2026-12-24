# AGENTS.md

Facts and commands for anyone, person or tool, working in this repository.

## What this is

A community treasury on Stellar testnet: members vote on each payment and a contract pays
only what passed. Four Soroban contracts, a TypeScript client, a one-command demo, a fee
sponsorship service and a web app. Overview and evidence: [`README.md`](README.md).
Specification: [`docs/SPEC.md`](docs/SPEC.md).

## Requirements

| Tool | Version | Needed for |
|---|---|---|
| Node | 22.13 or later | everything in TypeScript |
| pnpm | 12 | install and scripts |
| Rust | 1.100.1 (pinned in `contracts/rust-toolchain.toml`) | contract tests only |
| Stellar CLI | 30.0.1 | rebuilding the contracts only |

No wallet, browser extension, API key or secret is needed for any command below. The demo
and the sponsor generate their own testnet keys and fund them from friendbot.

## Commands

Run from the repository root.

| Command | What it does | Network | Typical time |
|---|---|---|---|
| `pnpm install` | Installs every workspace package | npm registry | under 1 min |
| `pnpm demo` | Full flow and 17 refusals on testnet; prints a PASS/FAIL table; exits non-zero on failure; writes `demo-output/latest.json` | Stellar testnet RPC, friendbot | about 216 s |
| `pnpm run test:contracts` | `cargo test` in `contracts/`: 137 tests | crates.io on first run | a few minutes on first run |
| `pnpm run test:ts` | SDK (28), sponsor (103) and app (18) unit tests | none | under 1 min |
| `pnpm run typecheck` | Type-checks every TypeScript package | none | under 1 min |
| `pnpm dev:sponsor` | Starts the sponsor on port 8787 | Stellar testnet | stays running |
| `pnpm dev:app:testnet` | Starts the app on port 5173 against testnet; needs the sponsor | Stellar testnet | stays running |
| `pnpm dev:app` | Starts the app on a simulated chain in the browser | none | stays running |
| `pnpm --filter app build` | Production build of the app | none | under 1 min |
| `pnpm --filter app e2e` | Browser tests; run `npx playwright install chromium` once | none (simulated chain) | about 2 min |
| `scripts/build-contracts.sh` | Rebuilds the contracts into `deployments/wasm/` | crates.io | a few minutes |
| `pnpm --filter ./scripts run deploy` | Fresh deployment; rewrites `deployments/testnet.json` | Stellar testnet | about 4 min |

`cargo build --target wasm32v1-none` does not work with soroban-sdk 30; use
`scripts/build-contracts.sh`, which calls `stellar contract build`.

## Layout

| Path | Content |
|---|---|
| `contracts/membership`, `governor`, `treasury`, `factory` | The contracts |
| `contracts/tests` | Integration tests: `lifecycle.rs`, `rejections.rs`, `authorization.rs`, `factory.rs` |
| `contracts/vendor/stellar-governance` | OpenZeppelin governance v0.8.0, source unmodified |
| `packages/sdk` | `assembly-sdk`, the TypeScript client |
| `scripts` | `src/demo.ts`, `src/flow.ts` |
| `sponsor` | Fee sponsorship service |
| `app` | Web app |
| `deployments/testnet.json` | Contract IDs, WebAssembly hashes, deploy transactions |
| `deployments/wasm` | Compiled contracts, as deployed |
| `docs/status` | What was run and observed, with transaction hashes |
| `docs/entrega` | Need, prior art and legal limits, with sources |

## Deployed on testnet

- Factory: `CDB334WIEA4MPHZIXBKRQUY6PBWC34YG4ONEOOHCE7HLHJPUROMKTWQT`
- Showcase governor: `CBW4EW2NW7V4NEJVDXI5ER32GD32JUYZMSSLISYBUGZBTT5O7RNC5DX2`
- Showcase membership: `CAVJSSZKSU5ZBXXYCOUPW5UI3HI3Q4NMBLMW7WJTKHB3SKOYHZJGEL6O`
- Showcase treasury: `CBKTA4UQP6H4R57SMX7ZUFZGIX5VRWKEEVN3GWVUVF4YR2HXRQ4U3HWS`
- Test token: `CCIUCZXEQ5G2P3QH3WMJO245UF2CTXMT4F76L6NBMDSDS4WSC5BTDZQ5`

If testnet has been reset, `pnpm demo` notices that the factory is gone, deploys
everything again from `deployments/wasm/` and continues.

## What is simulated

- The demo's token is a test token it issues itself. Testnet USDC is not used.
- 13 of the demo's 17 refusals are RPC simulations; 4 are failed transactions on chain.
- The passkey flow was run only with a virtual authenticator, not on a physical phone.
- `pnpm dev:app` without `VITE_CHAIN=testnet` runs on a simulated chain in the browser.
- There is no hosted demo and no mainnet deployment.

The full list is in the README, section "What is simulated or not done".

## Conventions

- Testnet only. Never write a secret into a tracked file; `.env*` files are git-ignored
  and `.env.example` files document every variable.
- The display name comes only from `brand.json`. Identifiers are neutral.
- Contract error codes are stable and documented in `packages/sdk/README.md`.
- `cargo fmt --all --check` and `cargo clippy --all-targets -- -D warnings` are clean in
  `contracts/`; keep them clean.
