# Deuterium v2 training pipeline (Fusion)

Offline, dependency-free (Node built-ins only) Deuterium pipeline: PGN dataset import with
heuristic mistake-category labels, clearly-flagged simulated calibration rows, a lightweight
multiclass softmax GBDT mistake model, a versioned model package with validator + loader, and a
Glicko-1 skill estimator with per-player profiles kept separate from the global model.

Spec: `docs/FUSION_FINAL_DECISIONS_2026-12-21.md` §1 / acceptance §9.

> **Read this first — what is real and what is simulated**
>
> * **Real rows (1,319)** come from **24 public Lichess rated blitz games** of the account
>   `german11`, fetched once on **2026-12-21 (UTC)** from
>   `https://lichess.org/api/games/user/german11?max=24&rated=true&perfType=blitz&clocks=true&opening=true`
>   (Accept: `application/x-chess-pgn`). The PGN is stored as
>   `tools/deuterium_sample_lichess.pgn` (sha256 `333ee16f6592501d56388ad692e4e42af7863e0f3ae7aec705b88d98a7635880`).
>   It is a **tiny, one-account convenience sample**, not representative of human play and not
>   a benchmark. `data/` held only `README.md` — the older PGNs described there were absent, so
>   this sample was fetched explicitly for Deuterium. Keep Lichess attribution and API terms if
>   you refetch; do not bulk-download with this tool (hard cap: 100 games).
> * **Labels are HEURISTIC**, not human annotations and not engine evaluations. They come from
>   deterministic material/attack, piece-square and opening-principle rules. No teacher engine was
>   used. See “Heuristic labels” below. Accuracy means agreement with those rules, **not** true
>   chess-mistake accuracy.
> * **Simulated rows (1,800)** are generated from a hand-written logistic policy
>   (`sim-policy-v1`) over synthetic feature values. They are **NOT human games, NOT chess
>   analysis**. Every simulated row has `isSimulated: true` and
>   `provenance: 'simulated-calibration'`. They are included in training with weight 0.5 for
>   plumbing/regularisation only; **they never enter `validation.real`**, and simulated metrics
>   are reported separately and are not evidence of human-game performance.
> * The shipped package is `models/deuterium-model-v2.json` (`deuterium-model-2.0.0`,
>   `schemaVersion: 2`). Its provenance is `mixed-real-human-and-simulated`,
>   `realDataIncluded: true`, and `validation.primary: 'real'`. If you run the pipeline without
>   real PGNs, the package says `simulated-only` / `realDataIncluded: false` /
>   `validation.primary: 'simulated'`; `loadDeuteriumModel(pkg, { requireRealData: true })`
>   rejects such packages.
> * **Not done here:** wiring Deuterium into `tools/fusion_worker.mjs` (owned by another agent),
>   teacher-engine evaluations, personalised difficulty selection, or measured learning gains.

## Shipped package: measured results (not a strength claim)

Command used (also reproduces the package byte-for-byte):

```powershell
node tools/deuterium_pipeline.mjs --out models/deuterium-model-v2.json `
  --pgn tools/deuterium_sample_lichess.pgn --rounds 24 --depth 2 --lr 0.15 `
  --min-leaf 15 --l2 1.0 --simulated-rows 1800 --sim-weight 0.5 --seed 20261221 `
  --source-description "<full Lichess URL/date + heuristic-label note; stored in the package>"
```

Measured on this machine (Windows, Node v24.15.0): wall time ~1.1 s for data + training + write;
package 88,519 bytes, sha256
`719963e7ccb64ef39d7ceaca443311dcb1ceae984151c23f91dba15077193a63`; 96 trees (24 rounds × 4
classes), max depth 2, 29 features. Two consecutive runs produced identical bytes (same sha256).
A small JSON report is written next to the model: `models/deuterium-model-v2.report.json`.

Data and split (whole games are kept together; seed 20261221, validation fraction 0.2):

| set | games | rows | none | tactical | positional | opening |
|---|---:|---:|---:|---:|---:|---:|
| real train | 20 | 1,070 | 639 | 384 | 30 | 17 |
| real validation (holdout) | 4 | 249 | 148 | 88 | 9 | 4 |
| simulated train | 24 | 1,440 | 899 | 172 | 154 | 215 |
| simulated validation | 6 | 360 | 185 | 69 | 36 | 70 |

Headline metrics on the **real** held-out games (4 games, 249 rows; unweighted):

| metric | model | baseline |
|---|---:|---:|
| accuracy | **0.694779** | 0.594378 (always `none`) |
| log loss | **0.709599** | 1.386294 (uniform) |
| Brier (sum over classes) | 0.413399 | — |
| macro F1 | 0.340445 | — |
| ECE (10 bins, top-class confidence) | 0.022131 | — |
| training-set accuracy / log loss (2,510 rows, fit only) | 0.701594 / 0.776647 | — |

Per-class on the **real holdout**:

| class | support | predicted | precision | recall | F1 |
|---|---:|---:|---:|---:|---:|
| none | 148 | 181 | 0.701657 | 0.858108 | 0.772036 |
| tactical | 88 | 68 | 0.676471 | 0.522727 | 0.589744 |
| positional | 9 | 0 | — | 0 | 0 |
| opening | 4 | 0 | — | 0 | 0 |

Confusion matrix (rows = actual none/tactical/positional/opening; cols = predicted):
`[[127,21,0,0],[42,46,0,0],[9,0,0,0],[3,1,0,0]]`.

For reference only, the **simulated** holdout (360 synthetic rows) gives accuracy 0.541667
(majority 0.513889) and log loss 1.112230; these numbers describe synthetic data and are **not**
human-game performance.

**Honest reading of these numbers**

* The real holdout is only **4 games / 249 rows from one low-to-mid-rated blitz account**; the
  confidence intervals around every metric are wide and the result will not transfer to other
  players, time controls or ratings. It is an initial functional check, not evidence of strength.
* The heuristic labels are themselves noisy. In this sample 36% of real rows were labelled
  `tactical` and only ~3% `positional` and ~1.6% `opening` (see table); `none` dominates.
* The trained model is weak on the rare classes: on the real holdout it **never predicts**
  `positional` or `opening`, so those F1 scores are 0 despite nonzero support. The headline
  accuracy is carried by `none`/`tactical`. Improving rare-class calibration needs more (and
  more diverse) real data and perhaps class-weighted training; that is not solved here.
* No post-hoc probability calibration was fitted (`calibration.method: 'none'`); ECE is held-out
  diagnostics only.

## Files

| file | role |
|---|---|
| `tools/deuterium_pipeline.mjs` | CLI + `runTrainingPipeline`, `fetchLichessPgn`, re-exports; replaces the v1 prototype (v1 logistic code is gone; `models/deuterium-model-v1.json` was left untouched). |
| `tools/deuterium_schema.mjs` | Model/feature/profile schema constants, feature definitions (order = contract), category + label definitions. |
| `tools/deuterium_chess.mjs` | Minimal dependency-free 0x88 chess rules: FEN, legal move generation (castling, en passant, promotion), apply-move, SAN parse/generate. No draw/repetition adjudication (only what PGN import needs). |
| `tools/deuterium_features.mjs` | Heuristic static eval proxy, attack/defence scan, time-control classification, per-move feature extraction and heuristic labels/evidence. |
| `tools/deuterium_dataset.mjs` | PGN parsing (headers, comments/clocks, variations skipped), real-row import, provenance stats, deterministic grouped train/validation split. |
| `tools/deuterium_simulated.mjs` | Clearly-flagged SIMULATED calibration rows + simulated calibration games for the skill estimator. |
| `tools/deuterium_gbdt.mjs` | Pure-JS softmax GBDT trainer/predictor + classification metrics. |
| `tools/deuterium_model.mjs` | `validateModelPackage`, `assertValidModelPackage`, `loadDeuteriumModel`. |
| `tools/deuterium_skill.mjs` | `GlickoSkillEstimator`, player-profile create/validate/update, `buildProfilesFromCalibrationGames`. |
| `tools/deuterium_util.mjs` | Seeded PRNG, deterministic shuffle, hashing, stable softmax, rounding. |
| `tools/deuterium_sample_lichess.pgn` | The 24-game public Lichess sample (provenance above). |
| `models/deuterium-model-v2.json` | Shipped v2 model package. |
| `models/deuterium-model-v2.report.json` | Small human/machine-readable training report (includes timings, split, metrics; not deterministic because it records wall-clock time and sha). |
| `tests/deuterium_pipeline.test.mjs` | `node:test` suite (11 tests; no network). |

The only pre-existing file modified is `tools/deuterium_pipeline.mjs`. No `src/*`, `tools/fusion_*`,
existing model, or other agent's files were touched.

## CLI

```text
TRAIN (default mode; all writes atomic; repeated runs overwrite outputs):
  node tools/deuterium_pipeline.mjs [--out models/deuterium-model-v2.json] [--data-dir <dir>]
       [--pgn <file>] [--simulated-rows 1800 | --no-simulated] [--sim-weight 0.5]
       [--rounds 24] [--depth 2] [--lr 0.15] [--min-leaf 15] [--l2 1.0] [--seed 20261221]
       [--val-fraction 0.2] [--report <path>] [--no-report] [--dataset-out <path>]
       [--version <str>] [--created-at <iso|null>] [--source-description <text>] [--quiet]
```

* `--data-dir <dir>` scans **top-level** `*.pgn` files (sorted, case-insensitive extension).
  Nothing is skipped silently: variant/setup/invalid-move counts are in `report.json` and the
  package provenance. `--pgn <file>` adds one explicit file. With neither flag, the bundled
  `tools/deuterium_sample_lichess.pgn` is used when present, else the run is honestly
  `simulated-only`.
* A fatal error (exit 1) occurs for: nonexistent `--data-dir`/file, fewer than 2 usable games
  when real rows exist (a grouped holdout is impossible), no rows at all, invalid options.
* `--quiet` silences warnings on stderr. The final **JSON summary always goes to stdout** (one
  line). Warnings never turn simulated data into real data.
* Report default path: `<out without .json>.report.json`. `--dataset-out` optionally dumps all
  rows with features, labels, evidence, split and weight (useful for inspection; large).
* Defaults: 24 rounds, depth 2, lr 0.15, min-leaf 15, L2 1.0, 1,800 simulated rows at weight
  0.5, seed 20261221, no `createdAt` (so model bytes are time-independent). `--source-description`
  is stored verbatim in `provenance.real.description`.
* Exit codes: 0 ok, 1 error/invalid package. Output directory is created if missing.

```text
FETCH A SMALL PUBLIC SAMPLE (network; Lichess public API; max 100 games):
  node tools/deuterium_pipeline.mjs --fetch-lichess <username> --max-games 24 --perf blitz \
       --pgn-out tools/deuterium_sample_lichess.pgn

VALIDATE:  node tools/deuterium_pipeline.mjs --validate <model.json>
PREDICT:   node tools/deuterium_pipeline.mjs --predict <model.json> --features '[29 numbers]'
           (or --features-file <json array | {features:[...]}>)
SKILL:     node tools/deuterium_pipeline.mjs --skill-games <games.json> --profiles-dir <dir>
```

`--validate` prints `{ok, valid, loadable, errors, version, ...}`; it exits 1 for malformed or
loader-incompatible packages. `--predict` prints the 29 probabilities in `categories` order, the
argmax label, and provenance flags. `--skill-games` accepts
`[{playerId, opponentRating, opponentRd, score, simulated?, at?, gameId?, opponentId?}]` and
writes one `<sanitized playerId>.profile.json` per player (plus a JSON summary on stdout).
`score`: win 1, draw 0.5, loss 0. `simulated: true` is counted separately in the profile;
missing/false means a real calibration game. `trueRatingForEvaluationOnly` is ignored.

Imports for Fusion/worker code:

```js
import {
  runTrainingPipeline, loadDeuteriumModel, validateModelPackage, fetchLichessPgn,
  trainGbdt, predictGbdtProbabilities, GlickoSkillEstimator, buildProfilesFromCalibrationGames,
  createPlayerProfile, updateProfileWithGame, validatePlayerProfile, FEATURE_NAMES, CATEGORIES,
} from './tools/deuterium_pipeline.mjs'; // specific functions also live in their own modules
const model = loadDeuteriumModel('models/deuterium-model-v2.json');
const p = model.predict(features);          // 29 finite numbers -> probabilities
const { label, probability } = model.predictLabel(features);
```

## Data, features, labels

**Real import.** Pure-JS PGN parser reads headers, SAN moves, brace comments (`[%clk h:mm:ss]`),
skips recursive variations/NAGs/line comments, stops at result tokens. Non-Standard variants, FEN
setup games and empty games are skipped. An unparseable/illegal SAN token truncates that game at
the failing ply (never fabricates a move); counts appear in provenance/warnings. A game group id
is its `GameId`/`Site`/header hash (`real:<id>`), so whole games stay on one side of the split.
Parse checks: perft positions (start 20/400/8902, Kiwipete 48/2039, etc.) and a one-off dev
parity run of 16,559 random-play plies against the installed `chess.js` (legal moves, SAN, FEN)
with zero mismatches; `chess.js` is **not** imported by any Deuterium runtime module. `data/`
contained no PGNs.

**Time features.** `TimeControl "base+increment"` → duration `base + 40*increment`; bullet
<179s, blitz <479s, rapid <1499s, classical otherwise; otherwise `Speed` header, otherwise
unknown. Clocks (when present in comments) give `timeLeftFraction = clock/base` and
`timeSpentFraction = (previous own clock − clock)/base` clamped (increments make this only an
approximation). Missing clocks → `hasClock=0`, `timeLeftFraction=0.5`, `timeSpentFraction=0`.
Missing Elo → `ratingMissing=1`, `ratingNorm=0`, `ratingDiffNorm=0`.

**Features — 29, in this exact order** (full descriptions/ranges in `FEATURE_DEFS`):

* pre-move (22): `ratingNorm`, `ratingMissing`, `ratingDiffNorm`, `tcBullet`, `tcBlitz`,
  `tcRapid`, `tcClassical`, `tcUnknown`, `initialMinutesNorm`, `plyNorm`, `phaseOpening`,
  `phaseMiddlegame`, `phaseEndgame`, `evalBeforeNorm`, `materialBeforeNorm`, `timeLeftFraction`,
  `timeSpentFraction`, `isTimePressure`, `hasClock`, `inCheckBefore`, `threatAgainstMoverNorm`,
  `captureGainBeforeNorm`.
* actual-move descriptors (7): `isCapture`, `captureValueNorm`, `isCheck`, `isCastle`,
  `isPromotion`, `movedPieceValueNorm`, `isPawnMove`.

Phases: opening = ply ≤ 20 (first ten full moves); endgame = not opening and (total non-pawn
material ≤ 2600cp or ply ≥ 100); otherwise middlegame. `evalBeforeNorm` is the mover's
**heuristic static eval proxy** (material + hand-written piece-square tables + centre pawns,
developed minors, castled king, doubled/isolated pawns) divided by 500 and clamped to [-2, 2]. It
is not Stockfish or Lichess eval. `threatAgainstMoverNorm` / `captureGainBeforeNorm` use a static
attack/defence scan (cheapest attacker vs victim value, defended or not; pins, x-rays and deeper
tactics ignored).

**Scope caveat:** seven features describe the move actually played. For a literal pre-move
forecast, use only the 22 pre-move features (with move descriptors at their missing/zero values)
or enumerate candidate moves; the package ships no separate pre-move-only model. This is
documented in `featureDefs[].availability`.

**Heuristic labels** (`LABEL_VERSION = heuristic-v1`, precedence top to bottom):

1. `tactical` — `tacticalLossCp = max(hangingAfterMoveCp, materialDropOnReplyCp) ≥ 100`.
   `hangingAfterMoveCp` is what the opponent could win immediately from the position after the
   move by the static attack/defence scan; `materialDropOnReplyCp` is the material (mover's
   perspective) lost over the opponent's **actually played** next move. Both look at the world
   after the move; neither is a feature input as such. Deliberate sacrifices can be mislabelled.
2. `opening` — ply ≤ 20, not tactical, and one of: non-capture queen move through full move 5;
   same non-king piece (now including pawns) moved on two consecutive own moves through full move
   8 without capturing; non-castling king move through full move 8. (A forced king move or a
   normal pawn advance can be flagged — heuristic.)
3. `positional` — not opening, not tactical, and the heuristic static eval proxy for the mover
   dropped by ≥ 20cp from before the move to after the mover's own move.
4. `none` — otherwise.

Every real row stores `labelName`, `labelVersion`, `evidence` (`hangingAfterMoveCp`,
`materialDropOnReplyCp`, `tacticalLossCp`, `positionDeltaCp`, `openingViolations`, `replySan`) and
`meta` (rating, time control, phase, clock). Simulated rows have `evidence.simulatedPolicy` and
`labelVersion = sim-policy-v1-synthetic-label`. In the 24-game sample: none 787, tactical 472,
positional 39, opening 21.

**Simulated rows.** `generateSimulatedRows({count, seed})` creates deterministic synthetic games
(≥2 groups; ~60 rows each) with 29 features sampled from a synthetic walk (ratings, time class,
clocks, phase, material/eval-like values, capture/check flags) and a label sampled from a
4-class logistic policy over those features plus a per-game random effect. 1,800 rows / 30 games,
policy `sim-policy-v1`. They are training-only padding; **never** report the simulated holdout
metrics as human-game accuracy. `generateSimulatedCalibrationGames` similarly fakes calibration
match results to exercise the skill estimator.

**Split.** `splitRowsByGroup(rows, {valFraction, seed})` groups by whole game and shuffles
group keys deterministically; at least 2 groups are required. Real and simulated rows are split
separately (seed and seed^0x9e3779b9), 0.2 validation. No row from a validation game is used for
training or for base scores. Metrics are always recomputed on the split rows (`validation.real`
is the headline whenever real rows exist; provenance/validation consistency is enforced by the
validator).

## GBDT model package

* Softmax gradient boosting: `baseScores = log(smoothed weighted class priors)`; each round
  computes `p = softmax(F)` and for each class fits a CART regression tree (depth ≤ `maxDepth`)
  to Newton pseudo-residuals `g = (y − p) * weight`, `h = p(1−p) * weight`; leaf updates
  `lr * G/(H + l2)`; split gain `GL²/(HL+l2) + GR²/(HR+l2) − G²/(H+l2)`. Thresholds are midpoints
  between adjacent sorted feature values; ties break deterministically; column/row subsampling
  only if requested (defaults 1.0, so full-batch deterministic). 24 rounds × 4 classes, depth 2,
  15 min samples/leaf, L2 1.0, lr 0.15, min gain 1e-7. 96 trees, ≤7 nodes each.
* Package top-level: `schema: "deuterium-model-package"`, `schemaVersion: 2`,
  `version: "deuterium-model-2.0.0"`, `createdAt` (null by default), `task`, `modelType:
  "softmax-gbdt"`, `categories`, `featureDefs` (name/group/availability/missingDefault/range/
  description), `featureCount`, `baseScores`, `boosting` (rounds/maxDepth/learningRate/
  minSamplesLeaf/l2/minGain/subsample/featureSubsample/seed/treeCount/featureCount),
  `trees: [{classId, round, nodes}]` (96 entries; each `(classId, round)` exactly once), nodes
  either `{feature, threshold, left, right}` (children always later indexes, tree acyclic) or
  `{value}`, `calibration` (method none, temperature 1, base class priors, ECEs, note),
  `compatibility` (engine, minVersion, featureDefsVersion `v2`, modelFormat, runtime,
  integrationStatus), `validation` (`split` per provenance, `primary`, `real`, `simulated`,
  `train` metrics incl. accuracy, logLoss, brier, macroF1, ECE, per-class precision/recall/F1/
  support/predicted, confusion matrix, baselines), `provenance` (`kind`, `realDataIncluded`,
  counts, real files+sha256+stats, simulated generator/seed/policy, `mix` train/val counts and
  weights, heuristic label definitions, warnings), `training` hyperparameters + row/label counts.
* `validateModelPackage(pkg)` → `{ok, errors[]}` without throwing. It checks schema/version,
  unique non-empty classes and features, v2 feature-name contract, finite base scores, boosting
  parameters, tree count = rounds × classes, unique (class, round), node shape, feature index
  range, finite thresholds/leaf values, child ranges/distinct/later ordering, unique parents,
  reachability, depth ≤ `maxDepth`, finite validation metrics, primary/real consistency (primary
  must be `real` when real validation rows exist), and provenance consistency (counts vs
  `present`, `realDataIncluded`, `mix`, validation presence, simulated-only wording).
  `assertValidModelPackage(pkg)` throws. `loadDeuteriumModel(pathOrObject, {requireRealData?})`
  validates, requires `compatibility.featureDefsVersion === 'v2'`, and returns
  `{name, version, features, categories, predict(x), predictLabel(x), predictBatch(batch),
  provenance, validation, compatibility, package}`. `predict` rejects wrong-length/non-finite
  feature vectors; malformed JSON, missing files, bad versions and incompatible feature
  definitions are rejected with descriptive errors.

## Skill estimator and player profiles (separate from the model package)

`tools/deuterium_skill.mjs` exports `GlickoSkillEstimator` (Glicko-1, Elo-like scale): initial
1500 ± 350; `update({opponentRating, opponentRd, score})` uses
`q = ln10/400`, `g(RD) = 1/sqrt(1 + 3q²RD²/π²)`, expected score
`E = 1/(1 + 10^(−g·(r−r_opp)/400))`, information `d² = 1/(q²g²E(1−E))`, then
`r' = r + q/(1/RD² + 1/d²)·g·(s−E)`, `RD' = sqrt(1/(1/RD² + 1/d²))` (RD clamped to [30, 350]).
Also `expectedScore`, `confidenceInterval(z)`, `conservativeRating(z) = rating − z·rd`, and
`difficultyTarget({targetSuccess=0.7, confidenceZ=1, minRating=400, maxRating=3000})`:
`targetOpponentRating = clamp((rating − confidenceZ·rd) + 400·log10(targetSuccess/(1−targetSuccess)))`.
Uncertainty therefore lowers the target (“conservative”); higher target success raises it.
The target is an **Elo-scale strength target**, not yet a calibrated Tritium level/Elo setting —
mapping it to engine difficulty options must be measured separately.

Profiles use `schema: "deuterium-player-profile"`, `schemaVersion: 1`,
`playerId`, `skill: {system:'glicko-1', rating, ratingDeviation, games, lastUpdatedAt, history[]}`
(history entries hold opponent/score/simulated/before-after values), `difficulty:
{targetSuccess, confidenceZ}`, `provenance: {simulatedGames, realGames, note}`, timestamps.
`createPlayerProfile`, `validatePlayerProfile`/`assertValidPlayerProfile`,
`updateProfileWithGame` (pure, returns a new object; missing history is allowed if capped, never
longer than games), `GlickoSkillEstimator.fromProfile`, `buildProfilesFromCalibrationGames`
(group by `playerId`, input order per player, returns `{profiles, summaries}`). Simulated
calibration games stay flagged and counted in `provenance.simulatedGames`. Profiles are rejected
by the model loader/validator and vice versa. The CLI writes them only when given
`--skill-games` + `--profiles-dir`.

## Tests

```powershell
node --test tests/deuterium_pipeline.test.mjs
```

11 tests (~1 s): chess perft/SAN/FEN sanity; fixture PGN parsing, clocks, missing rating,
heuristic label evidence and grouped-split guard; simulated-row flags/determinism; toy GBDT
learning + weighting + metric recomputation; mixed provenance/grouped holdout/weights/real
headline metrics/loader-recomputed metrics/byte-identical reproducibility; simulated-only
wording + `requireRealData` rejection + real-only run + no-data error; many malformed-package
rejections (schema, versions, lengths, leaves, feature indexes, cycles, duplicate trees,
unreachable nodes, validation/provenance contradictions, incompatible feature schema); Glicko
behaviour + conservative difficulty target; pure profile updates, schema separation, simulated
counts, simulated-calibration ordering and invalid profiles; mock-fetch URL/input validation;
CLI end-to-end (train twice → identical sha256, report contents, validate, predict, skill
profiles, argv parsing).

## Known limitations / sensible next steps

* **Tiny, non-representative real sample**: 24 blitz games from one account, low-to-mid rating;
  1319 rows; only 4 real holdout games. Not evidence of generalisation or playing strength.
* **Heuristic labels**: static eval proxy, crude attack/defence scan, principle rules; no motifs,
  pins, deep tactics, positional understanding or teacher eval. Tune labels only with more data
  and independent checks, not against this holdout.
* **Rare classes**: positional/opening have little real support (39 / 21 rows overall; 9 / 4 in
  holdout) and the trained model predicts neither on the real holdout. Simulated rows do not fix
  that; more real annotated games (or better heuristics) are required.
* **Actual-move features**: as above, scoring candidates/post-hoc; not a pre-move-only model.
* **Simulated rows** come from a different synthetic distribution and must never be read as real
  data; their metrics are separate. `validation.primary` and the validator enforce this.
* **No teacher evals, no Fusion worker wiring, no scheduler integration, no online update path,
  no separate small NN for difficulty selection yet.** Skill profiles need genuine calibration
  results from Tritium vs players; simulated calibration is only a deterministic test fixture.
* **Compatibility metadata** claims `minVersion: 0.1.57` for Fusion but integration is pending
  (see `compatibility.integrationStatus`); update it when the worker starts consuming v2.

## Class-weight experiment (optional, added 2026-12-21)

New optional flag `--class-weight none|balanced|sqrt` (default `none`, so the shipped default package
is unchanged and the command above still reproduces it). `balanced` multiplies each train-split row
weight by N/(K*classCount) (inverse frequency, after the real=1 / simulated=simWeight row weights);
`sqrt` uses the square root of those multipliers. Validation metrics stay unweighted and the chosen
mode/multipliers are recorded in `training.classWeight*` (only when a non-none mode is used).

Same PGN sample, split, seed and parameters as the shipped model; 249 real-holdout rows:

| mode | accuracy | log loss | macro F1 | ECE | positional F1 | opening F1 |
|---|---:|---:|---:|---:|---:|---:|
| none (shipped) | 0.694779 | 0.709599 | 0.340445 | 0.022131 | 0 | 0 |
| sqrt | 0.698795 | 0.772449 | 0.351600 | 0.112152 | 0 | 0 |
| balanced | 0.614458 | 0.926487 | 0.418536 | 0.085273 | 0.111111 | 0.285714 |

Reproduce: add `--class-weight balanced` (or `sqrt`) and a distinct `--out` path to the shipped
command. Honest reading: balanced revives the rare classes and lifts macro-F1 (+0.078) but costs
accuracy (-0.080), log loss and ECE on this tiny 4-game holdout; sqrt is roughly accuracy-neutral
with a small macro-F1 gain but predicts no rare classes. Neither is a clear overall win, so the
default stays `none`; more/more-diverse real data is still the main limitation.