# Deuterium home

## Download page

Open website/deuterium/index.html directly, or serve the website directory as static files. The Tritium index links to it. The page is self-contained. Its logo, dot field and interactions work offline. No analytics, cookies or external fonts are used.

Get Started opens the Windows download instructions. Download for Windows requests the published Deuterium.exe from GitHub. Learn More explains how the attachment utility relates to the separate training plugin. Use the Back link or browser history to return. Direct links ending in #download and #learn also work.

The download currently targets the v0.1.17 Windows pre-release. That utility opens the older attachment screen. The redesigned native screen ships once a new executable is released. When updating the release, change the URL and version in the page and the expected URL and SHA-256 in tests/deuterium_home.browser.cjs together. Confirm the release actually includes Deuterium.exe. A generic latest-release link does not select this pre-release.

## Native Windows entry

Build a Windows executable with the existing toolchain and NNUE file. Launch Deuterium.exe or pass --deuterium to the same build named Tritium.exe. This screen is drawn with Win32 and runs without a browser, localhost server or Node.

Get Started goes straight to the attachment controls. Place both programs in the same writable folder. Only the explicit Attach or Detach action changes deuterium-state.txt. Opening the home page, exploring Learn More or returning home never attaches the plugin, submits a game or grants consent. The utility records local attachment state. For actual post-game review and practice see the [coach instructions](../plugins/deuterium/README.md).

Move the pointer over the lattice. The eyes follow it and nearby dots move. Activating a button sends a wave from its center or the click location. Use Tab or the left and right arrows to change the native selection, Enter or Space to activate it, and Escape to return home. Browser and Windows reduced motion preferences disable continuous motion and click waves.

## Checks

Run these from the repository root with MinGW-w64 on Windows.

```powershell
mingw32-make -j5 nopgo build=avx2 OPTIMIZE=-O2 EXE=Deuterium.exe
g++ -std=c++17 tests/deuterium_home.cpp src/inter_fonts.cpp -o home-test.exe -lgdi32 -luser32 -static
./home-test.exe
```

The native test paints into memory at 960 by 590, 600 by 360 and 1440 by 800 logical pixels, including 150% scaling. It tests both buttons, keyboard routes, existing attachment state, transition completion and reduced motion. Supply a BMP output path to capture the first frame.

For browser tests use Node 22+, Playwright and Edge. With Playwright available on the Node module path run the following.

```powershell
node --test tests/deuterium_home.browser.cjs
$env:VERIFY_DEUTERIUM_DOWNLOAD='1'
node --test tests/deuterium_home.browser.cjs
```

The second run also follows the real download button and verifies the downloaded bytes without executing them. The ordinary run needs no network. Set BROWSER_CHANNEL to select another installed Chromium channel.
