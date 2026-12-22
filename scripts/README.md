# Scripts

Testnet only. No key has to be supplied: every account is generated when the script starts
and funded by friendbot.

## `pnpm demo` (from the repository root)

Runs the whole flow with no interaction and prints a table of checks with explorer links.
Exits with a non-zero code if any check fails. Writes `demo-output/latest.json` and
`demo-output/latest.md`.

What it does, in order:

1. Creates and funds its accounts, and issues a test token (`TESTCLP`, a classic asset
   wrapped as a Stellar Asset Contract, no value).
2. Creates an assembly of five members through the factory and funds its treasury.
3. Opens a payment proposal, has the five members vote, queues it, waits and executes it.
4. In parallel: a proposal that is defeated, one that adds a member, one that removes a
   member, and a payment that the treasury can no longer cover once the first one is paid.
5. Shows each rule refusing what it must refuse.

A rejection is shown in one of two ways, and the table says which:

- **failed transaction**: the call was sent and failed on chain, so the refusal has a
  transaction hash. This is possible when the call was acceptable at the moment the
  transaction was built and no longer was when it landed (second vote, second execution,
  overdrawn payment), and for the direct call to the treasury, which the network only
  refuses when it checks signatures.
- **simulation**: the network was asked what the call would do and answered with the error
  code. Nothing was sent, so there is no hash. A call that fails in simulation cannot be
  sent: the network gives it no resources to run with.

The demo assembly votes for 12 ledgers (about 60 s) and waits 6 ledgers (about 30 s).

### After a testnet reset

The demo uses the factory in `deployments/testnet.json`. If that contract is not on the
network, or the WebAssembly files in `deployments/wasm/` are not the ones it was deployed
with, the demo deploys everything again first and rewrites `deployments/testnet.json`. The
new deployer and token issuer keys go to `.env.deploy`, which git ignores.

## Other commands (from `scripts/`)

| Command | What it does |
|---|---|
| `pnpm run deploy` | The demo with a forced fresh deployment. Rewrites `deployments/testnet.json`. |
| `pnpm run build:contracts` | Rebuilds the contracts and copies them to `deployments/wasm/`. Needs Rust and the Stellar CLI. |
| `pnpm run typecheck` | Type-checks the scripts. |

## Settings

Optional, from the environment or a `.env` file at the repository root:
`STELLAR_RPC_URL` (default `https://soroban-testnet.stellar.org`) and
`STELLAR_FRIENDBOT_URL` (default `https://friendbot.stellar.org`). The network passphrase
must be testnet's; anything else is refused.
