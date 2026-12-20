#ifdef _WIN32
#include "inter_fonts.h"

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cerrno>
#include <string>
#include <vector>
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>

namespace {
using std::wstring;

struct Palette { COLORREF window, sidebar, panel, line, text, muted, accent, accentText, sel, hover; };
Palette P;
bool darkTheme = true;
double Ui = 1.0;
LONG (WINAPI* gDwm)(HWND,DWORD,LPCVOID,DWORD) = nullptr;

void applyTheme(bool dark) {
  darkTheme = dark;
  if (dark) P = { RGB(30,30,32), RGB(24,24,26), RGB(40,41,44), RGB(55,56,60),
                  RGB(242,242,245), RGB(152,153,160), RGB(108,140,255), RGB(255,255,255),
                  RGB(44,48,62), RGB(42,42,46) };
  else      P = { RGB(250,250,252), RGB(240,240,244), RGB(255,255,255), RGB(222,222,230),
                  RGB(26,27,32), RGB(108,110,120), RGB(72,102,224), RGB(255,255,255),
                  RGB(226,232,250), RGB(232,233,238) };
}

std::string themeFile() {
  const char* e = std::getenv("LOCALAPPDATA");
  std::string d = e ? e : ".";
  return d + "\\Tritium\\ui.txt";
}
bool loadDark() {
  std::FILE* f = std::fopen(themeFile().c_str(), "r");
  if (!f) return true;
  char line[32]{}; fgets(line, sizeof(line), f); fclose(f);
  return std::string(line) != "light";
}
void saveTheme(bool dark) {
  std::string p = themeFile();
  CreateDirectoryA(p.substr(0, p.find_last_of('\\')).c_str(), nullptr);
  std::FILE* f = std::fopen(p.c_str(), "w");
  if (f) { std::fputs(dark ? "dark" : "light", f); std::fclose(f); }
}

std::string stateFile() {
  char buf[MAX_PATH]{};
  DWORD n = GetModuleFileNameA(nullptr, buf, MAX_PATH);
  std::string d = n > 0 ? std::string(buf, n) : std::string(".");
  size_t slash = d.find_last_of("\\/");
  if (slash != std::string::npos) d = d.substr(0, slash);
  return d + "\\deuterium-state.txt";
}
bool loadAttached() {
  std::FILE* f = std::fopen(stateFile().c_str(), "r");
  if (!f) return false;
  char line[32]{}; fgets(line, sizeof(line), f); fclose(f);
  return std::string(line).find("attached") != std::string::npos;
}
void saveAttached(bool on) {
  std::string p = stateFile();
  if (on) { std::FILE* f = std::fopen(p.c_str(), "w"); if (f) { std::fputs("attached", f); std::fclose(f); } }
  else DeleteFileA(p.c_str());
}

bool installInterFonts() {
  wchar_t tmp[MAX_PATH]{};
  if (!GetTempPathW(MAX_PATH,tmp)) return false;
  auto put=[&](const wchar_t* name,const unsigned char* data,unsigned int size){
    std::wstring path=std::wstring(tmp)+name;
    HANDLE h=CreateFileW(path.c_str(),GENERIC_WRITE,0,nullptr,CREATE_ALWAYS,FILE_ATTRIBUTE_NORMAL,nullptr);
    if (h==INVALID_HANDLE_VALUE) return false;
    DWORD w=0; bool ok=WriteFile(h,data,size,&w,nullptr) && w==size; CloseHandle(h);
    if (!ok) return false;
    return AddFontResourceExW(path.c_str(),FR_PRIVATE,nullptr)!=0;
  };
  bool a=put(L"tritium-inter-regular.ttf",kInterRegular,kInterRegularSize);
  bool b=put(L"tritium-inter-semibold.ttf",kInterSemiBold,kInterSemiBoldSize);
  return a&&b;
}

enum Action { A_ATTACH=1000, A_DETACH, A_MIN, A_MAX, A_CLOSE };
struct Hot { RECT r; int action; };
const int TOP=36;

struct App {
  HWND win{};
  HFONT font{}, bold{}, heading{}, small{};
  bool attached=false;
  std::vector<Hot> hots;

  void invalidate() { InvalidateRect(win,nullptr,FALSE); }
  static void box(HDC dc,int x,int y,int w,int h,COLORREF color,int radius=0) {
    x=(int)(x*Ui); y=(int)(y*Ui); w=(int)(w*Ui); h=(int)(h*Ui); radius=(int)(radius*Ui);
    auto brush=SelectObject(dc,GetStockObject(DC_BRUSH));
    auto pen=SelectObject(dc,GetStockObject(NULL_PEN));
    SetDCBrushColor(dc,color);
    if (radius) RoundRect(dc,x,y,x+w+1,y+h+1,radius,radius); else Rectangle(dc,x,y,x+w+1,y+h+1);
    SelectObject(dc,brush); SelectObject(dc,pen);
  }
  static void frame(HDC dc,int x,int y,int w,int h,COLORREF color,int radius=0) {
    x=(int)(x*Ui); y=(int)(y*Ui); w=(int)(w*Ui); h=(int)(h*Ui); radius=(int)(radius*Ui);
    HPEN pen=CreatePen(PS_SOLID,std::max(1,(int)Ui),color);
    auto oldPen=SelectObject(dc,pen);
    auto oldBrush=SelectObject(dc,GetStockObject(NULL_BRUSH));
    if (radius) RoundRect(dc,x,y,x+w+1,y+h+1,radius,radius); else Rectangle(dc,x,y,x+w+1,y+h+1);
    SelectObject(dc,oldPen); SelectObject(dc,oldBrush); DeleteObject(pen);
  }
  static void text(HDC dc,HFONT face,COLORREF color,int x,int y,int w,int h,
                   const wstring& label,UINT align=DT_LEFT) {
    x=(int)(x*Ui); y=(int)(y*Ui); w=(int)(w*Ui); h=(int)(h*Ui);
    auto old=SelectObject(dc,face);
    SetBkMode(dc,TRANSPARENT); SetTextColor(dc,color);
    RECT r{x,y,x+w,y+h};
    DrawTextW(dc,label.c_str(),-1,&r,align|DT_VCENTER|DT_SINGLELINE|DT_NOPREFIX|DT_END_ELLIPSIS);
    SelectObject(dc,old);
  }
  static HFONT face(int size,int weight=FW_NORMAL,const wchar_t* name=L"Inter") {
    return CreateFontW(-(int)(size*Ui),0,0,0,weight,FALSE,FALSE,FALSE,DEFAULT_CHARSET,
      OUT_DEFAULT_PRECIS,CLIP_DEFAULT_PRECIS,ANTIALIASED_QUALITY,DEFAULT_PITCH,name);
  }
  void hot(int x,int y,int w,int h,int action) { Hot hh; hh.r={x,y,x+w,y+h}; hh.action=action; hots.push_back(hh); }

  void pillButton(HDC dc,int x,int y,int w,const wchar_t* label,bool primary,int action) {
    if (primary) { box(dc,x,y,w,34,P.accent,10); text(dc,bold,P.accentText,x,y,w,34,label,DT_CENTER); }
    else { box(dc,x,y,w,34,P.panel,10); frame(dc,x,y,w,34,P.line,10); text(dc,bold,P.text,x,y,w,34,label,DT_CENTER); }
    hot(x,y,w,34,action);
  }

  void topBar(HDC dc,int w) {
    box(dc,0,0,w,TOP,P.window);
    box(dc,0,TOP-1,w,1,P.line);
    int bw=46, x0=w-bw*3, cy=TOP/2;
    box(dc,x0+16,cy,15,1,P.text); hot(x0,0,bw,TOP,A_MIN);
    frame(dc,x0+bw+16,cy-7,14,14,P.text,3); hot(x0+bw,0,bw,TOP,A_MAX);
    { HPEN pen=CreatePen(PS_SOLID,(int)Ui,P.text); auto op=SelectObject(dc,pen);
      int cx=x0+2*bw+23, c=6;
      MoveToEx(dc,(int)((cx-c)*Ui),(int)((cy-c)*Ui),nullptr); LineTo(dc,(int)((cx+c)*Ui),(int)((cy+c)*Ui));
      MoveToEx(dc,(int)((cx+c)*Ui),(int)((cy-c)*Ui),nullptr); LineTo(dc,(int)((cx-c)*Ui),(int)((cy+c)*Ui));
      SelectObject(dc,op); DeleteObject(pen); }
    hot(x0+2*bw,0,bw,TOP,A_CLOSE);
  }

  void paint(HDC dc,int w,int h) {
    hots.clear();
    box(dc,0,0,w,h,P.window);
    topBar(dc,w);
    text(dc,heading,P.text,44,52,w-88,42,L"Deuterium");
    text(dc,small,P.muted,44,98,w-88,20,L"Optional training plugin for Tritium");
    box(dc,44,132,w-88,1,P.line);
    if (attached) pillButton(dc,44,168,220,L"Deattach",false,A_DETACH);
    else pillButton(dc,44,168,220,L"Attach to Tritium",true,A_ATTACH);
    if (attached) {
      text(dc,bold,P.accent,44,244,w-88,24,L"Attached");
      text(dc,small,P.muted,44,278,w-88,22,L"Deuterium is attached to Tritium on this computer.");
    } else {
      text(dc,bold,P.muted,44,244,w-88,24,L"Not attached");
      text(dc,small,P.muted,44,278,w-88,22,L"Use Attach to Tritium to enable Deuterium.");
    }
  }

  void render() {
    PAINTSTRUCT ps;
    HDC dst=BeginPaint(win,&ps);
    RECT r; GetClientRect(win,&r);
    HDC dc=CreateCompatibleDC(dst);
    auto buffer=CreateCompatibleBitmap(dst,r.right,r.bottom);
    auto old=SelectObject(dc,buffer);
    paint(dc,(int)(r.right/Ui),(int)(r.bottom/Ui));
    BitBlt(dst,0,0,r.right,r.bottom,dc,0,0,SRCCOPY);
    SelectObject(dc,old); DeleteObject(buffer); DeleteDC(dc);
    EndPaint(win,&ps);
  }

  void act(int action) {
    switch (action) {
      case A_ATTACH: attached=true; saveAttached(true); invalidate(); break;
      case A_DETACH: attached=false; saveAttached(false); invalidate(); break;
      case A_MIN: ShowWindow(win,SW_MINIMIZE); break;
      case A_MAX: ShowWindow(win,IsZoomed(win)?SW_RESTORE:SW_MAXIMIZE); break;
      case A_CLOSE: PostMessageW(win,WM_CLOSE,0,0); break;
    }
  }
  void click(int x,int y) {
    x=(int)(x/Ui); y=(int)(y/Ui);
    for (size_t i=0;i<hots.size();++i) {
      RECT &r=hots[i].r;
      if (x>=r.left && x<r.right && y>=r.top && y<r.bottom) { act(hots[i].action); return; }
    }
  }
  void create() {
    applyTheme(loadDark());
    attached=loadAttached();
    font=face(16); bold=face(17,FW_SEMIBOLD); small=face(14); heading=face(32,FW_SEMIBOLD);
  }
  void close() { for (HFONT f : {font,bold,heading,small}) DeleteObject(f); }
};

App app;

LRESULT CALLBACK windowProc(HWND hwnd,UINT msg,WPARAM w,LPARAM l) {
  switch (msg) {
    case WM_CREATE: app.win=hwnd; app.create(); return 0;
    case WM_GETMINMAXINFO: { auto* mm=reinterpret_cast<MINMAXINFO*>(l); mm->ptMinTrackSize={(LONG)(600*Ui),(LONG)(360*Ui)}; return 0; }
    case WM_SIZE: if (w!=SIZE_MINIMIZED) InvalidateRect(hwnd,nullptr,FALSE); return 0;
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: app.render(); return 0;
    case WM_NCCALCSIZE: if (w) return 0; break;
    case WM_NCHITTEST: {
      POINT pt{(short)LOWORD(l),(short)HIWORD(l)};
      ScreenToClient(hwnd,&pt);
      RECT rc; GetClientRect(hwnd,&rc);
      int bw=(int)(46*Ui), top=(int)(TOP*Ui), edge=(int)(5*Ui);
      if (pt.y<top && pt.x>=rc.right-bw*3) return HTCLIENT;
      if (pt.y<top) return HTCAPTION;
      bool L=pt.x<edge, R=pt.x>=rc.right-edge, T=pt.y<edge, B=pt.y>=rc.bottom-edge;
      if (T&&L) return HTTOPLEFT; if (T&&R) return HTTOPRIGHT;
      if (B&&L) return HTBOTTOMLEFT; if (B&&R) return HTBOTTOMRIGHT;
      if (L) return HTLEFT; if (R) return HTRIGHT; if (T) return HTTOP; if (B) return HTBOTTOM;
      return HTCLIENT;
    }
    case WM_LBUTTONDOWN: app.click(LOWORD(l),HIWORD(l)); return 0;
    case WM_DESTROY: app.close(); PostQuitMessage(0); return 0;
  }
  return DefWindowProcW(hwnd,msg,w,l);
}
} // namespace

int runDeuteriumGui() {
  installInterFonts();
  {
    auto setCtx=reinterpret_cast<BOOL(WINAPI*)(void*)>(
      GetProcAddress(GetModuleHandleW(L"user32.dll"),"SetProcessDpiAwarenessContext"));
    if (setCtx) setCtx((void*)-4);
    else SetProcessDPIAware();
    UINT dpi=0;
    auto gdfs=reinterpret_cast<UINT(WINAPI*)()>(
      GetProcAddress(GetModuleHandleW(L"user32.dll"),"GetDpiForSystem"));
    if (gdfs) dpi=gdfs();
    if (!dpi) { HDC screen=GetDC(nullptr); dpi=GetDeviceCaps(screen,LOGPIXELSX); ReleaseDC(nullptr,screen); }
    Ui=dpi>0?dpi/96.0:1.0;
  }
  WNDCLASSW wc{};
  wc.lpfnWndProc=windowProc;
  wc.hInstance=GetModuleHandleW(nullptr);
  wc.hCursor=LoadCursorW(nullptr,MAKEINTRESOURCEW(32512));
  wc.lpszClassName=L"TritiumDeuterium";
  if (!RegisterClassW(&wc)) return 1;
  auto hwnd=CreateWindowExW(0,wc.lpszClassName,L"",WS_POPUP|WS_THICKFRAME|WS_MINIMIZEBOX|WS_MAXIMIZEBOX|WS_CLIPCHILDREN,
     CW_USEDEFAULT,CW_USEDEFAULT,(int)(760*Ui),(int)(430*Ui),nullptr,nullptr,wc.hInstance,nullptr);
  if (!hwnd) return 1;
  auto dwm=reinterpret_cast<LONG(WINAPI*)(HWND,DWORD,LPCVOID,DWORD)>(
    GetProcAddress(LoadLibraryW(L"dwmapi.dll"),"DwmSetWindowAttribute"));
  gDwm=dwm;
  if (dwm) {
    BOOL on=darkTheme?TRUE:FALSE;
    dwm(hwnd,20,&on,sizeof(on));
    DWORD corner=2;
    dwm(hwnd,33,&corner,sizeof(corner));
    DWORD borderNone=0xFFFFFFFE;
    dwm(hwnd,34,&borderNone,sizeof(borderNone));
  }
    { HICON bi=(HICON)LoadImageW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(3),IMAGE_ICON,GetSystemMetrics(SM_CXICON),GetSystemMetrics(SM_CYICON),0);
    HICON si=(HICON)LoadImageW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(3),IMAGE_ICON,GetSystemMetrics(SM_CXSMICON),GetSystemMetrics(SM_CYSMICON),0);
    if (bi) SendMessageW(hwnd,WM_SETICON,ICON_BIG,(LPARAM)bi);
    if (si) SendMessageW(hwnd,WM_SETICON,ICON_SMALL,(LPARAM)si); }
  ShowWindow(hwnd,SW_SHOW);
  MSG m;
  while (GetMessageW(&m,nullptr,0,0)>0) { TranslateMessage(&m); DispatchMessageW(&m); }
  return 0;
}
#endif
