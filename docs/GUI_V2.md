# Tritium GUI v2 — settings-app redesign (2026-12-20 evening)

The native window is now a settings app: engine and sub-engine configuration only, no chess board
(boards/gameplay belong to third-party platforms such as En Croissant / ChessBase / DroidFish).
It is still a Win32 GDI app inside the single `Tritium.exe` (source `src/native_gui.cpp`).

## Window
- Borderless top-level window (`WS_POPUP|WS_THICKFRAME`), `WM_NCCALCSIZE` returns full client area,
  `WM_NCHITTEST` gives drag (caption) and resize (edges/corners).
- In-app top bar drawn in the app colors with our own thin Windows-11-like buttons
  (minimize line, rounded-square maximize, thin X) — no OS title bar, no icon/title text.
- DWM: dark title bar attr, `DWMWA_WINDOW_CORNER_PREFERENCE=2` (round), `DWMWA_BORDER_COLOR=none`
  (removes the white DWM border around the borderless window).
- DPI aware (per-monitor v2; `GetDpiForSystem`), all drawing and fonts scale by `Ui`.
- Fonts: embedded Inter (Regular + SemiBold; `assets/fonts`, arrays in `src/inter_fonts.cpp`,
  loaded with `AddFontResourceEx(FR_PRIVATE)`); grayscale antialiased text.
- Palette: dark default / light toggle, persisted to `%LOCALAPPDATA%\Tritium\ui.txt`
  (note: writing there failed with access-denied in the dev sandbox; may work on a normal desktop).

## Pages (sidebar)
- General — Engine (UCI), Version, Appearance (Dark pill button).
- Engine — Target Elo custom slider (drag, integer values 800..2800, 14 px round knob), Resources:
  Hash (MB) x2 / /2, Threads, MultiPV +/-; Human-like play toggle. Uses `UCI::Options` (session
  memory only — persistence to engine defaults is still a goal item).
- Appearance — Theme Dark / Light buttons.
- Deuterium — status rows (optional plugin, sharing external).
- Feedback — textarea + "Open email draft" (mailto:cymevan@gmail.com, unchanged).
- About — license/repository.

All setting descriptions were removed at the owner's request.

## Icon
- `assets/icons/tritium-dark.ico` / `tritium-light.ico` (16..256), PNG/512/card previews.
- Dark theme: jet-black rounded tile + white smiley; light theme: pure-white rounded tile + black
  smiley; face padded (about 67% of tile). Generated from the owner's smiley artwork.
- Embedded as resources 1 (dark) and 2 (light) via `assets/icons/tritium.rc` + windres
  (Makefile rule builds `src/app_icon.o`).
- Swap via `WM_SETICON` on startup and on theme toggle (`setWindowIcons`).
- README shows the icon; GitHub repo avatar is the owner account avatar and cannot be set per repo.

## Deuterium attach GUI (v0.1.14)
- `src/deuterium_gui.cpp` — small window in the same style: heading Deuterium, buttons
  **Attach to Tritium** and **Unattach**, status text.
- Launched by `Tritium.exe --deuterium` or by an exe file whose name contains "deuterium"
  (copy of the exe as `Deuterium.exe`; available in the v0.1.14 release).
- State stored next to the exe in `deuterium-state.txt` ("attached"); ignored by git.
  In the dev sandbox writing under %LOCALAPPDATA% was denied (error 5), hence exe-dir.
- Attach currently only records state; no engine/plugin behaviour is wired yet (owner will direct).

## Releases (versioned asset names from v0.1.5 on)
- v0.1.5 restored web GUI --web-gui; v0.1.6 settings-app GUI; v0.1.7-0.1.9 smiley icon steps;
  v0.1.10 new artwork; v0.1.11 custom title bar; v0.1.12 no DWM border + version labels;
  v0.1.13 thin window buttons; v0.1.14 Deuterium attach GUI.
- Release assets: `Tritium-<version>.exe` + `SHA256SUMS.txt` (v0.1.14 also has `Deuterium.exe`).
- The repo is public since 19:23 NZDT; anonymous downloads verified.

## Tests
- `node --test tests/gui_launch.test.mjs tests/gui.test.mjs tests/uci_conformance.test.mjs`
  (native window title check changed: window title is now blank — test matches /Tritium/... may need update).
- GUI was screenshot-checked with PrintWindow at 2080x1460 (200% DPI).

## Home screen (v0.1.18)
- Opening Tritium.exe now lands on a Home screen instead of settings: large interactive dot-lattice smiley
  (circular ring + two ellipse eyes drawn as a 10px dot grid, brightness = distance falloff from the shape),
  eyes shift towards the cursor (WM_MOUSEMOVE -> repaint).
- Two stacked rounded buttons (360x54): "Configure settings" (semi-dark grey, theme-aware) opens the settings
  sidebar; "Attach supported platforms" (blue accent fill) is a no-op for now.
- Settings view: same pages as before; no way back to Home yet (reopen the app).

## Home screen polish (v0.1.24, design references)
Inspired by dot-grid hero landing pages (shadcnblocks Hero 368 magnet dots; shadcn centered hero with fading dot grid) and modern button hierarchy guides: one filled accent primary + quiet 1px-bordered secondary, 12px radius, 500-600 weight, hover states, generous spacing. Buttons 400x52, gap 14, bottom margin 64; halo widened (sigma R*0.22).


## Home screen redesign v0.1.25 (reference: dotted TRITIUM landing page)
- Full-bleed dot lattice (6px grid) with animated radial wave (sin(rp*0.06 - t*2.4), 70ms timer, DIB pixel-buffer renderer ~4ms/frame).
- Smaller dotted oval face (rx=10.6% w, ry=0.75 rx) with two tall eyes; cursor follow still active.
- Letter-spaced TRITIUM wordmark (46px semibold, +16 tracking) and ADAPTIVE CHESS INTELLIGENCE subtitle (+4 tracking).
- White pill primary Configure settings (340x50, r14, dark text), subtle bordered secondary Attach supported platforms below. Light theme: primary uses accent blue.

