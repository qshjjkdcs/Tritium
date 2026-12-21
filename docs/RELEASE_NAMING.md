# Release asset naming (owner, 2026-12-21)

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
