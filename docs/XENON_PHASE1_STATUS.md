# Xenon — Phase 1 foundation status (2026-12-21)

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
- Nothing in search, evaluation, opponent modelling or resource allocation has been
  changed yet. Boost/Maximum currently change no behaviour (they are scaffolding).

## Next (Phase 1 → 2)

- Compliance profiles (CPU/GPU/memory/books/tablebases/pondering/learning) with
  auditable manifests; disabled when a rule is ambiguous.
- Boron coordination (threads/hash clamps) using Compliance::clampThreads/clampHash.
- Critical-position detection + adaptive performance bursts in the time manager
  (bounded by maximumTime; auto-deescalation).
- Controlled paired testing vs standard Tritium before any default enablement.
  Fair play first; no claim without measurement.
