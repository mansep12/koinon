# Web app

The member-facing app: a phone-first site in Spanish and English where an assembly sees
its treasury, proposes payments and membership changes, votes, and pays what was approved.
Members sign with a passkey (a smart account on Stellar); fees are paid by the
[sponsor service](../sponsor/README.md).

The product's name and tagline are read from `brand.json` at the repository root and
appear nowhere else in this folder.

## Run

```bash
pnpm install
pnpm --filter app dev          # http://localhost:5173
```

With no configuration the app runs on a **simulated chain** kept in the browser. Every
screen says so, simulated transactions are labelled and have no explorer links, and
nothing touches a network. It exists so the app can be tried and developed without
contracts or a sponsor.

To run against **testnet**, start the sponsor and set `VITE_CHAIN=testnet`:

```bash
pnpm --filter sponsor dev
```

```bash
VITE_CHAIN=testnet pnpm --filter app dev
```

Contract addresses come from `deployments/testnet.json`. The variables are documented in
[`.env.example`](.env.example); copy it to `app/.env.local` to keep them.

## Checks

```bash
pnpm --filter app typecheck
pnpm --filter app test         # unit tests: amounts, and the rules of the simulated chain
pnpm --filter app build        # static site in app/dist
pnpm --filter app e2e          # browser tests, see below
```

The browser tests need Chromium once: `pnpm --filter app exec playwright install chromium`.

- `e2e/flow.spec.ts` drives the whole flow at phone width: create an assembly, add test
  funds, propose a payment, vote, wait for the vote and the waiting period, pay. By default
  it runs against the simulated chain and needs only `pnpm --filter app dev`.
- With `E2E_CHAIN=testnet` (app and sponsor running against testnet) it uses two browser
  profiles: the founder creates the assembly, a second person joins through the invitation
  link from another profile, is voted in, and votes on a payment. `E2E_FOUNDER` and
  `E2E_SECOND` choose `passkey` or `demo` for each. Passkeys come from Chromium's virtual
  authenticator: real P-256 keys and signatures, with the fingerprint gesture answered
  automatically. A run takes four to five minutes and spends test XLM from the sponsor.
- `e2e/lab.spec.ts` checks the plumbing alone (passkey account, sponsored call) against a
  stand-in contract; it needs the sponsor started with `SPONSOR_LAB_ALLOW`, see
  `sponsor/.env.example`.

## How it is put together

```
src/
  brand.ts            name and tagline, from ../brand.json
  config.ts           public runtime configuration (VITE_* variables)
  chain/
    types.ts          ChainClient: everything the pages need from the chain
    mock.ts           simulated chain in localStorage, same rules as the contracts
    real.ts           testnet: reads through packages/sdk, writes through the sponsor
    index.ts          picks one of the two from VITE_CHAIN
  wallet/             passkey smart account, demo key, session
  sponsor/api.ts      client of the sponsor service
  lib/                formatting, countdowns, invitations, small local storage
  i18n/               es.ts (source), en.ts, provider with the language switch
  components/         signs, route strip, tally, shell, account form
  pages/              one file per screen
  styles/app.css      the whole stylesheet
```

Pages only use the `ChainClient` interface. Switching between the simulation and the real
contracts is the one line in `chain/index.ts`, driven by `VITE_CHAIN`.

Three ways to sign, always labelled in the interface:

- **Passkey**: a smart account (OpenZeppelin account contracts through Smart Account Kit)
  controlled by a passkey on the device. The sponsor pays for creating it.
- **Demo key**: for browsers without passkeys. A test key generated in the browser and kept
  in `localStorage` without protection. Testnet only.
- **Simulated identity**: only in the simulated chain.

## Hosting (prepared, not performed)

Nothing has been deployed. The app is a static site:

- Build with `pnpm install --frozen-lockfile` at the repository root, then
  `pnpm --filter app build`. Output: `app/dist`. The build needs the whole repository
  (it reads `brand.json`, `packages/sdk` and `deployments/testnet.json`).
- Set the `VITE_*` variables **at build time**: at least `VITE_CHAIN=testnet` and
  `VITE_SPONSOR_URL=https://<the sponsor's address>`.
- Serve `app/dist` from any static host, with every unknown path answering `index.html`
  (single-page app fallback), since routes such as `/a/<address>` and `/unirse/<token>`
  are resolved in the browser.
- Serve it over HTTPS on its final domain from the start. A passkey is bound to the domain
  it was created on: accounts created on one domain cannot sign on another.
- Tell the sponsor about the app's origin (`SPONSOR_ALLOWED_ORIGINS`).

## Known limits

- Passkeys were exercised with Chromium's virtual authenticator, not with a fingerprint
  reader on a physical phone. See `docs/status/app.md` for what was run.
- A passkey account lives on the device that created it. Signing in from a second device,
  and recovering an account when a phone is lost, are not built.
- Smart Account Kit is unaudited integration software (its authors say so).
- Names of people are typed by themselves, kept by the sponsor service or in the browser,
  and never verified.
- Transaction hashes on the proposal page come from the RPC node's recent events (about a
  week). For older proposals the app asks the sponsor service, which records them while
  the node has them. A proposal the sponsor never saw shows its data without the hashes.
- The JavaScript bundle is about 330 kB gzipped, most of it the Stellar SDK.
