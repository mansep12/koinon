# Fee sponsorship service

A small HTTP service that pays the network fee of the transactions members make, so that
nobody needs to hold XLM to propose or vote. It is our own service with its own funded
testnet account, not a third-party relayer.

It never holds a member's key and never authorises anything on a member's behalf. A member
signs only the authorisation entry of their own call (with a passkey smart account or a
key); the service wraps that call in a transaction, pays its fee from the sponsor's account
and submits it. The service signs envelopes only. A request whose authorisation would have
to come from the account that sends the transaction is refused.

Testnet only: the service refuses to start on another network.

## Run

```bash
pnpm install
pnpm --filter sponsor dev      # http://localhost:8787, restarts on change
pnpm --filter sponsor start    # the same, without the watcher
pnpm --filter sponsor test     # policy, invitations and HTTP tests (no network needed)
```

It is built on [Hono](https://hono.dev) and keeps its state in SQLite through Node's own
`node:sqlite`, so there is nothing to compile and no database to install.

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
- POST requests per minute per caller (`SPONSOR_RATE_LIMIT_PER_MINUTE`, default 60). See
  "Who is calling" below.

The fee is reserved against the budget before the transaction is sent and settled with the
fee the network actually charged. A transaction that fails on chain still cost a fee and is
counted. Every cap is checked and taken in one step, so requests that arrive together
cannot go past a cap between them.

### Who is calling

The rate limit counts per address: an IPv4 address, or a whole IPv6 /64. Connected
directly, that is the address of the connection. Behind a reverse proxy the connection
belongs to the proxy and every caller would share one allowance, so set
`SPONSOR_TRUSTED_PROXIES` to the number of proxies in front of the service (1 for one load
balancer). The caller is then read from `X-Forwarded-For`, counting that many entries from
the right; anything further left was written by the caller and is ignored. With the
default, 0, the header is not read at all.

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

## Several transactions at once

A Stellar account sends one transaction at a time, in the order of its sequence number.
With a single account every member would wait for whoever came first, in every assembly.
The service keeps a few channel accounts (`SPONSOR_CHANNELS`, default 4): each transaction
has a free channel as its source, which gives the sequence number, and is wrapped in a fee
bump signed by the sponsor account, which pays. So the sponsor account is still the only
one that spends, and `GET /v1/info` still names the one account to look at.

- The channel keys are derived from the sponsor's secret (HMAC-SHA256 of the secret seed
  and the channel number). There is nothing else to store or back up.
- Missing channel accounts are created at start, in one transaction, with 1 XLM each: the
  minimum balance of an empty account. They never pay a fee.
- Not everything can go at once. A transaction is prepared against the ledger as it is at
  that moment, and fails on chain if another one changes what it reads first. Votes do not
  have that problem between them, apart from storage rent that moves with the votes just
  before; so the votes of different members are sent together, with three times the
  simulated resource fee on offer (what is not used is refunded). Everything else that
  touches one contract (proposing, queueing, executing, creating an assembly) is sent one
  after another, in arrival order; different assemblies do not wait for each other.
- A request that repeats one still on its way waits for it, is simulated against its result
  and is refused at no cost, instead of failing on chain.

Measured on testnet on 24 Dec 2026 with 4 channels: five members voting on one proposal at
the same moment were all confirmed in 9.4 s, four in ledger 6413142 and one in 6413143;
one at a time takes about 5 s each.

## Endpoints

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Liveness. |
| `GET /v1/info` | Network, sponsor address and balance, factory, number of channels. |
| `GET /v1/policy` | What is paid for, limits, refusal codes. |
| `GET /v1/spend` | Spend per assembly this month. Public. |
| `GET /v1/spend/:assembly` | Spend, remaining budget, operations per member today, and the last 50 sponsored transactions with hashes. Public. |
| `POST /v1/sponsor` | `{ func, auth[], invitation? }` in base64 XDR. Returns `{ ok: true, hash, ledger, feeStroops, returnValue }` or a refusal. |
| `POST /v1/relay[?invitation=]` | The same policy in the request and response shape of the Smart Account Kit relayer client, which the kit uses to deploy a new passkey account. |
| `POST /v1/invitations` | A member creates an invitation: `{ assembly, inviter, nonce, expiresAt, maxUses?, proof }`. The proof is the inviter's signature (ed25519 key, or a WebAuthn assertion checked against the passkey stored in their smart account on chain) over the invitation. |
| `GET /v1/invitations/:token` | Whether an invitation is still valid and for which assembly. |
| `POST /v1/invitations/:token/join` | A newcomer leaves `{ address, alias }` for the members to see. |
| `GET /v1/assemblies/:governor/join-requests` | Those notes. The alias is self-declared and unverified. |
| `GET /v1/assemblies/:governor/transactions` | The transaction that created, queued and executed each proposal: `{ proposal, step, hash, ledger }`. Public. |

Invitations and join requests are convenience data kept by this service, not on chain.
Joining an assembly still takes a proposal and a vote.

### Proposal transactions

The contracts announce each step of a proposal with an event that carries the transaction
hash, and a network node keeps about a week of events. After that the app could no longer
link a proposal to its transactions. The service reads those events every 30 seconds, for
every assembly of the factory and whoever paid for the transaction, and keeps the hashes.
The app asks the node first and this record only for what the node no longer has.

The record is a list of pointers, not evidence: each hash is checked by opening it in an
explorer. It only knows what happened while the node still had it, so a service started
more than a week after a proposal cannot recover that proposal's hashes, and neither can
one that was stopped for longer than that.

## State

`SPONSOR_DATA_DIR/sponsor.sqlite` (with its `-wal` and `-shm` companions): spend per
assembly and month, operations per member and day, invitations (stored by the hash of their
token), join requests, the transactions of each proposal, and the log of every sponsored
transaction. Changes are written row by row inside transactions; amounts in flight are kept
in memory and are gone after a restart, when nothing is in flight.

Old daily counters, expired invitation proofs and invitations that expired more than 30
days ago are dropped at start and every six hours. Spend and the log are never dropped.

Deleting the files resets the counters; it does not affect anything on chain. A
`state.json` left by an earlier version is read into the database on the first start and
renamed to `state.json.imported`.

## Hosting (prepared, not performed)

Nothing has been deployed. To host it:

- Any host that runs Node 22.13 or later with a **persistent disk** and **one instance**:
  a small VM, or a container platform with a volume. One instance, because the channel
  accounts and the database belong to one process. Running several would need a shared
  database and a separate set of channels per instance.
- Build and start: `pnpm install --frozen-lockfile` at the repository root, then
  `pnpm --filter sponsor start`. The service reads `deployments/testnet.json` from the
  repository, so deploy the repository, not only this folder (or set `SPONSOR_FACTORY`).
- Environment: `SPONSOR_SECRET` (the sponsor account's secret key, set in the host's secret
  store, never in a file in the repository), `SPONSOR_DATA_DIR` pointing at the persistent
  disk, `SPONSOR_ALLOWED_ORIGINS` set to the app's origin (it is also the origin accepted
  in passkey-signed invitations), `SPONSOR_TRUSTED_PROXIES` set to the number of proxies
  the host puts in front (usually 1), `SPONSOR_PORT` if the host assigns one. The rest have
  working defaults.
- Put it behind HTTPS. The app's `VITE_SPONSOR_URL` must point at it.
- Fund the sponsor account on testnet (friendbot gives 10,000 test XLM; the service asks
  friendbot itself when its account does not exist).
- Start it within a week of the deployment it serves, so the record of proposal
  transactions begins before the node forgets them.

## Known limits

- One process. At most `SPONSOR_CHANNELS` transactions are on their way at the same time;
  a request that waits 30 seconds for a free channel is answered `SPONSOR_UNAVAILABLE`.
- Within one assembly only votes are sent together. Proposals, queueing and executing go
  one at a time, about one per ledger.
- A transaction can still fail on chain when something outside this service changes what
  it reads between simulation and inclusion. It is reported as `TX_FAILED` with its hash,
  its fee is counted, and it is not sent again automatically.
- The rate limit is kept in memory: a restart forgets it.
- `node:sqlite` is marked experimental in Node 22 and 24. The start scripts silence that
  one warning.
- Membership is read from the chain with a three-second cache.
- Spend counters are per calendar month and per day in UTC.
- On testnet, carrying out a membership change cost 12.5 XLM in a measured run
  (22 Dec 2026, transaction `8b090b8e548ff52e5502e7e6a95b4de54190ddb8379c48942213e1da3962803b`),
  which is why the per-transaction limit defaults to 20 XLM. See `docs/status/app.md`.
