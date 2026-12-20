# Tritium

Tritium is an adaptive chess engine (UCI) for Windows, with the optional Deuterium training plugin.

<p align="center"><img src="assets/icons/tritium-dark-card.png" width="120" alt="Tritium icon"></p>

## Download

- **[Tritium.exe](Tritium.exe)** — latest build, v0.1.30
- **[Deuterium.exe](Deuterium.exe)** — same binary; opens the Deuterium window (Attach / Deattach)
- All releases: https://github.com/qshjjkdcs/Tritium/releases

Windows x86-64. No installer and no admin rights are needed: download the exe and double-click it.
(First run may show the Windows SmartScreen warning because the exe is unsigned: More info -> Run anyway.)

## Using it

- Double-click Tritium.exe: the home screen opens. **Configure settings** opens the engine settings
  (Elo 800-2800, Hash, Threads, MultiPV, Human-like play, dark/light theme).
  **Attach supported platforms** lists compatible chess GUIs.
- As a UCI engine: point En Croissant, ChessBase/Fritz, Nibbler, CuteChess GUI, Arena or DroidFish
  at Tritium.exe. Piped stdin still speaks UCI.
- Deuterium.exe opens the Deuterium window; **Attach to Tritium** / **Deattach**.
- Settings persist in tritium-settings.txt next to the exe.

## Source and docs

The full source, tests and documentation live on the **develop** branch:
https://github.com/qshjjkdcs/Tritium/tree/develop

(archived state: tag full-source-2026-12-20)

## License

GPL-3.0 — see LICENSE.
