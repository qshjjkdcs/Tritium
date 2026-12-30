# Xenon — Phase 1 foundation status (2026-12-21)

> Historical note (2026-12-30): Xenon is no longer a separate sub-engine or
> plugin. Its controller is now part of the main Tritium engine and is controlled
> by the `Xenon Mode` UCI option. The subsystem entry, standalone executable
> fallback and future Xenon release assets are retired. See
> [XENON_CORE_INTEGRATION_2026-12-30.md](XENON_CORE_INTEGRATION_2026-12-30.md).

Prompt: docs/XENON_MASTER_PROMPT_2026-12-21.md.

Xenon is its own sub-engine (not a Boron attachment): `Tritium.exe --subsystem xenon`,
listed in Configure settings → Plugins with its own red synthwave home screen and
animated circle-with-eyes mark (assets/icons/subsystems/xenon.*).

## Implemented now (foundation only — no strength claim)

- `src/xenon.h`: operating-mode state Normal / Boost / Maximum; parsing; attachment
  gate `boostAuthorized()` (requires Xenon attached AND an explicit non-Normal mode);
  `Compliance` struct with clamps for threads/hash and allowBoost/allowMaximum flags.
- UCI option: `Xenon Mode` (combo, default Normal, values Normal / Boost / Maximum)
  registered in src/ucioption.cpp. Changing it only updates the mode state.
- Home screen + "Run check" text: "Normal mode ready; Boost and Maximum are experimental".
- Search burst hook (v0.1.40): inside iterative deepening, when
  `Xenon::boostAuthorized()` is true and `searchStability <= 1` (best move only
  recently stable → instability), the time threshold is multiplied by 1.5
  (Boost) or 2.0 (Maximum). The existing `maxTime` (0.8·timeLeft − overhead) and
  standardTimeLimit still bound the search; Normal mode is unchanged.
  First simple burst only — not measured yet, so no strength claim.

## Next (Phase 1 → 2)

- Compliance profiles (CPU/GPU/memory/books/tablebases/pondering/learning) with
  auditable manifests; disabled when a rule is ambiguous.
- Boron coordination (threads/hash clamps) using Compliance::clampThreads/clampHash.
- Critical-position detection + adaptive performance bursts in the time manager
  (bounded by maximumTime; auto-deescalation).
- Controlled paired testing vs standard Tritium before any default enablement.
  Fair play first; no claim without measurement.

## Clock sanity check (2026-12-21 12:31)\n\n- wtime 20000 / btime 20000 / movestogo 20 startpos; Normal copy vs Boost copy with tritium-plugin-xenon.txt attached + xenonmode=boost.\n- Round 0: normal 2521 ms, boost 2503 ms. Round 1: normal 2437 ms, boost 2473 ms. Same bestmove e2e4.\n- Interpretation: startpos best move is stable -> searchStability > 1 -> burst correctly did not fire. No crash, no timing difference. Burst measurement needs unstable positions / the paired_clock harness.\n
## Live-game analysis decision (2026-12-21 ~13:05, v0.1.43)

- New Xenon::burstDecision(score, stability) in src/xenon.h: tracks the engine's own evaluation magnitude per iteration and its swing.
- Burst is chosen when attached + non-Normal and ANY of: best move just changed (stability <= 1); evaluation swung >= 70 recently; or close game (|score| <= 60) with stability <= 2.
- Live state resets on ucinewgame (Xenon::newGame called from uci.cpp newGame()).
- Burst scales optimum-time threshold x1.5 Boost / x2.0 Maximum, still bounded by maxTime. Not yet measured.
