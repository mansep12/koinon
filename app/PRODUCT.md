# Product

<!-- impeccable:product-schema 1 -->

Source: `docs/SPEC.md` (sections 1, 2, 9, 10, 11) and the task brief for the app session.
No interview was held; everything below is taken from those documents. Items marked
"assumption" were inferred and are open to correction.

## Platform

web

## Stack

React 19 + Vite + TypeScript, plain CSS. Decided by the app session: small, no design
framework, builds to static files.

## Users

Members of small community organisations in Chile and Latin America: neighbourhood councils
(juntas de vecinos), rural water committees (comités de agua potable rural), parent
associations, cooperatives. Today the treasurer holds the money and the members trust a
paper ledger. They use the app on their own phone, often a mid-range Android, at or after a
meeting. Most have never used a crypto wallet and should not need to learn what one is.

A second reader exists during the hackathon: reviewers who open the landing page, want to
see a real assembly without connecting anything, and want to check every claim on chain.

## Product Purpose

A shared treasury whose money only moves if the members voted for it. Members sign in with a
passkey, any member proposes a spend, everyone votes from the phone (one member, one vote),
a waiting period follows, and then the treasury contract pays. Nothing else can move the
money: no admin key, no withdrawal function. Success: a member who was not at the meeting
can see what was proposed, how the vote went and where the money went, and can verify it
without trusting the treasurer or us.

## Positioning

The rule is enforced by the treasury contract, not by a promise: a payment that was not
voted cannot be made by anyone, including the people who built the app. Membership is the
vote (not token balance), and network fees are paid for the members under a public,
capped policy.

## Operating Context

- Assemblies with a founding list of members; later members are admitted or removed only by
  an executed proposal.
- Three proposal kinds: payment (recipient, amount, reason), add member, remove member.
- Proposal life: voting open, then approved or rejected; if approved, a waiting period;
  then anyone can trigger the payment.
- Invitation link or QR code shown by a member, typically at a meeting, to bring a new
  person in. The invited person creates an account and the members vote on admitting them.
- Testnet only during the hackathon. Funds are test funds and are labelled as such.
- Spanish first, English second, with a visible switch.

## Capabilities and Constraints

- No wallet prompt on entry. The landing page shows a real showcase assembly, read-only.
- Passkey sign-in; a clearly labelled demo key kept in the browser for devices without
  passkeys.
- Every on-chain claim links to a block explorer. Contract ids and transaction hashes are
  visible text.
- What is simulated is labelled as simulated.
- Vocabulary: "propuesta", "votar", "plazo de espera", "asamblea", "tesorería". Never "DAO",
  "governance token", "wallet" as a requirement, or "gas".
- No invented users, testimonials, partners or usage numbers anywhere.
- No hidden text and nothing addressed to an evaluator.

## Brand Commitments

- The display name and tagline come only from `brand.json` at the repository root. The
  current name is provisional and will change, so no logo, wordmark or motif may depend on
  the name or its meaning.
- Voice: a neighbour who is good with numbers explaining something at the meeting. Short
  sentences, concrete, no hype, no jargon.

## Evidence on Hand

- A showcase assembly on testnet created by the demo script (contract ids and transaction
  hashes in `deployments/testnet.json` once the contracts session publishes it).
- The sponsor service's public spend endpoint.
- No real users, no testimonials, no photography. None may be fabricated.

## Product Principles

1. Show the rule, then the proof. Every state on screen can be checked by the person
   reading it.
2. A member's first minute needs no vocabulary from the technology underneath.
3. Say what is real and what is a test, in the same place where the claim is made.
4. The money view is the home view: balance, what is being voted, what was paid.
5. One decision per screen on a phone.

## Accessibility & Inclusion

Older members and outdoor use are expected (assumption from the user description): large
tap targets, body text at 16px or more, contrast at WCAG AA or better, nothing conveyed by
colour alone, works one-handed at 360px wide, respects reduced motion.
