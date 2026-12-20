# Deuterium · training through games

## Windows preview

Download Deuterium.exe and Tritium.exe from the same Windows AVX2 games preview. Put them in a writable folder. The two names select different entry points in the same executable. No browser, server or Node installation is required.

1. Open Deuterium.exe. Select **Attach → Play game 1**. If already attached, choose **Play games** below the black, red-outlined **Unattach** button. Tritium also offers **Configure settings → Deuterium → Play games**.
2. Play White against Tritium at level 1400. Click a piece then its destination, or use arrows and Enter or Space. The last move is highlighted. Promotion opens a piece menu.
3. Select **Play game 2**. Play Black against an opponent adjusted by the first result. Checkmate, stalemate, insufficient material, automatic threefold repetition or fifty-move draws and confirmed resignation finish a game.
4. After both games the result screen shows a provisional training Elo. **Play training game** uses this level for subsequent games and alternates colours.

Back or Escape pauses the game in this window. Resume from setup. Closing discards an unfinished game without scoring it. Unattach removes the connection marker beside the executable. It does not erase completed results.

## Settings in the next desktop build

Tritium lists Deuterium under **Configure settings → Plugins** alongside the five engine plugins. Select the row to open Deuterium. The Settings button in the top-left corner of Deuterium is a disabled placeholder. It neither opens a page nor changes preferences.

## What the estimate means

This is a starting difficulty suggestion for one learner per Windows account. It has no validated conversion to tournament or online ratings. Tritium's Elo setting limits search depth in tiers, so neighbouring numbers may use the same strength. The first opponent is 1400. A win increases the second level by 400 and a loss reduces it by 400. The second result adjusts the training suggestion by 200 in the same direction. Draws leave the current level unchanged. The resulting range is 800 to 2000. Two losses and two wins reach its respective endpoints. No further results change this initial estimate.

The dedicated process uses engine defaults and a 750 ms maximum search request per reply. It clears the transposition table and search histories between games. The regular Tritium settings file is unchanged. Game positions and moves stay in memory. Only the two result letters (W, D or L) and a version marker are stored in %LOCALAPPDATA%\Tritium\deuterium-level-v1.txt. To recalibrate, close Deuterium and move that file to a backup location. A write problem leaves progress in the current session and displays a warning. Attachment does not enable data sharing.

The browser home is a download page. The desktop and download page no longer offer puzzles. Historical curriculum tooling remains in the repository for existing research reproducibility.

## Verification

Run mingw32-make nopgo build=avx2 OPTIMIZE=-O2 with a separate EXE output path. In PowerShell, link the off-screen tests against the same objects with assertions enabled. Use a fresh empty test folder.

~~~powershell
$obj=Get-ChildItem src/*.o,src/fathom/src/tbprobe.o | Where-Object Name -NotIn 'main.o','native_gui.o','deuterium_gui.o','gui_bundle.o' | ForEach-Object FullName
$out=New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([Guid]::NewGuid().ToString()))
foreach ($test in 'deuterium_home','tritium_home') {
  g++ -std=c++17 -mavx2 -mbmi -mfma -mpopcnt "tests/$test.cpp" $obj -o "$out/$test.exe" -lgdi32 -luser32 -lshell32 -lcomctl32 -lmsimg32 -static
  if ($LASTEXITCODE) { throw "Compile failed" }
  & "$out/$test.exe"
  if ($LASTEXITCODE) { throw "Test failed" }
}
node --test tests/deuterium_home.browser.cjs
~~~

With Playwright and Edge available, set VERIFY_DEUTERIUM_DOWNLOAD=1 to verify the tagged download hash. The native tests exercise both colours against search, all nine outcome pairs, interrupted searches, legal move handling, progress reload, protection of unknown files, input, and isolated subsystem sessions. They validate software behaviour only. Rating accuracy requires separate consented human trials.
