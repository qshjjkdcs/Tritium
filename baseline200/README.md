# Tritium 200 — a weak UCI comparison baseline (~200-Elo class)

A deliberately weak, **completely random legal-move** UCI engine for use as a
comparison point when testing Tritium's weaker / human-like levels. It has
**no search and no evaluation**: it picks a uniformly random legal move.

> "200" is a nominal class label (random-move strength), not a measured Elo.
> The exact number depends on the pool and time control; it is a baseline only.

## Files

| File | Purpose |
| --- | --- |
| `tritium200.mjs` | the UCI engine (Node.js ESM) |
| `vendor/chess.js` | vendored chess rules library (MIT, see `vendor/chess.js.LICENSE`) |
| `tritium200.cmd` | Windows launcher |
| `tritium200.sh` | macOS/Linux launcher |

## Requirements / platforms

- **Node.js 18 or newer** on PATH.
- Windows (`tritium200.cmd`), macOS and Linux (`tritium200.sh`, `chmod +x` if needed).
- Any UCI-capable GUI: choose "add engine" and point it at the launcher
  (or at `node` with `tritium200.mjs` as the argument). Cute Chess, Arena,
  Banksia GUI, En Croissant etc. all accept a UCI engine this way.

Quick console check:

```
printf 'uci\nisready\nposition startpos moves e2e4\ngo movetime 100\nquit\n' | node baseline200/tritium200.mjs
```

It answers `uciok`, `readyok`, and `bestmove <legal uci move>`.

## Protocol support

- `uci`, `isready`, `ucinewgame`, `quit`
- `position startpos [moves ...]` and `position fen <fen> [moves ...]`
- `go ...` (any arguments are accepted; a random legal move is returned),
  `stop` (returns the move immediately)
- option `DelayMs` (spin, default 50; artificial "thinking" delay in ms)

Rules (castling, en passant, promotion, check/checkmate/stalemate) come from
the vendored chess.js. With no legal move it answers `bestmove 0000`.

## Limits

- No strength guarantee; random play can hang pieces freely.
- It is a rules-correct random mover — not a model of a particular human
  rating. Use it only as a weak comparison baseline.

## Using it as a comparison point (match harness)

```nnode tools/uci_match.mjs --engine-a ./Tritium.exe --engine-b \"node baseline200/tritium200.mjs\" --games 2 --movetime 50 --seed 21 --out match200.json
```

The harness splits the engine string into command + args, so 
ode <script> works.
Sanity check (seed 21, 50 ms/move, 2 games): Tritium won 2-0.

