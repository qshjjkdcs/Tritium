// Tritium.cpp : main entry point (baseline imported from Obsidian).
//

#include "cuckoo.h"
#include "threads.h"
#include "tt.h"
#include "uci.h"

#include <cstdio>
#include <cstdlib>
#include <cstring>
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
  const std::string server = parentDir(exe) + "/gui/server.mjs";
  std::FILE* f = std::fopen(server.c_str(), "rb");
  if (!f) {
    std::fprintf(stderr, "Tritium GUI not found next to the exe (expected %s).\n", server.c_str());
    std::fprintf(stderr, "Run the engine through a UCI GUI, or use a release package that includes gui/ and node.\n");
    return 2;
  }
  std::fclose(f);
  const char* nodeEnv = std::getenv("TRITIUM_NODE");
  const std::string node = nodeEnv && *nodeEnv ? nodeEnv : "node";
  const char* openEnv = std::getenv("TRITIUM_GUI_OPEN");
  const bool openBrowser = !(openEnv && std::strcmp(openEnv, "0") == 0);
#if defined(_WIN32)
  // _spawnlp avoids cmd.exe /c quoting pitfalls with paths that contain spaces.
  const char* openArg = openBrowser ? "--open" : nullptr;
  intptr_t rc = _spawnlp(_P_WAIT, node.c_str(), node.c_str(), server.c_str(), "--engine", exe.c_str(), openArg, nullptr);
  return rc == -1 ? 1 : static_cast<int>(rc);
#else
  std::string cmd = "\"" + node + "\" \"" + server + "\" --engine \"" + exe + "\"";
  if (openBrowser) cmd += " --open";
  return std::system(cmd.c_str());
#endif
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
