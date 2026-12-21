#include "engine_settings.h"
#include "uci.h"
#include "xenon.h"

#include <cstdio>
#include <cstdlib>
#include <string>

#ifdef _WIN32
#include <windows.h>

static std::string settingsPath() {
  char buf[MAX_PATH]{};
  DWORD n = GetModuleFileNameA(nullptr, buf, MAX_PATH);
  std::string d = n > 0 ? std::string(buf, n) : std::string(".");
  size_t slash = d.find_last_of("\\/");
  if (slash != std::string::npos) d = d.substr(0, slash);
  return d + "\\tritium-settings.txt";
}

void saveEngineSettings() {
  std::FILE* f = std::fopen(settingsPath().c_str(), "w");
  if (!f) return;
  std::fprintf(f, "elo=%d\n", static_cast<int>(UCI::Options["Elo"]));
  std::fprintf(f, "hash=%d\n", static_cast<int>(UCI::Options["Hash"]));
  std::fprintf(f, "threads=%d\n", static_cast<int>(UCI::Options["Threads"]));
  std::fprintf(f, "multipv=%d\n", static_cast<int>(UCI::Options["MultiPV"]));
  std::fprintf(f, "humanlike=%s\n",
               std::string(UCI::Options["HumanLike"]) == "true" ? "true" : "false");
  std::fprintf(f, "xenonmode=%s\n", Xenon::modeName(Xenon::mode()));
  std::fclose(f);
}

void loadEngineSettings() {
  std::FILE* f = std::fopen(settingsPath().c_str(), "r");
  if (!f) return;
  char line[160];
  while (std::fgets(line, sizeof(line), f)) {
    std::string s(line);
    while (!s.empty() && (s.back() == '\n' || s.back() == '\r')) s.pop_back();
    size_t eq = s.find('=');
    if (eq == std::string::npos) continue;
    std::string k = s.substr(0, eq), v = s.substr(eq + 1);
    if (k == "elo" || k == "hash" || k == "threads" || k == "multipv") {
      int n = std::atoi(v.c_str());
      const char* name = k == "elo" ? "Elo" : k == "hash" ? "Hash" : k == "threads" ? "Threads" : "MultiPV";
      if (UCI::Options[name].acceptsSpin(n)) {
        UCI::Options[name].setDefaultValue(std::to_string(n));
      }
    } else if (k == "humanlike" && (v == "true" || v == "false")) {
      UCI::Options["HumanLike"].setDefaultValue(v);
    } else if (k == "xenonmode") {
      // Keep the UCI option in sync with the persisted mode: previously the
      // engine started in e.g. Boost while the GUI saw the option default Normal.
      if (Xenon::setMode(v)) UCI::Options["Xenon Mode"].setComboDefault(
          Xenon::mode() == Xenon::Mode::Normal ? "Normal" :
          Xenon::mode() == Xenon::Mode::Boost ? "Boost" : "Maximum");
    }
  }
  std::fclose(f);
}

#else
void saveEngineSettings() {}
void loadEngineSettings() {}
#endif
