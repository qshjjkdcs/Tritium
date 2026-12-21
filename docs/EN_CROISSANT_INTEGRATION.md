# En Croissant integration (Tritium engine only; plugins are sub-engines)

Date: 2026-12-21. En Croissant 0.16.2 (`C:\Users\ihfie\AppData\Local\en-croissant\en-croissant.exe`).

## Rule (owner, corrected)
En Croissant lists **one engine: Tritium**. Deuterium, Xenon, Fusion and the other plugins are
**sub-engines inside Tritium** (the plugin list / Tritium GUI), not separate En Croissant engines.

## Changes
- `src/en_croissant_link.h`: reads/merges/writes En Croissant's
  `%APPDATA%\org.encroissant.app\engines\engines.json` (JSON array from en-croissant
  `src/utils/engines.ts` localEngineSchema). Registers **only Tritium.exe** from the folder
  containing the app (`tritium-local`, settings MultiPV=1, Threads=1, Hash=64, enabled=true).
  Existing engine entries are preserved; `attached()` checks the Tritium entry only.
- `src/native_gui.cpp` Attach supported platforms: En Croissant tile is clickable
  ("Click to attach" / "Attached - click to update"); clicking calls the helper.
  If the Tritium entry already exists, `attach()` refreshes its displayed version
  field to the running build's version (e.g. 0.1.60 → 0.1.62).
  This is the "attach from Tritium itself" path (Configure settings → Attach supported platforms).
- Deuterium.exe UCI mode was tried and then **reverted** (main.cpp back to pre-change):
  Deuterium is not an engine; double-click opens the Deuterium practice app.
- At one point Deuterium was also registered in En Croissant as a test; that entry was removed
  with the En Croissant UI Remove button. The engine list now shows **Tritium only**
  (verified by screenshot and engines.json).

## Verified through the En Croissant UI (computer-use access was granted)
- Engines page: `Tritium — Tritium.exe — 0.1.60` is listed. A second entry (Deuterium) that had
  been written at first was removed via Remove → confirm; afterwards only Tritium is in the list.
- Before removal, Tritium and Deuterium appeared and selecting them loaded their full UCI options
  (Hash, Threads, MultiPV, Elo, HumanLike, Xenon Mode, …). Today only Tritium remains.
- Game played while Deuterium was temporarily an engine: Player (White) vs Deuterium (Black), 3+2;
  1.e4 e5 2.Nf3 Nc6 3.Bb5 Nf6 4.O-O Nxe4 5.Qe2 … ended 0–1 after White resigned (test game only;
  no strength claim). Engine log showed normal UCI: `bestmove e7e5` after depth 27.
- `node tools/uci_conformance.mjs .\Tritium.exe` → 22/22.

## State on this machine
- `%APPDATA%\org.encroissant.app\engines\engines.json` contains only the Tritium entry,
  enabled, pointing at `C:\Users\ihfie\Documents\Tritium\Tritium.exe`.

## Not done
- The in-app Attach tile click is compiled but was not clicked in the UI (a standalone harness
  could not write to En Croissant's AppData folder from this environment; PowerShell/UI removed
  the duplicate entry directly). En Croissant's own "Add engine" screen was not used because the
  engine entry was already present.
