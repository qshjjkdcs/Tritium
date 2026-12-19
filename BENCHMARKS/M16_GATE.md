# M16 fixed-sample offline match gate (#51)

Run npm ci --prefix tools --ignore-scripts, then
node tools/engine_gate.mjs plan.json records.json.
See tests/engine_gate.test.mjs for executable synthetic examples.

Freeze plan.json externally before running. Choose N independent opening
families and one opening per family. Randomize execution order, alternate
colours, reset engines and keep machine, time, threads, hash, networks,
tablebases and adjudication identical across policies. Use a single fixed
opponent per experiment. Hold out families from all development, including
signal screening. Include their excluded IDs in training.

- families contains {family, opening} in UCI match format.
- policies maps conventional, incumbent and challenger to distinct SHA-256
  manifest IDs covering build, network, options and frozen policy data.
  opponent and resources are SHA-256 manifest IDs for the opponent and
  common environment. Keep actual manifests and verified files locally.
- Predeclare margin in points per game, maxPlies, maxLatencyUs (maximum
  extra policy time per move) and maxMemoryMB (peak per process).
- Supply a flat array of uci_match records with the tested policy as A.
  Attach unique game, family, arm, policy, opponent, resources, clockOk,
  peakMemoryMB and maxLatencyUs from measured logs. Raw match exports
  lack this metadata. Never substitute guessed values. Preserve failures.

Every family requires six games. The gate replays moves via chess.js,
checks outcomes, rejects censoring, resource failures and incomplete
experiments (exit 2). Never drop a failing family to obtain a pass.
Manifest contents, telemetry, randomized order, family independence,
transpositions and pre-registration require external verification.

For each family average both colours, then subtract each control from
the challenger. Deltas range from -1 to 1. Hoeffding with two one-sided
tests at 0.025 each gives simultaneous lower bounds of mean delta minus
sqrt(2 ln(40)/N). Both must exceed the practical margin for review.
With N=100 the penalty is about 0.272 points. Small pilots are for
verifying the harness. No interim stopping, repeated challenger selection
or multiple opponents under this guarantee. Report all paired results.
Even a review decision grants no live authority or Elo claim.

## Pilot preflight (#51)

Before launching engines, run node tools/engine_gate.mjs plan.json --schedule.
Add a fixed nonzero uint32 seed and trainingOpenings, one UCI opening per
excluded family in training. Store the plan and generated order together.
For scheduled plans, submit results in that order with the generated game
IDs. The schedule contains no invented moves, clock or resource readings.
Older plans without either new field remain replayable without order checks.
Their scheduleVerified flag is false. They always return inconclusive even
when both numerical bounds clear the margin. A matching schedule proves
record consistency only. Archive the fixed plan before running games.

The planner rejects terminal roots and groups exact transpositions by board,
side, castling and en passant. This conservative exclusion ignores counters
for grouping only. Full move histories still govern replay. Check family
independence manually, including near-transpositions and later continuations.

First run a four-family, 24-game plumbing pilot against a pinned Stockfish
build. Run each of the three frozen policies as A twice per family, swapping
colours. The seed shuffles families, arm order and first colour. Record
response timing, peak memory, policy overhead, telemetry completeness and
legality. Verify reproducible arbitration before spending more time.
At four families even a perfect sweep cannot clear the bound. The reported
requiredDelta is the strict observed mean gain needed against EACH control.
It is not a power calculation. Exclude the pilot families from later tests.
The historical 54 baseline games cannot replace either paired comparison.
