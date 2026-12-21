# Xenon ↔ En Croissant — bug investigation (owner report 2026-12-21 ~21:20)

Owner report: "the main tritium engine itself breaks whenever xenon is activated ... cannot play it in
En Croissant with xenon set anything different from normal ... maybe because xenon is still in its
infancy or maybe it was not attached at all."

## Code path checked

- Xenon is a UCI option: `option name Xenon Mode type combo default Normal var Normal var Boost var Maximum`.
- `Xenon::boostAuthorized()` = mode != Normal AND Subsystems::find("xenon") attached
  (`%LOCALAPPDATA%\Tritium\plugin-connections\tritium-plugin-xenon.txt` == `attached`).
- Only search effect found: `src/search.cpp` time-management `xenonBurst` multiplier
  (Boost ×1.5, Maximum ×2.0) when `boostAuthorized() && burstDecision(...)`; `maxTime` still caps.
- `src/uci.cpp` newGame() resets Xenon live state; `src/ucioption.cpp` setter parses the mode.

## Initial interactive UCI test (engine exe in repo, Xenon state temporarily attached, then restored detached)

Piped stdin/stdout, sent `uci` → `setoption name Xenon Mode value <mode>` → `isready` →
`position startpos` → `go wtime 1000 btime 1000 winc 0 binc 0`; waited for `bestmove`:

| mode | bestmove | last time (ms) | depth |
|---|---|---|---|
| Normal | e2e4 | 63 | 12 |
| Boost | e2e4 | 76 | 12 |
| Maximum | d2d4 | 107 | 13 |

All returned within ~0.11 s; no crash, no illegal move, no hang. (An earlier file-redirect test gave
depth-0 a2a3 for ALL modes including Normal — an EOF artifact, not Xenon.)

## Status

Could not reproduce the En Croissant failure from this simple UCI test. Need repro details: what exact
Xenon setting (Boost/Maximum), time control, whether the engine fails to start / returns no move /
crashes / disconnects, and any En Croissant engine log. Hypothesis to test: time-management burst
interaction with very fast time controls or multi-thread/UCI option order; or attachment-state handling
in the En Croissant-launched process. Do not assume cause until reproduced.

Regression tests planned (Part E): UCI smoke for Normal/Boost/Maximum attached+detached, perft, go with
short time controls; if Xenon proves unsafe in GUI play, gate/disable the non-normal modes with a clear
message while keeping Normal intact.

## 2026-12-22 follow-up � persisted Xenon mode vs UCI option (fixed c269adc)

`loadEngineSettings()` read `xenonmode=` from tritium-settings.txt and called Xenon::setMode directly,
without updating the UCI `Xenon Mode` option. A GUI could therefore see `default Normal` while the
engine actually ran Boost/Maximum (when attached). Fixed by adding Option::setComboDefault and
syncing the combo default/current value from the persisted mode. Verified with xenonmode=Boost:
`option name Xenon Mode type combo default Boost var Normal var Boost var Maximum`. UCI conformance
22/22 and sync regression PASS after the change. En Croissant repro still not confirmed.

## 2026-12-22 live En Croissant test (current develop build)

Launched En Croissant with the saved Tritium engine (registry version 0.1.60):
- saved `"Xenon Mode": null` ? engine log showed `setoption name Xenon Mode value` (empty value); Tritium safely ignored it and the game started.
- selected Boost in the Engines page ? registry saved `"value": "Boost"`; new game log showed `setoption name Xenon Mode value Boost`.
- played 1.e4, Tritium replied 1...e5 (~20 s at En Croissant's default Depth 24); then temporarily attached Xenon (state file "attached") and played 2.Nf3, Tritium replied 2...Nc6 ? Boost active, legal reply, no crash.
- restored Xenon state file to "detached" and closed En Croissant afterwards.

Result: non-Normal Xenon play was NOT reproduced in real En Croissant with this build, detached or attached.
The null setting only produced an empty setoption that the engine ignored.
