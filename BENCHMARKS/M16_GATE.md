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
