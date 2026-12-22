---
name: Community treasury app
description: Market price signs. The money is on a sign you can read from across the room, and the sign's colour says where that money stands.
colors:
  tarp: "oklch(0.44 0.15 259)"
  tarp-deep: "oklch(0.36 0.13 259)"
  tarp-ink: "oklch(0.985 0.005 250)"
  tarp-soft: "oklch(0.9 0.035 255)"
  ground: "oklch(0.975 0.006 250)"
  paper: "oklch(0.998 0.002 250)"
  ink: "oklch(0.2 0.02 262)"
  ink-2: "oklch(0.42 0.025 262)"
  line: "oklch(0.86 0.014 255)"
  line-strong: "oklch(0.62 0.02 258)"
  card-yellow: "oklch(0.93 0.185 104)"
  card-orange: "oklch(0.82 0.16 62)"
  card-green: "oklch(0.87 0.2 142)"
  card-pink: "oklch(0.82 0.14 352)"
  card-kraft: "oklch(0.84 0.035 82)"
  card-white: "oklch(0.995 0.002 100)"
  marker: "oklch(0.17 0.015 262)"
  danger: "oklch(0.47 0.19 27)"
  ok: "oklch(0.4 0.12 150)"
  wash: "oklch(0.94 0.012 255)"
  wash-info: "oklch(0.94 0.02 255)"
  track: "oklch(0.93 0.008 255)"
  skeleton: "oklch(0.91 0.01 255)"
  placeholder: "oklch(0.52 0.02 262)"
  shadow-hang: "oklch(0.2 0.05 262 / 0.6)"
typography:
  sign:
    fontFamily: "Lilita One, Arial Rounded MT Bold, Arial Black, sans-serif"
    fontSize: "2.125rem"
    fontWeight: 400
    lineHeight: 1
  heading:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.012em"
  body:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.5
  small:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  tag:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 800
    letterSpacing: "0.06em"
  subheading:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 800
  title-min:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 800
  title-max:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 800
  display-phone:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 800
  display-min:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "2.125rem"
    fontWeight: 800
  display-max:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "3.5rem"
    fontWeight: 800
    lineHeight: 1.04
  sign-sm:
    fontFamily: "Lilita One, Arial Rounded MT Bold, Arial Black, sans-serif"
    fontSize: "1.5rem"
  sign-step:
    fontFamily: "Lilita One, Arial Rounded MT Bold, Arial Black, sans-serif"
    fontSize: "1.75rem"
  sign-input:
    fontFamily: "Lilita One, Arial Rounded MT Bold, Arial Black, sans-serif"
    fontSize: "2.25rem"
  sign-lg-min:
    fontFamily: "Lilita One, Arial Rounded MT Bold, Arial Black, sans-serif"
    fontSize: "2.75rem"
  sign-lg-max:
    fontFamily: "Lilita One, Arial Rounded MT Bold, Arial Black, sans-serif"
    fontSize: "3.75rem"
  sign-xl-min:
    fontFamily: "Lilita One, Arial Rounded MT Bold, Arial Black, sans-serif"
    fontSize: "3rem"
  sign-xl-max:
    fontFamily: "Lilita One, Arial Rounded MT Bold, Arial Black, sans-serif"
    fontSize: "4.75rem"
rounded:
  control: "0.625rem"
  tag: "0.4rem"
  pill: "999px"
  card-stock: "3px 5px 4px 6px / 5px 3px 6px 4px"
  stock-xs: "2px"
  stock-sm: "4px"
  stock-md: "5px"
  stock-lg: "6px"
spacing:
  gutter: "1.125rem"
  stack-s: "0.5rem"
  stack: "1rem"
  section: "2rem"
components:
  button-primary:
    backgroundColor: "{colors.tarp}"
    textColor: "{colors.tarp-ink}"
    rounded: "{rounded.control}"
    height: "3rem"
    padding: "0.6rem 1.15rem"
  button-primary-hover:
    backgroundColor: "{colors.tarp-deep}"
  button-line:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "3rem"
  sign:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.marker}"
    typography: "{typography.sign}"
    rounded: "{rounded.card-stock}"
    padding: "0.5em 0.7em 0.45em"
  tag-test:
    backgroundColor: "{colors.card-pink}"
    textColor: "{colors.marker}"
  panel:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "1.125rem"
---

# Design

The whole stylesheet is `src/styles/app.css`. This file records the decisions behind it so
new screens stay in the same world. The product's name never appears here; it comes from
`brand.json`.

## Overview

The reference is the hand-lettered price sign of a Chilean street market: fluorescent
card, black marker, big numerals, propped a little crooked against the fruit. Overhead, a
blue tarp. People who run a neighbourhood council or a rural water committee read these
signs every weekend from across the street.

So an amount of money is always a **sign**, and the card it is written on says where that
money stands. Everything that is not a sign is plain: standard buttons, inputs, links and
lists, in a typeface designed for legibility. The app is used on a phone, often outdoors,
by people of every age. Nothing in it should need explaining.

It refuses two looks on purpose: the fintech dashboard of grey cards with one accent, and
the dark neon "crypto" screen.

## Colors

One fixed language. It is shown as a legend wherever signs are listed, and a colour never
carries meaning alone: the state is always written next to it.

| Card | Meaning |
| --- | --- |
| Yellow | Being voted |
| Orange | Approved: waiting period, or ready to pay |
| Green | Paid, or applied |
| Kraft (plain cardboard) | Rejected, expired, cancelled, not open yet |
| White | A balance: money that is not a proposal |
| Pink | Not a state. The label for "test" and "simulated" |

- **Tarp blue** is the shell: the top bar and the header of the landing and of an
  assembly. It is also the colour of links and of the primary button on light ground.
  On the tarp the primary button is white.
- **Ground** is a cool off-white; **paper** is the white of panels and inputs.
- **Ink** for text, **ink-2** for secondary text (both pass AA on ground and paper).
- **Danger** red is for errors only. Voting "against" is not red: the three vote buttons
  have the same weight, and the tally tells them apart by pattern (solid, hatched, grey).

## Typography

- **Lilita One** is the marker. It is used for numerals and the few words written on a
  sign (`.sign-value`, the amount field) and nowhere else. Never for headings or buttons.
- **Atkinson Hyperlegible Next** (variable, 200 to 800) for everything else. Headings at
  800, labels and buttons at 700 to 800, body at 400. Body text is 17px; nothing readable
  is under 15px.
- Addresses and hashes use the system monospace, shortened to the first and last four
  characters unless the whole value is the point.
- Fixed rem scale (`--step--1` to `--step-3`). Only the landing headline and the largest
  signs scale with the viewport.

Both families are self-hosted from `public/fonts/` (SIL Open Font License), Latin and
Latin Extended subsets.

## Elevation

Flat, with one exception: card stock. A sign has a soft paper shadow
(`--paper-shadow`), slightly uneven corners and, in lists, a lean of one or two degrees
(`.tilt-l`, `.tilt-r`). Panels have a 1px line and no shadow. The showcase card on the
landing hangs over the lower edge of the tarp and is the only panel with a shadow.

## Components

- **Sign** (`Sign` in `components/bits.tsx`): value in marker numerals, optional unit in
  small capitals, tone from the proposal's stage. Sizes `sm` (lists), `md`, `lg` (proposal
  page), `xl` (treasury balance).
- **Route** (`Route`): the three stops every proposal passes, voting, waiting period,
  payment. Past stops are filled with a check, the current one has a yellow ring, a
  proposal that stopped shows a cross.
- **Tally** (`Tally`): three bars, with the turnout and what is missing in words.
- **Stage label** (`StageLabel`): a swatch of the card colour plus the state in words.
- **Proposal card** (`ProposalCard`): sign on the left, reason and state on the right,
  one line about time when there is something to wait for.
- **Test tag** (`.tag-sim`): pink, for "test" and "simulated".
- **Buttons**: `btn-primary`, `btn-line`, `btn-quiet`; 48px tall; a spinner inside while
  a transaction is in flight.
- **Fields**: label above, hint below, error in words under the field; the amount field
  is itself a yellow sign.

## Do's and Don'ts

Do:

- Put every amount on a sign, and write the state next to its colour.
- Say on every screen whether the data is simulated or from the test network.
- Give each waiting state its time in words ("closes in 2 days", "can be paid in 30 s").
- Keep explorer links on anything a person might want to check.
- Write as a neighbour would: "plata", "plazo de espera", "comprobar".

Don't:

- Use the marker face outside signs, or tilt anything that is not card stock.
- Add a second accent, a gradient, a dark theme or glass.
- Use colour alone for a state, or red and green for the vote buttons.
- Say "DAO", "governance token", "wallet" or "on-chain" in the interface.
- Show a number without its unit and without the "test" label while this runs on testnet.
