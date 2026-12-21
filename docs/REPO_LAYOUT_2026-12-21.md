# Repo and release layout (owner, 2026-12-21 ~13:30 NZDT)

Obsidian-style layout chosen by the owner; supersedes the earlier
"main = release channel" model.

- **main = full source only** (commit 1e33850): no exes, no BUILDS.md,
  no Builds section in README. Full tree reset from develop.
- **Builds live only on the GitHub Releases page**; v0.1.46 is a normal
  "Latest" release (not prerelease).
- **Release assets** are arranged like Obsidian's: only the versioned exes
  (Deuterium-0.1.46.exe, Tritium-0.1.46.exe, Xenon-0.1.46.exe) plus GitHub's
  automatic Source code (zip)/(tar.gz). No SHA256SUMS.txt, no plain-name
  duplicates, no extra bundles.
- **Sub-engine branches** created from develop: deuterium, xenon, protium,
  helium, beryllium, boron, argon.
- Still to do: extract sub-engine code (src/xenon.h, deuterium_gui.cpp,
  subsystems.*, etc.) so it is removed from main and lives only on its
  sub-engine branch.
