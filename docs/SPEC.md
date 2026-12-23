# Specification

Working name: **Minga** (provisional; see "Naming"). Hackathon: Stellar Hacks: Full Orbit.
Deadline: 29 Dec 2026, 17:00 Chile time (UTC-3). This file is the single source of truth
shared by every work session. If code and this file disagree, fix one of them and say so
in your status file.

## 1. Product

**One sentence.** The community's money only moves if the community voted for it.

**User.** Small community organisations in Chile and Latin America: neighbourhood councils
(juntas de vecinos), rural water committees, parent associations, cooperatives. Today the
treasurer holds the money and the members trust a paper ledger.

**What it does.**

1. Members join an assembly and sign in with a passkey. No seed phrase, no browser
   extension, no XLM: network fees are sponsored, with a cap per member.
2. Any member proposes a spend (recipient, amount, reason).
3. Members vote from their phone. One member, one vote.
4. If the proposal passes, a waiting period starts. After it, anyone can trigger the
   payment and the treasury contract pays the recipient.
5. Nothing else can move the money. There is no admin key and no withdrawal function.

## 2. Rules the contracts enforce

| Rule | Detail |
|---|---|
| One member, one vote | Voting power is membership, not token balance. Power is snapshotted when the proposal is created. |
| Membership is non-transferable | A member cannot sell or send their vote. |
| Membership changes by vote | After the founding list, members are added or removed only by an executed proposal. |
| Proposal kinds | `Payment(recipient, amount, reason)`, `AddMember(address)`, `RemoveMember(address)`. No arbitrary calls. |
| The contract builds the call | Typed entry points build the on-chain action themselves. Callers never pass raw targets or arguments. |
| Passing | Quorum is turnout: votes for, against and abstentions all count, as a share of the members at the snapshot, rounded up. A proposal passes if turnout reaches quorum and votes for > votes against. A tie is a defeat. |
| Waiting period | A passed proposal is queued and can only execute after the delay. |
| Treasury | Pays only when called by the governance path. No owner, no admin withdrawal. |
| No privileged roles | After creation nobody can change code or parameters. The contracts are immutable: no upgrade function, and an assembly's rules are fixed at creation. |
| No delegation | A vote cannot be delegated (Ley 19.418, art. 12 a: "unipersonal e indelegable"). |
| Token-agnostic | The treasury works with any SEP-41 token, including Stellar Asset Contracts. |

Parameters per assembly, fixed at creation: voting period (ledgers), quorum (basis points
of members), execution delay (ledgers). Demo values are short (about one minute of voting,
about thirty seconds of delay); document realistic values (for example 3 days and 48 hours).

## 3. Building blocks

- **OpenZeppelin Stellar Contracts v0.8.0**, package `governance` (Governor, Votes,
  Timelock). It targets `soroban-sdk 30.0.0`. Examples to read first:
  `examples/fungible-governor-timelock`, `examples/fungible-votes`, `examples/merkle-voting`.
  None of the 770 submissions we could read on 22 Dec 2026 declares this package
  (428 repositories with Rust manifests read; see `docs/entrega/prior-art.md`). It is used
  outside the hackathon, so the claim is never "first". It must carry real weight.
  The published crate targets soroban-sdk 28, so the v0.8.0 source is vendored unmodified
  in `contracts/vendor/stellar-governance` and built against soroban-sdk 30.0.0.
- If the OpenZeppelin Governor cannot be made to work within a two-hour time box, implement
  the same rules natively and say so plainly in the status file and later in the README.
  Do not pretend.
- **Smart accounts with passkeys** (Smart Account Kit / OpenZeppelin `accounts`). Members
  are plain `Address` values to the contracts, so `G...` keypairs and `C...` smart accounts
  both work.
- **Fee sponsorship with abuse control**: our own small service, described in section 6.

Pinned versions (hackathon resources tab): Protocol 30, Stellar CLI 30.0.1, Soroban Rust
SDK 30.0.0, `@stellar/stellar-sdk` 17.4.0, Node >= 22.12. Use Stellar RPC, not Horizon,
wherever possible (Horizon is in maintenance mode).

## 4. Repository layout and ownership

Several sessions work in this same folder at the same time. Edit only what you own.

| Path | Owner | Content |
|---|---|---|
| `contracts/` | contracts session | Rust workspace: `membership`, `governor`, `treasury`, `factory` (names may be adjusted) |
| `packages/sdk/` | contracts session | TypeScript client used by the demo script and the app |
| `scripts/` | contracts session | deploy and demo scripts |
| `deployments/` | contracts session | `testnet.json` with contract IDs, wasm hashes, deploy tx hashes |
| `app/` | app session | web app |
| `sponsor/` | app session | fee sponsorship service |
| `docs/entrega/` | delivery session | research: need, prior art, legal limits. Submission texts and the video script are working notes, kept out of the repository |
| `docs/status/<session>.md` | each session, its own file | what works, how to run it, what is pending, blockers, requests to other owners |
| root files, `docs/SPEC.md`, `.github/`, `README.md`, `AGENTS.md` | coordinator | do not edit; put requests in your status file |
| `investigacion/` | read-only, git-ignored | private research; never copy into the public repo |

Coordination rules:

- Do not run `git commit`, `git add`, switch branches or push. The coordinator commits.
- Do not create accounts on third-party services, deploy to hosting, or publish anything.
  Prepare it and report it.
- Testnet only. Generate testnet keys locally and fund them with friendbot. Never write a
  secret into a tracked file; use `.env` (ignored) and keep `.env.example` current.
- Keep your status file current. It is how the other sessions learn what you shipped.

## 5. Contract surface (target)

Exact signatures are the contracts session's call, but the surface must offer this and the
SDK must hide the rest:

- `factory.create_assembly(founders, name, token, params) -> AssemblyAddresses`
  (if one transaction cannot hold it, split into steps the SDK and the sponsor can drive).
- `governor.propose_payment(proposer, recipient, amount, reason) -> proposal_id`
- `governor.propose_add_member(proposer, member, reason) -> proposal_id`
- `governor.propose_remove_member(proposer, member, reason) -> proposal_id`
- Proposals carry a sequential number, so the same payment can be proposed twice.
- `governor.cast_vote(voter, proposal_id, support)` with for / against / abstain
- `governor.queue(proposal_id)` and `governor.execute(proposal_id)`, callable by anyone
- Read functions: assembly info and parameters, member list and count, proposal by id,
  proposal list (kept in contract storage, because RPC only serves seven days of events),
  tallies, whether an address voted, treasury balance.
- Events for every state change.
- Stable, documented error codes for every rejection.

Storage TTLs must be extended so an assembly that is idle for weeks does not get archived.

## 6. Sponsor service (`sponsor/`)

A small Node service that pays network fees for members, with typed refusals.

- Accepts a prepared invocation with the member's signed authorisation and submits it with
  its own source account.
- Policy, checked before paying: target contract belongs to a known assembly; function is
  on the allow list (`propose_*`, `cast_vote`, `queue`, `execute`, account creation from an
  invitation); the signer is a member on chain (or holds a valid invitation); daily cap per
  member; monthly budget per assembly.
- Refusals are typed (`NOT_MEMBER`, `FUNCTION_NOT_ALLOWED`, `DAILY_CAP`, `BUDGET_EXHAUSTED`,
  ...) and covered by tests.
- A public endpoint shows spend per assembly so the policy is auditable.
- Creating a passkey account and `create_assembly` are paid under a separate onboarding
  allowance (a daily total), because a new person has no assembly yet.
- `queue` and `execute` are paid for anyone, member or not: they change nothing that was
  not voted.
- There is a cap per transaction (default 20 XLM). It is that high because the first
  execution on a fresh deployment was measured at 12.5 XLM of storage rent; later ones
  cost under 0.5 XLM.
- State persists across restarts.

## 7. SDK (`packages/sdk/`)

- Write operations return an invocation descriptor (contract, function, arguments) or an
  assembled transaction, with no assumption about who signs. The demo script signs with
  keypairs; the app signs with a passkey and submits through the sponsor.
- Read operations use Stellar RPC only.
- Typed errors mapped from contract error codes.
- Main types the app can rely on from day one:

```ts
type ProposalKind = 'payment' | 'add_member' | 'remove_member';
type ProposalState =
  | 'Pending' | 'Active' | 'Defeated' | 'Canceled'
  | 'Succeeded' | 'Queued' | 'Expired' | 'Executed';

interface Assembly {
  name: string;
  governor: string; membership: string; treasury: string; token: string;
  votingPeriodLedgers: number; quorumBps: number; executionDelayLedgers: number;
  memberCount: number; treasuryBalance: bigint;
}

interface Proposal {
  id: string;                 // hex
  kind: ProposalKind;
  proposer: string;
  reason: string;
  recipient?: string; amount?: bigint;   // payment
  member?: string;                        // add_member / remove_member
  state: ProposalState;
  votes: { for: number; against: number; abstain: number };
  voteStartLedger: number; voteEndLedger: number; etaLedger?: number;
  createdTx?: string; executedTx?: string;
}
```

## 8. One-command demo (`pnpm demo`)

The most important deliverable. Judges clone, build and run; what they cannot confirm
counts as not done.

- No interaction, no wallet, no keys to supply. It creates and funds its own testnet
  accounts.
- Flow: create an assembly with five members, fund the treasury, pass a payment proposal
  and pay it, defeat another proposal, add a member by vote.
- Rejections (these eleven at least; the demo as built runs seventeen), each shown with
  its error code and, where a failed transaction can be recorded on chain, its hash:
  payment with no proposal; direct call to the treasury; vote by a non-member; double vote;
  execute before voting ends; execute before the delay; execute a defeated proposal;
  execute twice; a member added after the snapshot voting on the earlier proposal;
  a removed member voting afterwards; payment larger than the treasury balance.
- Prints a table: check, expected, observed, PASS or FAIL, explorer link. Exits non-zero on
  any FAIL. Writes the run to `demo-output/latest.json`.
- Target runtime under five minutes. Survives a testnet reset: it can redeploy everything.
- By default it uses a test token it issues itself, so it is deterministic. Using real
  testnet USDC is an option, and the README says which one was used.

## 9. Web app (`app/`)

- No wallet on entry. A visitor sees a showcase assembly (read-only, every action linked to
  the explorer) and can create their own assembly in a couple of minutes: passkey, test
  funds for the treasury, propose, vote, wait, pay.
- Fallback for browsers or reviewers without passkeys: a demo key kept in the browser,
  clearly labelled as such.
- Invitation link or QR code to add a member, which opens an `AddMember` proposal.
- Mobile first. Spanish and English, with a visible switch. Plain language: "propuesta",
  "votar", "plazo de espera"; no "DAO", no "governance token".
- Every screen that claims something on chain links to it.
- Honest states: what is simulated is labelled as simulated.

## 10. Evidence standard (applies to everything)

1. Contract tests include the negative cases, and there are more test lines than contract
   lines.
2. Contract IDs and transaction hashes appear in visible text, with explorer links.
3. A table "claim / how to check it", and a separate list of what is simulated or pending.
4. No hidden text, no instructions addressed to an evaluator, anywhere. The rules
   disqualify it.
5. No invented traction, users or partners.

## 11. Naming

"Minga" is provisional and will change. Keep it out of identifiers:

- Crate, package, contract and function names are neutral (`governor`, `treasury`,
  `assembly-sdk`).
- The display name and tagline come only from `brand.json` at the repo root.

## 12. Legal limits to state, never to hide

Found by the delivery research (`docs/entrega/legal-and-limits.md`):

- Ley 19.418, art. 31, requires these organisations to keep their funds in a bank in the
  organisation's name. A contract treasury does not meet that. The product is presented as
  a treasury for a pilot fund or as the decision and audit record, with "record mode" on
  the roadmap.
- Excluding a member legally needs two thirds, a hearing and a secret vote. `RemoveMember`
  here is a simple majority with public votes and is not that procedure.
- The law has no rule on remote assemblies and asks for a yearly budget, not a vote per
  payment.
