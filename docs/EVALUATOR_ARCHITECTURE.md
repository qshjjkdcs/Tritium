# Evaluator Architecture

Status: `DRAFT (Phase 0)` · Owner: DeepSeek · Review: Astra

## 1. Inherited NNUE (Obsidian v16.0)

Inspected from `src/nnue.h` and `src/nnue.cpp`.

### 1.1 Network topology

| Stage | Shape | Notes |
| --- | --- | --- |
| Input | 768 features | HalfKAv2-style: 2 colors × 6 piece types × 64 king-relative squares; 13 king buckets |
| L1 | 1536 → 16 | int8 weights per output bucket, float bias |
| L1 activation | 16 → 32 | `crelu(x)` concatenated with `crelu(x^2)` |
| L2 | 32 → 32 | float weights, `crelu` |
| L3 | 32 → 1 | float weights + bias |
| Output | 8 buckets | selected by material: `(popcount(pieces)-2)/4` |

Constants: `NetworkScale = 400` (cp per output unit), `NetworkQA = 255`,
`NetworkQB = 128`, `FtShift = 9`; L1 scale
`L1Mul = 1/(QA·QA·QB >> FtShift)`.

### 1.2 Feature accumulation

- int16 feature weights (`FeatureWeights[13][2][6][64][1536]`) and biases.
- Incremental int16 accumulator per color (`Accumulator::colors[2][1536]`),
  updated by add/remove/move with SIMD (`addEpi16`/`subEpi16`).
- `DirtyPieces` fast paths: normal (sub+add), capture (sub+add+sub), castling
  (sub+add+sub+add).
- King-move refresh: `needRefresh` compares king buckets across the "half"
  boundary (rank 4/5) and bucket change; `Accumulator::refresh` rebuilds from
  scratch.
- `FinnyTable` (`FinnyEntry[2][13]`) caches accumulators and bitboards keyed by
  king bucket to avoid redundant full refreshes.

### 1.3 Score post-processing (`src/evaluate.cpp`)

- `NNUE::evaluate` returns `l3Out * NetworkScale`.
- Add/subtract `Contempt` at the root side to move.
- Phase scaling: `score * (230 + phase) / 330`, where
  `phase = 2·pawns + 3·(knights+bishops) + 5·rooks + 12·queens`.
- Clamp to `(SCORE_TB_LOSS_IN_MAX_PLY + 1, SCORE_TB_WIN_IN_MAX_PLY - 1)` so the
  NNUE score never mixes with guaranteed tablebase win/loss scores.

## 2. Modular evaluator contracts (target)

The production evaluator exposes versioned contracts:

1. **Primary NNUE position evaluator** — authoritative centipawn score used by
   alpha-beta/PVS. Inherited from Obsidian; preserved first.
2. **Optional WDL head** — calibrated win/draw/loss probabilities; never
   confused with centipawns.
3. **Optional policy / move-prior head** — move-ordering or bounded search
   guidance only; must never generate an illegal move or bypass the legal move
   generator.
4. **Opponent-intelligence interface** — identity confidence, response
   distributions, evidence-backed weakness estimates and uncertainty; separate
   from general NNUE weights by default.
5. **Experimental evaluator adapters** — enable/disable/compare/rollback
   without rewriting the search core.

Every interface specifies input representation, side-to-move and score
perspective, units and ranges, output schema, model/schema version, error
behaviour, determinism, thread-safety, memory, latency budget, compatibility
rules and safe fallback.

## 3. Status

- Primary NNUE: inherited baseline; now exposed behind the versioned
  `Tritium::IEvaluator` contract (`src/evaluator.h` / `src/evaluator.cpp`,
  `NnueEvaluator` v1) with a passing self-test (`tests/evaluator_selftest.cpp`).
  Status: **IN DEVELOPMENT** (search still uses its incremental path; the
  contract is the target for the modular evaluator).
- WDL head, policy head, opponent-intelligence interface, experimental
  adapters: **NOT STARTED**.

### 3.1 Update: optional WDL estimate and material fallback

- `Tritium::wdlFromScore(Score whiteCp)` returns a `WdlEstimate {win, draw,
  loss}` (White perspective, sums to 1) from a logistic mapping of the
  centipawn score (k = 1/300, draw offset 300·ln3 ≈ 329.58 cp → draw = 0.5
  at 0 cp).
  It is a **heuristic estimate, not a trained/calibrated WDL head** (the
  inherited network has no WDL output).
- `Tritium::MaterialEvaluator` implements `IEvaluator` as a deterministic,
  dependency-free material-only fallback (White perspective, centipawns from
  `PIECE_VALUE`). For ablation and paths where the primary NNUE is
  unavailable.
- Policy / move-prior head, opponent-intelligence interface and experimental
  evaluator adapters: still NOT STARTED.
- Self-tests: `tests/evaluator_heads_selftest.cpp`.

### 3.2 Versioned optional WDL adapter (issue #4)

Use evaluateWithWdl in offline evaluation. Its non-null primary computes the
White score exactly once. Optional table schema 1 maps that evaluator's raw
White scores into inclusive bins of win, draw and loss probabilities. Never
pass UCI-normalized scores to a table fitted on internal engine units.
The caller must match the approved model ID to a verified network, calibration
dataset and configuration. Zero disables WDL. No calibrated table ships here.

The bounded scan checks up to 64 bins without allocation. Unknown evaluator,
wrong version, missing model, invalid probabilities, insufficient support,
out-of-range score or expired steady-clock deadline yield no WDL and preserve
the original score. Deadline checks discard late optional results and cannot
interrupt primary evaluation. Share read-only tables, use one primary and
position per worker, and keep the adapter outside timed search. Results are
deterministic given the inputs and sufficient budget. The logistic estimate
remains a separate heuristic. Tests use synthetic tables only.

### 3.3 Search wiring: ModularEval option (DeepSeek)

UCI option ModularEval (check, default false) routes the search evaluation
through the versioned Tritium::IEvaluator contract (NnueEvaluator v1,
White perspective) instead of the incremental Eval::evaluate path. It is
value-identical to the default path while Contempt is 0 (the default);
with nonzero contempt the two scale differently, so the option falls back to
the fast path. The modular path rebuilds accumulators per evaluation and is
therefore much slower — it exists to prove the contract is wired into search,
not as a performance path.

Equivalence gate: 	ools/modular_eval_gate.mjs compares bestmove, last score
and node count for default vs ModularEval=true on three positions (depth 4–5):
identical (e.g. startpos depth 5: e2e4 cp 44 nodes 980).

### 3.4 Policy / move-prior head v1 (DeepSeek)

src/move_prior.* defines the optional policy contract: IMovePrior::prior(pos)
returns MovePriorEntry { Move, prior } for legal moves only; the weights
sum to 1 and never bypass the legal move generator. HeuristicMovePrior is a
trained-network-free baseline: base weight 1 for quiet moves, plus
PIECE_VALUE/100 for captures and a promotion bonus (N320/B330/R500/Q900).
It is a legal ordering baseline for experiments, not a trained policy head.
Self-test: 	ests/move_prior_selftest.cpp (20 legal startpos moves sum 1;
e4d5 top after 1.e4 d5; a7a8q top in a promotion position).
Still open: a trained policy head and search use of priors (move ordering).

### Diagnostic WDL units (#34)

At 35fd4c5 the eval command displayed White centipawns but passed raw NNUE
units to the heuristic. With net87perm.bin, startpos gave 76 raw units,
31 displayed cp and a heuristic win value of 0.300424. Reusing the displayed
31 cp gives 0.269871. This changes only diagnostic output. The modular
evaluation gate now checks all three components against the documented
formula on both sides to move. It failed before the fix and passed after
it on Windows AVX2 GCC -O2. All three search comparisons retained matching
scores, moves and node counts. Bench stayed at 3,125,283 nodes.
Calibration against held-out games remains open.
