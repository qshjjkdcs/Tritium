# Deuterium offline learner pilot — protocol sketch (2026-12-20)

Answer to the ChatGPT question: **we have no consented Deuterium study results and no
unaided pre/post scores** (nothing has been collected). So: *No — prepare an offline
learner pilot.* This file is a pre-registration sketch for that pilot; it is not the
study itself.

## Question
Does practising with Deuterium (post-game analysis + drill bank) improve a player's
**unaided** chess performance relative to their own baseline, and does the gain
transfer to unfamiliar positions?

## Design (within-subject, pre/post, alternate forms)
1. **Consent** (pseudonymous participant code; voluntary; can withdraw and delete at
   any time; nothing personal is committed to GitHub).
2. **Pre-test** — unaided: no Deuterium, no engine, no hints. Timed; standard
   instructions. Use Form A of a held-out test set.
3. **Practice phase** — 8–12 short sessions over 1–4 weeks: full-game review with
   Deuterium, then the adaptive drill queue (first attempts vs assisted/repeat stay
   separate as in `plugins/deuterium/curriculum.mjs`).
4. **Post-test** — same protocol with Form B (equal difficulty by construction).
5. **Retention** — 7 days later, Form C or A (counterbalanced).
6. Optional transfer probe: fresh game positions never shown in practice.

## Test material
- Held-out items must be **disjoint** from the 12 drill positions and from anything
  used to build the curriculum.
- Items: mate-in-one / avoid-mate-in-one, plus a small number of "best move" decisions
  from games; 20–30 items per form; identical scoring rubric.
- Forms balanced by difficulty and topic; order randomised.

## Primary outcome
Change in **unaided accuracy** (correct decisions / items) from pre to post test:
paired difference with bootstrap 95% CI + exact sign test; report N and exclusions.

## Secondary outcomes
Retention (7-day), transfer to unfamiliar positions, response time, hint use,
self-reported usefulness. Do **not** claim Elo gain; Elo is not the outcome.

## Controls & threats
- Practice effect: alternate forms, counterbalanced order.
- No Deuterium during any test; no engine/analysis during tests.
- The same coach/trainer script for every participant.
- Report all participants incl. drop-outs (intention-to-treat style summary).
- Sample size: pilot, target N≈12–20 consented adults, ≥10 completers; no formal
  power claim.

## Data governance
- Consent record (name/contact) stays separate from the research data; only a
  pseudonymous code links them.
- Store raw items locally; publish only aggregate, de-identified results if each
  participant consented.
- No personal games or profiles on GitHub.
- Ethics: plain-language information sheet; no deception; right to erase.

## Reporting
Pre-register the above (hypothesis, primary outcome, analysis, stopping rule) before
collecting data. Publish: protocol, de-identified aggregate, analysis code, and an
honest limitations section ("pilot", "unaided", "not a strength claim").
