# Koinon

> *Koinon* (κοινόν) is Greek for "what is held in common". The display name lives only in
> [`brand.json`](brand.json).

**The community's money only moves if the community voted for it.**

Koinon is a shared treasury for small member organisations: neighbourhood councils, rural
water committees, parent associations and cooperatives in Chile and Latin America.
Members sign in with a passkey, propose a payment and vote, one member one vote, and a contract on Stellar pays only what passed the vote and a waiting period.
Nobody, including the treasurer and the people who deployed it, can move the money any
other way.

Built for Stellar Hacks: Full Orbit, between 22 and 29 December 2026. Testnet only.

## Run it

Requirements: Node 22.13 or later and pnpm. Nothing else: no wallet, no keys, no Rust.

```bash
git clone https://github.com/mansep12/koinon.git && cd koinon
```

```bash
pnpm install
```

```bash
pnpm demo
```

`pnpm demo` creates its own testnet accounts, creates an assembly with five members, funds
its treasury, passes and pays a proposal, defeats another, adds and removes a member by
vote, and then tries seventeen things the contracts must refuse. It prints one row per
check with the expected result, the observed result and an explorer link, and exits
non-zero if any check fails. It takes about three and a half minutes.

Last run from a clean clone, 22 Dec 2026: **29 of 29 checks passed in 216 s.**

To run the tests (Rust 1.100.1 is pinned in `contracts/rust-toolchain.toml`):

```bash
pnpm test
```

To use the web app locally against testnet, in two terminals:

```bash
pnpm dev:sponsor
```

```bash
pnpm dev:app:testnet
```

Then open <http://localhost:5173>. Without the sponsor, `pnpm dev:app` runs the same
screens on a simulated chain kept in the browser, under a "Modo simulado" banner on every screen.

## Live on testnet

| What | Contract ID |
|---|---|
| Factory (creates assemblies) | [`CDB334WIEA4MPHZIXBKRQUY6PBWC34YG4ONEOOHCE7HLHJPUROMKTWQT`](https://stellar.expert/explorer/testnet/contract/CDB334WIEA4MPHZIXBKRQUY6PBWC34YG4ONEOOHCE7HLHJPUROMKTWQT) |
| Showcase assembly: governor | [`CBW4EW2NW7V4NEJVDXI5ER32GD32JUYZMSSLISYBUGZBTT5O7RNC5DX2`](https://stellar.expert/explorer/testnet/contract/CBW4EW2NW7V4NEJVDXI5ER32GD32JUYZMSSLISYBUGZBTT5O7RNC5DX2) |
| Showcase assembly: membership | [`CAVJSSZKSU5ZBXXYCOUPW5UI3HI3Q4NMBLMW7WJTKHB3SKOYHZJGEL6O`](https://stellar.expert/explorer/testnet/contract/CAVJSSZKSU5ZBXXYCOUPW5UI3HI3Q4NMBLMW7WJTKHB3SKOYHZJGEL6O) |
| Showcase assembly: treasury | [`CBKTA4UQP6H4R57SMX7ZUFZGIX5VRWKEEVN3GWVUVF4YR2HXRQ4U3HWS`](https://stellar.expert/explorer/testnet/contract/CBKTA4UQP6H4R57SMX7ZUFZGIX5VRWKEEVN3GWVUVF4YR2HXRQ4U3HWS) |
| Test token `TESTCLP` (no value) | [`CCIUCZXEQ5G2P3QH3WMJO245UF2CTXMT4F76L6NBMDSDS4WSC5BTDZQ5`](https://stellar.expert/explorer/testnet/contract/CCIUCZXEQ5G2P3QH3WMJO245UF2CTXMT4F76L6NBMDSDS4WSC5BTDZQ5) |

All addresses, WebAssembly hashes and deploy transactions are in
[`deployments/testnet.json`](deployments/testnet.json). The compiled contracts are in
[`deployments/wasm/`](deployments/wasm); their SHA-256 is their hash on chain.

**One payment, from proposal to transfer** (400,000 TESTCLP for "Reparación del techo de la
sede vecinal", 22 Dec 2026):

| Step | Transaction |
|---|---|
| A member proposes the payment; another account pays the fee | [`4fe7ca6d…`](https://stellar.expert/explorer/testnet/tx/4fe7ca6d653048390e5aa3e548a66b04d4d36c314c8b9694558c98ca309fb7c4) |
| Votes: three for, one against, one abstention | [`d67c4c71…`](https://stellar.expert/explorer/testnet/tx/d67c4c710783d4af6c4b55b807fcc92c531c617384729d7a7c6111daed05750c), [`56cb11a4…`](https://stellar.expert/explorer/testnet/tx/56cb11a49b6f2653b93dc74490885bb26dd30c7e2e3d8c6484d2603dd173e84e), [`3d5d3514…`](https://stellar.expert/explorer/testnet/tx/3d5d35140a50997b03055155f39c590db2276e940bcbbee9408283220b966e63), [`5719133e…`](https://stellar.expert/explorer/testnet/tx/5719133e5c80d66beeaf8f50ef500f648211fdf8d9ee17fb55ac2e181721bc28), [`fbbd10ec…`](https://stellar.expert/explorer/testnet/tx/fbbd10ecaf0473bf6daa1d5cf78e2b4924e2e19b6b45cfa70d5839569e168e36) |
| Voting over: the waiting period starts | [`ac5561a3…`](https://stellar.expert/explorer/testnet/tx/ac5561a3afeb4f4907673ad583f7faffcc8a5f40afe92d9edd405002d11f86bf) |
| Waiting period over: the treasury pays | [`6c555f22…`](https://stellar.expert/explorer/testnet/tx/6c555f22e6a87350206ce9f1249192b7fc2779343982eccec0e19f21178f8347) |

**Four refusals recorded on chain as failed transactions:**

| Attempt | Error | Failed transaction |
|---|---|---|
| A member calls the treasury directly | Unauthorized | [`2d6bc1ca…`](https://stellar.expert/explorer/testnet/tx/2d6bc1ca368a37b9368a6d56be0a5a554c5c04297b2ee5b5c3f2f07d831bab37) |
| Vote twice on the same proposal | 4216 `AlreadyVoted` | [`ad26b194…`](https://stellar.expert/explorer/testnet/tx/ad26b194ce6cf300aba90deb708dfaaf4cb046e4a5803d716fdc67b6b0cac1cc) |
| Execute the same proposal twice | 4208 `ProposalAlreadyExecuted` | [`af103dc8…`](https://stellar.expert/explorer/testnet/tx/af103dc8e5b6954adb314ea5c058e01c27dd1fb540b91350030e58420e21c24c) |
| Pay 800,000 when the treasury holds 600,000 | 300 `InsufficientBalance` | [`a06af2dc…`](https://stellar.expert/explorer/testnet/tx/a06af2dc1273054e828effb559af97ace36f47185e5dea9e9480f585fa20eaca) |

The other thirteen refusals the demo shows are simulations: the network is asked what the
call would do and answers with the error code. A call that fails in simulation cannot be
sent, so those have no hash.

## The problem

In these organisations the members decide and a few officers pay. Chilean law gives the
assembly the final say, requires a yearly account, and leaves the audit to a commission of
three members elected by the assembly (Ley 19.418, arts. 16, 22 and 32). Every one of
those controls acts after the money has left.

- A census of Chile's official registers counted **403,159 registered civil-society
  organisations** at December 2023, and **74.3%** of them are community organisations
  under Ley 19.418: neighbourhood councils and similar groups. By the strictest test only
  about a third have an up-to-date board.
  Source: Centro de Políticas Públicas UC, *Mapa de las Organizaciones de la Sociedad
  Civil 2023* (August 2024).
- **2,500 rural water services** supply an estimated 2.5 million people; 2,331 of them are
  run by member committees and 153 by cooperatives that collect tariffs every month.
  Source: Ministry of Public Works, Subdirección de Servicios Sanitarios Rurales, June
  2026, <https://ssr.mop.gob.cl/>.

The failure this targets is documented. In June 2026 a court in Copiapó convicted a former
neighbourhood council president for keeping CLP 11,477,160 of project funds that had been
deposited in the council's own bank account
([report](https://www.soychile.cl/Copiapo/Policial/2026/06/26/955511/condena-dirigente-vecinal.html)).
In 2023 the control office of one municipality reported CLP 300,548,162 in overdue subsidy
accounts across about 40 organisations
([report](https://www.biobiochile.cl/noticias/nacional/region-del-bio-bio/2023/09/09/lota-ofician-a-contraloria-por-300-millones-sin-rendicion-entregados-por-municipio-a-organizaciones.shtml)).

A 2025 audit by the Contraloría of 66 initiatives that one regional government financed
through transfers to civil-society organisations found 32 with no record that the activity
took place
([report](https://www.elmostrador.cl/noticias/pais/2026/02/04/contraloria-revela-millonarias-irregularidades-en-proyectos-financiados-por-el-gore-de-tarapaca/)).
And in December 2025 a court acquitted the two people accused over the funds of a housing
committee of more than 160 families, and pointed to the disorder in the committee's own
accounts
([report](https://eldesconcierto.cl/2025/12/04/la-historia-de-160-familias-que-dieron-170-millones-a-proyecto-habitacional-que-no-prospero-y-que-juicio-termino-sin-condenas)).

The evidence has limits. We found no national statistic on how often this happens, most of
the cases we list are complaints or charges and not convictions, rural water committees
barely appear among them, and we have not interviewed any organisation. All cases, figures
and the evidence against: [`docs/entrega/need.md`](docs/entrega/need.md).

## How it works

```
member (passkey)  ──signs──▶  sponsor service  ──pays the fee, submits──▶  Stellar testnet
                                   │ refuses anything outside its policy
                                   ▼
                    governor ──reads voting power──▶ membership
                       │  propose_payment / propose_add_member / propose_remove_member
                       │  cast_vote ▸ queue ▸ execute
                       ▼
                    treasury ──pays the recipient──▶ token
```

| Contract | What it does | Code |
|---|---|---|
| `membership` | The member register. One vote per member, snapshotted when a proposal opens. No transfer, no delegation | [`contracts/membership`](contracts/membership) |
| `governor` | Proposals, votes, waiting period. Three typed proposal kinds and nothing else; it builds the on-chain action itself | [`contracts/governor`](contracts/governor) |
| `treasury` | Holds one token. Pays only when the governor says so. No owner, no withdrawal function | [`contracts/treasury`](contracts/treasury) |
| `factory` | Creates the three contracts of a new assembly in one transaction | [`contracts/factory`](contracts/factory) |

The governor is built on **OpenZeppelin Stellar Contracts v0.8.0**, package `governance`
(Governor, Votes, Timelock). The published crate targets soroban-sdk 28, so its source is
vendored unmodified in [`contracts/vendor/stellar-governance`](contracts/vendor/stellar-governance)
and built against soroban-sdk 30.0.0; [`VENDORED.md`](contracts/vendor/stellar-governance/VENDORED.md)
says how to diff it against upstream.

What this project changes or adds on top of the library, each one deliberate:

- **Membership, not token balance, is the voting power.** Each member is their own
  delegate from admission and `delegate` always fails (error 202). Chilean law says the
  vote is "unipersonal e indelegable" (Ley 19.418, art. 12 a).
- **Typed proposals.** The library's generic `propose(targets, functions, args)` is not
  exposed. A proposal cannot carry an arbitrary call.
- **Quorum is turnout.** Votes for, against and abstentions all count towards it, as a
  share of the members at the snapshot. A proposal passes if turnout reaches quorum and
  votes for exceed votes against.
- **A treasury with no owner.** The only function that moves money is `pay`, and only the
  governor can call it.
- **Immutable.** No contract has an upgrade function, and an assembly's rules (voting
  period, quorum, waiting period) are fixed at creation.

**Fee sponsorship with abuse control** ([`sponsor/`](sponsor)). Members never hold XLM. A
small service pays the network fee, and refuses with a typed error anything outside its
policy: the contract must belong to a known assembly, the function must be on an allow
list, the signer must be a member on chain, each member has a daily cap and each assembly a
monthly budget. What it has paid per assembly is public (`GET /v1/spend`), and its policy
too (`GET /v1/policy`).

**Web app** ([`app/`](app)). Laid out for a phone screen, Spanish and English. No wallet on entry: a
visitor sees a real assembly read-only and can create their own in a couple of minutes.
Sign-in is a passkey; where the browser has none, a demo key kept in the browser, labelled
as such.

## How it differs from what exists

This is not the first member-voted treasury on Stellar, and it does not claim to be.

| Project | What it already does | What is different here |
|---|---|---|
| [Protocolo RAÍZ](https://github.com/JuanWimmin/Protocolo_Raiz) | One credential, one vote, non-transferable; passkey wallet; a contract pays only approved proposals. A neighbourhood fund fed by a 2% tip on tourism payments, in a native Android app | Here the money is the organisation's own. Members are admitted and removed by a vote of the members, not by an operator's invitation code. A waiting period between approval and payment is mandatory. It runs in a web page |
| [Tribe Builder](https://github.com/BuilderOSS/builder-stellar) | A full DAO framework on the same OpenZeppelin governor: NFT membership, treasury, delayed execution, auctions, arbitrary proposal actions. Requires a wallet | Here there are three proposal kinds and nothing else, no wallet and no fees for members |
| [Stolla](https://github.com/stolla-labs/stolla) | NFT-gated proposals and voting for Stellar project communities, on the same governor. Memberships are minted by an owner and can be transferred | Here membership cannot be transferred or sold, each member has exactly one vote, and no owner issues memberships after the founding list |
| Savings circles in this hackathon (about 36, three of them with passkeys and sponsored fees) | A contract holds the pot and pays members in a fixed rotation | Here members decide each payment by vote, and the recipient can be anyone, for example a roofer |
| Electronic voting and condominium software used in Chile | Votes, minutes, collections, statements | They record a vote and, separately, a payment made by an administrator. Here the payment cannot happen without the vote |

Among the 770 submissions to this hackathon listed on 22 Dec 2026, we found none that
declares the OpenZeppelin governance package (428 repositories with Rust manifests read).
Full comparison, including other chains: [`docs/entrega/prior-art.md`](docs/entrega/prior-art.md).

## Claims and how to check them

| Claim | How to check it |
|---|---|
| The whole flow runs on testnet | `pnpm demo`, rows 1 to 12 |
| Money cannot leave without a passed vote | `pnpm demo`, rows 13 and 14; tests `nothing_is_paid_without_a_proposal`, `a_member_cannot_call_the_treasury_directly` in [`contracts/tests/src/rejections.rs`](contracts/tests/src/rejections.rs) |
| The treasury has no owner and no other way out | `there_is_no_other_way_to_move_the_money`, `nobody_but_the_governor_can_pay` in [`contracts/treasury/src/test.rs`](contracts/treasury/src/test.rs) |
| One member, one vote, once | Rows 15 and 16; `a_non_member_cannot_vote`, `a_member_votes_once` |
| Voting power is fixed when the proposal opens | Rows 21 and 22; `a_member_admitted_later_cannot_vote_on_an_earlier_proposal` |
| A vote cannot be delegated or transferred | Row 26; `a_vote_cannot_be_delegated`, `there_is_no_way_to_transfer_membership` in [`contracts/membership/src/test.rs`](contracts/membership/src/test.rs) |
| The waiting period cannot be skipped | Row 18; `a_queued_proposal_waits_out_the_delay`, `a_passed_proposal_cannot_skip_the_queue` |
| A proposal pays once | Row 20; `a_proposal_pays_once` |
| No arbitrary proposals, no admin | `the_governor_has_no_generic_proposal_and_no_admin_functions`, `rules_cannot_change_after_creation` in [`contracts/tests/src/authorization.rs`](contracts/tests/src/authorization.rs) |
| The sponsor refuses what is outside its policy | `pnpm --filter sponsor test` (103 tests, every refusal) |
| A passkey account can propose, vote and pay with fees sponsored | Browser test `app/e2e/flow.spec.ts`; transactions listed in [`docs/status/app.md`](docs/status/app.md) |

Test counts on 22 Dec 2026: 137 contract tests (30 of them rejections), 2,768 test lines
against 1,247 contract lines; 28 SDK tests; 103 sponsor tests; 18 app tests.

## What is simulated or not done

**Simulated**

| What | How | Why |
|---|---|---|
| The money | The demo issues its own test token (`TESTCLP`) on testnet. Assemblies created from the app hold test XLM from friendbot. Testnet USDC is not used | No real funds are involved, and the run is deterministic |
| The organisation | The demo's members are accounts the script creates. No real organisation has used this | |
| Voting and waiting times | About one minute of voting and thirty seconds of waiting in the demo. The app also offers three days and 48 hours | So a full run takes minutes |
| The passkey gesture | Run only with a virtual authenticator in a headless browser. The signatures and their verification on chain are real; the fingerprint is not. **Not run on a physical phone** | |
| 13 of the 17 refusals in `pnpm demo` | The network is asked what the call would do and answers with the error code. The other 4 are failed transactions on chain | A call that fails in simulation cannot be sent |
| The app's default mode | `pnpm dev:app` with no configuration runs on a simulated chain in the browser, labelled on every screen | So the screens can be seen with no network |
| Names of people | Typed by each person, stored off chain, verified by nobody | |

**Not done**

- No conversion to or from pesos. Paying a supplier who only accepts pesos is not solved.
- Not on mainnet. No audit of these contracts. Smart Account Kit states it is unaudited.
- No recovery for a lost passkey, and no sign-in from a second device. Today the
  organisation would remove the old address and add a new one by vote.
- No secret ballot. Votes are public, so this is not suitable for electing officers or
  excluding a member, both of which Chilean law requires to be secret.
- No yearly budget or spending categories: every payment is voted one by one.
- No cancellation and no expiry: a queued proposal stays executable. A payment the
  treasury could not cover can be executed later if money arrives.
- `pnpm demo` uses ordinary key accounts. Passkey accounts are exercised only by the
  browser test.
- The contracts are immutable. A bug cannot be patched in place; a new version means a new
  factory and new assemblies.
- No hosted demo yet. The app and the sponsor run locally.
- The CI workflow runs the contract tests, the TypeScript tests and the app build on every
  push. It does not run `pnpm demo` or the browser tests.
- Tested only in Chromium on Linux.

More limits, with measurements: [`docs/status/contratos.md`](docs/status/contratos.md)
and [`docs/status/app.md`](docs/status/app.md).

**Legal limits**

- Chilean law requires a community organisation's funds to be kept in a bank or recognised
  financial institution in its name (Ley 19.418, art. 31). A treasury in a contract does
  not meet that wording. Today this can serve as the decision and audit record, or hold a
  pilot fund, not replace the bank account.
- The law has no rule on remote or electronic assemblies for these organisations. Whether
  a vote cast from a phone counts as an assembly decision is not settled.
- Removing a member here takes a simple majority with public votes. The law asks for two
  thirds, a hearing and a secret vote to exclude a member: this is not that procedure.
- Details and article references: [`docs/entrega/legal-and-limits.md`](docs/entrega/legal-and-limits.md).
  None of this is legal advice.

## Repository map

| Path | Content |
|---|---|
| [`contracts/`](contracts) | Rust workspace: four contracts, integration tests, vendored OpenZeppelin governance |
| [`packages/sdk/`](packages/sdk) | `assembly-sdk`: TypeScript client over Stellar RPC, typed errors |
| [`scripts/`](scripts) | The one-command demo and the deploy script |
| [`sponsor/`](sponsor) | Fee sponsorship service (Hono, SQLite, channel accounts) |
| [`app/`](app) | Web app (React, Vite, TanStack Query) |
| [`deployments/`](deployments) | Testnet addresses and compiled contracts |
| [`docs/SPEC.md`](docs/SPEC.md) | The specification the project was built to |
| [`docs/entrega/`](docs/entrega) | Need, prior art, legal limits, with sources |
| [`docs/status/`](docs/status) | What each part ran and observed, with transaction hashes |
| [`AGENTS.md`](AGENTS.md) | Commands and facts for automated tools |

Versions: Stellar protocol 30, Stellar CLI 30.0.1, soroban-sdk 30.0.0,
`@stellar/stellar-sdk` 17.4.0, OpenZeppelin `stellar-governance` 0.8.0 (vendored),
`smart-account-kit` 0.11.1, Node 22.13 or later, pnpm 12.

## Roadmap

Only what we would do next, in order. Nothing here is started unless the code says so.

1. **Show it to three real organisations** (one neighbourhood council, one rural water
   committee, one parent association) and write down what they say, including whether
   voting each payment is workable. Until then demand is an assumption.
2. **Budget proposals.** One vote approves a category and an amount for a period; payments
   inside it need no further vote. This matches the yearly budget the law already asks for.
3. **Record mode.** Let an organisation keep its money in the bank, as the law requires,
   and use the vote record as the authorisation the signers must attach to each transfer.
4. **Passkey recovery** by a vote of the members, and a path for members whose phones do
   not support passkeys.
5. **A way in and out of pesos** through an existing Stellar anchor, if one serves Chile.
   We have not verified that one does.
6. **Review of the contracts** by someone other than the authors before any real money.
7. **Mainnet**, only after 1, 3 and 6.

Not planned: a token, token-weighted voting, or yield on the treasury.

## License

MIT. See [`LICENSE`](LICENSE). The vendored OpenZeppelin code keeps its own MIT license.
