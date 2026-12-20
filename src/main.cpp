// Tritium.cpp : main entry point (baseline imported from Obsidian).
//

#include "cuckoo.h"
#include "gui_bundle.h"
#include "threads.h"
#include "tt.h"
#include "uci.h"

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

#if defined(_WIN32)
#include <io.h>
#include <process.h>
#include <windows.h>
#else
#include <unistd.h>
#include <limits.h>
#endif

namespace {

bool stdinIsTerminal() {
#if defined(_WIN32)
  return _isatty(_fileno(stdin)) != 0;
#else
  return isatty(0) != 0;
#endif
}

std::string executablePath(const char* argv0) {
#if defined(_WIN32)
  char buf[MAX_PATH];
  DWORD n = GetModuleFileNameA(nullptr, buf, MAX_PATH);
  if (n > 0 && n < MAX_PATH) return std::string(buf, n);
  return argv0 ? std::string(argv0) : std::string();
#else
  char buf[PATH_MAX];
  ssize_t n = readlink("/proc/self/exe", buf, sizeof(buf) - 1);
  if (n > 0) { buf[n] = 0; return std::string(buf); }
  return argv0 ? std::string(argv0) : std::string();
#endif
}

std::string parentDir(const std::string& p) {
  const size_t slash = p.find_last_of("\\/");
  return slash == std::string::npos ? std::string(".") : p.substr(0, slash);
}

// A plain double-click (no arguments and a console stdin) or an explicit
// --gui starts the local web GUI: Node runs gui/server.mjs beside the exe and
// the default browser is opened. UCI GUIs spawn the engine with piped stdin,
// so they still get the normal UCI loop.
int launchGui(const char* argv0) {
  const std::string exe = executablePath(argv0);
  std::string server = parentDir(exe) + "/gui/server.mjs";
  std::string tempDir;
  std::FILE* f = std::fopen(server.c_str(), "rb");
  if (!f) {
    // Single-file exe: the GUI is embedded (src/gui_bundle.cpp); extract it to
    // a per-process temp folder when no gui/ folder sits beside the exe.
    std::error_code ec;
#if defined(_WIN32)
    const long pid = _getpid();
#else
    const long pid = (long)getpid();
#endif
    tempDir = (std::filesystem::temp_directory_path(ec) / ("tritium-gui-" + std::to_string(pid))).string();
    if (!extractGuiBundle(tempDir)) {
      std::fprintf(stderr, "Tritium GUI: could not extract the embedded GUI to %s\n", tempDir.c_str());
      return 2;
    }
    server = tempDir + "/gui/server.mjs";
  } else {
    std::fclose(f);
  }
  const char* nodeEnv = std::getenv("TRITIUM_NODE");
  const std::string node = nodeEnv && *nodeEnv ? nodeEnv : "node";
  const char* openEnv = std::getenv("TRITIUM_GUI_OPEN");
  const bool openBrowser = !(openEnv && std::strcmp(openEnv, "0") == 0);
  int rc = 1;
#if defined(_WIN32)
  // _spawnlp avoids cmd.exe /c quoting pitfalls with paths that contain spaces.
  const char* openArg = openBrowser ? "--open" : nullptr;
  // The Windows CRT joins argv with spaces. Keep both file paths intact.
  const std::string scriptArg = "\"" + server + "\"";
  const std::string engineArg = "\"" + exe + "\"";
  intptr_t r = _spawnlp(_P_WAIT, node.c_str(), node.c_str(), scriptArg.c_str(), "--engine", engineArg.c_str(), openArg, nullptr);
  rc = r == -1 ? 1 : static_cast<int>(r);
#else
  std::string cmd = "\"" + node + "\" \"" + server + "\" --engine \"" + exe + "\"";
  if (openBrowser) cmd += " --open";
  rc = std::system(cmd.c_str());
#endif
  if (!tempDir.empty()) {
    std::error_code ec;
    std::filesystem::remove_all(tempDir, ec);
  }
  return rc;
}

bool wantsGui(int argc, char** argv) {
  if (argc == 2 && std::string(argv[1]) == "--gui") return true;
  return argc == 1 && stdinIsTerminal();
}

} // namespace

int main(int argc, char** argv)
{
  if (wantsGui(argc, argv))
    return launchGui(argv[0]);

  std::cout << "Tritium " << engineVersion << " (based on Obsidian 16.0 by Gabriele Lombardo)" << std::endl;

  Zobrist::init();

  Bitboards::init();

  positionInit();

  Cuckoo::init();

  Search::init();

  UCI::init();

  Threads::setThreadCount(UCI::Options["Threads"]);
  TT::resize(UCI::Options["Hash"]);

  NNUE::loadWeights();

  UCI::loop(argc, argv);

  Threads::setThreadCount(0);

  return 0;
}
