# Deuterium desktop-companion overlay — first slice

This is the first working slice of the Deuterium desktop companion: a native
Windows overlay window that can display a replaceable PNG asset, or a neutral
placeholder while the owner has not supplied final art.

**Current scope:** presentation only. The overlay does not capture the screen,
recognise a chessboard, record moves, reconstruct a game, produce PGN or show
analysis. Those are the next slices.

## Build

The source is `overlay.cpp`. Use a Windows MinGW-w64 `g++` with the GDI+ import
library (the WinLibs toolchain used for this project qualifies):

```powershell
powershell -ExecutionPolicy Bypass -File .\build.ps1
```

The script writes `deuterium-overlay.exe` beside the source by default. You can
pass a compiler or output path explicitly:

```powershell
.\build.ps1 -Compiler 'C:\path\to\mingw64\bin\g++.exe' -Output .\deuterium-overlay.exe
```

## Use

Enable the companion in Deuterium's private settings. Settings are stored in
`~/.deuterium/v1/companion.json`; the companion is off by default.

```powershell
node cli.mjs companion enable [--asset PATH] [--monitor N] [--x N --y N] [--opacity 0.2..1.0] [--scale 0.1..4.0]
node cli.mjs companion status
node cli.mjs companion run
node cli.mjs companion disable
```

- `--asset` accepts a PNG/JPEG/BMP image that GDI+ can decode. Without it, a
  neutral, clearly labelled placeholder is drawn at runtime.
- `--monitor` is a 1-based display index, ordered by virtual-screen position.
  If no `--x`/`--y` are given the overlay starts at the bottom-right of that
  monitor's work area. Explicit coordinates take precedence and are clamped to
  the virtual desktop.
- `--opacity` and `--scale` change the whole overlay's alpha and size.
- The overlay is always-on-top and has no taskbar button. Left-drag moves it;
  right-click opens an **Exit overlay** menu. Transparent pixels pass mouse
  input through to applications beneath them.
- `companion` with no action is `companion status`. `companion run` requires the
  saved enabled flag. The CLI does not start the overlay while disabled.

Example:

```powershell
node cli.mjs companion enable --opacity 0.9
node cli.mjs companion run
```

`companion run` returns after the native process starts. The overlay is not
auto-started at login and does not run a background service.

## Privacy and fair play

- No screen capture or analysis occurs in this slice, so no positions, moves or
  personal information are recorded by the overlay.
- The overlay never contacts a network, reads engine files or merges with the
  player profile.
- Disabling the companion only stops future launches; an already-open overlay
  is closed with its right-click menu.

## Validation

`node --test test.mjs` from `plugins/deuterium` runs the companion settings,
launch-argument and CLI tests. On Windows it also runs the native renderer
self-test (`deuterium-overlay.exe --self-test OUT.png`) with both the built-in
placeholder and a custom PNG asset, without opening a window or capturing the
screen. A visible-window smoke run (`--smoke-ms 1200`) was also checked manually.

The owner retains final creative control. The built-in placeholder is not a
proposed pet design, and no final appearance, colours, personality, animation
or identity is implemented here.
