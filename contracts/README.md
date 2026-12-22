# Contracts

Four Soroban contracts. An assembly is three of them, created together by the fourth.

| Contract | Crate | What it does |
|---|---|---|
| Membership | `membership/` | The member register. One vote per member, not transferable, not delegable, with a checkpoint per ledger so voting power is read as of a past ledger. Only the assembly's governor can add or remove a member. |
| Governor | `governor/` | Proposals, votes, waiting period, execution. Built on OpenZeppelin's Governor and Timelock storage modules. Its entry points are typed (`propose_payment`, `propose_add_member`, `propose_remove_member`) and build the on-chain action themselves; there is no entry point that takes an arbitrary call. |
| Treasury | `treasury/` | Holds one SEP-41 token. `pay` requires the governor's authorisation, which only exists while the governor executes a proposal. No owner, no withdrawal function. |
| Factory | `factory/` | Deploys the three contracts of an assembly at addresses it computes beforehand, so they can name each other in their constructors. Keeps a list of what it created. No admin. |

After creation nobody holds a privileged role: the rules of an assembly (voting period,
quorum, waiting period) are fixed, and the contracts cannot be upgraded.

`vendor/stellar-governance/` is OpenZeppelin Stellar Contracts v0.8.0, `packages/governance`,
unmodified. See [`vendor/stellar-governance/VENDORED.md`](vendor/stellar-governance/VENDORED.md)
for why it is vendored.

## Rules

- A proposal is open for voting from the ledger after it is created, for `voting_period`
  ledgers. Only members as of the creation ledger can vote, once, and cannot change it.
- It passes if the votes cast (for, against and abstain) reach the quorum, a share of the
  members at the snapshot rounded up, and there are more votes for than against.
- A passed proposal is queued by anyone, waits `execution_delay` ledgers, and is then
  executed by anyone.
- Votes cannot be delegated. Membership cannot be transferred.

## Test

```bash
cargo test
```

137 tests. `tests/` holds the ones that use several contracts together: `lifecycle.rs`,
`rejections.rs` (one test per rule that must refuse something), `authorization.rs` and
`factory.rs`, which runs the compiled WebAssembly. The factory tests build that WebAssembly
with the Stellar CLI when it is installed, and otherwise use the files committed in
`../deployments/wasm/`.

## Build

```bash
../scripts/build-contracts.sh
```

Needs Rust 1.100.1 with the `wasm32v1-none` target and Stellar CLI 30.0.1. It runs
`stellar contract build` and copies the four files to `../deployments/wasm/`. A plain
`cargo build --target wasm32v1-none` does not work: soroban-sdk 30 refuses to build a
contract outside the Stellar CLI.

## Error codes

Codes are unique across the four contracts and the library, so a code means the same thing
wherever it comes from. The full table with explanations is in
[`../packages/sdk/README.md`](../packages/sdk/README.md#errors).

| Range | Source |
|---|---|
| 100 to 112 | Governor: creation rules, amounts, reasons, voting eligibility |
| 200 to 205 | Membership |
| 300 | Treasury |
| 400 | Factory |
| 4000 to 4006 | OpenZeppelin Timelock |
| 4100 to 4104 | OpenZeppelin Votes |
| 4200 to 4223 | OpenZeppelin Governor |
