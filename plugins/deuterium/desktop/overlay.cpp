// SPDX-License-Identifier: GPL-3.0-only
// Deuterium desktop-companion overlay.
// Native Win32/GDI+ presentation plus explicit, local screen-region capture.
// There is no network access, engine analysis, board recognition, move
// recommendation or automated move execution in this file.
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <windowsx.h>
#include <objidl.h>
#include <gdiplus.h>
#include <shellapi.h>
#include "capture.hpp"
#include <algorithm>
#include <cerrno>
#include <cmath>
#include <cstdio>
#include <cwchar>
#include <filesystem>
#include <memory>
#include <string>
#include <vector>

using namespace Gdiplus;
using namespace deuterium;

namespace {

const wchar_t* kOverlayClass = L"DeuteriumCompanionOverlayWindow";
const wchar_t* kSelectorClass = L"DeuteriumCaptureRegionSelectorWindow";
const wchar_t* kOverlayTitle = L"Deuterium companion overlay";
const wchar_t* kCaptureTitle = L"Deuterium capture region selection";
const UINT_PTR kSmokeTimer = 1;
const UINT_PTR kCaptureTimer = 2;
const UINT_PTR kIndicatorTimer = 3;
const int kPlaceholderWidth = 300;
const int kPlaceholderHeight = 170;

struct Options {
  std::wstring asset;
  bool hasX = false, hasY = false, hasMonitor = false;
  int x = 0, y = 0, monitor = 0;
  float opacity = 1.0f;
  float scale = 1.0f;
  int smokeMs = 0;
  bool selfTest = false;
  std::wstring selfTestPath;
  bool selectRegion = false;
  std::wstring selectRegionPath;
  bool captureSelfTest = false;
  std::wstring captureSelfTestRoot;
  bool hasCaptureRoot = false;
  std::wstring captureRoot;
  bool hasCaptureRect = false;
  CaptureRegion captureRect;
  bool hasCaptureInterval = false;
  int captureIntervalMs = kDefaultCaptureIntervalMs;
  bool help = false;
};

struct MonitorInfo {
  RECT work{};
};

struct WindowState {
  bool mouseDown = false;
  bool dragging = false;
  POINT dragOffset{0, 0};
};

struct OverlayRuntime {
  HWND window = nullptr;
  std::unique_ptr<Bitmap> asset;
  std::wstring baseTitle;
  float opacity = 1.0f;
  int width = 0, height = 0, posX = 0, posY = 0;
  HDC memDC = nullptr;
  HBITMAP dib = nullptr;
  HGDIOBJ oldBitmap = nullptr;
  BYTE* pixels = nullptr;
  HDC grabDC = nullptr;
  HBITMAP grabDib = nullptr;
  HGDIOBJ grabOldBitmap = nullptr;
  BYTE* grabPixels = nullptr;
  int grabWidth = 0, grabHeight = 0;
  bool captureConfigured = false;
  bool hasCaptureRegion = false;
  CaptureRegion captureRegion;
  std::wstring captureRoot;
  int captureIntervalMs = kDefaultCaptureIntervalMs;
  std::unique_ptr<CaptureSession> session;
  bool capturePaused = false;
};

struct RegionSelectorState {
  bool dragging = false;
  bool hasHint = false;
  POINT start{0, 0};
  POINT current{0, 0};
  int virtualX = 0, virtualY = 0, virtualWidth = 0, virtualHeight = 0;
  std::wstring hint;
  std::wstring path;
  HDC bufferDC = nullptr;
  HBITMAP bufferBitmap = nullptr;
  HGDIOBJ bufferOldBitmap = nullptr;
  int bufferWidth = 0, bufferHeight = 0;
};

ULONG_PTR gGdiplusToken = 0;
HINSTANCE gInstance = nullptr;
WindowState gWindowState;
OverlayRuntime gOverlay;
RegionSelectorState gSelector;
int gSelectorResult = 1;
std::wstring gSelectorError;

void showError(const std::wstring& message) {
  MessageBoxW(nullptr, message.c_str(), L"Deuterium companion", MB_OK | MB_ICONERROR);
}

void usage() {
  fwprintf(stderr, L"Deuterium companion overlay\n"
    L"  deuterium-overlay.exe [--asset PATH.png] [--x N --y N] [--monitor N]\n"
    L"                         [--opacity 0.2..1.0] [--scale 0.1..4.0]\n"
    L"                         [--capture-root DIR] [--capture-rect X,Y,W,H]\n"
    L"                         [--capture-interval-ms 250..10000]\n"
    L"                         [--self-test OUT.png] [--smoke-ms N]\n"
    L"  deuterium-overlay.exe --select-region OUT.json\n"
    L"  deuterium-overlay.exe --capture-self-test ROOT\n"
    L"Left-drag moves the overlay. Left-click starts/stops capture.\n"
    L"Right-click opens capture and Exit controls.\n"
    L"Capture only writes local files and never analyses or uploads them.\n");
}

bool parseInt(const std::wstring& text, int& value) {
  if (text.empty()) return false;
  wchar_t* end = nullptr;
  errno = 0;
  long long parsed = wcstoll(text.c_str(), &end, 10);
  if (errno || !end || *end != L'\0' || parsed < INT_MIN || parsed > INT_MAX) return false;
  value = int(parsed);
  return true;
}

bool parseFloatValue(const std::wstring& text, float& value) {
  if (text.empty()) return false;
  wchar_t* end = nullptr;
  errno = 0;
  double parsed = wcstod(text.c_str(), &end);
  if (errno || !end || *end != L'\0' || !std::isfinite(parsed)) return false;
  value = float(parsed);
  return true;
}

bool parseCaptureRect(const std::wstring& text, CaptureRegion& region) {
  std::vector<std::wstring> parts;
  size_t start = 0;
  while (true) {
    const size_t comma = text.find(L',', start);
    if (comma == std::wstring::npos) {
      parts.push_back(text.substr(start));
      break;
    }
    parts.push_back(text.substr(start, comma - start));
    start = comma + 1;
  }
  if (parts.size() != 4) return false;
  int values[4] = {0, 0, 0, 0};
  for (size_t i = 0; i < 4; ++i)
    if (!parseInt(parts[i], values[i])) return false;
  region.x = values[0];
  region.y = values[1];
  region.width = values[2];
  region.height = values[3];
  return true;
}

bool parseOptions(int argc, wchar_t** argv, Options& options, std::wstring& error) {
  for (int i = 1; i < argc; ++i) {
    std::wstring arg = argv[i];
    auto needValue = [&](std::wstring& out) -> bool {
      if (i + 1 >= argc) { error = L"Missing value for " + arg; return false; }
      out = argv[++i];
      return true;
    };
    if (arg == L"--help") {
      options.help = true;
    } else if (arg == L"--asset") {
      if (!needValue(options.asset)) return false;
    } else if (arg == L"--x") {
      std::wstring value;
      if (!needValue(value) || !parseInt(value, options.x)) { error = L"Invalid --x"; return false; }
      options.hasX = true;
    } else if (arg == L"--y") {
      std::wstring value;
      if (!needValue(value) || !parseInt(value, options.y)) { error = L"Invalid --y"; return false; }
      options.hasY = true;
    } else if (arg == L"--monitor") {
      std::wstring value;
      if (!needValue(value) || !parseInt(value, options.monitor) || options.monitor < 1) {
        error = L"Invalid --monitor (1-based monitor index)"; return false;
      }
      options.hasMonitor = true;
    } else if (arg == L"--opacity") {
      std::wstring value;
      if (!needValue(value) || !parseFloatValue(value, options.opacity)
          || options.opacity < 0.2f || options.opacity > 1.0f) {
        error = L"--opacity must be in 0.2..1.0"; return false;
      }
    } else if (arg == L"--scale") {
      std::wstring value;
      if (!needValue(value) || !parseFloatValue(value, options.scale)
          || options.scale < 0.1f || options.scale > 4.0f) {
        error = L"--scale must be in 0.1..4.0"; return false;
      }
    } else if (arg == L"--smoke-ms") {
      std::wstring value;
      if (!needValue(value) || !parseInt(value, options.smokeMs) || options.smokeMs < 1) {
        error = L"Invalid --smoke-ms"; return false;
      }
    } else if (arg == L"--self-test") {
      if (!needValue(options.selfTestPath) || options.selfTestPath.empty()) {
        error = L"Missing --self-test output path"; return false;
      }
      options.selfTest = true;
    } else if (arg == L"--select-region") {
      if (!needValue(options.selectRegionPath) || options.selectRegionPath.empty()) {
        error = L"Missing --select-region output path"; return false;
      }
      options.selectRegion = true;
    } else if (arg == L"--capture-self-test") {
      if (!needValue(options.captureSelfTestRoot) || options.captureSelfTestRoot.empty()) {
        error = L"Missing --capture-self-test root directory"; return false;
      }
      options.captureSelfTest = true;
    } else if (arg == L"--capture-root") {
      if (!needValue(options.captureRoot) || options.captureRoot.empty()) {
        error = L"Missing --capture-root directory"; return false;
      }
      options.hasCaptureRoot = true;
    } else if (arg == L"--capture-rect") {
      std::wstring value;
      if (!needValue(value) || !parseCaptureRect(value, options.captureRect)) {
        error = L"Invalid --capture-rect (expected X,Y,WIDTH,HEIGHT)"; return false;
      }
      options.hasCaptureRect = true;
    } else if (arg == L"--capture-interval-ms") {
      std::wstring value;
      if (!needValue(value) || !parseInt(value, options.captureIntervalMs)
          || options.captureIntervalMs < kMinCaptureIntervalMs
          || options.captureIntervalMs > kMaxCaptureIntervalMs) {
        error = L"--capture-interval-ms must be in 250..10000"; return false;
      }
      options.hasCaptureInterval = true;
    } else {
      error = L"Unknown option: " + arg;
      return false;
    }
  }
  return true;
}

bool validateModeOptions(const Options& options, std::wstring& error) {
  const int exclusive = int(options.selfTest) + int(options.selectRegion) + int(options.captureSelfTest);
  if (exclusive > 1) {
    error = L"Self-test, capture-self-test and region selection are mutually exclusive.";
    return false;
  }
  if (options.selectRegion) {
    if (!options.asset.empty() || options.hasX || options.hasY || options.hasMonitor
        || options.opacity != 1.0f || options.scale != 1.0f || options.smokeMs > 0
        || options.hasCaptureRoot || options.hasCaptureRect || options.hasCaptureInterval) {
      error = L"--select-region cannot be combined with overlay or capture options.";
      return false;
    }
  }
  if (options.captureSelfTest) {
    if (!options.asset.empty() || options.hasX || options.hasY || options.hasMonitor
        || options.opacity != 1.0f || options.scale != 1.0f || options.smokeMs > 0
        || options.hasCaptureRoot || options.hasCaptureRect || options.hasCaptureInterval) {
      error = L"--capture-self-test cannot be combined with overlay or capture options.";
      return false;
    }
    if (!std::filesystem::path(options.captureSelfTestRoot).is_absolute()) {
      error = L"--capture-self-test requires an absolute root directory.";
      return false;
    }
  }
  if (options.selfTest && (options.hasCaptureRoot || options.hasCaptureRect || options.hasCaptureInterval)) {
    error = L"--self-test cannot be combined with capture options.";
    return false;
  }
  if (options.hasCaptureInterval && !options.hasCaptureRoot) {
    error = L"--capture-interval-ms requires --capture-root.";
    return false;
  }
  if (options.hasCaptureRect && !options.hasCaptureRoot) {
    error = L"--capture-rect requires --capture-root.";
    return false;
  }
  if (options.hasCaptureRoot) {
    if (options.captureRoot.empty() || options.captureRoot.size() > 1024
        || !std::filesystem::path(options.captureRoot).is_absolute()) {
      error = L"--capture-root must be an absolute local directory.";
      return false;
    }
  }
  if (options.hasCaptureRect && !validateCaptureRegion(options.captureRect, error)) return false;
  if (options.hasCaptureInterval
      && (options.captureIntervalMs < kMinCaptureIntervalMs
          || options.captureIntervalMs > kMaxCaptureIntervalMs)) {
    error = L"--capture-interval-ms must be in 250..10000";
    return false;
  }
  return true;
}

void addRoundedRect(GraphicsPath& path, const RectF& rect, float radius) {
  const float d = radius * 2.0f;
  if (d <= 0.0f) { path.AddRectangle(rect); return; }
  path.AddArc(rect.X, rect.Y, d, d, 180.0f, 90.0f);
  path.AddArc(rect.GetRight() - d, rect.Y, d, d, 270.0f, 90.0f);
  path.AddArc(rect.GetRight() - d, rect.GetBottom() - d, d, d, 0.0f, 90.0f);
  path.AddArc(rect.X, rect.GetBottom() - d, d, d, 90.0f, 90.0f);
  path.CloseFigure();
}

void drawPlaceholder(Graphics& graphics, int width, int height) {
  const float margin = std::max(2.0f, height * 0.02f);
  const float radius = std::max(8.0f, height * 0.11f);
  RectF panel(margin, margin, width - margin * 2.0f, height - margin * 2.0f);
  GraphicsPath shape;
  addRoundedRect(shape, panel, radius);
  SolidBrush fill(Color(214, 29, 31, 36));
  graphics.FillPath(&fill, &shape);
  Pen border(Color(235, 198, 198, 202), std::max(1.0f, height * 0.012f));
  graphics.DrawPath(&border, &shape);

  FontFamily segoe(L"Segoe UI");
  const FontFamily* family = &segoe;
  if (segoe.GetLastStatus() != Ok) family = FontFamily::GenericSansSerif();
  Font title(family, std::max(9.0f, height * 0.105f), FontStyleBold, UnitPixel);
  Font subtitle(family, std::max(7.0f, height * 0.072f), FontStyleRegular, UnitPixel);
  Font hint(family, std::max(6.0f, height * 0.052f), FontStyleRegular, UnitPixel);
  SolidBrush light(Color(255, 236, 236, 238));
  SolidBrush dim(Color(210, 200, 200, 204));
  StringFormat centered;
  centered.SetAlignment(StringAlignmentCenter);
  centered.SetLineAlignment(StringAlignmentCenter);

  RectF titleRect(0.0f, height * 0.17f, float(width), height * 0.22f);
  RectF subtitleRect(0.0f, height * 0.39f, float(width), height * 0.16f);
  RectF hintRect(0.0f, height * 0.62f, float(width), height * 0.18f);
  graphics.DrawString(L"DEUTERIUM COMPANION", -1, &title, titleRect, &centered, &light);
  graphics.DrawString(L"OVERLAY PLACEHOLDER", -1, &subtitle, subtitleRect, &centered, &light);
  graphics.DrawString(L"owner art pending  |  drag to move  |  click starts capture",
    -1, &hint, hintRect, &centered, &dim);
}

void drawCaptureBadge(Graphics& graphics, int width, int height) {
  if (!gOverlay.session) return;
  const unsigned long long seconds = static_cast<unsigned long long>(gOverlay.session->elapsedMs() / 1000);
  wchar_t text[64];
  std::swprintf(text, sizeof(text) / sizeof(text[0]), L"REC %llu:%02llu",
                seconds / 60, seconds % 60);

  const float margin = std::clamp(std::min(width, height) * 0.035f, 4.0f, 12.0f);
  float fontPixels = std::clamp(height * 0.095f, 10.0f, 18.0f);
  if (fontPixels > width * 0.22f) fontPixels = std::max(8.0f, width * 0.22f);
  wchar_t clipped[64];
  std::wcsncpy(clipped, text, sizeof(clipped) / sizeof(clipped[0]) - 1);
  clipped[sizeof(clipped) / sizeof(clipped[0]) - 1] = L'\0';

  FontFamily segoe(L"Segoe UI");
  const FontFamily* family = &segoe;
  if (segoe.GetLastStatus() != Ok) family = FontFamily::GenericSansSerif();
  Font font(family, fontPixels, FontStyleBold, UnitPixel);
  SolidBrush white(Color(255, 255, 255, 255));
  StringFormat format;
  format.SetAlignment(StringAlignmentNear);
  format.SetLineAlignment(StringAlignmentCenter);
  format.SetFormatFlags(StringFormatFlagsNoWrap);
  format.SetTrimming(StringTrimmingEllipsisCharacter);
  RectF measured;
  graphics.MeasureString(clipped, -1, &font, RectF(0, 0, float(width) * 3.0f, float(height)), &format, &measured);

  const float paddingX = std::max(6.0f, fontPixels * 0.5f);
  const float badgeHeight = std::min(float(height) - margin * 2.0f, fontPixels + 8.0f);
  const float availableWidth = std::max(8.0f, float(width) - margin * 2.0f);
  const float badgeWidth = std::min(availableWidth, measured.Width + paddingX * 2.0f);
  if (badgeHeight < 4.0f || badgeWidth < 4.0f) return;
  RectF badge(margin, margin, badgeWidth, badgeHeight);
  GraphicsPath shape;
  addRoundedRect(shape, badge, std::min(7.0f, badgeHeight * 0.3f));
  SolidBrush background(Color(238, 72, 16, 20));
  graphics.FillPath(&background, &shape);
  Pen border(Color(255, 255, 112, 112), 1.0f);
  graphics.DrawPath(&border, &shape);

  const float dotSize = std::max(4.0f, fontPixels * 0.32f);
  const float textX = margin + paddingX * 0.75f + dotSize + 4.0f;
  RectF textRect(textX, margin, std::max(0.0f, badgeWidth - (textX - margin) - 4.0f), badgeHeight);
  if (textRect.Width > 1.0f)
    graphics.DrawString(clipped, -1, &font, textRect, &format, &white);
  SolidBrush dot(Color(255, 255, 110, 110));
  graphics.FillEllipse(&dot, margin + paddingX * 0.75f,
    margin + (badgeHeight - dotSize) * 0.5f, dotSize, dotSize);
}

void drawContent(Graphics& graphics, int width, int height) {
  graphics.SetSmoothingMode(SmoothingModeAntiAlias);
  graphics.SetInterpolationMode(InterpolationModeHighQualityBicubic);
  graphics.SetPixelOffsetMode(PixelOffsetModeHighQuality);
  graphics.SetTextRenderingHint(TextRenderingHintAntiAlias);
  graphics.Clear(Color(0, 0, 0, 0));
  if (gOverlay.asset) {
    graphics.DrawImage(gOverlay.asset.get(), RectF(0.0f, 0.0f, float(width), float(height)),
      0, 0, gOverlay.asset->GetWidth(), gOverlay.asset->GetHeight(), UnitPixel);
  } else {
    drawPlaceholder(graphics, width, height);
  }
  drawCaptureBadge(graphics, width, height);
}

bool pngEncoder(CLSID& encoder) {
  UINT count = 0, bytes = 0;
  if (GetImageEncodersSize(&count, &bytes) != Ok || !bytes) return false;
  std::vector<BYTE> buffer(bytes);
  auto* info = reinterpret_cast<ImageCodecInfo*>(buffer.data());
  if (GetImageEncoders(count, bytes, info) != Ok) return false;
  for (UINT i = 0; i < count; ++i) {
    if (std::wcscmp(info[i].MimeType, L"image/png") == 0) { encoder = info[i].Clsid; return true; }
  }
  return false;
}

bool savePng(Bitmap& bitmap, const std::wstring& path) {
  CLSID encoder{};
  if (!pngEncoder(encoder)) return false;
  return bitmap.Save(path.c_str(), &encoder, nullptr) == Ok;
}

bool loadAsset(const Options& options, std::unique_ptr<Bitmap>& asset, int& width, int& height) {
  if (options.asset.empty()) {
    width = std::max(1, int(std::lround(kPlaceholderWidth * options.scale)));
    height = std::max(1, int(std::lround(kPlaceholderHeight * options.scale)));
    return true;
  }
  const DWORD attributes = GetFileAttributesW(options.asset.c_str());
  if (attributes == INVALID_FILE_ATTRIBUTES || (attributes & FILE_ATTRIBUTE_DIRECTORY) != 0) return false;
  asset.reset(Bitmap::FromFile(options.asset.c_str(), FALSE));
  if (!asset || asset->GetLastStatus() != Ok) { asset.reset(); return false; }
  const int nativeWidth = int(asset->GetWidth());
  const int nativeHeight = int(asset->GetHeight());
  if (nativeWidth <= 0 || nativeHeight <= 0) { asset.reset(); return false; }
  width = std::max(1, int(std::lround(nativeWidth * options.scale)));
  height = std::max(1, int(std::lround(nativeHeight * options.scale)));
  if (width > 8192 || height > 8192
      || static_cast<long long>(width) * height > 32LL * 1024 * 1024) {
    asset.reset();
    return false;
  }
  return true;
}

std::vector<MonitorInfo> monitors() {
  std::vector<MonitorInfo> list;
  EnumDisplayMonitors(nullptr, nullptr, [](HMONITOR handle, HDC, LPRECT, LPARAM data) -> BOOL {
    auto* result = reinterpret_cast<std::vector<MonitorInfo>*>(data);
    MONITORINFO info{};
    info.cbSize = sizeof(info);
    if (GetMonitorInfoW(handle, &info)) {
      MonitorInfo item;
      item.work = info.rcWork;
      result->push_back(item);
    }
    return TRUE;
  }, reinterpret_cast<LPARAM>(&list));
  std::sort(list.begin(), list.end(), [](const MonitorInfo& a, const MonitorInfo& b) {
    if (a.work.left != b.work.left) return a.work.left < b.work.left;
    if (a.work.top != b.work.top) return a.work.top < b.work.top;
    if (a.work.right != b.work.right) return a.work.right < b.work.right;
    return a.work.bottom < b.work.bottom;
  });
  return list;
}

void clampPosition(int& x, int& y, int width, int height) {
  const int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
  const int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
  const int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
  const int vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
  x = std::clamp(x, vx, vx + std::max(0, vw - width));
  y = std::clamp(y, vy, vy + std::max(0, vh - height));
}

void initialPosition(const Options& options, int width, int height, int& x, int& y) {
  const int margin = std::max(8, std::min(width, height) / 8);
  if (options.hasX) x = options.x;
  if (options.hasY) y = options.y;
  if (!options.hasX || !options.hasY) {
    RECT work{};
    const auto list = monitors();
    if (options.hasMonitor) {
      if (options.monitor < 1 || size_t(options.monitor) > list.size()) return;
      work = list[size_t(options.monitor - 1)].work;
    } else {
      POINT origin{0, 0};
      HMONITOR primary = MonitorFromPoint(origin, MONITOR_DEFAULTTOPRIMARY);
      MONITORINFO info{};
      info.cbSize = sizeof(info);
      if (primary && GetMonitorInfoW(primary, &info)) work = info.rcWork;
    }
    if (!options.hasX) x = work.right - width - margin;
    if (!options.hasY) y = work.bottom - height - margin;
  }
  clampPosition(x, y, width, height);
}

bool ensureOverlaySurface(int width, int height) {
  if (gOverlay.memDC && gOverlay.dib && gOverlay.width == width && gOverlay.height == height)
    return true;
  if (gOverlay.memDC) {
    if (gOverlay.oldBitmap) SelectObject(gOverlay.memDC, gOverlay.oldBitmap);
    DeleteDC(gOverlay.memDC);
    gOverlay.memDC = nullptr;
    gOverlay.oldBitmap = nullptr;
  }
  if (gOverlay.dib) { DeleteObject(gOverlay.dib); gOverlay.dib = nullptr; gOverlay.pixels = nullptr; }
  HDC screen = GetDC(nullptr);
  if (!screen) return false;
  BITMAPINFO info{};
  info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  info.bmiHeader.biWidth = width;
  info.bmiHeader.biHeight = -height;
  info.bmiHeader.biPlanes = 1;
  info.bmiHeader.biBitCount = 32;
  info.bmiHeader.biCompression = BI_RGB;
  gOverlay.dib = CreateDIBSection(screen, &info, DIB_RGB_COLORS,
    reinterpret_cast<void**>(&gOverlay.pixels), nullptr, 0);
  if (!gOverlay.dib || !gOverlay.pixels) { ReleaseDC(nullptr, screen); return false; }
  gOverlay.memDC = CreateCompatibleDC(screen);
  if (!gOverlay.memDC) { ReleaseDC(nullptr, screen); return false; }
  gOverlay.oldBitmap = SelectObject(gOverlay.memDC, gOverlay.dib);
  ReleaseDC(nullptr, screen);
  gOverlay.width = width;
  gOverlay.height = height;
  return true;
}

void releaseOverlaySurface() {
  if (gOverlay.memDC) {
    if (gOverlay.oldBitmap) SelectObject(gOverlay.memDC, gOverlay.oldBitmap);
    DeleteDC(gOverlay.memDC);
  }
  if (gOverlay.dib) DeleteObject(gOverlay.dib);
  gOverlay.memDC = nullptr;
  gOverlay.oldBitmap = nullptr;
  gOverlay.dib = nullptr;
  gOverlay.pixels = nullptr;
}

void releaseGrabSurface() {
  if (gOverlay.grabDC) {
    if (gOverlay.grabOldBitmap) SelectObject(gOverlay.grabDC, gOverlay.grabOldBitmap);
    DeleteDC(gOverlay.grabDC);
  }
  if (gOverlay.grabDib) DeleteObject(gOverlay.grabDib);
  gOverlay.grabDC = nullptr;
  gOverlay.grabOldBitmap = nullptr;
  gOverlay.grabDib = nullptr;
  gOverlay.grabPixels = nullptr;
  gOverlay.grabWidth = 0;
  gOverlay.grabHeight = 0;
}

bool beginGrabSurface(const CaptureRegion& region, std::wstring& error) {
  if (gOverlay.grabDC && gOverlay.grabWidth == region.width
      && gOverlay.grabHeight == region.height && gOverlay.grabPixels) return true;
  releaseGrabSurface();
  HDC screen = GetDC(nullptr);
  if (!screen) { error = L"Could not access the desktop for capture."; return false; }
  BITMAPINFO info{};
  info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  info.bmiHeader.biWidth = region.width;
  info.bmiHeader.biHeight = -region.height;
  info.bmiHeader.biPlanes = 1;
  info.bmiHeader.biBitCount = 32;
  info.bmiHeader.biCompression = BI_RGB;
  gOverlay.grabDib = CreateDIBSection(screen, &info, DIB_RGB_COLORS,
    reinterpret_cast<void**>(&gOverlay.grabPixels), nullptr, 0);
  if (!gOverlay.grabDib || !gOverlay.grabPixels) {
    ReleaseDC(nullptr, screen);
    releaseGrabSurface();
    error = L"Could not allocate a capture buffer.";
    return false;
  }
  gOverlay.grabDC = CreateCompatibleDC(screen);
  if (!gOverlay.grabDC) {
    ReleaseDC(nullptr, screen);
    releaseGrabSurface();
    error = L"Could not prepare screen capture.";
    return false;
  }
  gOverlay.grabOldBitmap = SelectObject(gOverlay.grabDC, gOverlay.grabDib);
  gOverlay.grabWidth = region.width;
  gOverlay.grabHeight = region.height;
  ReleaseDC(nullptr, screen);
  return true;
}

bool paintOverlay() {
  if (!gOverlay.window || !gOverlay.memDC || !gOverlay.pixels) return false;
  {
    Bitmap surface(gOverlay.width, gOverlay.height, gOverlay.width * 4,
                   PixelFormat32bppPARGB, gOverlay.pixels);
    if (surface.GetLastStatus() != Ok) return false;
    Graphics graphics(&surface);
    drawContent(graphics, gOverlay.width, gOverlay.height);
  }
  POINT destination{gOverlay.posX, gOverlay.posY};
  SIZE size{gOverlay.width, gOverlay.height};
  POINT source{0, 0};
  BLENDFUNCTION blend{AC_SRC_OVER, 0,
    BYTE(std::clamp(int(std::lround(gOverlay.opacity * 255.0f)), 0, 255)), AC_SRC_ALPHA};
  HDC screen = GetDC(nullptr);
  if (!screen) return false;
  const BOOL result = UpdateLayeredWindow(gOverlay.window, screen, &destination, &size,
    gOverlay.memDC, &source, 0, &blend, ULW_ALPHA);
  ReleaseDC(nullptr, screen);
  return result != FALSE;
}

void moveWindowTo(HWND window, int x, int y) {
  gOverlay.posX = x;
  gOverlay.posY = y;
  SetWindowPos(window, HWND_TOPMOST, x, y, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE);
}

bool windowIntersectsCapture(const RECT& window, const CaptureRegion& region) {
  const long long left = std::max<long long>(window.left, region.x);
  const long long top = std::max<long long>(window.top, region.y);
  const long long right = std::min<long long>(window.right, static_cast<long long>(region.x) + region.width);
  const long long bottom = std::min<long long>(window.bottom, static_cast<long long>(region.y) + region.height);
  return left < right && top < bottom;
}

bool overlayOverlapsCapture(const CaptureRegion& region) {
  RECT bounds{};
  if (!gOverlay.window || !GetWindowRect(gOverlay.window, &bounds)) return true;
  return windowIntersectsCapture(bounds, region);
}

void updateOverlayTitle() {
  if (!gOverlay.window) return;
  std::wstring title = gOverlay.baseTitle;
  if (gOverlay.session) title += L" - recording";
  SetWindowTextW(gOverlay.window, title.c_str());
}

bool finishCapture(bool failed, const std::wstring& failure, std::wstring& error, bool repaint = true) {
  if (!gOverlay.session) return true;
  KillTimer(gOverlay.window, kCaptureTimer);
  KillTimer(gOverlay.window, kIndicatorTimer);
  std::wstring sessionError;
  const bool stopped = gOverlay.session->stop(failed, failure, sessionError);
  gOverlay.session.reset();
  gOverlay.capturePaused = false;
  releaseGrabSurface();
  if (repaint) {
    updateOverlayTitle();
    paintOverlay();
  }
  if (!stopped) error = sessionError;
  return stopped;
}

bool captureScreenSample(std::wstring& error) {
  if (!gOverlay.session) { error = L"Capture is not active."; return false; }
  const CaptureRegion region = gOverlay.session->region();
  if (!captureRegionFitsVirtualScreen(region, error)) return false;
  if (overlayOverlapsCapture(region)) {
    error = L"The companion moved into the capture region. Recording was stopped.";
    return false;
  }
  if (!gOverlay.grabDC || !gOverlay.grabPixels) {
    error = L"Capture is not prepared.";
    return false;
  }
  HDC screen = GetDC(nullptr);
  if (!screen) { error = L"Could not access the desktop for capture."; return false; }
  const BOOL copied = BitBlt(gOverlay.grabDC, 0, 0, region.width, region.height, screen,
    region.x, region.y, SRCCOPY);
  ReleaseDC(nullptr, screen);
  if (!copied) {
    error = L"Windows could not copy the selected screen region.";
    return false;
  }
  GdiFlush();
  return gOverlay.session->acceptSample(gOverlay.grabPixels, error);
}

bool startCapture(std::wstring& error) {
  if (gOverlay.session) { error = L"Capture is already active."; return false; }
  if (!gOverlay.captureConfigured) {
    error = L"Capture is not configured. Launch the companion through Deuterium.";
    return false;
  }
  if (!gOverlay.hasCaptureRegion) {
    error = L"No capture region is selected. Run 'deuterium companion select-region', then restart the overlay.";
    return false;
  }
  if (!captureRegionFitsVirtualScreen(gOverlay.captureRegion, error)) return false;
  if (overlayOverlapsCapture(gOverlay.captureRegion)) {
    error = L"Move the companion outside the selected capture region before recording.";
    return false;
  }
  if (!beginGrabSurface(gOverlay.captureRegion, error)) return false;
  auto session = std::make_unique<CaptureSession>(gOverlay.captureRoot, gOverlay.captureRegion,
    gOverlay.captureIntervalMs, CaptureSource::LocalScreen);
  if (!session->start(error)) {
    releaseGrabSurface();
    return false;
  }
  gOverlay.session = std::move(session);
  gOverlay.capturePaused = false;
  updateOverlayTitle();
  if (!paintOverlay()) {
    std::wstring ignored;
    finishCapture(true, L"Could not display the recording indicator.", ignored);
    error = L"Could not display the recording indicator.";
    return false;
  }
  SetTimer(gOverlay.window, kCaptureTimer, UINT(gOverlay.captureIntervalMs), nullptr);
  SetTimer(gOverlay.window, kIndicatorTimer, 1000, nullptr);
  if (!captureScreenSample(error)) {
    std::wstring reason = error;
    std::wstring ignored;
    finishCapture(true, reason, ignored);
    error = reason;
    return false;
  }
  return true;
}

void toggleCapture() {
  std::wstring error;
  if (gOverlay.session) {
    if (!finishCapture(false, L"", error))
      showError(error.empty() ? L"Could not finalise the capture." : error);
    return;
  }
  if (!startCapture(error))
    showError(error.empty() ? L"Could not start capture." : error);
}

void openCaptureFolder() {
  if (gOverlay.captureRoot.empty()) return;
  const HINSTANCE result = ShellExecuteW(gOverlay.window, L"open", gOverlay.captureRoot.c_str(),
    nullptr, nullptr, SW_SHOWNORMAL);
  if (reinterpret_cast<INT_PTR>(result) <= 32)
    showError(L"Could not open the local capture folder.");
}

void closeOverlayNow() {
  if (gOverlay.session) {
    std::wstring error;
    if (!finishCapture(false, L"", error) && !error.empty()) showError(error);
    if (gOverlay.session) return;
  }
  DestroyWindow(gOverlay.window);
}

LRESULT CALLBACK overlayWindowProc(HWND window, UINT message, WPARAM wParam, LPARAM lParam) {
  switch (message) {
    case WM_LBUTTONDOWN: {
      POINT cursor{};
      GetCursorPos(&cursor);
      RECT bounds{};
      GetWindowRect(window, &bounds);
      gWindowState.mouseDown = true;
      gWindowState.dragging = false;
      gWindowState.dragOffset.x = cursor.x - bounds.left;
      gWindowState.dragOffset.y = cursor.y - bounds.top;
      SetCapture(window);
      return 0;
    }
    case WM_MOUSEMOVE: {
      if (gWindowState.mouseDown && (wParam & MK_LBUTTON)) {
        POINT cursor{};
        GetCursorPos(&cursor);
        const int x = cursor.x - gWindowState.dragOffset.x;
        const int y = cursor.y - gWindowState.dragOffset.y;
        if (!gWindowState.dragging) {
          RECT bounds{};
          GetWindowRect(window, &bounds);
          if (std::abs(x - bounds.left) > 2 || std::abs(y - bounds.top) > 2)
            gWindowState.dragging = true;
        }
        if (gWindowState.dragging) {
          int nx = x, ny = y;
          clampPosition(nx, ny, gOverlay.width, gOverlay.height);
          bool allowed = true;
          if (gOverlay.session && gOverlay.hasCaptureRegion) {
            const RECT proposed{nx, ny, nx + gOverlay.width, ny + gOverlay.height};
            if (windowIntersectsCapture(proposed, gOverlay.captureRegion)) allowed = false;
          }
          if (allowed) moveWindowTo(window, nx, ny);
        }
      }
      return 0;
    }
    case WM_LBUTTONUP: {
      const bool wasMouseDown = gWindowState.mouseDown;
      const bool wasDragging = gWindowState.dragging;
      if (wasMouseDown) ReleaseCapture();
      gWindowState.mouseDown = false;
      gWindowState.dragging = false;
      if (wasMouseDown && !wasDragging) toggleCapture();
      return 0;
    }
    case WM_RBUTTONUP: {
      const bool wasRecording = gOverlay.session != nullptr;
      if (wasRecording) {
        gOverlay.capturePaused = true;
        KillTimer(window, kCaptureTimer);
      }
      HMENU menu = CreatePopupMenu();
      if (!menu) {
        if (wasRecording) {
          gOverlay.capturePaused = false;
          if (gOverlay.session)
            SetTimer(window, kCaptureTimer, UINT(gOverlay.captureIntervalMs), nullptr);
        }
        return 0;
      }
      int startCommand = 0, stopCommand = 0;
      if (gOverlay.session) {
        const unsigned long long seconds = gOverlay.session->elapsedMs() / 1000;
        wchar_t header[80];
        std::swprintf(header, sizeof(header) / sizeof(header[0]), L"REC %llu:%02llu",
                      seconds / 60, seconds % 60);
        AppendMenuW(menu, MF_STRING | MF_GRAYED, 0, header);
        stopCommand = 3;
        AppendMenuW(menu, MF_STRING, stopCommand, L"Stop capture");
      } else if (gOverlay.captureConfigured && gOverlay.hasCaptureRegion) {
        startCommand = 2;
        AppendMenuW(menu, MF_STRING, startCommand, L"Start capture");
      } else if (gOverlay.captureConfigured) {
        AppendMenuW(menu, MF_STRING | MF_GRAYED, 0, L"Start capture (select region first)");
      } else {
        AppendMenuW(menu, MF_STRING | MF_GRAYED, 0, L"Capture not configured");
      }
      if (gOverlay.captureConfigured && !wasRecording) {
        AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
        AppendMenuW(menu, MF_STRING, 4, L"Open captures folder");
      }
      AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
      AppendMenuW(menu, MF_STRING, 1, L"Exit overlay");
      POINT cursor{};
      GetCursorPos(&cursor);
      SetForegroundWindow(window);
      const int command = TrackPopupMenu(menu,
        TPM_RETURNCMD | TPM_RIGHTBUTTON | TPM_NONOTIFY, cursor.x, cursor.y, 0, window, nullptr);
      DestroyMenu(menu);
      PostMessageW(window, WM_NULL, 0, 0);
      if (command == 1) {
        closeOverlayNow();
      } else if (command == startCommand) {
        std::wstring error;
        if (!startCapture(error)) showError(error.empty() ? L"Could not start capture." : error);
      } else if (command == stopCommand) {
        std::wstring error;
        if (!finishCapture(false, L"", error))
          showError(error.empty() ? L"Could not finalise the capture." : error);
      } else if (command == 4) {
        openCaptureFolder();
      }
      if (wasRecording) {
        gOverlay.capturePaused = false;
        if (gOverlay.session)
          SetTimer(window, kCaptureTimer, UINT(gOverlay.captureIntervalMs), nullptr);
      }
      return 0;
    }
    case WM_NCHITTEST: {
      if (!gOverlay.pixels) return HTCLIENT;
      POINT cursor{GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam)};
      ScreenToClient(window, &cursor);
      if (cursor.x < 0 || cursor.y < 0 || cursor.x >= gOverlay.width || cursor.y >= gOverlay.height)
        return HTTRANSPARENT;
      const BYTE alpha = gOverlay.pixels[(size_t(cursor.y) * size_t(gOverlay.width) + size_t(cursor.x)) * 4 + 3];
      return alpha == 0 ? HTTRANSPARENT : HTCLIENT;
    }
    case WM_TIMER: {
      if (wParam == kSmokeTimer) {
        KillTimer(window, kSmokeTimer);
        DestroyWindow(window);
      } else if (wParam == kCaptureTimer) {
        if (gOverlay.session && !gOverlay.capturePaused) {
          std::wstring error;
          if (!captureScreenSample(error)) {
            std::wstring stopError;
            finishCapture(true, error, stopError);
            if (!stopError.empty()) error += L"\n\n" + stopError;
            showError(error);
          }
        }
      } else if (wParam == kIndicatorTimer) {
        if (gOverlay.session && !paintOverlay()) {
          const std::wstring error = L"Could not update the recording indicator. Recording was stopped.";
          std::wstring stopError;
          finishCapture(true, error, stopError);
          showError(error);
        }
      }
      return 0;
    }
    case WM_ENDSESSION:
      if (wParam && gOverlay.session) {
        std::wstring error;
        finishCapture(true, L"Windows ended the session.", error, false);
      }
      return 0;
    case WM_QUERYENDSESSION:
      return TRUE;
    case WM_CLOSE:
      closeOverlayNow();
      return 0;
    case WM_DESTROY:
      if (gOverlay.session) {
        std::wstring error;
        finishCapture(true, L"The companion overlay closed while recording.", error, false);
      }
      KillTimer(window, kSmokeTimer);
      KillTimer(window, kCaptureTimer);
      KillTimer(window, kIndicatorTimer);
      gOverlay.window = nullptr;
      releaseOverlaySurface();
      PostQuitMessage(0);
      return 0;
    default:
      return DefWindowProcW(window, message, wParam, lParam);
  }
}

int runSelfTest(const Options& options) {
  std::unique_ptr<Bitmap> asset;
  int width = 0, height = 0;
  if (!loadAsset(options, asset, width, height)) {
    fwprintf(stderr, L"Could not load the overlay asset or determine its size.\n");
    return 1;
  }
  Bitmap image(width, height, PixelFormat32bppARGB);
  if (image.GetLastStatus() != Ok) return 1;
  {
    Graphics graphics(&image);
    gOverlay.asset = std::move(asset);
    drawContent(graphics, width, height);
    gOverlay.asset.reset();
  }
  if (!savePng(image, options.selfTestPath)) return 1;
  return 0;
}

int runCaptureSelfTest(const Options& options) {
  const CaptureRegion region{0, 0, 96, 64};
  CaptureSession session(options.captureSelfTestRoot, region, kDefaultCaptureIntervalMs,
                          CaptureSource::SyntheticSelfTest);
  std::wstring error;
  if (!session.start(error)) {
    fwprintf(stderr, L"%ls\n", error.c_str());
    return 1;
  }
  std::vector<BYTE> pixels(size_t(region.width) * size_t(region.height) * 4, 0);
  auto paint = [&](int variant) {
    for (int y = 0; y < region.height; ++y) {
      for (int x = 0; x < region.width; ++x) {
        const size_t offset = (size_t(y) * region.width + size_t(x)) * 4;
        const bool checker = ((x / 12) + (y / 12)) % 2 == 0;
        pixels[offset + 0] = BYTE(variant ? (checker ? 220 : 40) : (checker ? 190 : 60));
        pixels[offset + 1] = BYTE(checker ? 90 : 30);
        pixels[offset + 2] = BYTE(variant ? 40 : 110);
        pixels[offset + 3] = 255;
      }
    }
  };
  paint(0);
  if (!session.acceptSample(pixels.data(), error)
      || !session.acceptSample(pixels.data(), error)) {
    fwprintf(stderr, L"%ls\n", error.c_str());
    std::wstring ignored;
    session.stop(true, error, ignored);
    return 1;
  }
  paint(1);
  if (!session.acceptSample(pixels.data(), error)
      || !session.acceptSample(pixels.data(), error)) {
    fwprintf(stderr, L"%ls\n", error.c_str());
    std::wstring ignored;
    session.stop(true, error, ignored);
    return 1;
  }
  if (!session.stop(false, L"", error)) {
    fwprintf(stderr, L"%ls\n", error.c_str());
    return 1;
  }
  return 0;
}

// ---- Capture region selector -------------------------------------------------

void paintSelector(HDC target, const RECT& client) {
  FillRect(target, &client, static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH)));

  const int dpi = GetDeviceCaps(target, LOGPIXELSY);
  const int titleHeight = std::max(22, MulDiv(20, dpi, 72));
  const int bodyHeight = std::max(15, MulDiv(13, dpi, 72));
  HFONT titleFont = CreateFontW(-titleHeight, 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE,
    DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
    DEFAULT_PITCH | FF_SWISS, L"Segoe UI");
  HFONT bodyFont = CreateFontW(-bodyHeight, 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE,
    DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
    DEFAULT_PITCH | FF_SWISS, L"Segoe UI");
  SetBkMode(target, TRANSPARENT);
  SetTextColor(target, RGB(255, 255, 255));
  const HGDIOBJ oldFont = SelectObject(target, titleFont);
  RECT titleRect{0, std::max(24, int(client.bottom) / 18), client.right, client.bottom};
  DrawTextW(target, L"Select the chessboard capture region", -1, &titleRect,
    DT_CENTER | DT_TOP | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS);
  SelectObject(target, bodyFont);
  RECT bodyRect{0, titleRect.top + titleHeight + std::max(8, dpi / 12), client.right, client.bottom};
  DrawTextW(target, gSelector.hasHint ? gSelector.hint.c_str()
      : L"Drag to select the board only. Esc or right-click cancels.",
    -1, &bodyRect, DT_CENTER | DT_TOP | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS);

  if (gSelector.dragging) {
    const int left = std::min(gSelector.start.x, gSelector.current.x);
    const int top = std::min(gSelector.start.y, gSelector.current.y);
    const int right = std::max(gSelector.start.x, gSelector.current.x);
    const int bottom = std::max(gSelector.start.y, gSelector.current.y);
    if (right > left && bottom > top) {
      HPEN outer = CreatePen(PS_SOLID, 5, RGB(0, 0, 0));
      HPEN inner = CreatePen(PS_SOLID, 2, RGB(255, 255, 255));
      const HGDIOBJ oldPen = SelectObject(target, outer);
      const HGDIOBJ oldBrush = SelectObject(target, GetStockObject(NULL_BRUSH));
      Rectangle(target, left, top, right, bottom);
      SelectObject(target, inner);
      Rectangle(target, left, top, right, bottom);
      SelectObject(target, oldBrush);
      SelectObject(target, oldPen);
      DeleteObject(outer);
      DeleteObject(inner);
      wchar_t label[80];
      std::swprintf(label, sizeof(label) / sizeof(label[0]), L"%d x %d", right - left, bottom - top);
      const int labelPadding = 8;
      SIZE labelSize{};
      SelectObject(target, bodyFont);
      GetTextExtentPoint32W(target, label, int(std::wcslen(label)), &labelSize);
      const int labelX = left + std::min(12, std::max(0, (right - left) / 4));
      const int labelY = top + std::min(12, std::max(0, (bottom - top) / 4));
      RECT labelRect{labelX, labelY, labelX + labelSize.cx + labelPadding * 2,
                     labelY + labelSize.cy + labelPadding};
      FillRect(target, &labelRect, static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH)));
      SetTextColor(target, RGB(255, 255, 255));
      DrawTextW(target, label, -1, &labelRect, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
    }
  }
  SelectObject(target, oldFont);
  DeleteObject(titleFont);
  DeleteObject(bodyFont);
}

POINT clampSelectorPoint(HWND window, POINT point) {
  RECT client{};
  GetClientRect(window, &client);
  point.x = std::clamp(int(point.x), 0, std::max(0, int(client.right) - 1));
  point.y = std::clamp(int(point.y), 0, std::max(0, int(client.bottom) - 1));
  return point;
}

void cancelSelector(HWND window) {
  gSelectorResult = 1;
  if (gSelector.dragging) ReleaseCapture();
  gSelector.dragging = false;
  DestroyWindow(window);
}

void releaseSelectorBuffer() {
  if (gSelector.bufferDC) {
    if (gSelector.bufferOldBitmap) SelectObject(gSelector.bufferDC, gSelector.bufferOldBitmap);
    DeleteDC(gSelector.bufferDC);
  }
  if (gSelector.bufferBitmap) DeleteObject(gSelector.bufferBitmap);
  gSelector.bufferDC = nullptr;
  gSelector.bufferBitmap = nullptr;
  gSelector.bufferOldBitmap = nullptr;
  gSelector.bufferWidth = 0;
  gSelector.bufferHeight = 0;
}

bool ensureSelectorBuffer(HDC reference, int width, int height) {
  if (width <= 0 || height <= 0) return false;
  if (gSelector.bufferDC && gSelector.bufferWidth == width && gSelector.bufferHeight == height)
    return true;
  releaseSelectorBuffer();
  gSelector.bufferDC = CreateCompatibleDC(reference);
  if (!gSelector.bufferDC) return false;
  gSelector.bufferBitmap = CreateCompatibleBitmap(reference, width, height);
  if (!gSelector.bufferBitmap) { releaseSelectorBuffer(); return false; }
  gSelector.bufferOldBitmap = SelectObject(gSelector.bufferDC, gSelector.bufferBitmap);
  gSelector.bufferWidth = width;
  gSelector.bufferHeight = height;
  return true;
}

LRESULT CALLBACK selectorWindowProc(HWND window, UINT message, WPARAM wParam, LPARAM lParam) {
  switch (message) {
    case WM_ERASEBKGND:
      return 1;
    case WM_PAINT: {
      PAINTSTRUCT paint{};
      HDC dc = BeginPaint(window, &paint);
      RECT client{};
      GetClientRect(window, &client);
      if (ensureSelectorBuffer(dc, int(client.right), int(client.bottom))) {
        paintSelector(gSelector.bufferDC, client);
        BitBlt(dc, 0, 0, client.right, client.bottom, gSelector.bufferDC, 0, 0, SRCCOPY);
      } else {
        paintSelector(dc, client);
      }
      EndPaint(window, &paint);
      return 0;
    }
    case WM_LBUTTONDOWN: {
      gSelector.dragging = true;
      gSelector.hasHint = false;
      gSelector.start = clampSelectorPoint(window, POINT{GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam)});
      gSelector.current = gSelector.start;
      SetCapture(window);
      InvalidateRect(window, nullptr, FALSE);
      return 0;
    }
    case WM_MOUSEMOVE: {
      if (gSelector.dragging) {
        gSelector.current = clampSelectorPoint(window, POINT{GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam)});
        InvalidateRect(window, nullptr, FALSE);
      }
      return 0;
    }
    case WM_LBUTTONUP: {
      if (!gSelector.dragging) return 0;
      ReleaseCapture();
      gSelector.dragging = false;
      gSelector.current = clampSelectorPoint(window, POINT{GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam)});
      const int left = std::min(gSelector.start.x, gSelector.current.x);
      const int top = std::min(gSelector.start.y, gSelector.current.y);
      const int width = std::abs(gSelector.current.x - gSelector.start.x);
      const int height = std::abs(gSelector.current.y - gSelector.start.y);
      if (width < kMinCaptureSize || height < kMinCaptureSize) {
        gSelector.hasHint = true;
        gSelector.hint = L"Selection is too small. Drag at least 32 x 32 pixels. Esc cancels.";
        InvalidateRect(window, nullptr, FALSE);
        return 0;
      }
      const CaptureRegion region{gSelector.virtualX + left, gSelector.virtualY + top, width, height};
      if (!captureRegionFitsVirtualScreen(region, gSelectorError)) {
        gSelectorResult = 3;
      } else if (!writeCaptureRegionFile(gSelector.path, region, gSelectorError)) {
        gSelectorResult = 3;
      } else {
        gSelectorResult = 0;
      }
      DestroyWindow(window);
      return 0;
    }
    case WM_RBUTTONUP:
      cancelSelector(window);
      return 0;
    case WM_KEYDOWN:
      if (wParam == VK_ESCAPE) cancelSelector(window);
      return 0;
    case WM_CLOSE:
      cancelSelector(window);
      return 0;
    case WM_DESTROY:
      releaseSelectorBuffer();
      PostQuitMessage(0);
      return 0;
    default:
      return DefWindowProcW(window, message, wParam, lParam);
  }
}

int runRegionSelector(const Options& options) {
  gSelector = RegionSelectorState{};
  gSelector.path = options.selectRegionPath;
  gSelector.virtualX = GetSystemMetrics(SM_XVIRTUALSCREEN);
  gSelector.virtualY = GetSystemMetrics(SM_YVIRTUALSCREEN);
  gSelector.virtualWidth = GetSystemMetrics(SM_CXVIRTUALSCREEN);
  gSelector.virtualHeight = GetSystemMetrics(SM_CYVIRTUALSCREEN);
  gSelectorResult = 1;
  gSelectorError.clear();
  if (gSelector.virtualWidth <= 0 || gSelector.virtualHeight <= 0) {
    fwprintf(stderr, L"Windows did not report an available desktop.\n");
    return 2;
  }

  WNDCLASSEXW windowClass{};
  windowClass.cbSize = sizeof(windowClass);
  windowClass.style = CS_HREDRAW | CS_VREDRAW;
  windowClass.lpfnWndProc = selectorWindowProc;
  windowClass.hInstance = gInstance;
  windowClass.hCursor = LoadCursorW(nullptr, IDC_CROSS);
  windowClass.hbrBackground = static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH));
  windowClass.lpszClassName = kSelectorClass;
  if (!RegisterClassExW(&windowClass)) {
    fwprintf(stderr, L"Could not register the region selector window.\n");
    return 2;
  }
  HWND window = CreateWindowExW(WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_LAYERED,
    kSelectorClass, kCaptureTitle, WS_POPUP, gSelector.virtualX, gSelector.virtualY,
    gSelector.virtualWidth, gSelector.virtualHeight, nullptr, nullptr, gInstance, nullptr);
  if (!window) {
    fwprintf(stderr, L"Could not create the region selector window.\n");
    return 2;
  }
  SetLayeredWindowAttributes(window, 0, 120, LWA_ALPHA);
  ShowWindow(window, SW_SHOW);
  SetForegroundWindow(window);
  SetFocus(window);

  MSG message{};
  while (GetMessageW(&message, nullptr, 0, 0) > 0) {
    TranslateMessage(&message);
    DispatchMessageW(&message);
  }
  if (gSelectorResult != 0 && !gSelectorError.empty())
    fwprintf(stderr, L"%ls\n", gSelectorError.c_str());
  return gSelectorResult;
}

// ---- Normal companion overlay ------------------------------------------------

int runOverlay(const Options& options) {
  gWindowState = WindowState{};
  gOverlay = OverlayRuntime{};
  std::unique_ptr<Bitmap> asset;
  int width = 0, height = 0;
  if (!loadAsset(options, asset, width, height)) {
    showError(L"Could not load the companion overlay asset. Check --asset.");
    return 2;
  }
  if (options.hasMonitor && options.monitor > int(monitors().size())) {
    showError(L"The requested --monitor index does not exist.");
    return 2;
  }
  gWindowState = WindowState{};
  gOverlay.asset = std::move(asset);
  gOverlay.opacity = options.opacity;
  gOverlay.baseTitle = gOverlay.asset ? kOverlayTitle : L"Deuterium companion overlay (placeholder)";
  gOverlay.captureConfigured = options.hasCaptureRoot;
  gOverlay.hasCaptureRegion = options.hasCaptureRect;
  gOverlay.captureRegion = options.captureRect;
  gOverlay.captureRoot = options.captureRoot;
  gOverlay.captureIntervalMs = options.hasCaptureInterval
    ? options.captureIntervalMs : kDefaultCaptureIntervalMs;
  gOverlay.width = width;
  gOverlay.height = height;
  initialPosition(options, width, height, gOverlay.posX, gOverlay.posY);

  WNDCLASSEXW windowClass{};
  windowClass.cbSize = sizeof(windowClass);
  windowClass.style = CS_HREDRAW | CS_VREDRAW;
  windowClass.lpfnWndProc = overlayWindowProc;
  windowClass.hInstance = gInstance;
  windowClass.hCursor = LoadCursorW(nullptr, IDC_ARROW);
  windowClass.lpszClassName = kOverlayClass;
  if (!RegisterClassExW(&windowClass)) return 3;

  HWND window = CreateWindowExW(
    WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
    kOverlayClass, gOverlay.baseTitle.c_str(),
    WS_POPUP, gOverlay.posX, gOverlay.posY, width, height,
    nullptr, nullptr, gInstance, nullptr);
  if (!window) return 4;
  gOverlay.window = window;
  if (!ensureOverlaySurface(width, height)) {
    DestroyWindow(window);
    showError(L"Could not allocate the companion overlay surface.");
    return 5;
  }
  if (!paintOverlay()) {
    DestroyWindow(window);
    showError(L"Could not render the layered companion overlay.");
    return 5;
  }
  ShowWindow(window, SW_SHOWNA);
  if (options.smokeMs > 0) SetTimer(window, kSmokeTimer, UINT(options.smokeMs), nullptr);

  MSG message{};
  while (GetMessageW(&message, nullptr, 0, 0) > 0) {
    TranslateMessage(&message);
    DispatchMessageW(&message);
  }
  if (gOverlay.session) {
    std::wstring ignored;
    finishCapture(true, L"The companion overlay exited while recording.", ignored, false);
  }
  releaseGrabSurface();
  releaseOverlaySurface();
  gOverlay.asset.reset();
  return 0;
}

} // namespace

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int) {
  gInstance = instance;

  typedef BOOL (WINAPI* SetDpiAwarenessContextFn)(HANDLE);
  auto setDpiContext = reinterpret_cast<SetDpiAwarenessContextFn>(
    GetProcAddress(GetModuleHandleW(L"user32.dll"), "SetProcessDpiAwarenessContext"));
  if (setDpiContext) setDpiContext(reinterpret_cast<HANDLE>(static_cast<intptr_t>(-4)));
  else SetProcessDPIAware();
  const HRESULT comResult = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  if (FAILED(comResult)) { /* GDI+ and this window still work without COM. */ }

  GdiplusStartupInput gdiplusInput{};
  if (GdiplusStartup(&gGdiplusToken, &gdiplusInput, nullptr) != Ok) return 10;

  int argc = 0;
  LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  bool headless = false;
  for (int i = 1; argv && i < argc; ++i) {
    if (std::wcscmp(argv[i], L"--self-test") == 0
        || std::wcscmp(argv[i], L"--capture-self-test") == 0
        || std::wcscmp(argv[i], L"--select-region") == 0) headless = true;
  }
  Options options;
  std::wstring error;
  bool parsed = true;
  if (!argv) parsed = false;
  else parsed = parseOptions(argc, argv, options, error);
  if (argv) LocalFree(argv);

  int result = 0;
  if (parsed && !validateModeOptions(options, error)) parsed = false;
  if (!parsed) {
    if (headless) fwprintf(stderr, L"%ls\n", error.empty() ? L"Could not parse command line." : error.c_str());
    else showError(error.empty() ? L"Could not parse command line." : error);
    result = 8;
  } else if (options.help) {
    usage();
  } else if (options.selectRegion) {
    result = runRegionSelector(options);
  } else if (options.captureSelfTest) {
    result = runCaptureSelfTest(options);
  } else if (options.selfTest) {
    result = runSelfTest(options);
  } else {
    result = runOverlay(options);
  }

  releaseGrabSurface();
  releaseOverlaySurface();
  if (gOverlay.asset) gOverlay.asset.reset();
  GdiplusShutdown(gGdiplusToken);
  if (SUCCEEDED(comResult)) CoUninitialize();
  return result;
}
