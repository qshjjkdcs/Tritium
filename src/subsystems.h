#pragma once
#include <string>
#include <iterator>
#include <cstddef>

namespace Subsystems {
// IDs are stable across the desktop picker, command line and web homes.
struct Module {
  const char *id;
  const wchar_t *name, *wordmark, *tagline, *check;
  int icon;
};
inline constexpr Module catalog[] = {
};
inline constexpr std::size_t count = 0;
inline const Module* find(const std::string& id) {
  for (const auto& module : catalog) if (module.id==id) return &module;
  return nullptr;
}
std::wstring runCheck(const Module&);
using Check = std::wstring (*)(const Module&);
}
