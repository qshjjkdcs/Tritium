#pragma once
#ifdef _WIN32
#include <windows.h>
#include <shellapi.h>
#include <winhttp.h>
#include <algorithm>
#include <atomic>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace GitHubUpdates {
inline constexpr UINT UpdateMessage = WM_APP + 0x41;

struct State {
  std::atomic<bool> checking{false};
  std::atomic<bool> available{false};
  bool loaded=false;
  std::wstring latestTag;
  std::wstring latestUrl=L"https://github.com/qshjjkdcs/Tritium/releases/latest";
  std::mutex lock;
};

inline State& state() {
  static State value;
  return value;
}

inline std::wstring widen(const std::string& value) {
  if (value.empty()) return {};
  int length=MultiByteToWideChar(CP_UTF8,0,value.c_str(),(int)value.size(),nullptr,0);
  if (length<=0) return {};
  std::wstring result((size_t)length,L'\0');
  MultiByteToWideChar(CP_UTF8,0,value.c_str(),(int)value.size(),result.data(),length);
  return result;
}

inline std::vector<int> versionParts(std::string value) {
  if (!value.empty() && (value[0]=='v' || value[0]=='V')) value.erase(0,1);
  std::vector<int> parts;
  size_t index=0;
  while (index<value.size() && parts.size()<4) {
    if (value[index]<'0' || value[index]>'9') break;
    int number=0;
    while (index<value.size() && value[index]>='0' && value[index]<='9') {
      number=number*10+(value[index]-'0');
      ++index;
    }
    parts.push_back(number);
    if (index<value.size() && value[index]=='.') ++index;
    else break;
  }
  return parts;
}

inline bool isNewer(const std::string& current,const std::string& latest) {
  auto a=versionParts(current), b=versionParts(latest);
  if (b.empty()) return false;
  size_t count=std::max(a.size(),b.size());
  for (size_t i=0;i<count;++i) {
    int x=i<a.size()?a[i]:0, y=i<b.size()?b[i]:0;
    if (y!=x) return y>x;
  }
  return false;
}

inline std::string jsonField(const std::string& body,const char* key) {
  std::string marker="\""+std::string(key)+"\"";
  size_t at=body.find(marker);
  if (at==std::string::npos) return {};
  at=body.find(':',at+marker.size());
  if (at==std::string::npos) return {};
  at=body.find('"',at+1);
  if (at==std::string::npos) return {};
  size_t end=body.find('"',at+1);
  if (end==std::string::npos) return {};
  return body.substr(at+1,end-at-1);
}

inline std::string httpGet(const wchar_t* host,const wchar_t* path) {
  std::string result;
  HINTERNET session=WinHttpOpen(L"TritiumUpdateChecker/1.0",
      WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,WINHTTP_NO_PROXY_NAME,WINHTTP_NO_PROXY_BYPASS,0);
  if (!session) return result;
  WinHttpSetTimeouts(session,5000,5000,5000,5000);
  HINTERNET connection=WinHttpConnect(session,host,INTERNET_DEFAULT_HTTPS_PORT,0);
  if (!connection) { WinHttpCloseHandle(session); return result; }
  HINTERNET request=WinHttpOpenRequest(connection,L"GET",path,nullptr,
      WINHTTP_NO_REFERER,WINHTTP_DEFAULT_ACCEPT_TYPES,WINHTTP_FLAG_SECURE);
  if (!request) { WinHttpCloseHandle(connection); WinHttpCloseHandle(session); return result; }
  bool ok=WinHttpSendRequest(request,WINHTTP_NO_ADDITIONAL_HEADERS,0,
      WINHTTP_NO_REQUEST_DATA,0,0,0)!=FALSE;
  if (ok) ok=WinHttpReceiveResponse(request,nullptr)!=FALSE;
  DWORD status=0, statusSize=sizeof(status);
  if (ok) ok=WinHttpQueryHeaders(request,WINHTTP_QUERY_STATUS_CODE|WINHTTP_QUERY_FLAG_NUMBER,
      WINHTTP_HEADER_NAME_BY_INDEX,&status,&statusSize,WINHTTP_NO_HEADER_INDEX)!=FALSE;
  if (ok && status==200) {
    for (;;) {
      DWORD available=0;
      if (!WinHttpQueryDataAvailable(request,&available)) break;
      if (!available) break;
      if (result.size()+available>1024*1024) break;
      std::string chunk(available,'\0');
      DWORD read=0;
      if (!WinHttpReadData(request,chunk.data(),available,&read) || !read) break;
      chunk.resize(read);
      result+=chunk;
    }
  }
  WinHttpCloseHandle(request); WinHttpCloseHandle(connection); WinHttpCloseHandle(session);
  return result;
}

inline void checkInBackground(const std::string& currentVersion, HWND notifyWindow=nullptr) {
  State& s=state();
  if (s.checking.exchange(true)) return;
  std::thread([&s,currentVersion,notifyWindow]() {
    std::string body=httpGet(L"api.github.com",
        L"/repos/qshjjkdcs/Tritium/releases/latest");
    std::string tag=jsonField(body,"tag_name");
    std::string url=jsonField(body,"html_url");
    if (!tag.empty()) {
      std::wstring tagWide=widen(tag);
      std::wstring urlWide=url.empty()?L"https://github.com/qshjjkdcs/Tritium/releases/latest":widen(url);
      {
        std::lock_guard<std::mutex> guard(s.lock);
        s.latestTag=tagWide;
        s.latestUrl=urlWide;
        s.loaded=true;
      }
      s.available.store(isNewer(currentVersion,tag));
    }
    s.checking.store(false);
    if (notifyWindow) PostMessageW(notifyWindow,UpdateMessage,0,0);
  }).detach();
}

inline std::wstring buttonLabel() {
  State& s=state();
  if (s.checking.load()) return L"Checking...";
  std::wstring tag;
  { std::lock_guard<std::mutex> guard(s.lock); tag=s.latestTag; }
  if (s.available.load() && !tag.empty()) return L"Update "+tag;
  return L"Updates";
}

inline bool hasUpdate() { return state().available.load(); }
inline int buttonWidth() { return hasUpdate()?136:92; }

inline void openReleasePage() {
  std::wstring url=L"https://github.com/qshjjkdcs/Tritium/releases/latest";
  { std::lock_guard<std::mutex> guard(state().lock); url=state().latestUrl; }
  ShellExecuteW(nullptr,L"open",url.c_str(),nullptr,nullptr,SW_SHOWNORMAL);
}
}
#endif
