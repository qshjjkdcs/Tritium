// Tritium.cpp : main entry point (baseline imported from Obsidian).
//

#include "cuckoo.h"
#include "engine_settings.h"
#include "gui_bundle.h"
#include "threads.h"
#include "tt.h"
#include "uci.h"

#include <algorithm>
#include <cstdio>
#include <cctype>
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
int runNativeGui();
#include "subsystems.h"
int runDeuteriumGui(bool practice, const Subsystems::Module*, Subsystems::Check);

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

#ifndef _WIN32
std::string executablePath(const char* argv0) {
  char buf[PATH_MAX];
  ssize_t n = readlink("/proc/self/exe", buf, sizeof(buf) - 1);
  if (n > 0) { buf[n] = 0; return std::string(buf); }
  return argv0 ? std::string(argv0) : std::string();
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
    const long pid = (long)getpid();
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
  std::string cmd = "\"" + node + "\" \"" + server + "\" --engine \"" + exe + "\"";
  if (openBrowser) cmd += " --open";
  rc = std::system(cmd.c_str());
  if (!tempDir.empty()) {
    std::error_code ec;
    std::filesystem::remove_all(tempDir, ec);
  }
  return rc;
}
#endif

bool wantsGui(int argc, char** argv) {
  if (argc == 2 && std::string(argv[1]) == "--gui") return true;
  return argc == 1 && stdinIsTerminal();
}

#ifdef _WIN32
struct DuplicateWindowState {
  const wchar_t* className;
  std::wstring title;
  std::vector<DWORD> pids;
};

BOOL CALLBACK duplicateGuiWindow(HWND hwnd,LPARAM param) {
  auto* state=reinterpret_cast<DuplicateWindowState*>(param);
  wchar_t cls[128]{};
  if(!GetClassNameW(hwnd,cls,128) || std::wstring(cls)!=state->className) return TRUE;
  if(!state->title.empty()) {
    wchar_t title[256]{};
    if(!GetWindowTextW(hwnd,title,256) || std::wstring(title)!=state->title) return TRUE;
  }
  DWORD pid=0;
  GetWindowThreadProcessId(hwnd,&pid);
  if(!pid || pid==GetCurrentProcessId()) return TRUE;
  if(std::find(state->pids.begin(),state->pids.end(),pid)==state->pids.end()) state->pids.push_back(pid);
  PostMessageW(hwnd,WM_CLOSE,0,0);
  return TRUE;
}

void closePreviousGuiInstances(const wchar_t* className,const wchar_t* title) {
  DuplicateWindowState state{className,title?std::wstring(title):std::wstring(),{}};
  EnumWindows(duplicateGuiWindow,reinterpret_cast<LPARAM>(&state));
  for(DWORD pid: state.pids) {
    HANDLE process=OpenProcess(SYNCHRONIZE|PROCESS_TERMINATE,FALSE,pid);
    if(!process) continue;
    if(WaitForSingleObject(process,2500)!=WAIT_OBJECT_0) TerminateProcess(process,0);
    CloseHandle(process);
  }
}
#endif

} // namespace

int main(int argc, char** argv)
{
#ifdef _WIN32
  std::string self = argv[0] ? argv[0] : "";
  self.erase(0,self.find_last_of("\\/")+1);
  const bool practice=argc==2 && std::string(argv[1])=="--deuterium-practice";
  for (auto& ch : self) ch = (char)std::tolower((unsigned char)ch);
  const bool deuterium = practice || (argc == 2 && std::string(argv[1]) == "--deuterium") ||
                         self.find("deuterium") != std::string::npos;
  const Subsystems::Module* module=nullptr;
  bool diagnostic=false;
  if (argc>=2 && (std::string(argv[1])=="--subsystem" || std::string(argv[1])=="--subsystem-check")) {
    if (argc!=3 || !(module=Subsystems::find(argv[2]))) return 2;
    diagnostic=std::string(argv[1])=="--subsystem-check";
  }
  if (!module && self.find("xenon") != std::string::npos) module = Subsystems::find("xenon");
  if (!module && self.find("fusion") != std::string::npos) module = Subsystems::find("fusion");
  if (!module && !deuterium) {
    for (const auto& candidate:Subsystems::catalog) {
      if (self.rfind(candidate.id,0)==0) {
        module=&candidate;
        break;
      }
    }
  }
  const bool desktop = wantsGui(argc, argv);
  if(!diagnostic && (desktop || deuterium || module)) {
    if(module) closePreviousGuiInstances(L"TritiumDeuterium",module->name);
    else if(deuterium) closePreviousGuiInstances(L"TritiumDeuterium",L"Deuterium");
    else if(desktop) closePreviousGuiInstances(L"TritiumDesktop",L"");
  }
  if (!diagnostic && (desktop || deuterium || module)) FreeConsole();
#else
  if (wantsGui(argc, argv)) return launchGui(argv[0]);
#endif

  std::cout << "Tritium " << engineVersion << " (based on Obsidian 16.0 by Gabriele Lombardo)" << std::endl;

  Zobrist::init();

  Bitboards::init();

  positionInit();

  Cuckoo::init();

  Search::init();

  UCI::init();

  // Training games run in their own process. Keep the same opponent settings
  // across learners regardless of desktop MultiPV, HumanLike or worker count.
#ifdef _WIN32
  // Fusion child engines must not allocate desktop thread/hash settings
  // before the UCI handshake or inherit Elo, HumanLike or Xenon overrides.
  const char* fusionWorker = std::getenv("TRITIUM_FUSION_WORKER");
  if ((!deuterium || module) && !(fusionWorker && std::strcmp(fusionWorker, "1") == 0))
#endif
    loadEngineSettings();

  Threads::setThreadCount(UCI::Options["Threads"]);
  TT::resize(UCI::Options["Hash"]);

#if defined(_WIN32)
  // Fusion training counts only when its promoted champion is the net the engine
  // actually uses. Prefer fusion-runs/nnue/active.bin beside the exe when present
  // (falling back to the embedded/default net if it is absent or invalid).
  {
    wchar_t exePath[32768];
    DWORD exeLen=GetModuleFileNameW(nullptr,exePath,32768);
    bool championLoaded=false;
    if(exeLen>0 && exeLen<32768) {
      std::error_code ec;
      auto champion=std::filesystem::path(exePath).parent_path()/L"fusion-runs"/L"nnue"/L"active.bin";
      if(std::filesystem::is_regular_file(champion,ec)) championLoaded=NNUE::loadWeights(champion.string());
    }
    if(!championLoaded) NNUE::loadWeights();
  }
#else
  NNUE::loadWeights();
#endif

  int result = 0;
#ifdef _WIN32
  if (diagnostic) std::wcout << Subsystems::runCheck(*module) << std::endl;
  else if (deuterium || module) result = runDeuteriumGui(practice,module,Subsystems::runCheck);
  else if (desktop) result = runNativeGui();
  else
#endif
    UCI::loop(argc, argv);

  Threads::setThreadCount(0);

  return result;
}
