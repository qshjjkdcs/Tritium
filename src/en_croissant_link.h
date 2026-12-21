#pragma once
#ifdef _WIN32
// En Croissant (https://github.com/franciscoBSalgueiro/en-croissant) stores its local
// engines as a JSON array in %APPDATA%\org.encroissant.app\engines\engines.json.
// The Attach tile in Tritium's "Attach supported platforms" view uses this helper to
// register Tritium.exe only (merging with any existing engines); plugins are internal.
#include <windows.h>
#include <filesystem>
#include <fstream>
#include <string>
#include <vector>
#include <algorithm>
#include <cstdio>

namespace EnCroissant {

inline std::wstring executablePath() {
  std::wstring path(32768, L'\0');
  DWORD n = GetModuleFileNameW(nullptr, path.data(), DWORD(path.size()));
  if (!n || n >= path.size()) return {};
  path.resize(n);
  return path;
}

inline std::wstring appDataPath() {
  wchar_t buf[32768];
  DWORD n = GetEnvironmentVariableW(L"APPDATA", buf, 32768);
  return n && n < 32768 ? std::wstring(buf, n) : std::wstring();
}

inline std::wstring enginesFile() {
  auto app = appDataPath();
  if (app.empty()) return {};
  return app + L"\\org.encroissant.app\\engines\\engines.json";
}

inline std::wstring exeDir() {
  auto e = executablePath();
  if (e.empty()) return {};
  return std::filesystem::path(e).parent_path().wstring();
}

inline std::string toUtf8(const std::wstring& w) {
  if (w.empty()) return {};
  int n = WideCharToMultiByte(CP_UTF8, 0, w.c_str(), int(w.size()), nullptr, 0, nullptr, nullptr);
  if (n <= 0) return {};
  std::string s(size_t(n), '\0');
  WideCharToMultiByte(CP_UTF8, 0, w.c_str(), int(w.size()), s.data(), n, nullptr, nullptr);
  return s;
}

inline std::string jsonEsc(const std::string& s) {
  std::string o;
  for (char c : s) {
    if (c == '\\' || c == '"') { o.push_back('\\'); o.push_back(c); }
    else if (c == '\n') o += "\\n";
    else if (c == '\r') o += "\\r";
    else if (c == '\t') o += "\\t";
    else o.push_back(c);
  }
  return o;
}

inline bool readAll(const std::wstring& path, std::string& out) {
  std::ifstream in(std::filesystem::path(path), std::ios::binary);
  if (!in) return false;
  in.seekg(0, std::ios::end);
  auto size = in.tellg();
  if (size < 0 || size > 16 * 1024 * 1024) return false;
  in.seekg(0, std::ios::beg);
  out.assign(size_t(size), '\0');
  if (size && !in.read(out.data(), size)) return false;
  return true;
}

inline bool writeAll(const std::wstring& path, const std::string& data) {
  HANDLE h = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return false;
  DWORD w = 0;
  bool ok = WriteFile(h, data.data(), DWORD(data.size()), &w, nullptr) && w == data.size();
  CloseHandle(h);
  return ok;
}

inline std::string entry(const std::string& id, const std::string& name, const std::wstring& exe,
                         const std::string& version) {
  return std::string("{\"type\":\"local\",\"id\":\"") + id + "\",\"name\":\"" + name +
         "\",\"version\":\"" + jsonEsc(version) + "\",\"path\":\"" + jsonEsc(toUtf8(exe)) +
         "\",\"image\":\"\",\"elo\":null,\"settings\":[{\"name\":\"MultiPV\",\"value\":\"1\"},"
         "{\"name\":\"Threads\",\"value\":\"1\"},{\"name\":\"Hash\",\"value\":\"64\"}]}";
}

// Only the main Tritium engine is registered in En Croissant. Deuterium and
// the other plugins are sub-engines inside Tritium, not separate engines.
inline bool attached() {
  auto f = enginesFile();
  if (f.empty()) return false;
  std::string s;
  if (!readAll(f, s)) return false;
  auto dir = exeDir();
  if (dir.empty()) return false;
  return s.find(jsonEsc(toUtf8(dir + L"\\Tritium.exe"))) != std::string::npos;
}

// Returns true and refreshes the displayed Tritium version if already present.
// error receives an ASCII message on failure, and errorDetail can be shown in a UI.
inline bool attach(const std::string& version, std::string& error) {
  auto f = enginesFile();
  if (f.empty()) { error = "APPDATA is not available."; return false; }
  auto dir = exeDir();
  if (dir.empty()) { error = "Could not locate this executable."; return false; }
  std::wstring tritium = dir + L"\\Tritium.exe";
  std::error_code ec;
  if (!std::filesystem::exists(std::filesystem::path(tritium), ec)) {
    error = "Tritium.exe must sit beside this app.";
    return false;
  }
  std::filesystem::create_directories(std::filesystem::path(f).parent_path(), ec);
  if (ec) { error = "Could not create the En Croissant engines folder."; return false; }
  std::string s;
  if (std::filesystem::exists(std::filesystem::path(f), ec)) {
    if (!readAll(f, s)) { error = "Could not read En Croissant's engines.json."; return false; }
  }
  auto trimmed = s;
  trimmed.erase(std::remove_if(trimmed.begin(), trimmed.end(), [](unsigned char c) { return c == ' ' || c == '\t' || c == '\r' || c == '\n'; }), trimmed.end());
  if (trimmed.empty()) { s = "[]"; }

  const std::string pathEsc=jsonEsc(toUtf8(tritium));
  bool hasT = s.find(pathEsc) != std::string::npos;
  if (hasT) {
    // En Croissant may keep showing the old version after an upgrade. Update
    // only the version field of the existing object containing Tritium's path.
    const size_t p=s.find(pathEsc), begin=s.rfind('{',p);
    if (begin!=std::string::npos) {
      const size_t v=s.find("\"version\"",begin);
      if (v<p) {
        const size_t colon=s.find(':',v), q1=colon==std::string::npos?std::string::npos:s.find('"',colon);
        const size_t q2=q1==std::string::npos?std::string::npos:s.find('"',q1+1);
        if (q2!=std::string::npos && s.substr(q1+1,q2-q1-1)!=jsonEsc(version)) {
          s.replace(q1+1,q2-q1-1,jsonEsc(version));
          if (!writeAll(f,s)) { error="Could not update En Croissant's Tritium version."; return false; }
        }
      }
    }
    return true;
  }

  auto close = s.rfind(']');
  if (close == std::string::npos) { error = "En Croissant engines.json is not a JSON array."; return false; }
  std::string body = s.substr(0, close);
  std::string tail = s.substr(close + 1);
  // Strip the opening bracket content check: is the array empty (only whitespace after '[')?
  auto open = body.find('[');
  if (open == std::string::npos) { error = "En Croissant engines.json is not a JSON array."; return false; }
  bool empty = body.find_first_not_of(" \t\r\n", open + 1) == std::string::npos;
  // Drop trailing whitespace before we append our comma-separated entries.
  while (!body.empty() && (body.back() == ' ' || body.back() == '\t' || body.back() == '\r' || body.back() == '\n')) body.pop_back();
  std::string add;
  if (!hasT) add += entry("tritium-local", "Tritium", tritium, version);
  if (add.empty()) return true;
  body += empty ? "" : ",";
  body += add;
  std::string out = body + "\n]" + tail;
  if (!writeAll(f, out)) { error = "Could not write En Croissant's engines.json."; return false; }
  return true;
}

} // namespace EnCroissant
#endif
