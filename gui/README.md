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
