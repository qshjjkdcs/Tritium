# Sub-engine extraction plan (main must not contain sub-engines)

Owner decision: Obsidian-style repo — main is source-only and the sub-engines
live on their own branches: deuterium, xenon, protium, helium, beryllium,
boron, argon (all cut from develop @ e889a27).

## File ownership (dedicated to a sub-engine)

- Xenon: src/xenon.h, assets/icons/subsystems/xenon.* (icon rc id 9), catalog
  entry in src/subsystems.h, check case in src/subsystem_checks.cpp.
- Deuterium: src/deuterium_gui.cpp, src/deuterium_link.h,
  src/deuterium_lessons.h, src/calibration.*, assets/icons/deuterium.ico.
- Shared sub-system home machinery: src/subsystems.h, src/subsystem_checks.cpp,
  src/home_wave.h, parts of src/deuterium_gui.cpp (module mode), the Plugins
  page in src/native_gui.cpp, src/platform_logos.*, src/inter_fonts.*.

## Hook points in shared files (to strip from main per sub-engine)

- Xenon (grep xenon in src): src/search.cpp (include + burst in the time check),
  src/uci.cpp (include + Xenon::newGame in newGame), src/ucioption.cpp (include,
  xenonModeChanged, Options["Xenon Mode"]), src/engine_settings.cpp
  (include + save/load xenonmode), src/main.cpp (self.find("xenon") entry),
  src/subsystems.h catalog entry + src/subsystem_checks.cpp case.
- Deuterium (grep Deuterium in src): src/main.cpp (--deuterium args + filename
  detect + runDeuteriumGui call), src/native_gui.cpp (Deuterium settings page,
  A_DEUTERIUM/A_PRACTICE, plugin page hooks), src/gui_bundle.cpp,
  src/calibration.*, src/deuterium_*.cpp/h.
- Subsystem households: src/subsystems.h catalog (5 entries), subsystem_checks,
  src/native_gui.cpp Plugins page (linkedPlugins etc), src/main.cpp --subsystem.

## Order (smallest first)

1. Xenon: delete src/xenon.h + icon, revert the 6 hook edits + catalog entry and
   check case. Rebuild + tests (deuterium_home, tritium_home, uci conformance).
2. Protium/Helium/Beryllium/Boron/Argon: remove catalog entries + check cases +
   their icons; adjust test counts (previously 6 modules).
3. Deuterium: largest — main.cpp entry, native_gui settings page, deuterium_gui,
   calibration, link, lessons, icon, tests. The subsystem-home renderer is used
   by both; decide whether the shared renderer stays as core or moves with the
   branches (likely core: keeps the Plugins page working).
4. Keep main compiling at every step; run tests after each step. Branches keep
   the full working code.

Not done yet. This is the remaining part of the layout restructure.

## Progress 2026-12-21

- DONE on main: Xenon extracted (163f871); Protium, Helium, Beryllium, Boron, Argon extracted (faa2b37, with Subsystems::count=0 fix). main builds without them.
- REMAINING: Deuterium still in main (src/deuterium_gui.cpp, deuterium_link.h, deuterium_lessons.h, calibration.*, gui_bundle/native_gui/main.cpp references, tests/tools). Open question: whether Deuterium stays in main as the flagship sub-engine or moves to the deuterium branch too.

## Completed 2026-12-21

- Xenon extracted: 163f871. Five subsystem modules extracted: faa2b37. Deuterium extracted: 3cc34a2 (plus 2bea24e tests/tools cleanup, 8bec3ee README/CI/plugins cleanup).
- main is now source-only core Tritium (no exes/BUILDS; only Tritium UI + UCI engine). All sub-engines live in their own branches.
