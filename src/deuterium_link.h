#pragma once
#ifdef _WIN32
#include <windows.h>
#include <string>
#include <fstream>
#include <filesystem>

namespace Deuterium {
inline std::wstring executable() {
  std::wstring path(32768,L'\0');
  DWORD n=GetModuleFileNameW(nullptr,path.data(),DWORD(path.size()));
  if (!n || n>=path.size()) return {};
  path.resize(n);
  return path;
}

inline std::filesystem::path stateFile() {
  auto path=std::filesystem::path(executable());
  return path.empty()?path:path.parent_path()/L"deuterium-state.txt";
}

inline bool attached() {
  std::ifstream file(stateFile(),std::ios::binary);
  char bytes[11]{};
  file.read(bytes,sizeof(bytes));
  auto marker=std::string(bytes,size_t(file.gcount()));
  return marker=="attached" || marker=="attached\n" || marker=="attached\r\n";
}

inline bool save(bool on) {
  auto path=stateFile();
  if (path.empty()) return false;
  if (attached()) return on || DeleteFileW(path.c_str());
  if (!on) return GetFileAttributesW(path.c_str())==INVALID_FILE_ATTRIBUTES &&
                  GetLastError()==ERROR_FILE_NOT_FOUND;
  auto tmp=path.wstring()+L"."+std::to_wstring(GetCurrentProcessId())+L".tmp";
  HANDLE f=CreateFileW(tmp.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
  if (f==INVALID_HANDLE_VALUE) return false;
  DWORD n=0;
  bool ok=WriteFile(f,"attached",8,&n,nullptr) && n==8;
  CloseHandle(f);
  if (ok && MoveFileW(tmp.c_str(),path.c_str())) return true;
  DeleteFileW(tmp.c_str());
  return false;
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
