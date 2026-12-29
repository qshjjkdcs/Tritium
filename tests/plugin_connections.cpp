#ifdef _WIN32
#include "../src/deuterium_link.h"
#include <cassert>
#include <iostream>

namespace fs=std::filesystem;

static bool run(const fs::path& exe,const wchar_t* command) {
  std::wstring args=L"\""+exe.wstring()+L"\" "+command;
  STARTUPINFOW si{};si.cb=sizeof(si);
  PROCESS_INFORMATION pi{};
  if (!CreateProcessW(exe.c_str(),args.data(),nullptr,nullptr,FALSE,CREATE_NO_WINDOW,
                     nullptr,nullptr,&si,&pi)) return false;
  CloseHandle(pi.hThread);
  DWORD result=1;
  if (WaitForSingleObject(pi.hProcess,10000)==WAIT_OBJECT_0) GetExitCodeProcess(pi.hProcess,&result);
  CloseHandle(pi.hProcess);
  return result==0;
}

int main(int argc,char** argv) {
  auto subject=Subsystems::find("boron"),other=Subsystems::find("argon");
  assert(subject && other);
  if (argc==2) {
    std::string action=argv[1];
    if (action=="attach") return !Deuterium::save(true,subject);
    if (action=="detach") return !Deuterium::save(false,subject);
    if (action=="connected") return !(Deuterium::attached(subject) && !Deuterium::attached(other));
    if (action=="disconnected") return Deuterium::attached(subject);
    if (action=="migrate") {Deuterium::migrateLegacyConnection(subject);return !Deuterium::attached(subject);}
    return 2;
  }
  const auto root=fs::path(Deuterium::executable()).parent_path()/L"connection-fixture";
  assert(!fs::exists(root));
  fs::create_directories(root/L"main");
  fs::create_directories(root/L"plugin");
  auto registry=root/L"registry";
  assert(_wputenv_s(L"TRITIUM_PLUGIN_STATE_DIR",registry.c_str())==0);
  assert(SetEnvironmentVariableW(L"TRITIUM_PLUGIN_STATE_DIR",registry.c_str()));
  auto main=root/L"main"/L"main.exe",plugin=root/L"plugin"/L"plugin.exe";
  fs::copy_file(Deuterium::executable(),main);
  fs::copy_file(Deuterium::executable(),plugin);
  assert(run(main,L"disconnected"));
  assert(run(plugin,L"attach"));
  assert(run(main,L"connected"));
  assert(run(main,L"detach"));
  assert(run(plugin,L"disconnected"));
  // An old local attachment must not resurrect a globally detached plugin.
  auto legacy=plugin.parent_path()/L"tritium-plugin-boron.txt";
  std::ofstream(legacy)<<"attached";
  assert(run(plugin,L"disconnected"));
  assert(run(plugin,L"attach"));
  assert(run(main,L"connected"));
  // Migrate an existing legacy connection when the shared record is absent.
  fs::remove(Deuterium::connectionFile(subject));
  assert(run(plugin,L"migrate"));
  assert(run(main,L"connected"));
  // An unrecognized shared record must fail closed and remain untouched.
  auto path=Deuterium::connectionFile(subject);
  std::ofstream(path)<<"unrelated";
  assert(run(main,L"disconnected"));
  assert(!run(plugin,L"attach"));
  assert(fs::file_size(path)==9);
  std::cout<<"Cross-folder attachment, detachment, migration and preservation passed\n";
}
#endif
