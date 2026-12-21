# En Croissant integration (Tritium + Deuterium)

Date: 2026-12-21. En Croissant 0.16.2 (`C:\Users\ihfie\AppData\Local\en-croissant\en-croissant.exe`) is installed.

## What En Croissant needs
- It is a UCI GUI. Local engines are stored as a JSON array in
  `%APPDATA%\org.encroissant.app\engines\engines.json` (schema from
  en-croissant `src/utils/engines.ts`, localEngineSchema: type local, id, name, version, path,
  image, elo, enabled, settings[{name,value}]).
- Tritium.exe already worked as UCI when spawned with piped stdin. **Deuterium.exe did not**:
  it always opened its GUI, so it could not be added as an engine.

## Changes
- `src/main.cpp`: Deuterium.exe now runs the UCI loop when launched with no arguments and stdin
  is not a terminal (the way a GUI spawns engines). Double-click (terminal stdin),
  `--deuterium` and `--deuterium-practice` still open the practice GUI. Engine settings are
  loaded for Deuterium-UCI as for Tritium-UCI.
- `src/en_croissant_link.h`: reads/merges/writes En Croissant's `engines.json`; registers
  `Tritium.exe` and `Deuterium.exe` from the folder containing the running app (ids
  tritium-local/deuterium-local, settings MultiPV=1, Threads=1, Hash=64, enabled=true).
  Existing engine entries are preserved; `attached()` checks both paths are present.
- `src/native_gui.cpp` Attach supported platforms: En Croissant tile is now clickable
  ("Click to attach" / "Attached - click to update"); clicking calls the helper above.
  This is the "attach from Tritium itself" path (Configure settings → Attach supported platforms).

## Attached state for this machine
- `%APPDATA%\org.encroissant.app\engines\engines.json` contains Tritium and Deuterium entries
  pointing at `C:\Users\ihfie\Documents\Tritium\Tritium.exe` and `...\Deuterium.exe`, enabled.

## Verification (2026-12-21)
- `node tools/uci_conformance.mjs .\Tritium.exe` → 22/22.
- `node tools/uci_conformance.mjs .\Deuterium.exe` → 22/22 (new UCI mode).
- `node tools/uci_match.mjs --engine-a .\Tritium.exe --engine-b .\Deuterium.exe --games 2
  --movetime 100 --seed 1` → 2 games, both draws (0.5-0.5); descriptive only, no strength claim.
- En Croissant launched after writing engines.json: no errors in
  `%LOCALAPPDATA%\org.encroissant.app\logs\en-croissant.log`.

## Not done / limitation
- Computer-use access to En Croissant timed out (approval not granted), so the En Croissant UI
  itself was not clicked; the engine registration was written directly in its engines file and
  the games were played through the UCI match runner, not by clicking the En Croissant board.
- The in-app Attach click was compiled but could not be UI-tested for the same reason; a
  standalone C++ harness verified the merge logic path except writing to the En Croissant
  AppData folder, which was denied to the freshly built harness in this environment (PowerShell
  could write the same file).
