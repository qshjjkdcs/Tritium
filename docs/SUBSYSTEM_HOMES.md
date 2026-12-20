# Six subsystem homes · Windows preview

In the updated Windows source, **Configure settings → Plugins** lists Deuterium, Protium, Helium, Beryllium, Boron, Argon and Xenon. Attached plugins appear first with a green badge. The page refreshes on entry, on focus and every second while visible. Select any row to open its home.

**Attach** connects a subsystem and runs its offline check. **Run check** repeats it on future visits. Back and Escape clear the result while preserving attachment. **Unattach** removes the connection. Each subsystem stores a marker named `tritium-plugin-<id>.txt` beside the executable. Deuterium keeps its existing `deuterium-state.txt` marker and dedicated training tab. The folder must be writable. An attachment never enables competitive search changes, training jobs or data sharing.

| Home | Reference icon | Existing code exercised | Limit |
| --- | --- | --- | --- |
| Protium | Triangle | Search::perft on the initial position, depth 3 | 8,902 expected nodes. No tactical strength inference. |
| Helium | Pentagon | ResponsePredictor with two e5 and one c5 observations after e4 | Synthetic, in memory. No profile reads or writes. |
| Beryllium | Hexagon | NnueEvaluator on KQ vs K | White should be ahead. Engine units are not centipawns. |
| Boron | Heptagon | UCI Threads and Hash after loading settings | Configured values, not measured usage. |
| Argon | Octagon | Population standard deviation of four phase-scaled White NNUE scores | Sanity check only. No training, model selection or promotion. |

This preview reuses the icon assets, Deuterium layout and wave renderer. No competitive command enables a subsystem. The markers only track the local connection. See [the Phase 1 inventory](CONSOLIDATED_ECOSYSTEM_PLAN.md) for work beyond this preview.

## Reproduce

Use the IDs protium, helium, beryllium, boron, argon or xenon. On Windows, run the following from the repository with the preview binary. The browser tests need Playwright and Edge. Use a new directory for generated web files.

~~~powershell
./Tritium.exe --subsystem helium
./Tritium.exe --subsystem-check protium
node tools/subsystem_homes.mjs preview
$env:TRITIUM=(Resolve-Path ./Tritium.exe).Path
node --test tests/subsystem_homes.browser.cjs tests/deuterium_home.browser.cjs
~~~

Open preview/index.html for the offline gallery. See [native test instructions](DEUTERIUM_HOME.md) to exercise keyboard and mouse navigation at three window sizes. Both test executables require the icon resource object.
