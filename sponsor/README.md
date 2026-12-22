# Fee sponsorship service

A small HTTP service that pays the network fee of the transactions members make, so that
nobody needs to hold XLM to propose or vote. It is our own service with its own funded
testnet account, not a third-party relayer.

It never holds a member's key and never authorises anything on a member's behalf. A member
signs only the authorisation entry of their own call (with a passkey smart account or a
key); the service wraps that call in a transaction whose source is the sponsor's account,
signs the envelope and submits it. A request whose authorisation would have to come from
the sponsor's own account is refused.

Testnet only: the service refuses to start on another network.

## Run

```bash
pnpm install
pnpm --filter sponsor dev      # http://localhost:8787, restarts on change
pnpm --filter sponsor start    # the same, without the watcher
pnpm --filter sponsor test     # policy, invitations and HTTP tests (no network needed)
```

With no configuration it generates a testnet key in `sponsor/data/sponsor-key.json`
(ignored by git, file mode 600), funds it from friendbot and reads the factory address from
`deployments/testnet.json`. Every setting is an environment variable, documented in
[`.env.example`](.env.example).

## What it pays for

| Request | Condition | Charged to |
| --- | --- | --- |
| `propose_payment`, `propose_add_member`, `propose_remove_member`, `cast_vote` on a governor | The governor was created by the factory. The first argument (proposer or voter) is the only signer of every authorisation entry, each entry's root call is this same call, and that address is a member according to the assembly's membership contract, read from the chain. | The assembly's monthly budget and the member's daily allowance |
| `queue`, `execute` on a governor | The governor was created by the factory. Anyone may ask. | The assembly's monthly budget |
| `create_assembly` on the factory | It is the configured factory. | The daily onboarding allowance |
| Creation of a passkey smart account | The account code is one of the allowed WASM hashes and the deployer authorised it. With a valid invitation it is charged to the inviting assembly. | The inviting assembly's budget, or the daily onboarding allowance |

Anything else is refused. `GET /v1/policy` returns the same list with the configured
limits, so the page can be checked against the running service.

### Limits

- Operations per member per day (`SPONSOR_DAILY_OPS_PER_MEMBER`, default 30).
- XLM per assembly per calendar month, UTC (`SPONSOR_MONTHLY_BUDGET_XLM`, default 100).
- New accounts and assemblies per day outside an assembly's budget
  (`SPONSOR_ONBOARDING_PER_DAY`, default 60).
- XLM per transaction (`SPONSOR_MAX_FEE_XLM`, default 20).
- POST requests per minute per IP address (`SPONSOR_RATE_LIMIT_PER_MINUTE`, default 60).

The fee is reserved against the budget before the transaction is sent and settled with the
fee the network actually charged. A transaction that fails on chain still cost a fee and is
counted.

### Refusals

Every refusal is JSON `{ ok: false, code, message }` with one of these codes:

| Code | HTTP | Meaning |
| --- | --- | --- |
| `BAD_REQUEST` | 400 | The body is not `{ func, auth }` in base64 XDR, or is too large. |
| `UNSUPPORTED_OPERATION` | 403 | Not a contract call or an account creation. |
| `UNKNOWN_CONTRACT` | 403 | The contract is neither the factory nor an assembly it created. |
| `FUNCTION_NOT_ALLOWED` | 403 | The function is not in the list above. |
| `SOURCE_ACCOUNT_AUTH` | 403 | An authorisation entry would be signed by the sponsor's own account. |
| `AUTH_MISMATCH` | 403 | The signer is not the member named in the call, or an entry authorises a different call. |
| `NOT_MEMBER` | 403 | The signer is not a member of that assembly. |
| `INVITATION_INVALID` | 403 | Unknown, expired or used-up invitation. |
| `INVITATION_PROOF_INVALID` | 403 | The inviter's signature does not verify, or was used before. |
| `DAILY_CAP` | 429 | The member used today's operations. |
| `BUDGET_EXHAUSTED` | 429 | The assembly used this month's budget. |
| `ONBOARDING_CAP` | 429 | Today's onboarding allowance is used up. |
| `RATE_LIMITED` | 429 | Too many requests from one address. |
| `FEE_TOO_HIGH` | 422 | The transaction costs more than the per-transaction limit. |
| `SIMULATION_FAILED` | 422 | The network would reject the call; `contractError` carries the contract's code. |
| `TX_FAILED` | 422 | Sent, but failed or was not confirmed; `hash` is included. |
| `SPONSOR_UNAVAILABLE` | 503 | The RPC node or the sponsor account is not usable right now. |

`test/policy.test.ts` has at least one test per refusal.

## Endpoints

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Liveness. |
| `GET /v1/info` | Network, sponsor address and balance, factory. |
| `GET /v1/policy` | What is paid for, limits, refusal codes. |
| `GET /v1/spend` | Spend per assembly this month. Public. |
| `GET /v1/spend/:assembly` | Spend, remaining budget, operations per member today, and the last 50 sponsored transactions with hashes. Public. |
| `POST /v1/sponsor` | `{ func, auth[], invitation? }` in base64 XDR. Returns `{ ok: true, hash, ledger, feeStroops, returnValue }` or a refusal. |
| `POST /v1/relay[?invitation=]` | The same policy in the request and response shape of the Smart Account Kit relayer client, which the kit uses to deploy a new passkey account. |
| `POST /v1/invitations` | A member creates an invitation: `{ assembly, inviter, nonce, expiresAt, maxUses?, proof }`. The proof is the inviter's signature (ed25519 key, or a WebAuthn assertion checked against the passkey stored in their smart account on chain) over the invitation. |
| `GET /v1/invitations/:token` | Whether an invitation is still valid and for which assembly. |
| `POST /v1/invitations/:token/join` | A newcomer leaves `{ address, alias }` for the members to see. |
| `GET /v1/assemblies/:governor/join-requests` | Those notes. The alias is self-declared and unverified. |

Invitations and join requests are convenience data kept by this service, not on chain.
Joining an assembly still takes a proposal and a vote.

## State

`SPONSOR_DATA_DIR/state.json`, rewritten atomically: spend per assembly and month,
operations per member and day, invitations (stored by the hash of their token), join
requests and a log of the last 2,000 sponsored transactions. Deleting the file resets the
counters; it does not affect anything on chain.

## Hosting (prepared, not performed)

Nothing has been deployed. To host it:

- Any host that runs Node 22.12 or later with a **persistent disk** and **one instance**:
  a small VM, or a container platform with a volume. One instance, because the service
  orders its transactions through one account's sequence number and keeps its counters in
  one file. Running several would need a shared store and one sponsor account per instance.
- Build and start: `pnpm install --frozen-lockfile` at the repository root, then
  `pnpm --filter sponsor start`. The service reads `deployments/testnet.json` from the
  repository, so deploy the repository, not only this folder (or set `SPONSOR_FACTORY`).
- Environment: `SPONSOR_SECRET` (the sponsor account's secret key, set in the host's secret
  store, never in a file in the repository), `SPONSOR_DATA_DIR` pointing at the persistent
  disk, `SPONSOR_ALLOWED_ORIGINS` set to the app's origin (it is also the origin accepted
  in passkey-signed invitations), `SPONSOR_PORT` if the host assigns one. The rest have
  working defaults.
- Put it behind HTTPS. The app's `VITE_SPONSOR_URL` must point at it.
- Fund the sponsor account on testnet (friendbot gives 10,000 test XLM; the service asks
  friendbot itself when its account does not exist).

## Known limits

- One process, one account: requests are handled one at a time.
- The rate limit is per IP address and in memory; behind a proxy it needs the proxy's
  forwarded address, which is not read today.
- Membership is read from the chain with a three-second cache.
- Spend counters are per calendar month and per day in UTC.
- On testnet, carrying out a membership change cost 12.5 XLM in a measured run
  (22 Dec 2026, transaction `8b090b8e548ff52e5502e7e6a95b4de54190ddb8379c48942213e1da3962803b`),
  which is why the per-transaction limit defaults to 20 XLM. See `docs/status/app.md`.
