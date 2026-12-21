#pragma once
#include <string>
#include <iterator>

namespace Subsystems {
// IDs are stable across the desktop picker, command line and web homes.
struct Module {
  const char *id;
  const wchar_t *name, *wordmark, *tagline, *check;
  int icon;
};
// Owner request 2026-12-22: every sub-engine subtitle ends with "FOR TRITIUM".
// Fusion: current builds read "LOCAL TRAINING COMPANION FOR TRITIUM"; later
// Fusion builds should replace COMPANION with MODULE.
inline constexpr Module catalog[] = {
  {"protium", L"Protium", L"PROTIUM", L"SEARCH & TACTICAL INTELLIGENCE FOR TRITIUM", L"Move generation at depth 3", 4},
  {"helium", L"Helium", L"HELIUM", L"ADAPTIVE OPPONENT INTELLIGENCE FOR TRITIUM", L"Reply prediction from three synthetic moves", 5},
  {"beryllium", L"Beryllium", L"BERYLLIUM", L"SPECIALISED EVALUATION FOR TRITIUM", L"NNUE evaluation with a queen advantage", 6},
  {"boron", L"Boron", L"BORON", L"COMPUTATIONAL RESOURCE INTELLIGENCE FOR TRITIUM", L"Configured engine resources", 7},
  {"argon", L"Argon", L"ARGON", L"AUTONOMOUS TRAINING & OPTIMISATION FOR TRITIUM", L"Champion output spread on four test positions", 8},
  {"fusion", L"Fusion", L"TRITIUM FUSION", L"LOCAL TRAINING COMPANION FOR TRITIUM", L"Local CPU + GPU training", 10},
  {"xenon", L"Xenon", L"XENON", L"COMPETITIVE PERFORMANCE ENHANCEMENT FOR TRITIUM", L"Mode states: Normal, Boost, Maximum", 9},
};
inline const Module* find(const std::string& id) {
  for (const auto& module : catalog) if (module.id==id) return &module;
  return nullptr;
}
std::wstring runCheck(const Module&);
using Check = std::wstring (*)(const Module&);
}
