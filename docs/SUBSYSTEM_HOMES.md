# Five subsystem homes · Windows preview

Build the Windows desktop target as described in the README. Open Tritium, then **Configure settings → Subsystems**. Choose a module and select **Attach**. This opens a local diagnostic session in a separate process using the same executable. **Run again** repeats the check. **Detach**, Back or Escape clears the result. The browser preview shows launch instructions and cannot execute a local binary.

| Home | Reference icon | Existing code exercised | Limit |
| --- | --- | --- | --- |
| Protium | Triangle | Search::perft on the initial position, depth 3 | 8,902 expected nodes. No tactical strength inference. |
| Helium | Pentagon | ResponsePredictor with two e5 and one c5 observations after e4 | Synthetic, in memory. No profile reads or writes. |
| Beryllium | Hexagon | NnueEvaluator on KQ vs K | White should be ahead. Engine units are not centipawns. |
| Boron | Heptagon | UCI Threads and Hash after loading settings | Configured values, not measured usage. |
| Argon | Octagon | Population standard deviation of four phase-scaled White NNUE scores | Sanity check only. No training, model selection or promotion. |

This preview reuses the icon assets, Deuterium layout and wave renderer. No competitive command enables a subsystem. There are no persistent activation flags or game-data transfers. Deuterium remains separate under its own settings tab. See [the Phase 1 inventory](CONSOLIDATED_ECOSYSTEM_PLAN.md) for work beyond this preview.

## Reproduce

Use the IDs protium, helium, beryllium, boron or argon. On Windows, run the following from the repository with the preview binary. The browser tests need Playwright and Edge. Use a new directory for generated web files.

~~~powershell
./Tritium.exe --subsystem helium
./Tritium.exe --subsystem-check protium
node tools/subsystem_homes.mjs preview
$env:TRITIUM=(Resolve-Path ./Tritium.exe).Path
node --test tests/subsystem_homes.browser.cjs tests/deuterium_home.browser.cjs
~~~

Open preview/index.html for the offline gallery. See [native test instructions](DEUTERIUM_HOME.md) to exercise keyboard and mouse navigation at three window sizes. Both test executables require the icon resource object.
