# Release asset naming (owner, 2026-12-21)

> **2026-12-30 update:** Xenon is now integrated into the main Tritium engine.
> Do not create `Xenon-<version>.exe` or separate `Xenon.exe` assets for future
> releases. The Xenon names below are historical examples from older releases.

From v0.1.46 onward, every release publishes **version-suffixed copies** of the
executables alongside the plain names:

- `Tritium-<version>.exe`
- `Deuterium-<version>.exe`
- `Xenon-<version>.exe`

v0.1.46 examples:
https://github.com/qshjjkdcs/Tritium/releases/download/v0.1.46/Xenon-0.1.46.exe

The three files are the same binary (entry point chosen by filename). Keep the
plain-name assets too so older links keep working. Local copies are placed in
the repository root and in Downloads.
