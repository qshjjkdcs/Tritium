# Plugin homes and connections

**Configure settings → Plugins** lists Deuterium, Protium, Helium, Beryllium, Boron, Argon, Fusion and Xenon. Attached plugins appear first with a green badge and the count refreshes on entry, on focus and every second while the main window is visible. Select any row to open its home.

The Tritium homepage also shows miniature faces for the same verified attachment records. Each face moves inside the main ring, follows the cursor with its eyes and stops moving when Windows reduced motion is enabled. If a plugin disconnects or has an invalid marker, its face is removed on the next connection refresh. Xenon's miniature ring shares the geometry of its existing red animated blob. Its home has a dedicated Settings button even before attachment. Miniature faces are monochrome in both display themes, with Xenon's red and Fusion's green as the two colour accents.

Each home has its own reactive dotted wave. Deuterium has a soft white swell. Protium uses amber branching chevrons. Helium uses blue orbital waves. Beryllium uses lavender contours. Boron has turquoise parallel currents. Argon has a violet two-armed spiral. Fusion has green interwoven streams. Xenon has red shock fronts with trailing waves. The same density equations run in the desktop and the offline HTML homes. Pointer response, click waves and reduced-motion support are shared.

**Attach** creates a local connection, and **Unattach** removes it. Connected plugins offer Settings or Play games. The connection registry is stored in `%LOCALAPPDATA%\Tritium\plugin-connections` using a separate marker for each plugin. A shared detached marker overrides an older local attachment. An existing valid marker beside the executable is migrated when the app opens or its Plugins page refreshes. Unknown marker contents are preserved. Attachments are shared by programs running under the same Windows account, even in different folders.

For isolated tests and benchmark runs, set `TRITIUM_PLUGIN_STATE_DIR` to an absolute, dedicated directory. This avoids sharing attachment state with the user's desktop applications. Explicit competitive mode selection and validation remain separate from attachment.

| Home | Reference icon | Existing code exercised | Limit |
| --- | --- | --- | --- |
| Protium | Triangle | Search::perft on the initial position, depth 3 | 8,902 expected nodes. No tactical strength inference. |
| Helium | Pentagon | ResponsePredictor with two e5 and one c5 observations after e4 | Synthetic, in memory. No profile reads or writes. |
| Beryllium | Hexagon | NnueEvaluator on KQ vs K | White should be ahead. Engine units are not centipawns. |
| Boron | Heptagon | UCI Threads and Hash after loading settings | Configured values, not measured usage. |
| Argon | Octagon | Population standard deviation of four phase-scaled White NNUE scores | Sanity check only. No training, model selection or promotion. |
| Fusion | Green cube | Training settings | Existing local trainer controls. |
| Xenon | Red ring | Performance settings | Normal mode available; experimental modes require validation. |

The homes reuse the existing launcher and icon assets. See [the Phase 1 inventory](CONSOLIDATED_ECOSYSTEM_PLAN.md) for work beyond this preview.

## Fusion training settings

Fusion uses one settings page for CPU (1–95%), GPU (0–95%) and session duration (5–120 minutes). Drag the sliders or focus one with Tab and adjust it with the arrow keys, Home or End. Start, Pause and Stop are available on the same screen. Limits cannot be changed during an active session.

The local Windows launcher sends the selected values to the worker, enforces the CPU ceiling using a job object and supervises the whole subprocess tree. Setting GPU to zero disables the GPU cycle. Nonzero GPU targets are passed to the worker; percentage enforcement remains in development. Pausing, stopping, closing Fusion or reaching the time limit stops the worker tree. The existing worker is required beside the executable, and Fusion's dedicated executable needs its matching Tritium executable in the same folder. A missing worker or unavailable CPU cap produces a visible status.

## Reproduce

Use the IDs protium, helium, beryllium, boron, argon, fusion or xenon. On Windows, run the following from the repository with the preview binary. The browser tests need Playwright and Edge. Use a new directory for generated web files.

~~~powershell
./Tritium.exe --subsystem helium
./Tritium.exe --subsystem-check protium
node tools/subsystem_homes.mjs preview
$env:TRITIUM=(Resolve-Path ./Tritium.exe).Path
node --test tests/subsystem_homes.browser.cjs tests/deuterium_home.browser.cjs
~~~

Open preview/index.html for the offline gallery. See [native test instructions](DEUTERIUM_HOME.md) to exercise keyboard and mouse navigation at three window sizes. Both GUI test executables require the icon resource object. The standalone cross-folder connection regression test can be compiled with `g++ -std=c++17 tests/plugin_connections.cpp -o connections.exe -static`. Run the resulting executable from a fresh temporary directory. It creates two fixture copies in different folders and checks shared attach, detach, migration and invalid-marker preservation.
