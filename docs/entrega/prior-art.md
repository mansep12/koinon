# Prior art

What already exists, so the README can say honestly how this project differs. Everything
here was opened on 22 Dec 2026. Where we only read a description or a file listing and not
the code, the row says so.

## 0. Findings that change what we can claim

1. **The idea is not new on Stellar.** Protocolo RAÍZ (a submission to an earlier regional
   hackathon) already has one credential, one vote, non-transferable membership, passkey
   wallets and a treasury that pays only approved proposals, in Spanish, for
   neighbourhoods. Tribe Builder and Stolla are DAO platforms on Stellar with member
   voting and a treasury. See section 3.
2. **The OpenZeppelin governance package is already used outside this hackathon.** A
   GitHub code search for `stellar-governance` in `Cargo.toml` files returned 63 files in
   about 20 repositories. Two of them, Stolla and Tribe Builder, are member-governance
   products.
3. **Among the 770 submissions to this hackathon, none uses that package directly.** We
   read the Rust manifests of every submission that has one (428 repositories): no
   `Cargo.toml` declares `stellar-governance`. Ten lock files contain it only because
   `stellar-tokens` pulls it in. An earlier note in this project said "1 of 770"; that
   came from matching the word "governor" in Ballast, whose governor is its own contract
   with no OpenZeppelin dependency. The claim to make is "none of the 770 submissions we
   could read", with the scan limits in section 1.
4. **What is left that is specific to this project** (each point must be checked against
   the code before it is published):
   - it is for an existing member organisation's own money (dues, raffles, tariffs), with
     rules taken from Chilean law (one personal, non-delegable vote per member; a public
     member register);
   - after the founding list, members are added and removed only by a vote of the
     members, with no operator or owner who issues credentials;
   - only three typed proposals exist; nobody can submit an arbitrary contract call;
   - a waiting period between approval and payment is mandatory;
   - members use a web page with a passkey, and a sponsor service pays fees under a cap
     per member, with typed refusals and a public spend report;
   - one command runs the whole flow on testnet and prints every rejection.

## 1. Among the 770 submissions

Method. Keyword search over the name and description of the 770 projects listed at
<https://stellarlight.xyz/hackathons/stellar-hacks-full-orbit> (list saved on 22 Dec 2026).
Strong terms (vote, governance, governor, DAO, treasury, cooperative, savings circle and
its local names, quorum, proposal, timelock, multisig, pooled, mutual aid) matched 92
projects. For the closest ones we read the README. Separately, a script read the Rust
manifests of every submission: 428 repositories had manifests and were read, 312 had no
Rust manifest, 19 were not single GitHub repositories and 11 could not be listed.

Submission pages are `https://dorahacks.io/buidl/<id>`.

### 1.1 Voting or member decisions

| Project (id) | What it does | Evidence | Difference |
|---|---|---|---|
| Ballast (54983) | Shows who can mint a Stellar asset and moves that power behind k-of-n post-quantum signers with limits and timelocks | [repo](https://github.com/shiran-yu/ballast), README and `contracts/governor/Cargo.toml` read | A fixed set of signers approves issuer operations. Not member voting, no membership, no community treasury. Its `ballast-governor` depends only on `soroban-sdk` |
| ClaimLedger (55496) | Registry of airdrop claim costs with a trust score that users vote on | [repo](https://github.com/Zhauxxx23/claimledger-stellar), README read | Votes rate an entry ("one vote per address per entry"); they move no money. Its README says Sybil resistance is designed, not implemented |
| Orbit Trust (54519) | Web of trust: people vouch for people; includes a poll contract with one vote per trusted account | [repo](https://github.com/zero-bots/orbit-trust), README read | Answers "who is a real person". The poll has no treasury and executes nothing. Freighter wallet |
| ArisanChain (55916) | Savings circle whose pot sits in a Stellar account that needs a majority of members' signatures | [repo](https://github.com/RenaldiRenaldi/arisanchain), README read | Majority signing is close in spirit, but there is no proposal, voting period, quorum or waiting period, and each member needs a funded account and a key |
| Proofgate (55387), Fleet (55490) | Gate contract upgrades behind a 2-of-3 attestation quorum and a review delay; upgrade many vaults with a public proposal and a timelock | [Proofgate](https://github.com/Soro-merge/proofgate), [Fleet](https://github.com/mg-mg-mg/fleet), READMEs scanned | Governance of code upgrades by a few attesters, not of a community's money |

### 1.2 Savings circles (about 36 projects)

Rotating savings circles under their local names (arisan, ajo, esusu, tanda, susu, chama,
gün). The contract or account holds the pot and pays members in a fixed or drawn order.

| Project (id) | Evidence | Difference |
|---|---|---|
| Turnpot (55142), Gün (55321), Orbit (55766) | [Turnpot](https://github.com/IykeSol/AjoCircle), [Gün](https://github.com/bars26/gun-stellar), [Orbit](https://github.com/Marvelousmicheal/orbit); READMEs scanned: all three mention passkeys and sponsored fees | Same onboarding as ours (passkey, no fees). The rule is a rotation fixed at the start; members never vote on a payment and the money always goes to a member |
| FairPot (55798), ArisanChain (54448, 55052, 55335), Arisan Orbit (54458), Ajo (54761), OrbitAjo (54979), and about 25 more | Submission list; FairPot and Ajo READMEs scanned (no voting terms) | Same: "no treasurer" means the contract follows a schedule, not that members decide each payment |

### 1.3 Group pots, clubs and cooperatives

| Project (id) | What it does | Evidence | Difference |
|---|---|---|---|
| PitchSplit (54912) | Match-fee escrow for amateur football clubs: players pay into a contract, the pitch gets paid | [repo](https://github.com/infplabofficial/pitchsplit), README scanned | Closest in user (a club with a volunteer treasurer). One fixed purpose per match; no proposals or votes |
| KoloPot (55934), OrbitPot (55591), OrbitJar (55099) | Goal-based group pots: beneficiary paid if the goal is met, refunds otherwise | Submission list; KoloPot README scanned | The beneficiary is fixed when the pot is created; no vote |
| FarmPay (55570) | Cooperative savings and supplier escrow for farmers | [repo](https://github.com/eze-godwin-chiedozie/farmpay), README scanned | The only submission that names cooperatives. No member voting found in its README |
| Shiokuri (55628) | Remittance vault with a 2-of-3 family emergency fund | [repo](https://github.com/aremys/shiokuri), README scanned | Three fixed signers in one family |

### 1.4 Donations and aid transparency

OrbitSadaqah (55829), RescueRails (54969), OrbitAid (55575), SovereignRail (56015) and
Tuppence (55978) make donations or aid spending publicly auditable. Evidence: submission
list; OrbitSadaqah README scanned. Difference: they show where the money went after an
operator sent it. None lets the community decide a payment before it happens.

### 1.5 Treasuries with signers or policies (about 35 projects)

Two large groups use the word "treasury": post-quantum k-of-n vaults (for example
QuantumVault, 55000) and spending-policy vaults for AI agents (for example Melo, 55034, in
which a contract pays only invoices the owner approved). Evidence: submission list;
QuantumVault and Melo READMEs scanned (no voting terms). Difference: one owner or a small
fixed set of signers sets the rules. There are no members and no votes.

### 1.6 Direct use of the OpenZeppelin governance package

None found in the 428 repositories with Rust manifests. `stellar-governance` appears in
ten lock files as a dependency of `stellar-tokens`: Sunnyfi (54637), Orbit Merge (54643),
Ajo (54761), Constella (54864), War of Captains (55025), Solidara Payouts (55553),
Spillway (55726), HushPay (55808), Countersign (55938) and Tranche (56005). In each we
read every `Cargo.toml`; none declares it (HushPay mentions it only in a comment).

Limits of the scan: repositories without a Rust manifest may hold contracts elsewhere;
30 repositories could not be read; the list grows daily, so the scan should be repeated
before submitting.

## 2. Earlier Stellar hackathons

Winner lists read on <https://stellarlight.xyz/hackathons> (29 past events; winners are on
record for 17 of them), plus the Stellar Development Foundation's post on Consensus x
EasyA 2024.

| Event | Project | Result | What it is | Evidence | Difference |
|---|---|---|---|---|---|
| Stellar Hacks ZK Gaming, Agents and Real-World ZK (2026); HackMeridian 2025 and 2026; Builder Summit 2026; Istanbul, Philippines and APAC events | none | | No winner did member governance or a community treasury | Winner pages of each event on the site above | The category has not been rewarded before, which also means nobody has shown that judges value it |
| Consensus x EasyA 2024 | Punch Starter | 4th | "social crowdfunding platform featuring a unique DAO-based oversight system" | [stellar.org post](https://stellar.org/blog/foundation-news/cash-to-defi-the-consensus-x-easya-2024-stellar-hackathon) | Crowdfunding with oversight by backers, not an organisation's own treasury |
| KALE x Reflector (2025) | Stratum | 7th | Multi-signature transactions made simple | Event page on StellarLight | Signers, not members |
| Build on Stellar Chile Ideatón 2026 (pitch and mock-up track) | Hive; Vaquitas; AuthFlow | winners | Collaborative funding for community events; verified citizen coordination; on-chain business approval flows | Event page on StellarLight | Chilean and community-oriented, but ideas and mock-ups; none describes a member vote that releases money |
| Stellar PULSO 2026 (winners not announced) | Protocolo RAÍZ | submitted | See section 3 | [repo](https://github.com/JuanWimmin/Protocolo_Raiz) | See section 3 |
| Regional ideathons, 2025 to 2026 | Colectiva; Stellar Campus Treasury; a community treasury DAO for micro-scholarships; Chancha+ (savings circles) | submitted, not winners | Group purchasing with "1 unidad = 1 voto" and a 24-hour timelock; a student treasury with votes "weighted equally or by contribution" | Event pages on StellarLight; repositories not all reachable | Vote weight follows purchases or contributions in the two we could read |

Not read: DoraHacks pages (they refuse plain requests), Sorobanathon winners, Consensus x
EasyA 2025 winners.

## 3. The closest existing projects on Stellar

| Project | What it does | Voting and membership | Onboarding and fees | State | Evidence | Concrete difference |
|---|---|---|---|---|---|---|
| **Protocolo RAÍZ** | Tourism payments network: a 2% voluntary tip on each payment goes to a neighbourhood fund; residents with a credential propose and vote how to spend it; a contract pays | "Una credencial, un voto. No se transfiere ni se vende." The census is fixed when a proposal is created. Credentials are issued when the territory's operator hands out an invitation code and a relayer signs it | Native Android app; passkey or 12-word phrase | Testnet, unaudited by its own statement; last push 18 Dec 2026 | [repo](https://github.com/JuanWimmin/Protocolo_Raiz), README read | The fund comes from visitors' tips, not from the members' own money. An operator decides who gets a credential; here members admit and remove members by vote. Payment happens in the transaction that closes the vote; here a waiting period is mandatory. Android only; here a web page. Its contracts are its own; here the OpenZeppelin governor |
| **Tribe Builder** (BuilderOSS) | DAO framework and web app, a Soroban port of Nouns Builder: "a group with a shared onchain treasury and NFT membership (one token, one vote)". Governor, treasury, queue and delayed execution, optional vetoer, auctions and a marketplace for memberships | One NFT, one vote; a tribe can lock transfers and restrict delegation to members. Uses OpenZeppelin `stellar-governance` | Stellar Wallets Kit (wallet extension or app). Its own design note of 21 Nov 2026 lists member wallets as a gap: "needs passkey smart wallets and fee sponsorship", status "Not built" | Active; last push 16 Dec 2026; MIT | [repo](https://github.com/BuilderOSS/builder-stellar), README and `docs/designs/sacco-tribes.md` read | A general DAO builder with many modules and arbitrary proposal actions, for people who already have a wallet. Ours is one narrow product: three proposal kinds, no wallet, no fees, rules taken from Chilean law. Their design note reaches the same conclusion we did about what a member organisation needs |
| **Stolla** | "NFT-gated DAO voting platform for Stellar project communities". Factory, community NFT, governor, timelock and treasury contracts | "1 NFT = 1 voting unit"; holders must delegate to themselves; transfers move the voting power. The community owner mints memberships; its README says an owner cannot revoke one and a holder can transfer it. Uses OpenZeppelin `stellar-governance` | Freighter or another wallet through Stellar Wallets Kit | Active; last push 21 Dec 2026. Its design record ADR-006 says the deployed governor is "signaling-oriented" and "must not control mainnet assets" until timelock and treasury are finished; timelock code exists in the repository | [repo](https://github.com/stolla-labs/stolla), README, ADR-001, ADR-006 and governor source read | Membership is a transferable token issued by an owner, and one holder can hold several. Ours is non-transferable, one per member, changed only by vote. Theirs targets crypto project communities with wallets |
| Script3 Soroban Governor | Governor library and UI for Soroban, funded by the Stellar Community Fund | Token-weighted with delegation: "Voting supports both custom Soroban tokens and Stellar classic tokens" | Wallet required | Contracts last changed Jul 2024; UI May 2026 | [repo](https://github.com/script3/soroban-governor) | Token holders, not members |
| OpenZeppelin `stellar-governance` | Governor, Votes and Timelock modules, with token-based examples | Documentation: "It enables a community of token holders to collectively decide on protocol changes". Voting units must be delegated before they count | Not applicable (library) | v0.8.0 | [repo](https://github.com/OpenZeppelin/stellar-contracts), [docs](https://docs.openzeppelin.com/stellar-contracts/governance/governor) | The base we build on. We add membership as the vote source, typed proposals, and the treasury, and we switch off delegation to others (see `legal-and-limits.md`, section 6) |
| Stellar Community Fund voting contracts (Neural Quorum Governance) | Reputation-based voting to allocate the fund's awards | Reputation-weighted with quorum delegation | Not checked | Last change Nov 2026; states it "has not been audited" | [repo](https://github.com/stellar/stellar-community-fund-contracts) | Allocates grants for one programme; not a treasury for small groups |
| OpenZeppelin `guardian-coordinator`; Refractor; LOBSTR Vault | Collect and coordinate signatures for multi-signature accounts | Signer thresholds | Wallet or signer app | Active | [guardian-coordinator](https://github.com/OpenZeppelin/guardian-coordinator), <https://refractor.space>, <https://vault.lobstr.co> | Coordination among a few signers. No proposals, members or votes |
| Smart Account Kit threshold policies | Smart accounts with passkeys can require several signers or weighted signers | Signer thresholds | Passkeys; optional relayer | Active; states it is unaudited | [repo](https://github.com/stellar/smart-account-kit) | We use this kit for member accounts. Its multi-signer policies fit a board of three, not an assembly of fifty with a voting period |
| Other Stellar Community Fund projects (Escala "Embedded Collective Investment", CommuniDAO, Smart Treasury Account, VaultDAO, Harmonia) | Investment groups for NGOs with treasury release on quorum; Discord-based DAO tooling; policy-based treasury wallets; multi-signature treasuries | Soulbound plus project tokens; NFT membership; signers | Mostly not verified | Varies | [fund project list](https://communityfund.stellar.org) | None is aimed at neighbourhood councils, water committees or small cooperatives. Details come from project pages, not code |

Other repositories that use the OpenZeppelin package, by file path only (code not read):
lending and exchange protocols and a proof verifier use its Timelock for their own admin
operations (for example `XOXNO/rs-lending-xlm`, `NethermindEth/stellar-risc0-verifier`).
That is protocol administration, not member governance.

Accounts searched on GitHub for repositories about governance, voting, DAOs, treasuries,
multi-signature, community and sponsorship: `stellar`, `stellar-experimental`,
`OpenZeppelin`, `script3`, `lumenloop`, `Stellar-Light`, and the public accounts of Stellar
developer-relations staff and ecosystem tool maintainers. The search matches repository
names and descriptions only. Apart from the rows above, it returned nothing close: no
community treasury, no member-voting product.

## 4. Other chains

| Product | What it does | Who decides | Onboarding and fees | Evidence | Difference |
|---|---|---|---|---|---|
| Safe | Multi-signature smart account | A threshold of signers | Wallet | <https://docs.safe.global/home> | Signers decide, not all members |
| Snapshot | Off-chain voting: "vote easily and without gas fees" | Configurable strategies | Wallet; no fees | <https://docs.snapshot.box> | The vote does not bind the money. The bridge that executed Snapshot results on chain (oSnap) carries a deprecation notice dated 15 Dec 2025 in its [documentation](https://docs.uma.xyz/resources/osnap) |
| OpenZeppelin Governor on EVM, with Tally (now Cactus) | The original Governor and its main interface | Token-weighted | Wallet; gasless voting offered by the interface | <https://docs.openzeppelin.com/contracts/5.x/governance>, <https://docs.tally.xyz> | Built for large token-holder DAOs |
| Aragon OSx | Modular DAO framework with token-voting and multi-signature plugins | Token holders or signers | Wallet | <https://docs.aragon.org> | Protocol and institutional focus |
| Moloch / DAOhaus | Shares-based DAO where members can exit with their share ("ragequit") | Share-weighted | Wallet | <https://github.com/HausDAO/Baal> | Shares are capital. Fits investment clubs; in a neighbourhood council nobody owns a share of the fund |
| Colony | Team payments and governance | Reputation-weighted | Not verified | <https://docs.colony.io/learn/governance/reputation> | Weight follows contribution, not equal membership |
| Realms; Squads (Solana) | DAO and treasury; multi-signature | Token holders; signers | Wallet | <https://docs.realms.today>, <https://docs.squads.xyz/introduction> | Same as above |
| Vocdoni | Verifiable voting for organisations with a member census: "Tus miembros reciben un enlace, hacen clic, votan y listo." | One member, one vote per census | Link plus a code; no wallet | <https://vocdoni.io/es> | Closest in onboarding and in user (member organisations). It only votes; it moves no money |
| Open Collective (not blockchain) | Transparent group budget held by a fiscal host | Admins approve each expense | Email account | <https://documentation.opencollective.com/collectives/spending-money> | Closest in spirit. Approval is by admins, not by a member vote, and a host organisation holds the money |
| Decidim (not blockchain) | Participation platform used by municipalities | Configurable | Web account | <https://decidim.org> | Deliberation and participatory budgets; no treasury |
| Grassroots Economics (Celo) | Community vouchers and commitment pooling | Not verified | Not verified | <https://grassrootseconomics.org> | Community currency, not a voted treasury |
| Bloinx; Vaquita | Savings circle ("tanda") on Celo; personal savings app active on Base and Stellar | Rotation; individual | MetaMask; app | <https://github.com/Bloinx/bloinx-v1>, <https://vaquita.fi> | Latin American and community-flavoured, but no member vote over shared money |

What none of the above combines, as far as we could verify: equal member voting, a
treasury that executes only what was voted, and onboarding without a wallet or fees.
Vocdoni has the first and third without money. Governor-based products have the first two
only for token holders with wallets.

## 5. What Chilean organisations use today (not blockchain)

| Tool | What it does | Does it stop a payment that was not voted? | Evidence |
|---|---|---|---|
| Bank account in the organisation's name, usually with two signatures | Required by Ley 19.418 art. 31 | No. Those who hold the signatures can pay; see the cases in `need.md` | [law text](https://www.bcn.cl/leychile/navegar?idNorma=70040) |
| Informal handling by a treasurer (cash, personal account) for class and parent funds | Collecting and paying small shared funds | No. A 2024 press piece on class treasurers says "no hay una institucionalidad para llevar un control más efectivo de las finanzas" | [24horas.cl, 14 Oct 2024](https://www.24horas.cl/actualidad/nacional/tesoreras-de-curso-que-se-roban-el-dinero-como-se-llama-el-delito-consecuencias-penales) |
| Quórum (quorum.cl) | Digital assemblies and votes for unions, associations and neighbourhood councils: member roll, live quorum, secret vote, minutes | Votes only; it does not hold or move money | <https://quorum.cl> |
| EVoting | Electronic voting and assemblies; lists cooperatives among its users | Votes only | <https://evoting.com> |
| ComunidadFeliz, Edifito, Kastor | Condominium administration: expense statements, online votes, bank reconciliation | No such claim. Voting and payment are separate features; the administrator pays | <https://comunidadfeliz.cl>, <https://edifito.com>, <https://kastorsoftware.cl> |
| APR Software | Billing and collection for rural water services ("Más de 300 Servicios Sanitarios ya confían en nosotros") | No. It bills and collects | <https://aprsoftware.cl> |
| Khipu, Flow, Fintoc | Collecting payments by transfer or link | No | <https://khipu.com>, <https://web.flow.cl/es-cl>, <https://fintoc.com/cl> |
| Migestionline (2016) | A site to make finances transparent in unions, neighbourhood councils and parent associations | No claim found; the site did not respond in Dec 2026 | [Diario Financiero](https://www.df.cl/empresas/innovacion-y-emprendimiento/noticias/lanzan-web-para-trasparentar-manejo-de-dinero-en-organizaciones-sin) |

Reading: in Chile, voting tools and money tools are separate products. Electronic voting
for assemblies exists and is sold to exactly these organisations; so does collection
software. We found none that ties the payment to the vote. That link is the only thing
this project adds over them, and it comes with the limits in `legal-and-limits.md`.

Not found: any source describing how neighbourhood councils keep their books in practice
(paper ledger, spreadsheet, messaging groups). We assume this from experience; it is not
evidence.

## 6. Not verified

- Whether Protocolo RAÍZ, Stolla or Tribe Builder will be entered in this hackathon. None
  is in the list of 770 as of 22 Dec 2026.
- Live deployments of the three: only repositories were read.
- Stellar Community Fund project details beyond their public pages.
- Trademark or name conflicts of the project's own name.
- Several tools on the original search list were not researched (other neighbourhood and
  school apps, wallets, several Celo projects).
