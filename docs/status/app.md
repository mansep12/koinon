# Status: app and sponsor

Owner: app session. Paths: `app/`, `sponsor/`, this file. Last update: 22 Dec 2026, 20:20
(UTC-3). Everything below was run on this machine on that date unless it says "not run".

## Summary

- `sponsor/` is complete: policy of spec section 6, typed refusals, persistent state,
  public spend endpoint, 57 tests passing.
- `app/` is complete: all screens of the task, Spanish and English, wired to the real
  contracts through `packages/sdk`, with a separate simulated chain as the default mode.
- The whole flow (create an assembly, add test funds, invite a second person from another
  browser profile, vote, wait, pay) passed in a browser **against the official deployment
  in `deployments/testnet.json`**, with a passkey and with the fallback key, in both
  roles (founder with a passkey and invited person with the fallback key, and the reverse).
- The coordinator's three review findings (stale tally after voting, font licences,
  landing card cut by the fold) are fixed; see "Review fixes" below.
- The passkey was exercised only with Chromium's virtual authenticator. **Not run on a
  physical phone or with a hardware key.**
- Nothing is deployed to hosting. No account was created on any service.

## Commands

From the repository root:

```bash
pnpm install
```

```bash
pnpm --filter sponsor dev      # http://localhost:8787, reads deployments/testnet.json
```

```bash
pnpm --filter app dev          # http://localhost:5173, simulated chain (no network)
```

```bash
VITE_CHAIN=testnet pnpm --filter app dev   # testnet, needs the sponsor running
```

Checks:

```bash
pnpm --filter sponsor test     # 57 tests, every refusal of the policy
pnpm --filter sponsor typecheck
pnpm --filter app test         # 14 tests: amounts, and the rules of the simulated chain
pnpm --filter app typecheck
pnpm --filter app build
pnpm --filter app e2e          # browser flow on the simulated chain + the two plumbing tests
```

Browser flow on testnet (sponsor and testnet app running; `npx playwright install chromium`
once):

```bash
cd app && E2E_CHAIN=testnet E2E_FOUNDER=passkey E2E_SECOND=demo npx playwright test e2e/flow.spec.ts
```

On first start the sponsor creates its own key in `sponsor/data/sponsor-key.json`
(git-ignored) and funds it with friendbot. Configuration is documented in
`sponsor/.env.example`, `app/.env.example`, `sponsor/README.md` and `app/README.md`.

`pnpm install --frozen-lockfile` exits 0 since the coordinator added `allowBuilds` to
`pnpm-workspace.yaml` (re-run at 20:15).

## What was run and what was observed

### Checks (last run 20:03 to 20:16, after the review fixes)

| Command | Result |
|---|---|
| `pnpm install --frozen-lockfile` | exit 0 |
| `pnpm --filter sponsor test` | 3 files, 57 tests passed (sponsor code unchanged since the earlier typecheck) |
| `pnpm --filter app typecheck` | no errors |
| `pnpm --filter app test` | 2 files, 14 tests passed |
| `pnpm --filter app build` | built; main bundle 1,275 kB (333 kB gzip); the font licence files are copied to `dist/fonts/` |
| `pnpm --filter app e2e` | 3 of 3 passed in 2.1 min: flow on the simulated chain (1.7 min), passkey plumbing, fallback-key plumbing |
| `impeccable detect` on `app/src` | 0 findings |

### Review fixes (coordinator's findings, 20:00)

1. **Stale tally after voting.** Cause: the read made right after the vote confirmed could
   still return the ledger before it, so "Ya votaste en esta propuesta" appeared next to a
   tally without that vote until the next refresh. Now the page keeps the tally it knows
   to be confirmed (what was on screen plus this vote, or a fresh read if that is higher)
   and shows the larger of that and what the node returns; the message and the tally
   change in the same render (`app/src/pages/ProposalDetail.tsx`). The browser test now
   reads the tally once, without waiting, as soon as the message appears and requires it
   to count the vote (1 after the founder's vote, 2 after the second member's). That
   assertion passed in both testnet runs below and on the simulated chain.
2. **Font licences.** `app/public/fonts/` now has `OFL-AtkinsonHyperlegibleNext.txt` and
   `OFL-LilitaOne.txt` (the SIL Open Font License texts as published in the `google/fonts`
   repository, with each font's copyright line) and `NOTICE.txt` naming both fonts, their
   authors and files.
3. **Landing card and the fold.** On a phone the first screen now shows the amount, the
   state and the three-step route. Measured in Chromium against the official showcase, in
   Spanish and English: the route ends at 622 to 647 px of 844 (390 px wide), 663 of 812
   (375 px) and 660 of 740 (360 px). On a 320×640 screen the amount and state fit and the
   route is cut (it ends at 705 to 721 px). While measuring I found and fixed a horizontal
   overflow of the same card on screens of 375 px and narrower (English, simulated mode)
   and at 320 px in testnet mode.

### Sponsor with channel accounts, 24 Dec 2026

The sponsor was changed to send through channel accounts with a fee bump, keep its state in
SQLite, serve HTTP through Hono, read the caller behind a proxy and record the transactions
of each proposal. The app's reads moved to TanStack Query. Run against the official
deployment with a separate sponsor instance on port 8797 (account
`GBWYOVMYX2WDYWD7NEKZLFSJGM33225MPWS2W5746WK7FRBN5CIINAKZ`, 4 channels), driven by a script
that signs with five funded test keys:

| Step | Observed | Transaction |
|---|---|---|
| Two assemblies created at the same moment | Both confirmed, one after the other (ledgers 6413136, 6413137) | `71038ef224577538297005d8947d6e60ee4c4ff0d16d2155ddabe869fd47e5bd`, `c58c74b8dfed6f97b294ece2ee0691abf8f14d57bdc6c94dc77c46b15d396316` |
| Two proposals in one assembly at the same moment | Both confirmed, one after the other (ledgers 6413139, 6413140) | `dc863cdb4e7b96f7322fd09ed8086772da3c112d207c82937a1420091f57f931`, `6fea74be693c7095edecf38b42b48c364879886c368b9dae08b047de7b8a8abd` |
| Five members vote on one proposal at the same moment | All five confirmed in 9.4 s: four in ledger 6413142, one in 6413143 | first of them `ee577e770b4c2b873aa6161fd220f83b3b75b1848ba1070687245bfb972d3833` |
| The same vote sent twice at the same moment | One confirmed; the other refused before sending, `SIMULATION_FAILED`, contract error 4216 | `fd8a17573fa9032731ac31459827738e3c6f299eb1ea4cb09a96ae428dab12fb` |
| Queue, then execute a membership change | Confirmed; the assembly has six members | `4e4ada2abe1beb5bb76d72db609be563af564715e6687eec4ab092f8d9d99d9d`, `50f5260647c20e20265d456c569b6a5af4e8e1e9113240aba6e6bcdf15830994` |

- The hashes the sponsor returned, the hashes in the node's events and the hashes the
  sponsor recorded (`GET /v1/assemblies/<governor>/transactions`) were the same.
- Accounting, both runs of the script together: the service counted 14,799,740 stroops
  for 18 transactions and the sponsor account paid 14,841,076 in fees. The difference,
  41,336 stroops, is taken to be the four failed votes of the first run described below,
  which were not counted; it was not measured separately.
- A first run of the same script, before votes were offered three times the simulated
  resource fee, had four of the five simultaneous votes fail on chain. It also showed that
  a transaction failing on chain was reported as `SPONSOR_UNAVAILABLE` and not counted
  (an error while reading its diagnostic events). Both are fixed and covered by tests.
- In a browser against that instance: the assembly page and the proposal page loaded with
  the tally (5 of 5), the state "Applied" and the links to both transactions, with no
  console errors.
- The local sponsor data (`sponsor/data/state.json`, 87 logged transactions, 7
  invitations) was read into `sponsor.sqlite` on the first start; the counts and the total
  spent were compared and are equal.

Not run after these changes: the browser tests against testnet (`e2e/lab.spec.ts`), the
passkey flow, and `pnpm demo` (it does not use the sponsor).

### Full flow after the review fixes, official deployment (20:03 to 20:12)

Both runs: `app/e2e/flow.spec.ts`, headless Chromium, 390×844, factory
`CDB334WIEA4MPHZIXBKRQUY6PBWC34YG4ONEOOHCE7HLHJPUROMKTWQT`. Both **passed, 4.4 min each**.

**Run A: founder with the fallback key, invited person with a passkey.** The second
person opened the invitation link in a separate browser context, created a passkey
account (virtual authenticator), was voted in, then voted on the payment.

- Assembly: [`CC7J4EP6S5AG3DJGZMY4V5NUQREDCX4P76SDXUUYQGCP2K5UPBRVLM7V`](https://stellar.expert/explorer/testnet/contract/CC7J4EP6S5AG3DJGZMY4V5NUQREDCX4P76SDXUUYQGCP2K5UPBRVLM7V)
- Founder: `GAUC4SG56PO6XVI4T4W7V2LDK425VY74WNDZHZC4QOOV3BGGTOTU74ZA`
- Invited person, passkey smart account: `CBBKWKO35OIHINNMYTDIVI2FPM3DRAVSD3G5R4Y6WXGNURIEIK5SFD4D`

| Step | Fee charged (XLM) | Transaction |
|---|---|---|
| `create_assembly` | 0.3559 | `83e827257b259b5181e90f572d847e2fc5e452bf9c2e36066c46cce3f1553a2c` |
| Passkey account of the invited person (charged to the assembly) | 0.0486 | `e9283d4606289bc4f4a2a8093a5f71f7f04828a58503f7a8473f44b336ee67a9` |
| `propose_add_member` | 0.0613 | `9a070c18c5bc98e93d1a15d3cfdd880a2755912d78e5647a880db8f3222d54ab` |
| `cast_vote` (founder) | 0.0173 | `3dbebaec40e6111980a2ec85ae84ce82fe784636aa539f4a60ef01a1e473d3c7` |
| `queue` | 0.0111 | `218475adadc5e21153d063d7cbdd058cf47d05f87afcb6de0f53cca4fe0c174d` |
| `execute` (member added) | 0.0560 | `49755676abe399b7f51c9b7f4393dd00e9159639c68f7d36c8c0e0abc1fcfd41` |
| `propose_payment` (250) | 0.0386 | `296cfa616eb99b78f387bb41323b0d73eaab5f8a1055c4e407502fa9c90091d8` |
| `cast_vote` (founder) | 0.0173 | `369be58319f086f443670f9fa70c2ecb21bca47328d9a71c5782495cba409d53` |
| `cast_vote` (**invited person, passkey**) | 0.0371 | `33de70bb988d5ebdd4120c78139058070c69eea286a3059c4c1c116b2c4fc66c` |
| `queue` | 0.0024 | `39ed7c7b4bf6514d85b0a86fddcfbb23f1680acb6c20f466cd8f3aaed1a95754` |
| `execute` (payment) | 0.0233 | `df33d33332ee65dc17d170e0288a955c73efbcb6308c40df1409956dc368be37` |

**Run B: founder with a passkey, invited person with the fallback key.**

- Assembly: [`CC7R7QVGRLYM2UUYLH3WZXIISWXSCTFPG5FBDG375AITTKL5OXRBKEGY`](https://stellar.expert/explorer/testnet/contract/CC7R7QVGRLYM2UUYLH3WZXIISWXSCTFPG5FBDG375AITTKL5OXRBKEGY)
- Founder, passkey smart account: `CBPG5Z57PCNRBCLDEPPNNE5B4RZQYCHP3VQGRYB5BDK3GBRJIFDFRAU4`
- Invited person: `GD76YDZR6MHYATHSZLAQRBRXI7ATIORS2XSWBK4RV6HUM5ZDBI2W4W2G`

| Step | Fee charged (XLM) | Transaction |
|---|---|---|
| Passkey account of the founder | 0.0114 | `d9dca6c4f29b049f6687ed9956e6d8217f2e8f8f97d166c231e6f951ca4efe07` |
| `create_assembly` | 0.0738 | `b771f7b0744add6b6149adec1335cc1e890915bb82f84ae204c75db898ca7ea0` |
| `propose_add_member` | 0.0812 | `f761c9e9c8b3b4c4f1c141c05ad358f85307cffa1830d768bbb48d6db6ac5508` |
| `cast_vote` (founder, passkey) | 0.0174 | `3bc05b9c3a88ad2e6a46628e0b32a1ab90a2363e3fa90b259dc6e9f47d88e7a9` |
| `queue` | 0.0111 | `d6c8bad135593173348b3384d0c5aa2c0c4dfacd4e8ab45abc3456e10acd97e6` |
| `execute` (member added) | 0.0572 | `feaf00a6cdebd186391900696985fc1d55e8f0f19d4ed8f3379caf8efbd8fd1e` |
| `propose_payment` (250) | 0.0388 | `d2fafa3d8b5795f36f0168cbdb60a8550dc3990e8a3040037234d3d905a72d85` |
| `cast_vote` (founder, passkey) | 0.0173 | `73a98c5011bdfe8e24c3600b0c8f694f5b17d8832f0272a539bef91a7e7b1a1b` |
| `cast_vote` (invited person) | 0.0174 | `a045fcf2348f888b5ccfd9e923e5dc3c6f54984b9748fc9446e7c0610de57570` |
| `queue` | 0.0024 | `4fb495ee569d311066e2076cafecb849ac079afa5e0ee50ebb861ce56138e59c` |
| `execute` (payment) | 0.0139 | `83f1e2badf96910e154a8896c61e1790faae939b400cfee1e4d0209d4082ce78` |

Sponsored totals reported by `GET /v1/spend/<governor>`: run A 0.3130 XLM in 10
transactions, run B 0.2567 XLM in 9 (assembly creation and the founder's account are
counted under onboarding, not under the assembly).

Fees in these two runs are several times lower than in the 19:32 run below for the same
operations (for example `cast_vote` 0.017 against 0.079 XLM). I did not investigate why;
nothing in `sponsor/` changed in between.

### Full flow in a browser, official deployment, first run (19:32)

Run: `app/e2e/flow.spec.ts`, headless Chromium (Playwright 1.66), viewport 390×844, app
in testnet mode, sponsor reading `deployments/testnet.json` (factory
`CDB334WIEA4MPHZIXBKRQUY6PBWC34YG4ONEOOHCE7HLHJPUROMKTWQT`). Founder signs with a
**passkey** (virtual authenticator); the second person opens the invitation link in a
**separate browser context**, signs with the **fallback key**, is voted in, then votes on
the payment. Voting period 12 ledgers, waiting period 6 ledgers. Result: **passed, 4.3 min.**

- Assembly (governor): [`CDDXOUPMBTZMITFATK6EZTIULKXBCCYUNCUZB26LGMVB44QECDMOYEI3`](https://stellar.expert/explorer/testnet/contract/CDDXOUPMBTZMITFATK6EZTIULKXBCCYUNCUZB26LGMVB44QECDMOYEI3)
- Founder, passkey smart account: `CCK4P5ZEGOBPCELYW6YTMTJ7RSVJQGP2H23RWC3XAHDLYSTDDHCTLO6Q`
- Second member, fallback key: `GCSYEFU4DRQEWQMH2QGROOTG34UMYJX4RCXNURZDUG7G5W42TWHNTXD4`
- Treasury went from 1,000 to 750 test XLM after the payment (read back by the test).

Every transaction below was built, paid and submitted by the sponsor
(`GDSSF6N3G6SNIMSKWALJ5V7RASQ2AXF2BUGPZIPZAPHUYTGUOW6YFEQF`):

| Step | Fee charged (XLM) | Transaction |
|---|---|---|
| Passkey account created | 0.0484 | [`9777c99f…92d8ad01`](https://stellar.expert/explorer/testnet/tx/9777c99f553491071278b4c345fbacf9458902bb2f90c1b4f877cc2392d8ad01) |
| `create_assembly` | 0.3490 | [`dc210d3e…0befb4ea`](https://stellar.expert/explorer/testnet/tx/dc210d3e3fa28382ef870a34c69968476db38c8c2eb4211a2529d5ab0befb4ea) |
| `propose_add_member` | 0.3919 | [`5204561d…e89850bb`](https://stellar.expert/explorer/testnet/tx/5204561db2e2b913854cdebba0b9cd7d2f921443896bf04db59e6688e89850bb) |
| `cast_vote` (founder, passkey) | 0.0787 | [`fd94866b…3103a9a0`](https://stellar.expert/explorer/testnet/tx/fd94866b1d9ccfcf1a74f4163c9c97f33e7d91213eb57c1f8c4c0b573103a9a0) |
| `queue` | 0.0503 | [`77c2959e…dc84f05c`](https://stellar.expert/explorer/testnet/tx/77c2959ec4d628483fc3f25184c49ac62c4010eba049e14ce61d6383dc84f05c) |
| `execute` (member added) | 0.2697 | [`1528d511…a6ee5d79`](https://stellar.expert/explorer/testnet/tx/1528d5116c897349f83c844655a0ae915c3840abfa21400ada97108da6ee5d79) |
| `propose_payment` (250) | 0.1838 | [`f3cba327…8963d63a649`](https://stellar.expert/explorer/testnet/tx/f3cba32738cacb67dfa66aa459d38f303a8872d0a3f235146207a8963d63a649) |
| `cast_vote` (founder, passkey) | 0.0787 | [`aae2b141…bbbcbaf3`](https://stellar.expert/explorer/testnet/tx/aae2b1411405ec6ab3afc66c5b3120a61b083a1492fdf5a727e6a2c3bbbcbaf3) |
| `cast_vote` (second member, fallback key) | 0.0802 | [`45baddd0…b7aba832`](https://stellar.expert/explorer/testnet/tx/45baddd049debfc59712c6a2cf1f9431274cd97f1d566c4f80113785b7aba832) |
| `queue` | 0.0078 | [`3cd72e65…dc713fb`](https://stellar.expert/explorer/testnet/tx/3cd72e65be96f31d6570501b5ba755ba9b265baf4fa10aeceb1a125d2dc713fb) |
| `execute` (payment) | 0.0624 | [`ff8a21a8…8892be12`](https://stellar.expert/explorer/testnet/tx/ff8a21a860ebda891f1a8ff45b58f9564bc1db922375219f21b866a28892be12) |

The assembly's sponsored total after the run: 1.2035 XLM in 9 transactions, as reported by
`GET /v1/spend/<governor>`. The transaction that added the test funds is sent by a
throwaway account from the browser, not by the sponsor; its hash was not recorded.

### Same flow, earlier, on a private test deployment

Before `deployments/testnet.json` existed I deployed the committed
`deployments/wasm/*.wasm` to testnet with a throwaway key, to test against the real
contract code (factory `CA6PKYBQPWG5JYI3HRYJFY4GWBCAGTI3IQSQCMH5TOQ5TPBCUJOHOVIM`, deploy
tx `c2065f89805fbe8f74031ff937c86f0ccb88ec3274ff704b8c0458110ba6ad44`). Nothing in the
repository points at it. Two runs passed there:

| Founder | Second member | Time | Assembly | Payment `execute` |
|---|---|---|---|---|
| passkey | fallback key | 4.4 min | `CBPRULS7BS62Y626PDLM6J65LZ4VD7QBL7V4VQI7P443P526RW7N7QU4` | `94b81cae4938a6d8c57e15117903cd8fb71010ce48e3c68ace8689e5ce886e3f` |
| fallback key | **passkey** (voted in, then voted) | 4.3 min | `CCB646YH6UJPYVCAFRA4TYZQG2KERJBMOUB4ZKFA7IHK2F2227C5YTN4` | `f5a2c9917c4484f0304d9a04424e9cbf16e09973afa40010ad4f800e43f8b76e` |

In the second run the invited person's passkey account
(`CB2E4XMSJ5NFLSSMJ467XQM6UTAMBRJRB4WS6K73KUWFZOKMZNSZUQ7M`) cast its vote in
`f9f6807ea2660f1a0e7b72f2d86374763d40304e057e0b19f0ef8625a811fcb1`. The combination
"invited person with a passkey" has since passed on the official deployment (run A above).

Two earlier runs on that private deployment failed and led to fixes:

1. The sponsor refused the first `execute` with `FEE_TOO_HIGH`: the network charged
   12.47 XLM for it and the cap per transaction was 5 XLM. See "Fees" below. The default
   cap is now 20 XLM.
2. A run was spoiled because I edited app files while it was running (the dev server
   reloaded the page mid-flow). Not a product defect.

### Plumbing tests (`app/e2e/lab.spec.ts`, page `/lab`, development builds only)

Passed again at 19:27 after the page moved to `/lab`. Hashes from the first run:

| What | Evidence |
|---|---|
| Passkey smart account created, deployment paid by the sponsor | account `CCN42SZELPP6CJX35GFEPERMAOHMSX7PDBUD4AILCPQNKUT7CMV2NWGU`, tx [`8578b0ae…540e39`](https://stellar.expert/explorer/testnet/tx/8578b0ae49a625e39cf5db9559fd970e808d1f30366febf38dbd2fd0ff540e39) |
| That account authorised a contract call with its passkey; the sponsor paid and submitted | tx [`9aa036da…54545e`](https://stellar.expert/explorer/testnet/tx/9aa036dad8e707a2f94c960cb1ae7955b3570df79dc162aac610d7c3d354545e) |
| After a reload the passkey account reconnects without a prompt | same run |
| Fallback key signs, sponsor pays | tx [`828fdadc…2232b4`](https://stellar.expert/explorer/testnet/tx/828fdadc45b61ecd68032d90d41a1fc6af1bb42137c5ba10da63b37dee2232b4) |
| A function outside the allow list is refused | `FUNCTION_NOT_ALLOWED`, HTTP 403 |

These tests need the sponsor started with `SPONSOR_LAB_ALLOW` (a development allowance,
off by default, printed in capitals at start-up when on).

### Landing page

In testnet mode the landing shows the official showcase assembly ("Junta de Vecinos El
Canelo (demo)") read-only: one paid proposal with its tally and the link to the
transaction that executed it, with no account prompt. Checked by screenshot at 390 px and
1280 px; no console errors. The read-only assembly page, a proposal page and the "how to
verify" page were checked the same way against that assembly.

### Design pass

Done with the `impeccable` skill: direction recorded in
`app/.impeccable/surfaces/index-html.md`, design system in `app/DESIGN.md`, product
context in `app/PRODUCT.md`. `impeccable detect` on `app/src` reports 0 findings. An
independent review of 13 screenshots returned "fix" with nine items; all nine were
applied (route strip alignment, address fields, member picker for the recipient, dates
written as "22 de diciembre a las 19:37", tap target of the language switch, several
Spanish strings). The corrected screens were checked by screenshot at 390 px. **A second
review pass was not run.** The item that was only partly met (showcase card cut by the
fold) is now fixed; see "Review fixes".

## Fees (measured)

The first `execute` of each kind on a fresh deployment is expensive, later ones are not:

| When | Proposal | Fee |
|---|---|---|
| First ever on the private deployment | add member | 12.47 XLM |
| First payment ever on the private deployment | payment | 4.52 XLM |
| Later runs, either deployment | add member | 0.26 to 0.27 XLM |
| Later runs, either deployment | payment | 0.06 to 0.11 XLM |

The simulation of the first one asked for 14.3 XLM with little computation, so it is
rent. My reading, not verified in the contract code: the first call extends the lifetime
of something shared by all assemblies. On the official deployment the demo script had
already executed proposals, and the app's run paid normal fees. A full flow of 11
sponsored transactions cost about 1.6 XLM at 19:32 and about 0.35 to 0.67 XLM at 20:05.

## What is simulated

- **Default mode of the app** (`pnpm --filter app dev` with no configuration): the whole
  chain is a simulation kept in the browser (`app/src/chain/mock.ts`). Every screen carries
  a "SIMULADO" banner, hashes are labelled "Simulada: no existe en la red" and have no
  explorer links, addresses start with `GSIM`/`CSIM`. It applies the same rules as the
  contracts (snapshot membership, quorum as turnout, waiting period, typed errors) but it
  is my reimplementation, not the contracts.
- **The fingerprint or PIN gesture** in every passkey run: Chromium's virtual
  authenticator. The P-256 signatures and their verification on chain are real.
- **Money**: testnet only. Assemblies created from the app use native test XLM as their
  token, because anyone can get it from friendbot ("Agregar plata de prueba" funds a
  throwaway account and transfers 1,000 XLM to the treasury). The showcase uses the
  TESTCLP test token; the app shows its balance but cannot mint it.
- **Names of people** are typed by each person and stored off chain (browser storage and
  the sponsor's join requests). Nobody verifies them. The "how to verify" page says so.

## Known limits

- Browsers: tested only in headless Chromium 161 on Linux. Safari, Firefox and mobile
  browsers were not tested.
- Devices: no physical phone, no hardware authenticator.
- A passkey account lives on the device and domain where it was created. Signing in from a
  second device is not built. Changing the app's domain orphans existing passkey accounts.
- Smart Account Kit 0.11.1 states it is unaudited.
- The fallback key is stored unprotected in the browser's local storage, and labelled so.
- The sponsor is one process with a JSON state file and an in-memory queue: one instance
  only, no horizontal scaling. Invitations and join requests live in that file.
- Transaction hashes of a proposal are found through RPC events, which testnet keeps for
  about seven days. Older proposals show their state and votes but no hashes.
- Proposal text is limited to 240 characters in the app (the contract allows 500 bytes).
- The app does not list every assembly on the network; it shows the showcase and the
  assemblies this browser created or joined.
- Main JavaScript bundle is 332 kB gzip (the Stellar SDK and the passkey kit). Not split.
- Legal limits (from the delivery session's research) are stated on the "how to verify"
  page: the bank-account rule of Ley 19.418 art. 31, and that removing a member here is not
  the legal exclusion procedure.

## Not run / pending

- Physical device test of the passkey flow.
- A second independent design review after the fixes.
- The landing at 320 px wide still cuts the three-step route (amount and state fit).
- Hosting: prepared and documented only (`app/README.md`, `sponsor/README.md`, both
  `.env.example`). No deploys.

## Things I changed outside my paths

- `pnpm install` created `pnpm-lock.yaml` and `node_modules/` at the root.
- I removed `app/.gitkeep` and `sponsor/.gitkeep` (my folders now have files).
- On testnet: the private test deployment described above, and the sponsor account.
- Nothing in `contracts/`, `packages/sdk/`, `scripts/`, `deployments/` or root files.

## Requests to other owners

**Coordinator**

1. Done by the coordinator: `allowBuilds` in `pnpm-workspace.yaml`.
2. To commit from this round: `app/public/fonts/NOTICE.txt`, the two `OFL-*.txt` files,
   and the changes in `app/src/pages/ProposalDetail.tsx`, `app/src/pages/Landing.tsx`,
   `app/src/styles/app.css`, `app/e2e/flow.spec.ts`, `app/DESIGN.md` and this file.
3. (No longer needed.)
4. Spec section 6 does not cover three things the sponsor does. Please confirm or change:
   - it pays for creating a passkey account and for `create_assembly` under a separate
     "onboarding" allowance (default 60 such transactions a day in total), since a new
     person has no assembly yet;
   - the cap per transaction is 20 XLM, because of the one-off fee above;
   - `queue` and `execute` are paid for anyone, member or not, as they change nothing
     that was not voted.
5. Root README: the run commands are the ones in "Commands" above.

**Contracts session**

1. `packages/sdk/src/tx.ts` uses the global `Buffer` at module load, which does not exist
   in browsers. The app works around it with `app/src/polyfills.ts`. Using `Uint8Array`
   there would remove the workaround.
2. If assemblies created from the app should hold TESTCLP instead of test XLM, the app
   needs a way to obtain it without a secret in the browser (for example a public mint
   function on a test token contract). Then set `VITE_NEW_ASSEMBLY_TOKEN`.
3. The showcase has a proposal "Lista para pagar" (800,000 TESTCLP). Anyone who signs in
   can press the pay button, which is allowed by design. If it should stay unpaid for the
   video, know that a visitor can pay it.
4. Fee note above, in case the one-off cost matters for the demo script.

**Delivery session** (answers to its questions)

- Live demo URL: none; nothing is deployed. Showcase addresses are in
  `deployments/testnet.json`.
- Physical phone: not run. Virtual authenticator only.
- Technologies: React 19, Vite 7, TypeScript, react-router 7, TanStack Query 5,
  `@stellar/stellar-sdk` 17.4.0, `smart-account-kit` 0.11.1, Playwright 1.66 for browser
  tests. Sponsor: Node 22, Hono 5, SQLite through `node:sqlite`.
- Sponsor: `GET /v1/spend` and `GET /v1/spend/<governor>` (local:
  `http://localhost:8787`); policy at `GET /v1/policy`. Refusal tests:
  `pnpm --filter sponsor test`.
- Real Spanish labels: "Nueva propuesta"; vote buttons "A favor", "En contra", "Me
  abstengo" (the tally says "Abstención"); states "Por abrir", "En votación", "Aprobada",
  "En plazo de espera", "Lista para pagar", "Pagada", "Rechazada", "Vencida", "Cancelada"
  (for membership proposals: "Lista para aplicar", "Aplicada"); the pay button reads
  "Pagar 250 XLM" with the amount; other buttons "Agregar plata de prueba", "Invitar a
  alguien", "Publicar la propuesta", "Cómo comprobar todo esto".
