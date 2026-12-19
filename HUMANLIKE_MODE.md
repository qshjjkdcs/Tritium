# Human-like playing mode (M9)

Optional, off by default. For offline games, training, education and
authorised simulations only. Independent from opponent exploitation.

## UCI options

| Option | Type | Default | Values |
|---|---|---|---|
| `HumanLike` | check | `false` | `true` / `false` |
| `HumanSkill` | combo | `casual` | `beginner casual intermediate advancedclub expert master` |
| `HumanStyle` | combo | `balanced` | `balanced aggressive conservative positional material-oriented risk-taking simplification complication` |

When `HumanLike` is true, `go` prints
`info string HumanLike mode active: skill=… style=… (offline/training use; no anti-detection)`
and caps the search depth to the level's calculation horizon. After the
search, the best move is chosen from the top search lines with a
skill-limited, style-biased softmax (deterministic given the position key).

## Skill levels (nominal design defaults, not Elo-calibrated)

| Skill | maxDepth | temperature (internal units; 240 = 100 cp) |
|---|---:|---:|
| beginner | 2 | 400 |
| casual | 3 | 200 |
| intermediate | 4 | 100 |
| advancedclub | 6 | 50 |
| expert | 8 | 20 |
| master | 12 | 5 |

## Styles (score bonus in internal units)

- aggressive: +40 capture, +30 check
- conservative: +15 quiet, +20 castling
- positional: +25 castling
- material-oriented: capture value / 3 (max 120)
- risk-taking: +30 capture, +25 check
- simplification: +25 capture
- complication: +20 check, −20 capture
- balanced: 0

## Decision model

`Tritium::chooseHumanMove` (src/humanlike.*) filters candidates against the
**legal move generator** (never returns an illegal move), adds the style
bonus, then samples with `exp((value − max) / temperature)` using a
splitmix64 draw seeded by the position key. This is a skill-limited,
style-biased choice over real search lines — not random blunders.

## Fair-play safeguards

- no anti-detection timing, no concealment / behavioural camouflage;
- no covert rated-game assistance, no bypassing platform rules;
- no impersonation of real individuals;
- the mode is clearly announced (info string + UCI options);
- human-like mode and opponent exploitation remain independent.

## Limits

Levels are nominal design defaults; no Elo calibration or real-game
validation yet. Self-test: `tests/humanlike_selftest.cpp`.

## Verification (2026-12-19)

- 	ests/humanlike_selftest.cpp also checks a synthetic calibration: on the
  same five candidates (scores 200,150,100,50,0) the mean chosen score over
  300 seeds rises monotonically with skill:
  107.8 -> 118.8 -> 141.7 -> 170.3 -> 195.5 -> 200.0.
- 	ools/humanlike_gate.mjs (CI): HumanLike/HumanSkill/HumanStyle options
  present; beginner caps depth at 2; master caps at 12; active-mode info
  string emitted; bestmove legal; same position gives the same bestmove
  (deterministic); disabling restores the requested depth (5).

- Audit #49 note: the synthetic spread check is an internal temperature-ordering sanity check only. It does NOT establish calibration to human play strength.
