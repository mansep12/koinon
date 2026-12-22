# Legal rules and limits

This is a factual summary, not legal advice. It lists what Chilean law says about how
community organisations decide, record and audit spending, so the product's rules can
mirror them, and it states where the product does not fit the law today.

Law texts were read on 22 Dec 2026 from the Biblioteca del Congreso Nacional (BCN,
LeyChile), in the version dated in each heading. Quotes are in the original Spanish.

## 1. Neighbourhood councils and other community organisations

**Ley 19.418**, consolidated text fixed by Decreto 58 of 1997, version of 2 Sep 2022:
<https://www.bcn.cl/leychile/navegar?idNorma=70040>. It covers neighbourhood councils
(juntas de vecinos) and "functional" community organisations, which include rural water
committees and, optionally, parent associations.

| Topic | Article | What it says | Product rule that mirrors it |
|---|---|---|---|
| One member, one vote, not transferable | 12 a) | Members take part in assemblies with voice and vote. "El voto será unipersonal e indelegable" | One vote per member; membership cannot be transferred; a vote cannot be delegated to another address (see section 6, point 2) |
| Membership is personal | 5 | Joining is "un acto voluntario, personal e indelegable" | Same |
| Register of members | 15 | A public register of all members, kept by the secretary, open to any neighbour; a copy goes to the municipal secretary every March and changes every six months | The member list is public on chain |
| The assembly decides | 16 | "La asamblea será el órgano resolutivo superior" | Only a vote moves money |
| Minimum attendance | 7, 40 | A neighbourhood council sits validly with at least one quarter of the minimum number of founders for its commune (50, 100, 150 or 200 founders, so 13, 25, 38 or 50 people). Decisions are taken "por la mayoría de los socios presentes" | Quorum as a share of members, then more votes for than against. The legal quorum is a fixed head count, not a share: see section 6, point 4 |
| Statutes set the rest | 10 g), h) | Statutes must state the quorum to sit and decide, and the rules for managing assets | Voting period, quorum and delay are fixed per assembly at creation |
| Members can force a vote | 12 c) | An initiative backed by 10% of members must be put to the assembly | Stricter in the product: any member can propose |
| Extraordinary assemblies | 17, 18 | At least 5 working days' notice; only the announced matters can be decided; votes are by roll call ("votación nominal"). Reserved matters include statute changes, real estate, extraordinary dues, exclusion of members, dissolution and the annual plan | A proposal has one fixed subject and a fixed voting window; every vote is recorded by member |
| Extraordinary dues | 13 | Only for projects defined in advance, approved in an extraordinary assembly by three quarters of the members present | Not modelled: the product has one majority rule |
| Removing a member | 14 c), 18 d) | Exclusion needs two thirds of the members present in an extraordinary assembly, a prior investigation, a hearing of the person, and a **secret** vote | `RemoveMember` exists, but with a simple majority and a public vote: see section 6, point 5 |
| Who holds the money | 19, 22 | The board has at least three members, among them president, secretary and treasurer. The president administers the assets, executes the assembly's decisions, is personally liable and must "rendir cuenta anualmente a la asamblea del manejo e inversión de los recursos" | The contract executes the decision; no officer holds a key to the treasury |
| Budget | 23 b) | The board proposes the annual plan and the budget of income and expenses to the assembly in March | Not modelled: the product votes payment by payment |
| Access to the books | 12 d) | Members have a right of access to the minute books, the accounting books and the member register | Proposals, votes and payments are public and permanent |
| Where funds are kept | 31 | Funds "deberán mantenerse en bancos o instituciones financieras legalmente reconocidos, a nombre de la respectiva organización". Cash on hand may not exceed 2 UTM | **Not met**: see section 6, point 1 |
| Yearly account and audit | 32 | A yearly balance or income statement must be approved by the assembly. The assembly elects each year a "comisión fiscalizadora de finanzas" of three members that reviews the accounts | The on-chain record gives that commission a complete ledger; it does not replace it |
| Public subsidies | 27 | A subsidy needs a project and an agreement that states how the money will be accounted for | A subsidy could be held in its own assembly so every payment is traceable. Not built |
| Removing officers | 24 d) | Censure by two thirds of the members present | Not modelled |

The law names the treasurer as a mandatory office (arts. 19 and 21) but does not list the
treasurer's duties. Those come from each organisation's statutes (art. 10 e). We did not
review model statutes, so the product makes no claim about them.

## 2. Parent associations (centros de padres y apoderados)

**Decreto 565 of 1990**, Ministry of Education, latest version of 19 Jan 1996:
<https://www.bcn.cl/leychile/navegar?idNorma=14275>.

- Art. 6: the general assembly elects the board every year by universal, secret vote,
  must be convened at least twice a year and takes note of the board's reports and
  balances. For votes, "cada familia será representada sólo por una persona". The unit of
  membership is the family, not the person.
- Art. 7: the board has at least a president, vice-president, secretary, treasurer and one
  director, and administers the association's assets.
- Art. 9 c): the council of class delegates, not the assembly, approves the financing
  procedures, the dues and the yearly budget.
- Art. 13: to obtain legal personality the association uses either the Civil Code rules
  (section 4) or Ley 19.418 (section 1).

Consequence for the product: a member address stands for a family, and the body that
approves the budget is a delegates' council. An assembly whose members are the class
delegates fits art. 9 c) better than one with every family.

## 3. Rural water committees and cooperatives (Servicios Sanitarios Rurales)

**Ley 20.998**, version of 17 Jul 2023: <https://www.bcn.cl/leychile/navegar?idNorma=1100197>.

- Art. 2 b): a rural water committee is a functional community organisation under Ley
  19.418 that holds a licence, so section 1 applies to it. Art. 2 e): a rural water
  cooperative is governed by the cooperatives law (section 5) and is non-profit.
- Art. 39: to keep the licence, the operator must show periodic elections, a board in
  force and yearly financial reports (balance, tax return, income statement, inventory).
- Art. 40 f): the operator must make "un correcto uso de los fondos y bienes de la
  organización" and, if necessary, carry out an audit.
- Art. 55: a quarterly management report and accounting report, and a yearly balance, go
  to the internal oversight commissions. Failing to do so, or having the yearly balance
  rejected twice in a row by two thirds of the assembly, is cause for censure of the board.
- Art. 73 h): the Ministry of Public Works sub-directorate may request reports and audit
  the accounts of licensees. Art. 85: the sanitary services regulator oversees operators.

Consequence for the product: these organisations already owe quarterly and yearly reports.
A ledger in which every payment carries its vote makes those reports mechanical. The
tariff is collected in pesos, which the product does not handle (section 7).

## 4. Associations in general (Civil Code)

**Código Civil, Book I, Title XXXIII**, as amended by Ley 20.500:
<https://www.bcn.cl/leychile/navegar?idNorma=172986>.

- Art. 550: the majority of the members with a vote is the assembly, and "la voluntad de
  la mayoría de la asamblea es la voluntad de la corporación". It meets at least once a year.
- Art. 551: a board of at least three members; it "rendirá cuenta ante la asamblea de la
  inversión de los fondos". Any member may ask for information about the accounts.
- Art. 557-1: accounting is mandatory, with a yearly report and a balance approved by the
  assembly; above thresholds set by the Ministry of Justice, an external audit.
- Art. 557-3: decisions of the board and the assembly are recorded "en un libro o registro
  que asegure la fidelidad de las actas", and registers of members and officers are kept
  up to date.

**Ley 20.500**, <https://www.bcn.cl/leychile/navegar?idNorma=1023143>: art. 8 creates the
national register of non-profit legal persons kept by the Civil Registry; art. 17 obliges
organisations that receive public funds to publish how they used them.

## 5. Cooperatives

**Ley General de Cooperativas**, consolidated text fixed by DFL 5 of 2003:
<https://www.bcn.cl/leychile/navegar?idNorma=221322>. The text served on 22 Dec 2026 was
labelled with a version date of 1 Apr 2027, which suggests an amendment that takes effect
later; check the wording in force before quoting it.

- Art. 21: the general meeting of members is the supreme authority.
- Art. 22: "cada socio tendrá derecho a un voto". Unlike Ley 19.418, proxies are allowed
  by simple letter, a proxy holder may represent at most 5% of the members, and the
  statutes may forbid proxies altogether.
- Art. 23: the general meeting approves the yearly report and balance, distributes the
  surplus, and elects and removes the administration council and the oversight board.
- Art. 24: a council of administration runs the cooperative between meetings.
- Art. 28: the general meeting appoints a "junta de vigilancia" of up to five members that
  examines the accounting, inventory and balance.

Consequence for the product: one member, one vote matches. Day-to-day spending in a
cooperative is decided by the council, not by all members, so the natural first use is the
council as the assembly, or member votes for extraordinary spending only.

## 6. Where the product does not match the law today

These are stated so nobody reads the product as legally sufficient.

1. **Custody.** Ley 19.418 art. 31 requires funds to be kept in banks or legally
   recognised financial institutions in the organisation's name. A treasury held in a
   contract on a public network does not meet that wording. Under current law the product
   can be the decision and audit record for money that stays in the bank, or hold a pilot
   fund outside the organisation's legal patrimony. It cannot replace the bank account.
2. **No delegation.** Art. 12 a) makes the vote "indelegable". The OpenZeppelin votes
   module is built around delegation: its documentation says a holder must delegate voting
   units, even to themselves, before they count. The membership contract therefore records
   each member as their own delegate and rejects any call to `delegate` (error
   `DelegationDisabled`, test `a_vote_cannot_be_delegated` in `contracts/membership`, as
   read on 22 Dec 2026). This is a match with the law, listed here because it is a
   deliberate change to the library's default behaviour.
3. **Remote assemblies.** The current text of Ley 19.418 has no rule on remote or
   electronic assemblies (we searched the text for "telemátic", "remot", "electrónic" and
   "distancia"; the only hit is unrelated). It speaks of members "presentes". By contrast,
   the condominium law, Ley 21.442, art. 15, lets the co-ownership rules allow
   participation "a través de videoconferencias o por otros medios telemáticos"
   (<https://www.bcn.cl/leychile/navegar?idNorma=1174663>, version of 23 Sep 2026). Whether
   a vote cast from a phone over several days counts as an assembly decision of a
   neighbourhood council is not settled by the text, and we found no ruling on it.
4. **Quorum form.** The legal minimum for a neighbourhood council is a fixed head count
   tied to the commune's population (arts. 7 and 40), with decisions by majority of those
   present. The product uses a share of members who voted. An organisation would have to
   choose a share that never falls below the legal head count.
5. **Secret votes.** The law requires secret votes for electing the board (art. 19) and
   for excluding a member (art. 18 d), plus a hearing and two thirds for exclusion
   (art. 14 c). On-chain votes are public and the product uses a simple majority. The
   product must not be used as the legal exclusion procedure. Board elections are out of
   scope.
6. **Granularity.** The law asks for a yearly budget and a yearly account, not a vote per
   payment. Voting every payment is stricter than the law and will be too slow for routine
   bills. A budget-line proposal is on the roadmap, not built.
7. **Legal value of the record.** Minutes must be kept in a book or register that ensures
   their fidelity (Civil Code art. 557-3). An on-chain record is a good candidate, but no
   authority has said it satisfies the requirement, and the municipal secretary still
   expects paper or signed files.

## 7. Product limits

- **Passkey support.** Members need a phone or computer with a passkey-capable browser and
  a screen lock. Older phones and shared phones are excluded. The fallback in the app (a
  demo key stored in the browser) is for trying the product, not for real funds.
- **Losing a device.** A passkey lives on the member's device or in their platform account.
  Recovery of a lost passkey is not built; the organisation would remove the old address
  and add a new one by vote.
- **Pesos.** Converting between pesos and the token in the treasury is out of scope. There
  is no on-ramp or off-ramp. The treasury holds a token on the network; paying a local
  supplier who only accepts pesos is not solved.
- **Testnet only.** Everything runs on the Stellar test network with test tokens. No real
  money is involved and nothing has been audited.
- **Unaudited building blocks.** The passkey account kit states that it is unaudited; the
  governance library is used from source, version 0.8.0 (see `docs/status/contratos.md`).
- **Fee sponsorship.** Members pay no network fees because a service run by the project
  pays them, within a cap per member and a budget per assembly. If that service stops,
  members can still act with a funded ordinary account, but the "no fees, no wallet"
  experience depends on someone paying.
- **Identity.** The contract knows addresses, not people. That each address is one real
  member is guaranteed by the organisation when it admits them, as it is today with the
  paper register.
- **Privacy.** Votes and payments are public and permanent. Addresses are pseudonymous,
  but an organisation that publishes who holds which address makes each member's votes
  public.
- **Personal data.** Linking an address to a named member is personal data under Chilean
  data-protection law. We did not analyse the obligations this creates.

## 8. Not verified

- Model statutes issued by municipalities (treasurer duties, usual quorums).
- Any administrative ruling (Contraloría, Ministry of Justice, municipal secretaries) on
  electronic voting or remote assemblies for Ley 19.418 organisations.
- Bills in Congress that would amend Ley 19.418 on these points.
- The regulations under Ley 20.998 and the cooperatives law.
- The tax and financial-regulation treatment of an organisation holding tokens.
