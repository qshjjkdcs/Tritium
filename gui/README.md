# Tritium GUI (M4)

A small local web GUI: interactive board, UCI engine control and a settings
panel. No external server is required — Node.js serves the page and drives a
single `Tritium` engine process.

## Run

```sh
npm ci --prefix tools --ignore-scripts      # chess.js (browser ESM)
# build the engine first (make nopgo build=avx2 / mingw32-make nopgo build=avx2)
node gui/server.mjs [--port 8765] [--engine path/to/Tritium(.exe)]
```

Open the printed URL (default <http://127.0.0.1:8765>).

## Open the GUI from the exe

`Tritium.exe` (or `Tritium` on Linux/macOS) doubles as the GUI launcher:

- **Double-click** the exe (no arguments, console stdin), or run `Tritium.exe --gui`.
  It starts `gui/server.mjs --engine <this exe> --open` beside the exe, prints the
  URL and opens the default browser. Requires `node` on PATH (override with
  `TRITIUM_NODE`) and the `gui/` folder + `tools/node_modules` next to the exe.
- UCI GUIs (cutechess, Arena, …) spawn the exe with **piped stdin**, so they still
  get the normal UCI loop — no GUI is started.
- Set `TRITIUM_GUI_OPEN=0` to suppress the automatic browser open (the URL is
  still printed). `--open` on the server does the same thing for any caller.

## Features

- 8×8 board with Unicode pieces; click a piece then a destination to move
  (legal moves validated by chess.js). Flip, New game, FEN load/copy.
- **Engine**: Start engine (UCI `uci`/`isready`), Engine move at a chosen
  depth, Stop, automatic reply toggle; shows the last `info` line (score,
  nodes, PV).
- **Settings**: generated from the engine's UCI options (spin / check /
  string) with an Apply button (e.g. Threads, Hash, MultiPV, Contempt,
  Move Overhead, ModularEval).
- **High-Adaptivity modes**: Live High-Adaptivity and Background improvement
  checkboxes are present but disabled — those modules are offline and
  evidence-gated (M5–M8); they are not wired into live search.

## API (JSON over HTTP, 127.0.0.1 only)

- `GET /api/status` → `{running, name, options, engineDefault, exists}`
- `POST /api/engine/start` `{path?}` → starts the engine, returns name/options
- `POST /api/engine/go` `{position, depth?, movetime?}` → `{bestmove, info}`
- `POST /api/engine/option` `{name, value}`
- `POST /api/engine/stop` · `/api/engine/newgame` · `/api/engine/quit`

## Test

```sh
node --test tests/gui.test.mjs
```

## Position and request handling

The client sends the game's initial FEN followed by the move history. This
keeps the loaded side, castling rights and repetition history. Stop the
current search before resetting or loading a different position.

The server waits for readyok after sending the position. A Tritium invalid
position or search limit diagnostic returns HTTP 400 without a move.
A competing request for the same engine stream returns HTTP 409. Stop
remains available. The extra local round trip avoids searching the previous
board on rejection. Engines that silently ignore invalid positions cannot
be checked by this diagnostic.

Astra review of 35fd4c5 for #39 reproduced HTTP 200 after a rejected FEN.
The client also always started replay at the standard initial position.
The Node tests cover a custom Black-to-move root, replay, rejection,
recovery, concurrent searches and stop. Browser interaction and recovery
from an unresponsive third-party engine remain unverified.

## Training-data donation (opt-in, default off)

- Setup toggle: "Share my engine games for training".
- GET /api/donate/status → {consent, queued}
- POST /api/donate/consent {consent:boolean} → 400 for non-boolean; withdrawing clears queue/file
- POST /api/donate/game {pgn} → 403 without consent, 200 queued otherwise
- Queue persisted to data/donations.jsonl (git-ignored; TRITIUM_DONATIONS_FILE overrides the path)
- Finished engine-vs-human games are auto-queued once when consent is on. No cloud upload yet.
- See FAIR_PLAY_AND_DATA_GOVERNANCE.md.

A failed append or clear returns HTTP 500 and switches consent off.
An unreadable queue or failed clear blocks opt-in (409) until cleared or
repaired. The clear button also works with consent off. Successful writes
are acknowledged after the filesystem call. Power-loss durability and
multiple writers are outside this local prototype.

Regression #58 at 992c6e4 reproduced silent save failure and damaged
Unicode board symbols. The GUI tests cover I/O errors, retry, restart,
and all twelve symbols. No manual browser walkthrough was performed.

Use one writer per local queue. Failed appends may leave partial bytes.
Sharing then stops and the count is unknown until the queue is cleared
or inspected and repaired offline before restarting. The statistics bridge
rejects malformed JSONL instead of silently skipping records. It cannot
establish permission. Verify current consent before any processing.
