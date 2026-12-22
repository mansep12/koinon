# Contracts, SDK and demo: status

Last updated 22 Dec 2026, 19:49 UTC-3, by the contracts session. Everything below
was run on this machine that day unless it says it was not run.

## Summary

| Item | State |
|---|---|
| OpenZeppelin Governor | Works. No native fallback. |
| Contracts | Four contracts in `contracts/`. `cargo test`: 137 passed, 0 failed. |
| Testnet | Deployed. IDs in `deployments/testnet.json` and below. |
| SDK | `packages/sdk` (`assembly-sdk`). 28 unit tests pass. Its reads and writes are what the demo runs on testnet. |
| Demo | `pnpm demo` passed the last 7 runs, 29 of 29 checks each: 215 to 217 s using the deployed contracts, 242 s when it deploys them first. |
| Clean clone | `pnpm install` exits with an error until one line is added to `pnpm-workspace.yaml`, a file this session does not own. With that line, in a clean copy: install, the demo three times, `cargo test` and the SDK tests all pass. |

## OpenZeppelin Governor: does it work?

**It works. No native fallback.** Decided on 22 Dec 2026, 18:35 UTC-3, inside the two-hour
time box.

- Governor, Votes and Timelock from OpenZeppelin Stellar Contracts v0.8.0
  (`packages/governance`, commit `ddc327eb92d63709436da3a8455f641c2d5476c5`) run the whole
  propose, vote, queue, execute path, first in the test
  `contracts/tests/src/lifecycle.rs::payment_goes_from_proposal_to_payout` and then on
  testnet (see "One full payment" below).
- The published crate `stellar-governance 0.8.0` depends on soroban-sdk 28, and so does the
  tag `v0.9.0-rc.1`. The same source builds unchanged against soroban-sdk 30.0.0 and its own
  167 tests pass there. It is therefore vendored in `contracts/vendor/stellar-governance/`
  (MIT, source files unmodified, only the manifest points at soroban-sdk `=30.0.0`).
  `VENDORED.md` in that directory says how to diff it against upstream.
- The governor contract uses the library's storage functions for proposals, votes, state
  and timelock. It does not implement the library's `Governor` trait, because that trait
  exposes a generic `propose(targets, functions, args)`; the spec wants typed entry points
  that build the action themselves.

Differences from the library's defaults, all deliberate:

- **Quorum is turnout.** Votes for, against and abstain all count towards it, as a share of
  the members at the snapshot, rounded up, at least 1. (The library's default counts for
  and abstain only.) A proposal passes if turnout reaches quorum and for is greater than
  against.
- **Voting delay is 0 and the proposal threshold is 1 vote**, so any member proposes and
  voting opens on the next ledger.
- **Votes cannot be delegated.** Each member is their own delegate from admission and
  `delegate` always fails with 202.
- **Proposals are numbered.** The description hashed into the proposal id is
  `#<number> <reason>`, so the same payment can be proposed twice.

## How to run

From the repository root:

```bash
pnpm install
pnpm demo
```

```bash
cargo test --manifest-path contracts/Cargo.toml
```

```bash
pnpm --filter assembly-sdk run test
```

Other commands:

| Command | What it does |
|---|---|
| `pnpm --filter ./scripts run deploy` | The demo with a forced fresh deployment; rewrites `deployments/testnet.json`. |
| `scripts/build-contracts.sh` | Rebuilds the contracts into `deployments/wasm/`. Needs Rust and the Stellar CLI. |
| `pnpm --filter assembly-sdk run typecheck`, `pnpm --filter ./scripts run typecheck` | Type-check. Both clean. |
| `cargo clippy --all-targets` and `cargo fmt --all --check` in `contracts/` | Both clean. |

`pnpm demo` needs Node and pnpm only. It does not need Rust or the Stellar CLI: it uploads
the WebAssembly files committed in `deployments/wasm/`.

## Versions

| Tool | Version |
|---|---|
| Stellar testnet | protocol 30 (RPC 30.0.1, core 30.0.0) |
| Stellar CLI | 30.0.1 |
| Rust | 1.100.1, target `wasm32v1-none` (pinned in `contracts/rust-toolchain.toml`) |
| soroban-sdk | 30.0.0 (exact) |
| OpenZeppelin `stellar-governance` | 0.8.0, vendored |
| `@stellar/stellar-sdk` | 17.4.0 (exact) |
| Node | 22.23.5 (`engines`: 22.12 or later) |
| pnpm | 12.25.1 |
| vitest, tsx, TypeScript | 3.2.7, 4.x, 5.x (from `pnpm-lock.yaml`) |

## Testnet deployment

From `deployments/testnet.json`, written by the run that deployed (22 Dec 2026, 22:25 UTC, ledger 6390900).

| What | Contract ID | Transaction |
|---|---|---|
| Factory | [`CDB334WIEA4MPHZIXBKRQUY6PBWC34YG4ONEOOHCE7HLHJPUROMKTWQT`](https://stellar.expert/explorer/testnet/contract/CDB334WIEA4MPHZIXBKRQUY6PBWC34YG4ONEOOHCE7HLHJPUROMKTWQT) | deploy [`c435233e…`](https://stellar.expert/explorer/testnet/tx/c435233efe2657028836ae94543a85f11959e0dc87234152007244c9379edfd0) |
| Test token `TESTCLP` (7 decimals, no value) | [`CCIUCZXEQ5G2P3QH3WMJO245UF2CTXMT4F76L6NBMDSDS4WSC5BTDZQ5`](https://stellar.expert/explorer/testnet/contract/CCIUCZXEQ5G2P3QH3WMJO245UF2CTXMT4F76L6NBMDSDS4WSC5BTDZQ5) | deploy [`3f71a7d7…`](https://stellar.expert/explorer/testnet/tx/3f71a7d7aac09e5354a5e27d11bddbd54cf4c7248ea01cab07f9b36b349699a1) |
| Showcase governor | [`CBW4EW2NW7V4NEJVDXI5ER32GD32JUYZMSSLISYBUGZBTT5O7RNC5DX2`](https://stellar.expert/explorer/testnet/contract/CBW4EW2NW7V4NEJVDXI5ER32GD32JUYZMSSLISYBUGZBTT5O7RNC5DX2) | create [`6bfc749c…`](https://stellar.expert/explorer/testnet/tx/6bfc749c318b3d71667a5bbb444a3e205d94ee6bbfbd93a84993fb502e444135) |
| Showcase membership | [`CAVJSSZKSU5ZBXXYCOUPW5UI3HI3Q4NMBLMW7WJTKHB3SKOYHZJGEL6O`](https://stellar.expert/explorer/testnet/contract/CAVJSSZKSU5ZBXXYCOUPW5UI3HI3Q4NMBLMW7WJTKHB3SKOYHZJGEL6O) | same |
| Showcase treasury | [`CBKTA4UQP6H4R57SMX7ZUFZGIX5VRWKEEVN3GWVUVF4YR2HXRQ4U3HWS`](https://stellar.expert/explorer/testnet/contract/CBKTA4UQP6H4R57SMX7ZUFZGIX5VRWKEEVN3GWVUVF4YR2HXRQ4U3HWS) | same |

| WebAssembly file | Bytes | SHA-256 (also its hash on chain) | Upload |
|---|---|---|---|
| `deployments/wasm/assembly_membership.wasm` | 11519 | `9512a78a6e830224c3cd44bc5572cc2b0ef02ca7c1fd225d27b93aa1e900685e` | [`3e7471d2…`](https://stellar.expert/explorer/testnet/tx/3e7471d2962f56c11c335c1f160b5cb0a721bce7639c4d0c8c86e371292e2bec) |
| `deployments/wasm/assembly_governor.wasm` | 28743 | `1eb3fd35efcf861466d8ba2368370cd55b34cbe4279cc907af5a09da9c48cb85` | [`fcee087b…`](https://stellar.expert/explorer/testnet/tx/fcee087b8ed39d25f67402ab454a8dc8da207275cd2c8302ea7d30b554659c7d) |
| `deployments/wasm/assembly_treasury.wasm` | 2884 | `c3548af8e7987c8ab289af8e411d5c806a1e7cf1044e92042ecaaa1cdeb22f44` | [`c4734f0c…`](https://stellar.expert/explorer/testnet/tx/c4734f0c19ad7f4e6776e7a6ef2d4fa4ea008c2ce638fcea32e0e6b0ccd0f881) |
| `deployments/wasm/assembly_factory.wasm` | 6330 | `5bb26789ac3eedff5d6c08c7b0fdc68cefe836c6e4957b287caa8126313b9587` | [`f2174874…`](https://stellar.expert/explorer/testnet/tx/f21748744822f082983c404d701eadd9394027d14a1c6f564783d92572f44e15) |

Showcase assembly: "Junta de Vecinos El Canelo (demo)", 5 members, voting 12 ledgers, quorum 50%, waiting period 6 ledgers. It is the assembly the deploying run worked on, so it has history: 3 executed proposals, 1 defeated by vote, 1 queued that the treasury cannot cover, 2 that nobody finished voting on (defeated for lack of quorum once their voting period ended).

Deployer `GDS3YFFJFSS73XWD2WUPYTHQNHNUWJDPTMVA7ZIOUYUKZRM7K67I2HIU`. Token issuer `GAUAVDEXCEQ5HNCV3VJTHI4K6C62QXY4VOJ4UTQXSJLNJWBLNMKXQKJK`. Their secret keys are in `.env.deploy` at the repository root on the machine that deployed (git-ignored): `DEPLOYER_SECRET`, `TEST_TOKEN_ISSUER_SECRET`. The deployer key has no power over anything; the issuer key can mint the test token.

Rebuilding the contracts with `scripts/build-contracts.sh` on this machine produced the same four SHA-256 values.

## Demo runs

Seven runs on 22 Dec 2026, all on this machine, all against testnet, in this order.

| Run | Started (UTC) | Result | Checks | Seconds |
|---|---|---|---|---|
| first run, deployed the contracts | 22:21:57 | PASS | 29 of 29 | 242 |
| repo, run 1 | 22:26:19 | PASS | 29 of 29 | 215 |
| repo, run 2 | 22:29:55 | PASS | 29 of 29 | 214 |
| clean copy, run 1 | 22:33:39 | PASS | 29 of 29 | 215 |
| clean copy, run 2 | 22:37:16 | PASS | 29 of 29 | 214 |
| clean copy, run 3: deployment file pointed at a factory that does not exist | 22:41:28 | PASS | 29 of 29 | 241 |
| repo, final run, after formatting the TypeScript sources | 22:45:43 | PASS | 29 of 29 | 216 |

"Repo" is this working tree. "Clean copy" is a copy of exactly the files git would commit (`git ls-files -co --exclude-standard`), with no `node_modules`, no build output and no key files, in an empty directory. It stands in for a clean clone because nothing is committed yet. One line was added to `pnpm-workspace.yaml` in that copy only; see "Requests to other owners".

Clean copy run 3 deployed a second factory and assembly on testnet. Nothing in the repository refers to them; they exist only to show that the demo redeploys by itself.

Between "clean copy, run 2" and the final run the TypeScript sources were reformatted, a `Buffer` call in the SDK became a `Uint8Array` and a retry loop lost a useless wait. The final run and the SDK tests ran after those changes; the clean-copy runs ran before them.

Before these seven there were five runs that failed while the demo was being written. Four found the behaviour described under "Known limits", points 1 to 3. The fifth passed 28 of 29: the failing check depended on the clock and was rewritten.

### Last run (repo, final run)

Factory [`CDB334WIEA4MPHZIXBKRQUY6PBWC34YG4ONEOOHCE7HLHJPUROMKTWQT`](https://stellar.expert/explorer/testnet/contract/CDB334WIEA4MPHZIXBKRQUY6PBWC34YG4ONEOOHCE7HLHJPUROMKTWQT), governor [`CDD7CQO5HRY35ANGPCHAP74TFLNNSA2AO4RYWNS4XOPVG4TZ6B7IAAQU`](https://stellar.expert/explorer/testnet/contract/CDD7CQO5HRY35ANGPCHAP74TFLNNSA2AO4RYWNS4XOPVG4TZ6B7IAAQU), membership [`CDUUUFLSLWXZZTOYSMTHUTZM23NRKP6FS2OJPSAH4MOEISO3Q3EJ6MKY`](https://stellar.expert/explorer/testnet/contract/CDUUUFLSLWXZZTOYSMTHUTZM23NRKP6FS2OJPSAH4MOEISO3Q3EJ6MKY), treasury [`CDJ3TRJAS5H2ZS7XGNWWGFENJ4S2Y3RWL6BR2GJBA4F5FCXKEJLXLDAN`](https://stellar.expert/explorer/testnet/contract/CDJ3TRJAS5H2ZS7XGNWWGFENJ4S2Y3RWL6BR2GJBA4F5FCXKEJLXLDAN), token [`CB65K6IUHTSONBP735P43NJBNEXD6T4UUCFUMXE72L2PBZMKVGWXKMVZ`](https://stellar.expert/explorer/testnet/contract/CB65K6IUHTSONBP735P43NJBNEXD6T4UUCFUMXE72L2PBZMKVGWXKMVZ).

| # | Check | Expected | Observed | Result | Evidence |
|---|---|---|---|---|---|
| 1 | Create an assembly with five members | 5 members, no admin | 5 members, quorum 50%, voting 12 ledgers, delay 6 ledgers | PASS | transaction [`6c486eb5…`](https://stellar.expert/explorer/testnet/tx/6c486eb53b4b3e5b5b202fed44e085a4c640f574de779e928afe3770a8cd1f36) |
| 2 | Fund the treasury | 1,000,000 TESTCLP | 1,000,000 TESTCLP | PASS | transaction [`94bc0d62…`](https://stellar.expert/explorer/testnet/tx/94bc0d625e5072a3a0ec0320ec2648da133ae631c89a518cf5c1563833df971f) |
| 3 | Propose a payment (fee paid by another account) | proposal 1 open for voting | proposal 1 Active, 5 voters, quorum 3 votes | PASS | transaction [`4fe7ca6d…`](https://stellar.expert/explorer/testnet/tx/4fe7ca6d653048390e5aa3e548a66b04d4d36c314c8b9694558c98ca309fb7c4) |
| 4 | Five members vote on the payment | 3 for, 1 against, 1 abstain | 3 for, 1 against, 1 abstain | PASS | transaction [`d67c4c71…`](https://stellar.expert/explorer/testnet/tx/d67c4c710783d4af6c4b55b807fcc92c531c617384729d7a7c6111daed05750c) |
| 5 | Queue the payment once it has passed | Queued, waiting period starts | Queued, executable from ledger 6391210 | PASS | transaction [`ac5561a3…`](https://stellar.expert/explorer/testnet/tx/ac5561a3afeb4f4907673ad583f7faffcc8a5f40afe92d9edd405002d11f86bf) |
| 6 | Execute the payment after the waiting period | recipient receives 400,000 TESTCLP | Executed: recipient has 400,000, treasury has 600,000 TESTCLP | PASS | transaction [`6c555f22…`](https://stellar.expert/explorer/testnet/tx/6c555f22e6a87350206ce9f1249192b7fc2779343982eccec0e19f21178f8347) |
| 7 | A proposal with more votes against is defeated | Defeated (1 for, 3 against) | Defeated (1 for, 3 against) | PASS | read |
| 8 | Add a member by vote | the candidate is a member | Executed: candidate is a member | PASS | transaction [`b7259cb9…`](https://stellar.expert/explorer/testnet/tx/b7259cb99b119c2ee35a24ba6689939972bfe41c30bc6e4878e84e1002a8c30c) |
| 9 | Remove a member by vote | member 5 is no longer a member | member 5 is no longer a member; 5 members | PASS | transaction [`ffe7eba7…`](https://stellar.expert/explorer/testnet/tx/ffe7eba792dc6a6abf40ac9533141a666487249d649f6fff099db16f369610a9) |
| 10 | A payment that cannot be covered moves nothing | treasury still has 600,000 TESTCLP | treasury has 600,000 TESTCLP; the proposal stays Queued | PASS | read |
| 11 | The new member proposes and votes on a later proposal | proposal created, 1 vote for | proposal 7 Active, 1 vote for | PASS | transaction [`c691288e…`](https://stellar.expert/explorer/testnet/tx/c691288e78d1f507b4371cb4ecb274abfcf2814fc3a055ffbdd9c57c0ba2d7a3) |
| 12 | Read the proposal list back from the contract | 7 proposals: 3 Executed, 1 Defeated, 1 Queued, 2 not voted yet | 7 proposals: 3 Executed, 1 Defeated, 1 Queued, 2 not voted yet | PASS | read |
| 13 | Pay with no proposal behind it | rejected: 4200 ProposalNotFound | rejected: 4200 ProposalNotFound | PASS | simulation |
| 14 | Call the treasury directly | rejected: Unauthorized (refused by the network) | failed on chain: Unauthorized (refused by the network) | PASS | failed transaction [`2d6bc1ca…`](https://stellar.expert/explorer/testnet/tx/2d6bc1ca368a37b9368a6d56be0a5a554c5c04297b2ee5b5c3f2f07d831bab37) |
| 15 | Vote without being a member | rejected: 112 NotMemberAtSnapshot | rejected: 112 NotMemberAtSnapshot | PASS | simulation |
| 16 | Vote twice on the same proposal | rejected: 4216 AlreadyVoted | failed on chain: 4216 AlreadyVoted | PASS | failed transaction [`ad26b194…`](https://stellar.expert/explorer/testnet/tx/ad26b194ce6cf300aba90deb708dfaaf4cb046e4a5803d716fdc67b6b0cac1cc) |
| 17 | Execute before voting ends | rejected: 4207 ProposalNotQueued | rejected: 4207 ProposalNotQueued | PASS | simulation |
| 18 | Execute before the waiting period is over | rejected: 4002 DelayNotElapsed | rejected: 4002 DelayNotElapsed | PASS | simulation |
| 19 | Execute a defeated proposal | rejected: 4207 ProposalNotQueued | rejected: 4207 ProposalNotQueued | PASS | simulation |
| 20 | Execute the same proposal twice | rejected: 4208 ProposalAlreadyExecuted | failed on chain: 4208 ProposalAlreadyExecuted | PASS | failed transaction [`af103dc8…`](https://stellar.expert/explorer/testnet/tx/af103dc8e5b6954adb314ea5c058e01c27dd1fb540b91350030e58420e21c24c) |
| 21 | New member votes on a proposal opened before they joined | rejected: 112 NotMemberAtSnapshot | rejected: 112 NotMemberAtSnapshot | PASS | simulation |
| 22 | Removed member votes on a later proposal | rejected: 112 NotMemberAtSnapshot | rejected: 112 NotMemberAtSnapshot | PASS | simulation |
| 23 | Pay 800,000 when the treasury holds 600,000 | rejected: 300 InsufficientBalance | failed on chain: 300 InsufficientBalance | PASS | failed transaction [`a06af2dc…`](https://stellar.expert/explorer/testnet/tx/a06af2dc1273054e828effb559af97ace36f47185e5dea9e9480f585fa20eaca) |
| 24 | Queue before voting ends | rejected: 4206 ProposalNotSuccessful | rejected: 4206 ProposalNotSuccessful | PASS | simulation |
| 25 | Propose without being a member | rejected: 4202 ProposerNotMember | rejected: 4202 ProposerNotMember | PASS | simulation |
| 26 | Delegate a vote to someone else | rejected: 202 DelegationDisabled | rejected: 202 DelegationDisabled | PASS | simulation |
| 27 | Propose a payment of zero | rejected: 110 InvalidAmount | rejected: 110 InvalidAmount | PASS | simulation |
| 28 | Queue a defeated proposal | rejected: 4206 ProposalNotSuccessful | rejected: 4206 ProposalNotSuccessful | PASS | simulation |
| 29 | Removed member opens a proposal | rejected: 4202 ProposerNotMember | rejected: 4202 ProposerNotMember | PASS | simulation |

Rows 1 to 12 are the flow, 13 to 23 are the eleven rejections of SPEC section 8 in its order, 24 to 29 are six more.

### One full payment, transaction by transaction

Proposal 1 of the last run: pay 400,000 TESTCLP for "Reparación del techo de la sede vecinal".

| Step | Transaction | Ledger |
|---|---|---|
| Create the assembly | [`6c486eb53b4b3e5b5b202fed44e085a4c640f574de779e928afe3770a8cd1f36`](https://stellar.expert/explorer/testnet/tx/6c486eb53b4b3e5b5b202fed44e085a4c640f574de779e928afe3770a8cd1f36) | 6391181 |
| Deposit 1,000,000 into the treasury | [`94bc0d625e5072a3a0ec0320ec2648da133ae631c89a518cf5c1563833df971f`](https://stellar.expert/explorer/testnet/tx/94bc0d625e5072a3a0ec0320ec2648da133ae631c89a518cf5c1563833df971f) | 6391182 |
| Propose the payment (member 1 signs, another account pays the fee) | [`4fe7ca6d653048390e5aa3e548a66b04d4d36c314c8b9694558c98ca309fb7c4`](https://stellar.expert/explorer/testnet/tx/4fe7ca6d653048390e5aa3e548a66b04d4d36c314c8b9694558c98ca309fb7c4) | 6391183 |
| Vote for by member 1 | [`d67c4c710783d4af6c4b55b807fcc92c531c617384729d7a7c6111daed05750c`](https://stellar.expert/explorer/testnet/tx/d67c4c710783d4af6c4b55b807fcc92c531c617384729d7a7c6111daed05750c) | 6391185 |
| Vote for by member 2 | [`56cb11a49b6f2653b93dc74490885bb26dd30c7e2e3d8c6484d2603dd173e84e`](https://stellar.expert/explorer/testnet/tx/56cb11a49b6f2653b93dc74490885bb26dd30c7e2e3d8c6484d2603dd173e84e) | 6391185 |
| Vote for by member 3 | [`3d5d35140a50997b03055155f39c590db2276e940bcbbee9408283220b966e63`](https://stellar.expert/explorer/testnet/tx/3d5d35140a50997b03055155f39c590db2276e940bcbbee9408283220b966e63) | 6391185 |
| Vote against by member 4 | [`5719133e5c80d66beeaf8f50ef500f648211fdf8d9ee17fb55ac2e181721bc28`](https://stellar.expert/explorer/testnet/tx/5719133e5c80d66beeaf8f50ef500f648211fdf8d9ee17fb55ac2e181721bc28) | 6391185 |
| Vote abstain by member 5 | [`fbbd10ecaf0473bf6daa1d5cf78e2b4924e2e19b6b45cfa70d5839569e168e36`](https://stellar.expert/explorer/testnet/tx/fbbd10ecaf0473bf6daa1d5cf78e2b4924e2e19b6b45cfa70d5839569e168e36) | 6391185 |
| Queue (voting over, passed 3 to 1 with 1 abstention) | [`ac5561a3afeb4f4907673ad583f7faffcc8a5f40afe92d9edd405002d11f86bf`](https://stellar.expert/explorer/testnet/tx/ac5561a3afeb4f4907673ad583f7faffcc8a5f40afe92d9edd405002d11f86bf) | 6391204 |
| Execute (waiting period over): 400,000 paid to the recipient | [`6c555f22e6a87350206ce9f1249192b7fc2779343982eccec0e19f21178f8347`](https://stellar.expert/explorer/testnet/tx/6c555f22e6a87350206ce9f1249192b7fc2779343982eccec0e19f21178f8347) | 6391212 |

Read back from the contract afterwards: state `Executed`, votes 3 for, 1 against, 1 abstain, voting ledgers 6391184 to 6391195, executable from ledger 6391210, executed in ledger 6391212.

### Rejections recorded on chain in the last run

| Rejection | Error | Failed transaction |
|---|---|---|
| Call the treasury directly | Unauthorized (refused by the network) | [`2d6bc1ca368a37b9368a6d56be0a5a554c5c04297b2ee5b5c3f2f07d831bab37`](https://stellar.expert/explorer/testnet/tx/2d6bc1ca368a37b9368a6d56be0a5a554c5c04297b2ee5b5c3f2f07d831bab37) |
| Vote twice on the same proposal | 4216 AlreadyVoted | [`ad26b194ce6cf300aba90deb708dfaaf4cb046e4a5803d716fdc67b6b0cac1cc`](https://stellar.expert/explorer/testnet/tx/ad26b194ce6cf300aba90deb708dfaaf4cb046e4a5803d716fdc67b6b0cac1cc) |
| Execute the same proposal twice | 4208 ProposalAlreadyExecuted | [`af103dc8e5b6954adb314ea5c058e01c27dd1fb540b91350030e58420e21c24c`](https://stellar.expert/explorer/testnet/tx/af103dc8e5b6954adb314ea5c058e01c27dd1fb540b91350030e58420e21c24c) |
| Pay 800,000 when the treasury holds 600,000 | 300 InsufficientBalance | [`a06af2dc1273054e828effb559af97ace36f47185e5dea9e9480f585fa20eaca`](https://stellar.expert/explorer/testnet/tx/a06af2dc1273054e828effb559af97ace36f47185e5dea9e9480f585fa20eaca) |

The other thirteen rejections were shown by simulation: the RPC node was asked what the
call would do and answered with the error code. Nothing was sent, so there is no hash. A
call that fails in simulation cannot be sent, because the node gives it no resource
footprint to run with. The four above could be recorded because each was acceptable when
its transaction was built and not when it landed, or, for the direct call to the treasury,
because the network only refuses it when it checks signatures.

"Pay with no proposal behind it" is shown as `execute` with a proposal id that does not
exist (4200). That nothing else can pay is shown by tests, not by the demo: the governor
has no other entry point that reaches the treasury
(`authorization.rs::the_governor_has_no_generic_proposal_and_no_admin_functions`) and the
treasury has no other function that moves money
(`treasury/src/test.rs::there_is_no_other_way_to_move_the_money`).

### What each action cost

Fees charged on testnet in "repo, run 2", in XLM. Most of it is storage rent for 30 days.

| Action | Fee charged |
|---|---|
| Create an assembly (3 contracts, 5 members) | 1.186 |
| Deposit into the treasury | 0.047 |
| Open a proposal | 0.182 to 0.304 |
| Vote | 0.037 to 0.080 |
| Queue | 0.008 |
| Execute a payment | 0.062 |
| Execute adding a member | 0.270 |
| Execute removing a member | 0.073 |

## Tests

`cargo test` in `contracts/`: **137 passed, 0 failed**.

| Where | Tests | What |
|---|---|---|
| `governor/src/test.rs` | 17 | Creation rules, quorum arithmetic, proposal numbering, stable error codes |
| `membership/src/test.rs` | 26 | Register, one vote each, no transfer, no delegation, checkpoints, paging, storage lifetime |
| `treasury/src/test.rs` | 15 | Pays only for the governor, balance and amount checks, no other way out, a non-Stellar-asset token |
| `tests/src/lifecycle.rs` | 28 | Proposal to payout, quorum and majority cases, membership by vote, listing, events, storage lifetime |
| `tests/src/rejections.rs` | 30 | One test or more per rule that must refuse something |
| `tests/src/authorization.rs` | 9 | Who must sign what, nobody can act for someone else, no admin, rules fixed |
| `tests/src/factory.rs` | 12 | The compiled WebAssembly: creation, isolation between assemblies, registry, failed creations, resource use |

Contract code is 1,247 lines (the four `lib.rs`); test code is 2,768 lines. The vendored
library is in neither count.

`packages/sdk`: 28 unit tests (error decoding, argument encoding, return value decoding).
There are no unit tests for `scripts/`; the demo is its own test.

The eleven rejections of SPEC section 8 and the tests that cover them, all in
`contracts/tests/src/rejections.rs`:

| Rejection | Tests |
|---|---|
| Payment with no proposal | `nothing_is_paid_without_a_proposal` |
| Direct call to the treasury | `a_member_cannot_call_the_treasury_directly`; also `treasury/src/test.rs::nobody_but_the_governor_can_pay` |
| Vote by a non-member | `a_non_member_cannot_vote`, `the_payment_recipient_cannot_vote_for_their_own_payment` |
| Double vote | `a_member_votes_once`, `a_vote_cannot_be_changed` |
| Execute before voting ends | `nothing_runs_while_voting_is_open` |
| Execute before the delay | `a_queued_proposal_waits_out_the_delay`, `a_passed_proposal_cannot_skip_the_queue` |
| Execute a defeated proposal | `a_defeated_proposal_can_never_run` |
| Execute twice | `a_proposal_pays_once` |
| Member added after the snapshot votes on the earlier proposal | `a_member_admitted_later_cannot_vote_on_an_earlier_proposal`, `the_same_through_the_full_admission_vote` |
| Removed member votes afterwards | `a_removed_member_cannot_vote_or_propose_afterwards` |
| Payment larger than the balance | `a_payment_larger_than_the_balance_fails_and_stays_queued`, `two_approved_payments_cannot_spend_the_same_money` |

Measured in `factory.rs` on the compiled WebAssembly, against the testnet limits of
22 Dec 2026 (400,000,000 instructions, 200 write entries, 16,384 event bytes per
transaction): creating an assembly with 25 founders used 35,955,462 instructions,
157 write entries and 9,808 event bytes. Opening a proposal, voting, queueing and executing
each used under 3,000,000 instructions and at most 5 write entries.

## Answers for the delivery session

- **Contract IDs, hashes, one full payment:** above.
- **Rejections the demo runs:** 17. The 11 of SPEC section 8 (rows 13 to 23 of the table)
  and 6 more (rows 24 to 29). 4 have a failed transaction on chain; 13 are simulations.
- **Demo timing:** voting period 12 ledgers (about 60 s), waiting period 6 ledgers (about
  30 s). Whole run 215 to 217 s; 242 s when it has to deploy first.
- **Test counts:** 137 Rust tests, 30 of them in `rejections.rs`; 2,768 test lines against
  1,247 contract lines. 28 SDK unit tests.
- **Upgradeability:** immutable. None of the four contracts has an upgrade function, and an
  assembly's rules (voting period, quorum, waiting period) are fixed at creation. A new
  version means a new factory and new assemblies.
- **Statements to confirm:**

| Statement | True? | Test |
|---|---|---|
| Membership is non-transferable | Yes | `membership/src/test.rs::there_is_no_way_to_transfer_membership` |
| `delegate` always fails with `DelegationDisabled` (202) | Yes | `membership/src/test.rs::a_vote_cannot_be_delegated`, `a_vote_cannot_be_delegated_to_oneself_either`; demo row 26 |
| The generic `propose` is not exposed | Yes | `tests/src/authorization.rs::the_governor_has_no_generic_proposal_and_no_admin_functions` |
| The treasury has no owner and no withdrawal function | Yes | `treasury/src/test.rs::there_is_no_other_way_to_move_the_money`, `nobody_but_the_governor_can_pay`, `the_treasury_cannot_be_drained_through_the_token`, `settings_are_readable_and_fixed` |
| Quorum counts for, against and abstain | Yes | `tests/src/lifecycle.rs::quorum_is_turnout_so_votes_against_count_towards_it`, `abstentions_count_towards_quorum_but_not_towards_the_result`, `too_few_voters_defeat_the_proposal_even_if_all_said_yes` |
| Rules cannot change after creation | Yes | `tests/src/authorization.rs::rules_cannot_change_after_creation` |

- **Higher threshold for `RemoveMember`:** not implemented. Removal passes by the same rule
  as every other proposal, with public votes. The README caution should stay.

## For the app session

- Read `packages/sdk/README.md`: one example per operation, the error table, and a
  "Things to know" section.
- Take every address from `deployments/testnet.json` at build time. A redeploy changes all
  of them, including the token.
- Writes: `calls.*` returns `{ contract, method, args, signers }`. For a passkey smart
  account with a sponsor, either pass a signing function per address to `prepare`, or take
  `toOperation(invocation)` and build the transaction in your own stack. If you simulate
  yourself, pad the resource fee (see limit 3 below) and send again when a transaction
  fails without a contract error (limits 1 and 2).
- **Not run by this session:** members or proposers that are smart accounts (`C...`
  addresses with their own signature check). The demo uses classic accounts, including the
  case where the signer and the fee payer are different accounts. The contracts only call
  `require_auth`, so smart accounts should work, but it has not been observed on testnet.
- **Test funds:** the issuer of the test token mints by transferring. With the key in
  `.env.deploy`: `send(chain, calls.deposit(token, { from: issuer, treasury, amount }),
  { payer: issuerKeypair })`. Run once, to a contract address:
  [`d3b64d09…`](https://stellar.expert/explorer/testnet/tx/d3b64d096ac1ac83047d8d70ac8159d070b931c119d44f727ddec969f4bcd715).
  That test left 1 TESTCLP in the showcase's membership contract, where it stays.
- **The factory's list is not a showcase list.** Every `pnpm demo` adds an assembly named
  "Demo <time> UTC" to it. Use `showcase` from the deployment file.
- **Suggested mapping to `ChainErrorCode`** in `app/src/chain/types.ts`:

| App code | Contract codes |
|---|---|
| `NOT_MEMBER` | 4202 (proposing), 201 |
| `NOT_MEMBER_AT_SNAPSHOT` | 112 |
| `ALREADY_MEMBER` | 200 |
| `ALREADY_VOTED` | 4216 |
| `VOTING_CLOSED` | 4205 |
| `NOT_READY` | 4002 (waiting period), 4206 (not passed), 4207 (not queued) |
| `INSUFFICIENT_BALANCE` | 300 |
| `INVALID_AMOUNT` | 110 |
| `REASON_TOO_LONG` | 111 |
| `LAST_MEMBER` | 205 |
| `NOT_FOUND` | 4200, 400 |

- `Proposal` from the SDK has what the app's type has, plus `queuedTx`. `createdTx`,
  `queuedTx` and `executedTx` are filled by `reader.withTransactions`, from events the RPC
  node keeps for 120,960 ledgers (7 days, read from the node's `getHealth`); after that
  they are undefined and the ledger numbers remain.

## What is simulated, and what was not done

- 13 of the 17 rejections in the demo are simulations, as explained above.
- The token is a test token the demo issues itself. The option of using testnet USDC
  (SPEC section 8) is **not implemented**.
- **Not run:** smart-account members on testnet; restoring archived storage entries;
  anything on mainnet; the CI workflow.
- **A real testnet reset was not observed.** What was run instead: with
  `deployments/testnet.json` absent, and with it pointing at a factory address that does
  not exist, the demo deployed everything and passed. The third trigger, WebAssembly files
  that differ from the deployed ones, was not run.
- There is no proposal cancellation and no expiry (see limit 5).

## Known limits

Measured on testnet on 22 Dec 2026 unless it says otherwise.

1. **One proposal per assembly per ledger.** Each takes the next number. Two prepared at
   the same moment collide and the second fails on chain without a contract error. The
   SDK's `send` prepares and sends again; the demo opens proposals one per ledger.
2. **A membership change invalidates transactions prepared just before it.** Votes, queues
   and executions read the member count at a snapshot through a checkpoint list, and the
   list grows with each change. A transaction prepared before the change fails with
   "access outside of the footprint" and can be sent again. The demo executes membership
   changes one per ledger.
3. **Storage rent varies with what landed just before.** A vote in the same ledger as
   another vote on the same proposal needed 786,140 stroops of rent where its simulation
   had allowed 571,943, and failed. `prepare` now offers three times the simulated resource
   fee; the unused part is refunded.
4. **At most 25 founders** at creation. More members join by vote. Creation with 25 uses
   157 of the 200 write entries a transaction may have.
5. **No cancellation, no expiry.** A queued proposal stays executable for good. A payment
   the treasury could not cover can be executed later if money arrives.
6. **A payment to a classic account without a trustline to the token fails at execution**
   with token error 13 and stays queued. Seen in a simulation of the treasury's `pay`
   towards such an account; the full path through a proposal was not run. The contracts do not check this when the proposal is opened.
7. **One token per treasury.** Any other token sent to a treasury cannot be moved.
8. **One rule for every kind of proposal**, including removing a member. A tie is a defeat.
   Votes are public and cannot be changed.
9. **Immutable.** A bug cannot be patched in place.
10. **Storage lifetime.** Entries are extended to 30 days whenever they are used, and
    anyone can call `extend_ttl` on each contract. An assembly nobody touches for longer
    would have its entries archived; restoring them was not tried.
11. **A constructor error inside `create_assembly`** reaches the caller as a host error,
    not as the contract's code. The SDK reads the code from the diagnostic events of the
    simulation (seen working for 100, `InvalidQuorum`).
12. **Removing a member reorders the member list** (the last one takes the freed place).
13. **Anyone can create assemblies** through the factory, so its list can be filled by
    anyone. Nothing in an assembly depends on that list.
14. **The demo depends on the public testnet RPC and friendbot.** Requests are retried a
    few times; there is no second RPC to fall back to.
15. **`cargo build --target wasm32v1-none` does not work**: soroban-sdk 30 stops with
    "soroban-sdk requires stellar-cli v30.0.0+ to build a contract". Use
    `stellar contract build` (`scripts/build-contracts.sh`).

## Requests to other owners

**Coordinator**

1. **`pnpm-workspace.yaml`:** in a clean copy `pnpm install` ends with
   `ERR_PNPM_IGNORED_BUILDS` (`Ignored build scripts: esbuild@0.28.2`) and exit code 1, so
   `pnpm install && pnpm demo` stops there. The app session asked for the same thing. In
   the clean copy this was added, after which install exits 0 and the demo, `tsx` and
   `vitest` run:

   ```yaml
   allowBuilds:
     esbuild: false
   ```

   `esbuild: true` was not tried. The repository's own file was not touched.
2. **`.github/workflows/ci.yml`:** the step
   `cargo build --manifest-path contracts/Cargo.toml --target wasm32v1-none --release`
   will fail (limit 15). Either install Stellar CLI 30.0.1 and run `stellar contract build`
   in `contracts/`, or drop the step: `cargo test` uses the files in `deployments/wasm/`
   when the CLI is not installed. That fallback was run here by starting the compiled test
   binary with a `PATH` that has no `stellar` in it (79 of 79 integration tests). It had to
   be done that way because rustup's `cargo` adds `~/.cargo/bin`, where the CLI is installed
   on this machine, back onto the `PATH`. The workflow itself was not run.
3. **To commit:** `contracts/Cargo.lock`; the four files in `deployments/wasm/` (the demo
   uploads them and CI's tests read them; `.gitignore` already lets them through);
   `deployments/testnet.json`; `pnpm-lock.yaml`. The `.gitkeep` files of `contracts/`,
   `packages/sdk/`, `scripts/` and `deployments/` were deleted because the directories now
   have content.
4. **Toolchain:** `contracts/rust-toolchain.toml` pins Rust 1.100.1 but only applies when
   cargo runs from inside `contracts/`. The root script `test:contracts` uses
   `--manifest-path` from the root, where it does not apply. A copy at the root would.
5. **README:** SPEC section 8 asks the README to say which token the demo used: a test
   token it issues itself (`TESTCLP`), not testnet USDC.
6. **SPEC:** points where what was built is more specific than the text, to record if you
   want them in: quorum is turnout; `propose_add_member` and `propose_remove_member` take a
   `reason`; proposals carry a sequential `number`; `Proposal` has `membersAtSnapshot`,
   `quorumVotes`, `createdLedger`, `executedLedger`.

**App session** and **delivery session:** see the two sections addressed to you above.
