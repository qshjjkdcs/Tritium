// SPDX-License-Identifier: GPL-3.0-only
// Local capture/session implementation. It deliberately has no network,
// engine, board-recognition or analysis dependency.
#include "capture.hpp"

#include <objbase.h>
#include <gdiplus.h>
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <sstream>
#include <string>
#include <vector>

namespace deuterium {
namespace {

using namespace Gdiplus;

std::string wideToUtf8(const std::wstring& text) {
  if (text.empty()) return {};
  const int length = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, text.data(),
    int(text.size()), nullptr, 0, nullptr, nullptr);
  if (length <= 0) return {};
  std::string result(size_t(length), '\0');
  WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, text.data(), int(text.size()),
    result.data(), length, nullptr, nullptr);
  return result;
}

std::wstring win32Error(DWORD code) {
  wchar_t* raw = nullptr;
  const DWORD flags = FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM
                    | FORMAT_MESSAGE_IGNORE_INSERTS;
  const DWORD length = FormatMessageW(flags, nullptr, code,
    MAKELANGID(LANG_NEUTRAL, SUBLANG_DEFAULT), reinterpret_cast<LPWSTR>(&raw), 0, nullptr);
  std::wstring message;
  if (raw && length) {
    message.assign(raw, raw + length);
    while (!message.empty() && (message.back() == L'\r' || message.back() == L'\n'
                                || message.back() == L' '))
      message.pop_back();
  }
  if (raw) LocalFree(raw);
  if (message.empty()) message = L"Windows error " + std::to_wstring(code);
  return message;
}

std::string jsonQuoteUtf8(const std::string& value) {
  std::string result = "\"";
  for (const unsigned char c : value) {
    switch (c) {
      case '"': result += "\\\""; break;
      case '\\': result += "\\\\"; break;
      case '\b': result += "\\b"; break;
      case '\f': result += "\\f"; break;
      case '\n': result += "\\n"; break;
      case '\r': result += "\\r"; break;
      case '\t': result += "\\t"; break;
      default:
        if (c < 0x20) {
          char escaped[7];
          std::snprintf(escaped, sizeof(escaped), "\\u%04x", unsigned(c));
          result += escaped;
        } else {
          result += char(c);
        }
    }
  }
  result += "\"";
  return result;
}

std::string jsonQuote(const std::wstring& text) {
  return jsonQuoteUtf8(wideToUtf8(text));
}

std::string isoUtcNow() {
  SYSTEMTIME time{};
  GetSystemTime(&time);
  char text[40];
  std::snprintf(text, sizeof(text), "%04u-%02u-%02uT%02u:%02u:%02u.%03uZ",
    unsigned(time.wYear), unsigned(time.wMonth), unsigned(time.wDay),
    unsigned(time.wHour), unsigned(time.wMinute), unsigned(time.wSecond),
    unsigned(time.wMilliseconds));
  return text;
}

bool writeUtf8Atomic(const std::wstring& path, const std::string& contents, std::wstring& error) {
  const std::wstring temporary = path + L".tmp";
  HANDLE file = CreateFileW(temporary.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS,
                            FILE_ATTRIBUTE_NORMAL, nullptr);
  if (file == INVALID_HANDLE_VALUE) {
    error = L"Could not create " + path + L": " + win32Error(GetLastError());
    return false;
  }
  size_t offset = 0;
  bool ok = true;
  while (offset < contents.size()) {
    const DWORD want = DWORD(std::min<size_t>(contents.size() - offset, 1u << 20));
    DWORD written = 0;
    if (!WriteFile(file, contents.data() + offset, want, &written, nullptr) || written == 0) {
      error = L"Could not write " + path + L": " + win32Error(GetLastError());
      ok = false;
      break;
    }
    offset += written;
  }
  if (ok && !FlushFileBuffers(file)) {
    error = L"Could not flush " + path + L": " + win32Error(GetLastError());
    ok = false;
  }
  CloseHandle(file);
  if (!ok) {
    DeleteFileW(temporary.c_str());
    return false;
  }
  if (!MoveFileExW(temporary.c_str(), path.c_str(),
                   MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
    error = L"Could not replace " + path + L": " + win32Error(GetLastError());
    DeleteFileW(temporary.c_str());
    return false;
  }
  return true;
}

bool appendLine(HANDLE file, const std::string& line, std::wstring& error) {
  size_t offset = 0;
  while (offset < line.size()) {
    const DWORD want = DWORD(std::min<size_t>(line.size() - offset, 1u << 20));
    DWORD written = 0;
    if (!WriteFile(file, line.data() + offset, want, &written, nullptr) || written == 0) {
      error = L"Could not append capture evidence: " + win32Error(GetLastError());
      return false;
    }
    offset += written;
  }
  if (!FlushFileBuffers(file)) {
    error = L"Could not flush capture evidence: " + win32Error(GetLastError());
    return false;
  }
  return true;
}

bool findPngEncoder(CLSID& encoder) {
  UINT count = 0, bytes = 0;
  if (GetImageEncodersSize(&count, &bytes) != Ok || !bytes) return false;
  std::vector<BYTE> buffer(bytes);
  auto* info = reinterpret_cast<ImageCodecInfo*>(buffer.data());
  if (GetImageEncoders(count, bytes, info) != Ok) return false;
  for (UINT i = 0; i < count; ++i) {
    if (std::wcscmp(info[i].MimeType, L"image/png") == 0) {
      encoder = info[i].Clsid;
      return true;
    }
  }
  return false;
}

std::wstring sourceName(CaptureSource source) {
  return source == CaptureSource::SyntheticSelfTest ? L"synthetic-self-test" : L"local-screen-region";
}

std::wstring sessionId() {
  SYSTEMTIME time{};
  GetSystemTime(&time);
  GUID guid{};
  unsigned randomPart = 0;
  if (CoCreateGuid(&guid) == S_OK) randomPart = unsigned(guid.Data1);
  else randomPart = unsigned((GetTickCount64() ^ GetCurrentProcessId()) & 0xffffffffULL);
  wchar_t id[80];
  std::swprintf(id, sizeof(id) / sizeof(id[0]), L"capture-%04u%02u%02uT%02u%02u%02uZ-%08X",
    unsigned(time.wYear), unsigned(time.wMonth), unsigned(time.wDay),
    unsigned(time.wHour), unsigned(time.wMinute), unsigned(time.wSecond), randomPart);
  return id;
}

} // namespace

bool validateCaptureRegion(const CaptureRegion& region, std::wstring& error) {
  if (region.x < -kMaxCaptureCoordinate || region.x > kMaxCaptureCoordinate
      || region.y < -kMaxCaptureCoordinate || region.y > kMaxCaptureCoordinate) {
    error = L"Capture region position is out of range.";
    return false;
  }
  if (region.width < kMinCaptureSize || region.height < kMinCaptureSize) {
    error = L"Capture region must be at least " + std::to_wstring(kMinCaptureSize)
          + L" by " + std::to_wstring(kMinCaptureSize) + L" pixels.";
    return false;
  }
  if (region.width > kMaxCaptureDimension || region.height > kMaxCaptureDimension) {
    error = L"Capture region is too large.";
    return false;
  }
  if (static_cast<long long>(region.width) * region.height > kMaxCapturePixels) {
    error = L"Capture region has too many pixels.";
    return false;
  }
  const long long right = static_cast<long long>(region.x) + region.width;
  const long long bottom = static_cast<long long>(region.y) + region.height;
  if (right > kMaxCaptureCoordinate * 2LL || bottom > kMaxCaptureCoordinate * 2LL) {
    error = L"Capture region position is out of range.";
    return false;
  }
  return true;
}

bool captureRegionFitsVirtualScreen(const CaptureRegion& region, std::wstring& error) {
  if (!validateCaptureRegion(region, error)) return false;
  const int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
  const int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
  const int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
  const int vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
  if (vw <= 0 || vh <= 0) {
    error = L"Windows did not report an available desktop.";
    return false;
  }
  const long long left = region.x;
  const long long top = region.y;
  const long long right = left + region.width;
  const long long bottom = top + region.height;
  if (left < vx || top < vy || right > static_cast<long long>(vx) + vw
      || bottom > static_cast<long long>(vy) + vh) {
    error = L"The capture region is outside the current desktop. Select it again.";
    return false;
  }
  return true;
}

std::string captureRegionJson(const CaptureRegion& region) {
  std::ostringstream json;
  json << "{\"schema\":\"deuterium-capture-region-v1\",\"x\":" << region.x
       << ",\"y\":" << region.y << ",\"width\":" << region.width
       << ",\"height\":" << region.height << "}\n";
  return json.str();
}

bool writeCaptureRegionFile(const std::wstring& path, const CaptureRegion& region,
                            std::wstring& error) {
  if (path.empty()) { error = L"Missing capture-region output path."; return false; }
  if (!validateCaptureRegion(region, error)) return false;
  return writeUtf8Atomic(path, captureRegionJson(region), error);
}

CaptureSession::CaptureSession(std::wstring root, CaptureRegion region, int intervalMs,
                               CaptureSource source)
  : root_(std::move(root)), region_(region), intervalMs_(intervalMs), source_(source) {}

CaptureSession::~CaptureSession() {
  if (frameLog_ != INVALID_HANDLE_VALUE) CloseHandle(frameLog_);
}

uint64_t CaptureSession::elapsedMs() const {
  if (!active_ || startTick_ == 0) return 0;
  const uint64_t now = GetTickCount64();
  return now >= startTick_ ? now - startTick_ : 0;
}

bool CaptureSession::ensurePngEncoder(std::wstring& error) {
  if (pngEncoderReady_) return true;
  if (!findPngEncoder(pngEncoder_)) {
    error = L"Windows did not provide a PNG encoder.";
    return false;
  }
  pngEncoderReady_ = true;
  return true;
}

bool CaptureSession::writeManifest(const std::string& status, const std::wstring& failure,
                                   const std::string& endedAtUtc, std::wstring& error) {
  std::ostringstream json;
  json << "{\n"
       << "  \"schema\": \"deuterium-capture-session-v1\",\n"
       << "  \"id\": " << jsonQuote(id_) << ",\n"
       << "  \"status\": " << jsonQuoteUtf8(status) << ",\n"
       << "  \"startedAtUtc\": " << jsonQuoteUtf8(startedAtUtc_) << ",\n"
       << "  \"endedAtUtc\": " << (endedAtUtc.empty() ? "null" : jsonQuoteUtf8(endedAtUtc)) << ",\n"
       << "  \"region\": {\"x\":" << region_.x << ",\"y\":" << region_.y
       << ",\"width\":" << region_.width << ",\"height\":" << region_.height << "},\n"
       << "  \"intervalMs\": " << intervalMs_ << ",\n"
       << "  \"frameCount\": " << frameCount_ << ",\n"
       << "  \"sampleCount\": " << sampleCount_ << ",\n"
       << "  \"framesFile\": \"frames.jsonl\",\n"
       << "  \"source\": " << jsonQuote(sourceName(source_)) << ",\n"
       << "  \"analysis\": \"not-run\",\n"
       << "  \"failure\": " << (failure.empty() ? "null" : jsonQuote(failure)) << "\n"
       << "}\n";
  return writeUtf8Atomic(directory_ + L"\\session.json", json.str(), error);
}

bool CaptureSession::start(std::wstring& error) {
  if (active_) { error = L"Capture is already active."; return false; }
  if (!validateCaptureRegion(region_, error)) return false;
  if (root_.empty() || root_.size() > 1024 || !std::filesystem::path(root_).is_absolute()) {
    error = L"Capture storage must be an absolute local directory.";
    return false;
  }
  if (intervalMs_ < kMinCaptureIntervalMs || intervalMs_ > kMaxCaptureIntervalMs) {
    error = L"Capture interval must be between " + std::to_wstring(kMinCaptureIntervalMs)
          + L" and " + std::to_wstring(kMaxCaptureIntervalMs) + L" ms.";
    return false;
  }
  if (!ensurePngEncoder(error)) return false;

  std::error_code ec;
  std::filesystem::create_directories(std::filesystem::path(root_), ec);
  if (ec) {
    error = L"Could not create capture storage: " + win32Error(DWORD(ec.value()));
    return false;
  }

  // The directory is the session's exclusive claim. Never reuse an existing
  // session directory, even if a random identifier collides.
  const DWORD access = GENERIC_WRITE;
  const DWORD share = FILE_SHARE_READ;
  for (int attempt = 0; attempt < 8; ++attempt) {
    id_ = sessionId();
    directory_ = (std::filesystem::path(root_) / id_).wstring();
    if (CreateDirectoryW(directory_.c_str(), nullptr)) break;
    if (GetLastError() != ERROR_ALREADY_EXISTS) {
      error = L"Could not create capture session: " + win32Error(GetLastError());
      return false;
    }
    id_.clear();
    directory_.clear();
  }
  if (directory_.empty()) {
    error = L"Could not allocate a unique capture session directory.";
    return false;
  }

  const std::wstring logPath = directory_ + L"\\frames.jsonl";
  frameLog_ = CreateFileW(logPath.c_str(), access, share, nullptr, CREATE_ALWAYS,
                          FILE_ATTRIBUTE_NORMAL, nullptr);
  if (frameLog_ == INVALID_HANDLE_VALUE) {
    error = L"Could not create capture frame log: " + win32Error(GetLastError());
    std::filesystem::remove_all(directory_, ec);
    id_.clear();
    directory_.clear();
    return false;
  }

  startTick_ = GetTickCount64();
  startedAtUtc_ = isoUtcNow();
  sampleCount_ = 0;
  frameCount_ = 0;
  previousPixels_.clear();
  active_ = true;
  if (!writeManifest("recording", L"", "", error)) {
    active_ = false;
    CloseHandle(frameLog_);
    frameLog_ = INVALID_HANDLE_VALUE;
    std::filesystem::remove_all(directory_, ec);
    id_.clear();
    directory_.clear();
    return false;
  }
  return true;
}

bool CaptureSession::acceptSample(const BYTE* bgraPixels, std::wstring& error) {
  if (!active_) { error = L"Capture session is not active."; return false; }
  if (!bgraPixels) { error = L"Capture sample has no pixels."; return false; }
  const size_t width = size_t(region_.width);
  const size_t height = size_t(region_.height);
  const size_t stride = width * 4;
  if (stride / 4 != width || width > SIZE_MAX / height || stride > SIZE_MAX / height) {
    error = L"Capture region dimensions are unsafe.";
    return false;
  }
  const size_t bytes = stride * height;
  const uint64_t elapsed = startTick_ == 0 ? 0 : (GetTickCount64() >= startTick_
    ? GetTickCount64() - startTick_ : 0);
  const uint64_t nextSample = sampleCount_ + 1;
  const bool changed = previousPixels_.size() != bytes
                    || std::memcmp(previousPixels_.data(), bgraPixels, bytes) != 0;
  std::wstring frameName;
  if (changed) {
    wchar_t name[80];
    std::swprintf(name, sizeof(name) / sizeof(name[0]), L"frame-%06llu.png",
                  static_cast<unsigned long long>(frameCount_ + 1));
    frameName = name;
    const std::wstring finalPath = directory_ + L"\\" + frameName;
    const std::wstring temporaryPath = finalPath + L".tmp";
    {
      Bitmap image(int(width), int(height), int(stride), PixelFormat32bppRGB,
                   const_cast<BYTE*>(bgraPixels));
      if (image.GetLastStatus() != Ok) {
        error = L"Could not read the captured frame.";
        return false;
      }
      if (image.Save(temporaryPath.c_str(), &pngEncoder_, nullptr) != Ok) {
        DeleteFileW(temporaryPath.c_str());
        error = L"Could not encode a capture frame as PNG.";
        return false;
      }
    }
    if (!MoveFileExW(temporaryPath.c_str(), finalPath.c_str(), MOVEFILE_WRITE_THROUGH)) {
      error = L"Could not save capture frame: " + win32Error(GetLastError());
      DeleteFileW(temporaryPath.c_str());
      return false;
    }
    ++frameCount_;
    previousPixels_.assign(reinterpret_cast<const char*>(bgraPixels), bytes);
  }

  const std::string atUtc = isoUtcNow();
  std::ostringstream line;
  line << "{\"sample\":" << nextSample << ",\"file\":"
       << (changed ? jsonQuote(frameName) : "null")
       << ",\"offsetMs\":" << elapsed << ",\"atUtc\":" << jsonQuoteUtf8(atUtc)
       << "}\n";
  if (!appendLine(frameLog_, line.str(), error)) return false;
  ++sampleCount_;
  return true;
}

bool CaptureSession::stop(bool failed, const std::wstring& failure, std::wstring& error) {
  if (!active_) { error = L"Capture session is not active."; return false; }
  active_ = false;
  std::wstring effectiveFailure = failure;
  bool ok = true;
  if (frameLog_ != INVALID_HANDLE_VALUE) {
    if (!FlushFileBuffers(frameLog_)) {
      if (effectiveFailure.empty()) effectiveFailure = L"Could not flush capture evidence: " + win32Error(GetLastError());
      ok = false;
    }
    CloseHandle(frameLog_);
    frameLog_ = INVALID_HANDLE_VALUE;
  }
  const std::string status = (failed || !effectiveFailure.empty()) ? "failed" : "complete";
  const std::string ended = isoUtcNow();
  if (!writeManifest(status, effectiveFailure, ended, error)) ok = false;
  previousPixels_.clear();
  return ok;
}

} // namespace deuterium
