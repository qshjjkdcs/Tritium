# M6 follow-up design for fresh targets

Status: design only. No data downloaded or scored for this protocol. The
January 2013 final period, both older player samples and all pilot opening
records are spent. This plan tests transfer to new players and dates.
Do not use results to infer engine Elo.

## Register before looking at outcomes

Use CC0 standard rated Lichess archives from April, May, June and July
2014, respectively for frozen profile history, fitting, shrinkage and final
evaluation. Before scoring, publish archive SHA-256s, decompressed hashes,
parser and predictor commits, target assignment digest and analysis code.
Keep raw records, account lists and forecasts local. Reject missing archive
months or unreproducible checksums rather than silently changing dates.

1. Exclude any account present in the January 2013 archive or previous
   Tritium human benchmarks, including the two earlier targets. Compare
   case-normalised site IDs. Exclude guests, ambiguous names and bot records.
   This tests account separation, not real-world identity guarantees.
2. Use only standard 180+0 and 300+0 games, no setups, no duplicated source
   IDs. Reject conflicting records. Use UTC days 2 through 27 inclusive of
   each month, leaving more than a full day between windows. If end times
   are available require completion inside each window. Otherwise document
   the short-game non-overlap assumption and count missing end times.
3. From April only, require 40 eligible games. Order by descending history
   volume and break ties lexically, then take the first 300 and assign
   cyclically to fit, shrinkage and final. Remove games between selected
   accounts before model construction. Include inactive targets in attrition
   counts. Never substitute later actives or tune the cohort on coverage.
4. Build one isolated profile per target from April only. Replay both
   colours, chronological within each window. Keep uncovered responses
   uniform and never update the profile on scored moves. Exclude final
   labels from all model and threshold selection. The scorer should have
   read access to July only after the fitted artifact and code are pinned.

## One prespecified change

Hypothesis: a shared confidence curve pools weakly and strongly supported
contexts. Compare the same frozen Laplace 0.5, exponent 1.1 forecasts with
uniform, the existing single-curve PAVA recipe refit from scratch, and
one support-stratified challenger. Count distinct April games containing
the current position before the move. Repeated visits in one game count
once. Fit covered top-hit curves in May for 1, 2–4 and 5+ supporting
games separately. For a bucket with fewer than 500 covered forecasts or
20 distinct targets, use the global May curve. Use the existing order-
and mass-preserving projection. Fit no curve for uncovered positions.

For each adaptive calibrator select one global weight from 0, 0.25, 0.5,
0.75, 1 by minimum covered June log loss, ties to smaller weight. No
per-bucket hyperparameter tuning. Preserve a weight-zero baseline.
Freeze before July. One final pass, plus exact reproducibility replay only.

## Reporting and gate

Use frozen ten-bin top-label ECE, natural log loss, multiclass Brier,
top-1, covered fraction, counts per support band and reliability tables.
Retain lexical tie breaking and report the fraction of tied leaders.
Report decision-weighted overall and covered results and macro account
averages. Report latency including support retrieval on identical inputs.

Use 10,000 paired whole-account bootstrap draws, seed 1927, with all
games and decisions of a sampled account kept together and the same
draws for every arm. Recompute bins after pooling. Report marginal 95%
intervals and paired game-bootstrap sensitivity. If fewer than 50 active
final targets or 5,000 covered decisions remain, or any account draw has
zero covered decisions, mark the study inconclusive. Do not extend July.

The primary family contains four overall challenger-minus-control effects:
ECE and log loss against both uniform and the refitted global model.
Report simultaneous one-sided upper bounds at the 98.75th percentile
per contrast (Bonferroni, family alpha 0.05). Require all four below zero,
no point regression against exponent 1.1 on either metric or population,
and no invalid distribution for further review. Even success leaves live
use disabled. Publish negative results and retire the final cohort.

## Operational separation and stopping rules

Use the monthly files from https://database.lichess.org/ with the standard
rated PGN names. A separate custodian may verify the July file digest
without exposing labels to the model developer. Record retention, storage,
archive checksums and cohort flow locally. Publish aggregate metrics only.
A target-account overlap, game ID across phases, changed file, changed code,
late training move, invalid legal ordering or failed probability sum check
invalidates the run. Report the failure without selecting a replacement
window. Reject data if fewer than 300 targets qualify in April. Require
at least 50 active accounts and 5,000 covered decisions in each development
phase before unlocking July. An account remains in its assigned cohort if
removing mutual games leaves sparse or empty history. Fall back to uniform.

Use ten equal-width confidence bins, the same lexical tie rule and natural
logarithms as M6_ISOTONIC.md. Use the same seeded generator as that study,
seed 1927, percentile ranks 250 and 9750 for marginal intervals and rank
9875 for each simultaneous upper limit. The game-level sensitivity uses
10,000 whole-game draws with the same seed. Interpret uncertainty as
conditional on the fitted model. The 2014 sample is historical. Success
would still require a separate contemporary study before deployment.
