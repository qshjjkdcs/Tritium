# Fusion — Deuterium and Xenon training methods + acceleration (v0.1.62)

This extends the Tritium integration in `FUSION_TRAINING_METHODS_2026-12-21.md`
to the two structured GBDT students. The same evidence rule applies: helpers
are wired into the real trainers, measured on the existing holdouts, and only
defaults with no measured regression are changed. Both engines keep their
previous default models unchanged in quality; the new methods are opt-in and
visible in model/report/worker telemetry.

## Acceleration (enabled by default, exact model parity)

Both GBDTs previously re-sorted feature columns at every tree node (Deuterium:
per node per class; Xenon: per node per tree). Each trainer now sorts every
feature column once using the same value-then-row-index tie order, then filters
that order for a node. No tree, threshold, leaf or tie-break changes.

| Trainer | Workload | Old | New | Result |
| --- | --- | --- | --- | --- |
| Deuterium `trainGbdt` | 2,510 real+simulated train rows, 24 rounds, depth 2, 36 features; 3 fresh-process repetitions after warmup | 923.1 / 959.2 / 1,087.5 ms, median **959.2 ms** | 258.4 / 262.4 / 269.5 ms, median **262.4 ms** | **3.65x median speedup**; JSON trees byte-identical (`oldHash == newHash == 049da2adae1e6776`) |
| Xenon `trainGbdtModel` | 36 training decision rows, 16 trees, depth 2, 10 features; 200 repetitions | mean **0.562 ms** | mean **0.310 ms** | **1.82x**; full model JSON exactly equal |

Deuterium's complete default pipeline now reports ~291–376 ms elapsed (vs the
previous recorded ~1,088 ms) while producing the same tree hash. Xenon's
fitting step is sub-millisecond; its end-to-end run is dominated by UCI
telemetry (~653 ms) and is not accelerated by this change.

## Deuterium

### Methods wired into the trainer

- **Label smoothing** (LLM-style soft classification targets):
  `--label-smoothing eps`, default `0`. `trainGbdt` uses target
  `(1-eps)` for the true class and `eps/C` for each other class in the softmax
  gradient; Hessian remains `p(1-p)` (weighted).
- **Hard-example mining / focal-style reweighting**:
  `--hard-example-gamma g`, default `0` (off). Every boosting round multiplies
  each row's base weight by `(1 - p_true)^g`, mean-normalised back to the
  original scale, preserving simulated/real weights and class weights.
- **Class weighting** (already added in the concurrent Deuterium milestone):
  `--class-weight none|balanced|sqrt`, default `none`.
- Existing subsampling controls are now reachable from CLI too:
  `--subsample`, `--feature-subsample` (defaults 1.0; neither enabled).
- Model package `training.methods`, CLI report/model artifact and worker job
  `trainingMethods` record which options were active.

### Measurements (default sample + defaults: 24 rounds, depth 2, lr .15, simWeight .5)

Baseline default (seed 20261221): 249 real validation rows, accuracy
**0.694779**, log loss **0.709599**, macro-F1 **0.340445**, Brier .413399,
ECE .022131.

| Option | Accuracy | Log loss | Macro-F1 | Brier | ECE | Observation |
| --- | --- | --- | --- | --- | --- | --- |
| baseline | .694779 | .709599 | .340445 | .413399 | .022131 | current default |
| label smoothing .02 | .690763 | .714946 | .335141 | .414872 | .048268 | slightly worse |
| label smoothing .05 | **.710843** | .724118 | .348209 | .417922 | .085072 | +4 correct of 249; macro-F1 +.0078; log loss −.0145, ECE worse |
| label smoothing .1 | **.714859** | .736100 | **.348923** | .418876 | .082779 | highest accuracy in this one split; worse log loss/calibration |
| label smoothing .2 | .702811 | .779248 | .342842 | .433948 | .117514 | over-smoothed |
| hard-example gamma .5 | .686747 | .728160 | .337321 | .423751 | .071630 | worse |
| hard-example gamma 1 | .686747 | .755617 | .334360 | .440283 | .125663 | worse |
| hard-example gamma 2 | .678715 | .800237 | .329619 | .466394 | .142547 | worse |
| balanced class weight (existing) | .614458 | .926487 | **.418536** | .531030 | .085273 | rare-class recall gain, accuracy/log-loss cost |

Label smoothing was **not consistently better across seeds**: with
`--label-smoothing .05`, validation accuracy changed −.0192 (seed2), +.0048
(seed3), −.0063 (seed4), 0 (seed5) and log loss worsened in all four compared
with the same-seed baseline. Brier score and ECE also worsened on
the default split. It is therefore left opt-in; **default stays
`--label-smoothing 0`, `--hard-example-gamma 0`, `--class-weight none`**.
Hard-example gamma was worse on the default split and is also off-by-default.
No class/accuracy claim is made from the single split where smoothing helped.

## Xenon

### Methods wired into the trainer

- `trainGbdtModel` now accepts validated nonnegative `sampleWeights`; base
  score, leaf values and split gains use weighted sums. Unit weights are
  bit-identical to the old model JSON.
- **Burst-positive class weighting**: `--burst-weight w`, default `1`.
  Rows with `shouldBurst` get base weight `w`; other rows weight 1. The
  weights are used during training only; validation stays unweighted.
- **Residual hard-example mining**: `--hard-example-gamma g`, default `0`.
  After each tree, base weights are multiplied by
  `(|residual|+1e-6)^g`, mean-normalised, so later trees focus on rows the
  current booster still gets wrong.
- Reports expose `trainingMethods` at top level; the model package already
  carries the training summary. The worker exposes the same under
  `jobs.xenon.trainingMethods`.

### Measurements (default catalogue 26 positions → 36 train decisions / 16 held-out decisions; 16 trees depth 2 lr .1)

Baseline default: accuracy **.5625**, captured benefit **4.000**, equal-cap
advantage vs fixed-deep **−.25**, regret 1.25, nodes 54,909, cost saved vs
fixed-deep **36.1%**, 12 bursts. No Elo is measured (policy not wired into UCI
time management).

| Option | Accuracy | Captured benefit | Adv. vs fixed-deep | Regret | Nodes | Saved vs fixed-deep | Bursts |
| --- | --- | --- | --- | --- | --- | --- | --- |
| baseline / gamma0 | .5625 | 4.00 | −.25 | 1.25 | 54,909 | 36.1% | 12 |
| burst weight 1.5–4.0 | .5000 | 4.25 | 0.00 | 1.00 | 84,987 | 1.1% | 15 |
| hard-example gamma .5 | .6875 | 5.00 | +.75 | .25 | 45,947 | 46.5% | 10 |
| hard-example gamma 1 | **.7500** | **5.25** | **+1.00** | **0** | 47,440 | **44.8%** | 11 |
| hard-example gamma 2 | .7500 | 5.25 | +1.00 | 0 | 47,440 | 44.8% | 11 |

The gamma1 result looks strong on the default split, but that split was also
used to inspect the gamma grid (16 held-out rows only). We therefore checked
the same gamma0 vs gamma1 choice on four alternative deterministic split seeds
of the same 26-position catalogue (still small, not independent Elo data):

| Seed | Gamma0 accuracy / captured / saved | Gamma1 accuracy / captured / saved |
| --- | --- | --- |
| 1 (default) | .5625 / 4.00 / 36.1% | .7500 / 5.25 / 44.8% |
| 2 | .5625 / 3.50 / 16.5% | .5625 / 3.25 / 17.9% (worse captured) |
| 3 | .9375 / 4.50 / 48.8% | .9375 / 4.50 / 48.8% (same) |
| 4 | .5625 / 3.00 / 12.2% | .5625 / 3.00 / 12.2% (same) |
| 5 | .6250 / 3.75 / 12.4% | .6875 / 4.75 / 24.0% (better) |

Mean captured benefit across these five splits: 3.75 → 4.15 for gamma1;
mean accuracy .650 → .700. But seed2 regressed, seed3/4 unchanged, and the
sample is tiny. **Hard-example gamma remains opt-in (`0`) by default**; burst
weight also stays at `1` (it improved captured benefit by .25 but dropped
accuracy and gave up nearly all node savings). These are exploratory results,
not a validated strength gain and not a default-model replacement.

## Fusion worker integration

`fusion_worker.mjs` forwards:

```
--deuterium-class-weight none|balanced|sqrt
--deuterium-label-smoothing <eps>
--deuterium-hard-example-gamma <g>
--deuterium-subsample <f> --deuterium-feature-subsample <f>
--xenon-burst-weight <w>
--xenon-hard-example-gamma <g>
```

By default the worker passes neutral values and existing cached models remain
usable. If any non-default D/X method option is requested, it bypasses the
per-job cached artifacts for that worker run, regenerates the model/report,
and records the active options in `jobs.deuterium.trainingMethods` /
`jobs.xenon.trainingMethods` plus validation fields. Verified in a live
worker run: D with label smoothing .05 reported .710843 accuracy / .348209
macro-F1 (and the worse log loss .724118/ECE .085072); X with gamma1 reported
.75 accuracy / 5.25 captured benefit / 44.8% saved. Default artifacts in
`models/` and `tools/` were regenerated with v0.1.62 and methods disabled.

## Tests / honest limitations

- Existing Deuterium tests (11), Xenon tests (19), plus 2 new integration tests
  in `tests/fusion_aux_training_methods.test.mjs`; new tests verify defaults,
  weighted-unit equivalence, deterministic changes from enabled methods,
  input validation and class-probability sanity.
- Accuracy/log-loss trade-offs are on a tiny public Lichess human sample (249
  validation rows from one account's games) with heuristic labels; not human
  annotation. Xenon has 16 held-out decision rows and no Elo measurement.
- Pre-sorted feature acceleration gives identical models; its Xenon step is
  too small to matter beside UCI telemetry. No mixed-precision equivalent is
  applicable to the JS tree learners. Further methods such as distillation
  with a strong teacher, PBT, or full active-learning loops are not claimed.
