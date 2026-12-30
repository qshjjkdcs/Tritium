// SPDX-License-Identifier: GPL-3.0-only
// Deuterium desktop-companion overlay — first slice.
// Transparent always-on-top placeholder/custom-asset window. No capture,
// analysis, board recognition or move recommendations are performed here.
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#define NOMINMAX
#include <windows.h>
#include <windowsx.h>
#include <objidl.h>
#include <gdiplus.h>
#include <shellapi.h>
#include <algorithm>
#include <cerrno>
#include <cmath>
#include <cstdio>
#include <cwchar>
#include <memory>
#include <string>
#include <vector>

using namespace Gdiplus;

namespace {

const wchar_t* kWindowClass = L"DeuteriumCompanionOverlayWindow";
const UINT_PTR kSmokeTimer = 1;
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

ULONG_PTR gGdiplusToken = 0;
HINSTANCE gInstance = nullptr;
HDC gMemDC = nullptr;
HBITMAP gDib = nullptr;
HBITMAP gOldBitmap = nullptr;
BYTE* gPixels = nullptr;
int gWidth = 0, gHeight = 0, gPosX = 0, gPosY = 0;
WindowState gWindowState;

void showError(const std::wstring& message) {
  MessageBoxW(nullptr, message.c_str(), L"Deuterium companion overlay", MB_OK | MB_ICONERROR);
}

void usage() {
  fwprintf(stderr, L"Deuterium companion overlay\n"
    L"  deuterium-overlay.exe [--asset PATH.png] [--x N --y N] [--monitor N]\n"
    L"                         [--opacity 0.2..1.0] [--scale 0.1..4.0]\n"
    L"                         [--self-test OUT.png] [--smoke-ms N]\n"
    L"Left-drag moves the overlay. Right-click opens Exit.\n"
    L"The placeholder is used when no --asset is supplied. Capturing and\n"
    L"board recognition are not implemented in this slice.\n");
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
    } else {
      error = L"Unknown option: " + arg;
      return false;
    }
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
  graphics.DrawString(L"owner art pending  |  drag to move  |  right-click to exit",
    -1, &hint, hintRect, &centered, &dim);
}

void drawContent(Graphics& graphics, int width, int height, Bitmap* asset) {
  graphics.SetSmoothingMode(SmoothingModeAntiAlias);
  graphics.SetInterpolationMode(InterpolationModeHighQualityBicubic);
  graphics.SetPixelOffsetMode(PixelOffsetModeHighQuality);
  graphics.SetTextRenderingHint(TextRenderingHintAntiAlias);
  graphics.Clear(Color(0, 0, 0, 0));
  if (asset) {
    graphics.DrawImage(asset, RectF(0.0f, 0.0f, float(width), float(height)),
      0, 0, asset->GetWidth(), asset->GetHeight(), UnitPixel);
  } else {
    drawPlaceholder(graphics, width, height);
  }
}

bool pngEncoder(CLSID& encoder) {
  UINT count = 0, bytes = 0;
  if (GetImageEncodersSize(&count, &bytes) != Ok || !bytes) return false;
  std::vector<BYTE> buffer(bytes);
  auto* info = reinterpret_cast<ImageCodecInfo*>(buffer.data());
  if (GetImageEncoders(count, bytes, info) != Ok) return false;
  for (UINT i = 0; i < count; ++i) {
    if (wcscmp(info[i].MimeType, L"image/png") == 0) { encoder = info[i].Clsid; return true; }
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

bool renderToWindow(HWND window, int width, int height, float opacity, Bitmap* asset) {
  HDC screen = GetDC(nullptr);
  if (!screen) return false;
  BITMAPINFO info{};
  info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  info.bmiHeader.biWidth = width;
  info.bmiHeader.biHeight = -height;
  info.bmiHeader.biPlanes = 1;
  info.bmiHeader.biBitCount = 32;
  info.bmiHeader.biCompression = BI_RGB;
  gDib = CreateDIBSection(screen, &info, DIB_RGB_COLORS, reinterpret_cast<void**>(&gPixels), nullptr, 0);
  if (!gDib || !gPixels) { ReleaseDC(nullptr, screen); return false; }
  gMemDC = CreateCompatibleDC(screen);
  if (!gMemDC) { ReleaseDC(nullptr, screen); return false; }
  gOldBitmap = static_cast<HBITMAP>(SelectObject(gMemDC, gDib));
  ReleaseDC(nullptr, screen);

  {
    Bitmap surface(width, height, width * 4, PixelFormat32bppPARGB, gPixels);
    Graphics graphics(&surface);
    drawContent(graphics, width, height, asset);
  }
  POINT destination{gPosX, gPosY};
  SIZE size{width, height};
  POINT source{0, 0};
  BLENDFUNCTION blend{AC_SRC_OVER, 0, BYTE(std::clamp(int(std::lround(opacity * 255.0f)), 0, 255)), AC_SRC_ALPHA};
  HDC screen2 = GetDC(nullptr);
  const BOOL result = UpdateLayeredWindow(window, screen2, &destination, &size, gMemDC, &source, 0, &blend, ULW_ALPHA);
  if (screen2) ReleaseDC(nullptr, screen2);
  return result != FALSE;
}

void moveWindowTo(HWND window, int x, int y) {
  gPosX = x;
  gPosY = y;
  SetWindowPos(window, HWND_TOPMOST, x, y, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE);
}

LRESULT CALLBACK windowProc(HWND window, UINT message, WPARAM wParam, LPARAM lParam) {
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
          clampPosition(nx, ny, gWidth, gHeight);
          moveWindowTo(window, nx, ny);
        }
      }
      return 0;
    }
    case WM_LBUTTONUP: {
      if (gWindowState.mouseDown) ReleaseCapture();
      gWindowState.mouseDown = false;
      gWindowState.dragging = false;
      return 0;
    }
    case WM_RBUTTONUP: {
      HMENU menu = CreatePopupMenu();
      if (menu) {
        AppendMenuW(menu, MF_STRING, 1, L"Exit overlay");
        POINT cursor{};
        GetCursorPos(&cursor);
        SetForegroundWindow(window);
        const int command = TrackPopupMenu(menu,
          TPM_RETURNCMD | TPM_RIGHTBUTTON | TPM_NONOTIFY, cursor.x, cursor.y, 0, window, nullptr);
        DestroyMenu(menu);
        PostMessageW(window, WM_NULL, 0, 0);
        if (command == 1) DestroyWindow(window);
      }
      return 0;
    }
    case WM_NCHITTEST: {
      if (!gPixels) return HTCLIENT;
      POINT cursor{GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam)};
      ScreenToClient(window, &cursor);
      if (cursor.x < 0 || cursor.y < 0 || cursor.x >= gWidth || cursor.y >= gHeight) return HTTRANSPARENT;
      const BYTE alpha = gPixels[(size_t(cursor.y) * size_t(gWidth) + size_t(cursor.x)) * 4 + 3];
      return alpha == 0 ? HTTRANSPARENT : HTCLIENT;
    }
    case WM_TIMER: {
      if (wParam == kSmokeTimer) {
        KillTimer(window, kSmokeTimer);
        DestroyWindow(window);
      }
      return 0;
    }
    case WM_DESTROY:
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
    drawContent(graphics, width, height, asset.get());
  }
  if (!savePng(image, options.selfTestPath)) return 1;
  return 0;
}

int runWindow(const Options& options) {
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
  initialPosition(options, width, height, gPosX, gPosY);
  gWidth = width;
  gHeight = height;

  WNDCLASSEXW windowClass{};
  windowClass.cbSize = sizeof(windowClass);
  windowClass.style = CS_HREDRAW | CS_VREDRAW;
  windowClass.lpfnWndProc = windowProc;
  windowClass.hInstance = gInstance;
  windowClass.hCursor = LoadCursorW(nullptr, IDC_ARROW);
  windowClass.lpszClassName = kWindowClass;
  if (!RegisterClassExW(&windowClass)) return 3;

  HWND window = CreateWindowExW(
    WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
    kWindowClass, asset ? L"Deuterium companion overlay" : L"Deuterium companion overlay (placeholder)",
    WS_POPUP, gPosX, gPosY, width, height,
    nullptr, nullptr, gInstance, nullptr);
  if (!window) return 4;

  const bool rendered = renderToWindow(window, width, height, options.opacity, asset.get());
  if (!rendered) {
    DestroyWindow(window);
    showError(L"Could not render the layered companion overlay.");
    return 5;
  }
  asset.reset();
  ShowWindow(window, SW_SHOWNA);
  if (options.smokeMs > 0) SetTimer(window, kSmokeTimer, UINT(options.smokeMs), nullptr);

  MSG message{};
  while (GetMessageW(&message, nullptr, 0, 0) > 0) {
    TranslateMessage(&message);
    DispatchMessageW(&message);
  }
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
  Options options;
  std::wstring error;
  bool parsed = true;
  if (!argv) parsed = false;
  else parsed = parseOptions(argc, argv, options, error);
  if (argv) LocalFree(argv);

  int result = 0;
  if (!parsed) {
    showError(error.empty() ? L"Could not parse command line." : error);
    result = 8;
  } else if (options.help) {
    usage();
  } else if (options.selfTest) {
    result = runSelfTest(options);
  } else {
    result = runWindow(options);
  }

  if (gMemDC) {
    if (gOldBitmap) SelectObject(gMemDC, gOldBitmap);
    DeleteDC(gMemDC);
    gMemDC = nullptr;
  }
  if (gDib) { DeleteObject(gDib); gDib = nullptr; gPixels = nullptr; }
  GdiplusShutdown(gGdiplusToken);
  if (SUCCEEDED(comResult)) CoUninitialize();
  return result;
}
