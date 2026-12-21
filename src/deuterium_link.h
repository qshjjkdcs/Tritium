#pragma once
#ifdef _WIN32
#include <windows.h>
#include <string>
#include <fstream>
#include <filesystem>
#include <cstdlib>
#include "subsystems.h"

namespace Deuterium {
inline std::wstring executable() {
  std::wstring path(32768,L'\0');
  DWORD n=GetModuleFileNameW(nullptr,path.data(),DWORD(path.size()));
  if (!n || n>=path.size()) return {};
  path.resize(n);
  return path;
}

inline std::filesystem::path stateFile(const Subsystems::Module* module=nullptr) {
  auto path=std::filesystem::path(executable());
  if (path.empty()) return {};
  if (!module) return path.parent_path()/L"deuterium-state.txt";
  if (Subsystems::find(module->id)!=module) return {};
  return path.parent_path()/(std::string("tritium-plugin-")+module->id+".txt");
}

// Persist the connection for this Windows account, independently of the
// directory from which each executable is launched. The override is for
// isolated tests and reproducible engine experiments.
inline std::filesystem::path connectionFile(const Subsystems::Module* module=nullptr) {
  const auto legacy=stateFile(module);
  if (legacy.empty()) return {};
  std::filesystem::path root;
  if (const wchar_t* overridePath=_wgetenv(L"TRITIUM_PLUGIN_STATE_DIR")) {
    if (*overridePath) root=overridePath;
  }
  if (root.empty()) {
    const wchar_t* local=_wgetenv(L"LOCALAPPDATA");
    if (!local || !*local) return {};
    root=std::filesystem::path(local)/L"Tritium"/L"plugin-connections";
  }
  if (!root.is_absolute()) return {};
  return root/legacy.filename();
}

enum class Connection { Missing, Attached, Detached, Invalid };
inline Connection readConnection(const std::filesystem::path& path) {
  if (path.empty()) return Connection::Invalid;
  std::ifstream file(path,std::ios::binary);
  if (!file) {
    if (GetFileAttributesW(path.c_str())==INVALID_FILE_ATTRIBUTES) {
      const DWORD err=GetLastError();
      if (err==ERROR_FILE_NOT_FOUND || err==ERROR_PATH_NOT_FOUND) return Connection::Missing;
    }
    return Connection::Invalid;
  }
  char bytes[11]{};
  file.read(bytes,sizeof(bytes));
  const std::string marker(bytes,size_t(file.gcount()));
  if (file.bad()) return Connection::Invalid;
  if (marker=="attached" || marker=="attached\n" || marker=="attached\r\n")
    return Connection::Attached;
  if (marker=="detached") return Connection::Detached;
  return Connection::Invalid;
}

inline bool attached(const Subsystems::Module* module=nullptr) {
  const auto shared=readConnection(connectionFile(module));
  if (shared!=Connection::Missing) return shared==Connection::Attached;
  return readConnection(stateFile(module))==Connection::Attached;
}

inline bool writeConnection(const std::filesystem::path& path,bool on,bool migrate=false) {
  if (path.empty()) return false;
  std::error_code ec;
  std::filesystem::create_directories(path.parent_path(),ec);
  if (ec) return false;
  const auto before=readConnection(path);
  if (before==Connection::Invalid || (migrate && before!=Connection::Missing)) return false;
  if (before==(on?Connection::Attached:Connection::Detached)) return true;
  auto tmp=path.wstring()+L"."+std::to_wstring(GetCurrentProcessId())+L".tmp";
  HANDLE f=CreateFileW(tmp.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
  if (f==INVALID_HANDLE_VALUE) return false;
  DWORD n=0;
  const char* marker=on?"attached":"detached";
  bool ok=WriteFile(f,marker,8,&n,nullptr) && n==8 && FlushFileBuffers(f);
  CloseHandle(f);
  const DWORD flags=MOVEFILE_WRITE_THROUGH | (migrate?0:MOVEFILE_REPLACE_EXISTING);
  if (ok && MoveFileExW(tmp.c_str(),path.c_str(),flags)) return true;
  DeleteFileW(tmp.c_str());
  return false;
}

inline void migrateLegacyConnection(const Subsystems::Module* module=nullptr) {
  const auto path=connectionFile(module);
  if (readConnection(stateFile(module))==Connection::Attached &&
      readConnection(path)==Connection::Missing)
    writeConnection(path,true,true);
}

inline bool save(bool on,const Subsystems::Module* module=nullptr) {
  // Unknown markers are preserved for inspection. An explicit shared detach
  // is a tombstone, preventing an old marker in another folder from reviving it.
  if (readConnection(stateFile(module))==Connection::Invalid) return false;
  return writeConnection(connectionFile(module),on);
}

// Start our own embedded module. Never execute a sibling program by name.
inline bool launch(bool practice, const std::wstring& module=L"") {
  auto path=executable();
  if (path.empty()) return false;
  auto cmd=L"\""+path+(practice?L"\" --deuterium-practice":L"\" --deuterium");
  if (!module.empty()) cmd=L"\""+path+L"\" --subsystem "+module;
  STARTUPINFOW si{};si.cb=sizeof(si);
  PROCESS_INFORMATION pi{};
  if (!CreateProcessW(path.c_str(),cmd.data(),nullptr,nullptr,FALSE,CREATE_NO_WINDOW,
                      nullptr,nullptr,&si,&pi)) return false;
  CloseHandle(pi.hThread);CloseHandle(pi.hProcess);
  return true;
}
}
#endif
