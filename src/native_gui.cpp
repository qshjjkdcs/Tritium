#ifdef _WIN32
#include "uci.h"
#include "inter_fonts.h"
#include "platform_logos.h"
#include <cstring>
#include "engine_settings.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <string>
#include <vector>
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>

#ifndef TRITIUM_ELO_LOCK
#define TRITIUM_ELO_LOCK 0
#endif

namespace {
using std::wstring;

struct Palette { COLORREF window, sidebar, panel, line, text, muted, accent, accentText, sel, hover; };
Palette P;
bool darkTheme = true;
LONG (WINAPI* gDwm)(HWND,DWORD,LPCVOID,DWORD) = nullptr;
double Ui = 1.0;   // device pixels per logical pixel (96 dpi = 1.0)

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

void applyTheme(bool dark) {
  darkTheme = dark;
  if (dark) P = { RGB(0,0,0), RGB(0,0,0), RGB(28,28,31), RGB(55,56,60),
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
  std::ifstream f(themeFile());
  std::string line;
  if (std::getline(f, line)) return line != "light";
  return true;
}
void saveTheme(bool dark) {
  std::string p = themeFile();
  CreateDirectoryA(p.substr(0, p.find_last_of('\\')).c_str(), nullptr);
  std::FILE* f = std::fopen(p.c_str(), "w");
  if (f) { std::fputs(dark ? "dark" : "light", f); std::fclose(f); }
}

void setWindowIcons(HWND hwnd) {
  HINSTANCE hi=GetModuleHandleW(nullptr);
  int id=darkTheme?1:2;
  HICON big=(HICON)LoadImageW(hi,MAKEINTRESOURCEW(id),IMAGE_ICON,
    GetSystemMetrics(SM_CXICON),GetSystemMetrics(SM_CYICON),0);
  HICON small=(HICON)LoadImageW(hi,MAKEINTRESOURCEW(id),IMAGE_ICON,
    GetSystemMetrics(SM_CXSMICON),GetSystemMetrics(SM_CYSMICON),0);
  if (big) SendMessageW(hwnd,WM_SETICON,ICON_BIG,(LPARAM)big);
  if (small) SendMessageW(hwnd,WM_SETICON,ICON_SMALL,(LPARAM)small);
}

enum Action { A_PAGE=1000, A_THEME, A_ELO, A_HASH_DN, A_HASH_UP, A_THREADS_DN, A_THREADS_UP,
              A_MPV_DN, A_MPV_UP, A_HUMAN, A_SEND, A_MIN, A_MAX, A_CLOSE, A_HOME_CONFIGURE, A_HOME_ATTACH, A_ATTACH_BACK };
struct Hot { RECT r; int action; long param; };

const wchar_t* pages[] = { L"General", L"Engine", L"Appearance", L"Deuterium", L"Feedback", L"About" };
const int PAGE_COUNT = 6;
const int TOP=36;

struct Desktop {
  HWND win{}, edit{};
  HFONT font{}, bold{}, heading{}, small{}, btn{}, word{};
  bool feedbackEdit=false;
  bool home=true; bool attachView=false; int mouseX=0, mouseY=0;
  int trans=0, transTo=0; double transT=0, transX=0, transY=0;
  bool dragging=false;
  int eloX=286, eloW=420;
  int page=0;
  std::vector<Hot> hots;
  int clientW=0, clientH=0;

  int elo() const { return static_cast<int>(UCI::Options["Elo"]); }
  int opt(const char* n) const { return static_cast<int>(UCI::Options[n]); }

  void invalidate() { InvalidateRect(win,nullptr,FALSE); }

  static void box(HDC dc,int x,int y,int w,int h,COLORREF color,int radius=0) {
    x=(int)(x*Ui); y=(int)(y*Ui); w=(int)(w*Ui); h=(int)(h*Ui); radius=(int)(radius*Ui);
    auto brush=SelectObject(dc,GetStockObject(DC_BRUSH));
    auto pen=SelectObject(dc,GetStockObject(NULL_PEN));
    SetDCBrushColor(dc,color);
    if (radius) RoundRect(dc,x,y,x+w+1,y+h+1,radius,radius);
    else Rectangle(dc,x,y,x+w+1,y+h+1);
    SelectObject(dc,brush); SelectObject(dc,pen);
  }
  static void frame(HDC dc,int x,int y,int w,int h,COLORREF color,int radius=0) {
    x=(int)(x*Ui); y=(int)(y*Ui); w=(int)(w*Ui); h=(int)(h*Ui); radius=(int)(radius*Ui);
    HPEN pen=CreatePen(PS_SOLID,std::max(1,(int)Ui),color);
    auto oldPen=SelectObject(dc,pen);
    auto oldBrush=SelectObject(dc,GetStockObject(NULL_BRUSH));
    if (radius) RoundRect(dc,x,y,x+w+1,y+h+1,radius,radius);
    else Rectangle(dc,x,y,x+w+1,y+h+1);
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
  static void para(HDC dc,HFONT face,COLORREF color,int x,int y,int w,int h,const wstring& label) {
    x=(int)(x*Ui); y=(int)(y*Ui); w=(int)(w*Ui); h=(int)(h*Ui);
    auto old=SelectObject(dc,face);
    SetBkMode(dc,TRANSPARENT); SetTextColor(dc,color);
    RECT r{x,y,x+w,y+h};
    DrawTextW(dc,label.c_str(),-1,&r,DT_LEFT|DT_WORDBREAK|DT_NOPREFIX|DT_END_ELLIPSIS);
    SelectObject(dc,old);
  }
  static HFONT face(int size,int weight=FW_NORMAL,const wchar_t* name=L"Inter") {
    return CreateFontW(-(int)(size*Ui),0,0,0,weight,FALSE,FALSE,FALSE,DEFAULT_CHARSET,
      OUT_DEFAULT_PRECIS,CLIP_DEFAULT_PRECIS,ANTIALIASED_QUALITY,DEFAULT_PITCH,name);
  }
  void hot(int x,int y,int w,int h,int action,long param=0) {
    Hot hh; hh.r={x,y,x+w,y+h}; hh.action=action; hh.param=param; hots.push_back(hh);
  }
  void separator(HDC dc,int x,int y,int w) { box(dc,x,y,w,1,P.line); }

  int header(HDC dc,int x,int &y,int w,const wchar_t* title,const wchar_t* desc) {
    (void)desc;
    text(dc,heading,P.text,x,y,w,42,title);
    y+=46;
    separator(dc,x,y,w); y+=14;
    return y;
  }
  // Title + description on the left; returns row height used.
  void rowText(HDC dc,int x,int y,int w,const wchar_t* title,const wchar_t* desc) {
    (void)desc;
    text(dc,bold,P.text,x,y,w-260,24,title);
  }
  void toggle(HDC dc,int x,int y,bool on) {
    box(dc,x,y,46,24,on?P.accent:P.line,12);
    box(dc,x+(on?22:2),y+2,20,20,on?P.accentText:P.panel,10);
  }
  void pillButton(HDC dc,int x,int y,int w,const wchar_t* label,bool primary,int action,long param=0) {
    bool hov = mouseX>=x && mouseX<x+w && mouseY>=y && mouseY<y+32;
    if (primary) { box(dc,x,y,w,32,P.accent,10); text(dc,bold,P.accentText,x,y,w,32,label,DT_CENTER); }
    else { box(dc,x,y,w,32,hov?P.hover:P.panel,10); frame(dc,x,y,w,32,P.line,10); text(dc,bold,P.text,x,y,w,32,label,DT_CENTER); }
    hot(x,y,w,32,action,param);
  }
  void spin(HDC dc,int x,int y,int value,int dn,int up,int step) {
    box(dc,x,y-4,28,30,P.panel,8); frame(dc,x,y-4,28,30,P.line,8);
    text(dc,bold,P.text,x,y-4,28,30,L"\u2212",DT_CENTER); hot(x,y-4,28,30,dn);
    wchar_t buf[24]; _snwprintf_s(buf,24,_TRUNCATE,L"%d",value);
    text(dc,bold,P.text,x+30,y-4,52,30,buf,DT_CENTER);
    box(dc,x+84,y-4,28,30,P.panel,8); frame(dc,x+84,y-4,28,30,P.line,8);
    text(dc,bold,P.text,x+84,y-4,28,30,L"+",DT_CENTER); hot(x+84,y-4,28,30,up);
  }

  void paintSidebar(HDC dc,int h) {
    box(dc,0,0,250,h,P.sidebar);
    box(dc,250,0,1,h,P.line);
    text(dc,heading,P.text,22,18+TOP,200,36,L"Tritium");
    text(dc,small,P.muted,22,54+TOP,200,20,L"UCI engine settings");
    int y=96+TOP;
    for (int i=0;i<PAGE_COUNT;i++) {
      bool sel=(i==page);
      if (sel) box(dc,10,y-4,230,36,P.sel,10);
      text(dc,font,sel?P.text:P.muted,26,y-4,200,36,pages[i]);
      hot(10,y-4,230,36,A_PAGE,i);
      y+=42;
    }
    text(dc,small,P.muted,22,h-34,210,20,L"v0.1.18  \u00b7  UCI engine");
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

  void drawLogo(HDC dc,int x,int y,int sz,const PlatformLogo &lg) {
    BITMAPINFO bi{}; bi.bmiHeader.biSize=sizeof(BITMAPINFOHEADER); bi.bmiHeader.biWidth=lg.w; bi.bmiHeader.biHeight=-lg.h; bi.bmiHeader.biPlanes=1; bi.bmiHeader.biBitCount=32; bi.bmiHeader.biCompression=BI_RGB;
    void* bits=nullptr; HBITMAP bm=CreateDIBSection(dc,&bi,DIB_RGB_COLORS,&bits,nullptr,0);
    if (!bm||!bits) return;
    std::memcpy(bits,lg.bgra,(size_t)lg.w*lg.h*4);
    HDC md=CreateCompatibleDC(dc); auto old=SelectObject(md,bm);
    BLENDFUNCTION bf; bf.BlendOp=AC_SRC_OVER; bf.BlendFlags=0; bf.SourceConstantAlpha=255; bf.AlphaFormat=AC_SRC_ALPHA;
    AlphaBlend(dc,(int)(x*Ui),(int)(y*Ui),(int)(sz*Ui),(int)(sz*Ui),md,0,0,lg.w,lg.h,bf);
    SelectObject(md,old); DeleteObject(bm); DeleteDC(md);
  }

  void paintAttachView(HDC dc,int w,int h) {
    int x=60, y=56, cw=w-120;
    text(dc,heading,P.text,x,y,cw,44,L"Attach supported platforms");
    text(dc,small,P.muted,x,y+52,cw,20,L"Supported platforms");
    int gx=x, gy=y+92, gap=18, cols=3;
    int cwid=(cw-gap*(cols-1))/cols, chh=118;
    static const wchar_t* notes[7]={L"",L"",L"",L"",L"",L"coming soon",L"web platform - WASM coming soon"};
    for (int i=0;i<kPlatformLogoCount;i++) {
      int r=i/cols, c=i%cols;
      int cx=gx+c*(cwid+gap), cy=gy+r*(chh+gap);
      box(dc,cx,cy,cwid,chh,P.panel,14);
      drawLogo(dc,cx+(cwid-44)/2,cy+14,44,kPlatformLogos[i]);
      text(dc,bold,P.text,cx,cy+62,cwid,24,kPlatformLogos[i].name,DT_CENTER);
      if (notes[i][0]) text(dc,small,P.muted,cx,cy+88,cwid,18,notes[i],DT_CENTER);
    }
    box(dc,x,h-70,110,36,P.panel,10); frame(dc,x,h-70,110,36,P.line,10);
    text(dc,bold,P.text,x,h-70,110,36,L"Back",DT_CENTER);
    hot(x,h-70,110,36,A_ATTACH_BACK);
  }

  void paintGeneral(HDC dc,int x,int y,int w) {
    y=header(dc,x,y,w,L"This app on this computer",nullptr);
    rowText(dc,x,y,w,L"Engine",nullptr);
    text(dc,small,P.muted,x+w-220,y,220,24,L"UCI",DT_RIGHT); y+=46;
    separator(dc,x,y,w); y+=14;
    rowText(dc,x,y,w,L"Version",nullptr); text(dc,small,P.muted,x+w-220,y,220,24,L"v0.1.18",DT_RIGHT); y+=46;
    separator(dc,x,y,w); y+=14;
    rowText(dc,x,y,w,L"Appearance",nullptr);
    pillButton(dc,x+w-110,y,100,darkTheme?L"Dark":L"Light",false,A_THEME); y+=50;
  }

  void paintEngine(HDC dc,int x,int y,int w) {
    y=header(dc,x,y,w,L"Engine options",nullptr);
    int e=elo();
    text(dc,bold,P.text,x,y,w-260,24,L"Target Elo");
    wchar_t val[40];
#if TRITIUM_ELO_LOCK
    _snwprintf_s(val,40,_TRUNCATE,L"%d (locked)",e);
#else
    if (e>=2800) wcscpy_s(val,40,L"2800 - Full strength"); else _snwprintf_s(val,40,_TRUNCATE,L"%d",e);
#endif
    text(dc,bold,P.accent,x+w-220,y,220,24,val,DT_RIGHT);
    y+=36;
    int sx=x, sw=420, sy=y+8, sh=8;
    eloX=sx; eloW=sw;
    box(dc,sx,sy,sw,sh,P.line,4);
    int pos = e<=800 ? 0 : (e>=2800 ? sw : (e-800)*sw/2000);
    box(dc,sx,sy,pos,sh,P.accent,4);
    box(dc,sx+pos-7,sy-3,14,14,P.accentText,7); frame(dc,sx+pos-7,sy-3,14,14,P.accent,7);
    if (!TRITIUM_ELO_LOCK) hot(sx-10,sy-10,sw+20,32,A_ELO);
    text(dc,small,P.muted,sx,sy+18,60,20,L"800");
    text(dc,small,P.muted,sx+sw-60,sy+18,60,20,L"2800",DT_RIGHT);
    y+=58;
    separator(dc,x,y,w); y+=16;
    text(dc,bold,P.text,x,y,w,24,L"Resources"); y+=32;
    rowText(dc,x,y,w,L"Hash (MB)",nullptr); spin(dc,x+w-210,y,opt("Hash"),A_HASH_DN,A_HASH_UP,0); y+=46;
    rowText(dc,x,y,w,L"Threads",nullptr); spin(dc,x+w-210,y,opt("Threads"),A_THREADS_DN,A_THREADS_UP,0); y+=46;
    rowText(dc,x,y,w,L"MultiPV",nullptr); spin(dc,x+w-210,y,opt("MultiPV"),A_MPV_DN,A_MPV_UP,0); y+=46;
    separator(dc,x,y,w); y+=14;
    bool human=std::string(UCI::Options["HumanLike"])==std::string("true");
    rowText(dc,x,y,w,L"Human-like play",nullptr);
    toggle(dc,x+w-56,y+2,human); hot(x+w-70,y-4,90,40,A_HUMAN); y+=46;
  }

  void paintAppearance(HDC dc,int x,int y,int w) {
    y=header(dc,x,y,w,L"Appearance",nullptr);
    rowText(dc,x,y,w,L"Theme",nullptr);
    int bx=x+w-190;
    box(dc,bx,y-2,90,34,darkTheme?P.accent:P.panel,10); frame(dc,bx,y-2,90,34,darkTheme?P.accent:P.line,10);
    text(dc,bold,darkTheme?P.accentText:P.text,bx,y-2,90,34,L"Dark",DT_CENTER); hot(bx,y-2,90,34,A_THEME);
    box(dc,bx+94,y-2,90,34,!darkTheme?P.accent:P.panel,10); frame(dc,bx+94,y-2,90,34,!darkTheme?P.accent:P.line,10);
    text(dc,bold,!darkTheme?P.accentText:P.text,bx+94,y-2,90,34,L"Light",DT_CENTER); hot(bx+94,y-2,90,34,A_THEME);
    y+=50;
  }

  void paintDeuterium(HDC dc,int x,int y,int w) {
    y=header(dc,x,y,w,L"Deuterium",nullptr);
    rowText(dc,x,y,w,L"Status",nullptr);
    text(dc,small,P.muted,x+w-160,y,160,24,L"optional",DT_RIGHT); y+=46;
    separator(dc,x,y,w); y+=14;
    rowText(dc,x,y,w,L"Game-data sharing",nullptr);
    text(dc,small,P.muted,x+w-160,y,160,24,L"external",DT_RIGHT); y+=46;
  }

  void paintFeedback(HDC dc,int x,int y,int w) {
    y=header(dc,x,y,w,L"Feedback",nullptr);
    feedbackEdit=true;
    MoveWindow(edit,(int)(x*Ui),(int)(y*Ui),(int)((w-40)*Ui),(int)(160*Ui),TRUE);
    ShowWindow(edit,SW_SHOW);
    pillButton(dc,x,y+176,180,L"Open email draft",true,A_SEND);
  }

  void paintAbout(HDC dc,int x,int y,int w) {
    y=header(dc,x,y,w,L"About Tritium",nullptr);
    rowText(dc,x,y,w,L"License",nullptr); text(dc,small,P.muted,x+w-160,y,160,24,L"GPL-3.0",DT_RIGHT); y+=46;
    separator(dc,x,y,w); y+=14;
    rowText(dc,x,y,w,L"Repository",nullptr); text(dc,small,P.muted,x+w-160,y,160,24,L"public",DT_RIGHT); y+=46;
  }

  void spacedText(HDC dc,HFONT face,COLORREF color,int centre,int y,const wchar_t* label,int tracking) {
    auto old=SelectObject(dc,face);
    SetBkMode(dc,TRANSPARENT); SetTextColor(dc,color);
    std::wstring s(label);
    int tr=(int)(tracking*Ui), total=0;
    std::vector<int> ws(s.size());
    for (size_t i=0;i<s.size();++i) { SIZE sz{}; GetTextExtentPoint32W(dc,&s[i],1,&sz); ws[i]=sz.cx; total+=sz.cx+tr; }
    total-=tr;
    int x=(int)(centre*Ui)-total/2;
    for (size_t i=0;i<s.size();++i) { if (s[i]!=L' ') TextOutW(dc,x,(int)(y*Ui),&s[i],1); x+=ws[i]+tr; }
    SelectObject(dc,old);
  }

  static constexpr unsigned char kHomeWave[30][60] = {
    {0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,9,14,19,20,19,15,13,12,13,12,9,5,1,0,0,0,0},
    {0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,6,13,22,30,36,38,36,30,26,25,27,25,21,15,8,2,0,0,0},
    {0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,6,9,12,19,30,44,56,64,66,62,53,47,46,49,47,41,31,21,11,3,0,0},
    {0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,4,10,16,22,27,38,54,74,88,96,96,90,77,70,69,74,72,65,52,38,23,11,1,0},
    {0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,8,19,30,40,48,62,82,106,120,126,122,112,97,89,89,96,96,89,74,57,38,20,8,2},
    {0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,12,28,45,58,66,82,104,128,142,145,137,124,107,99,99,108,109,103,89,70,48,28,13,6},
    {0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,0,0,0,2,17,40,61,76,82,94,113,135,146,146,136,121,103,94,95,105,108,104,92,75,53,33,16,9},
    {0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,5,9,11,9,4,0,5,23,51,75,88,88,93,104,121,128,127,115,101,84,76,76,85,90,89,80,68,49,32,17,10},
    {0,0,0,2,5,3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,6,14,22,27,26,19,13,16,38,71,98,107,99,94,96,106,109,104,92,78,63,56,57,65,71,73,69,61,46,32,19,12},
    {0,0,3,12,17,13,7,2,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,5,13,23,35,45,49,44,37,40,64,98,125,128,111,96,88,92,90,83,71,58,45,39,40,48,54,59,58,54,43,32,20,15},
    {0,0,11,25,32,27,18,10,8,6,4,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,8,17,28,42,56,66,67,65,70,93,124,147,145,121,98,85,85,80,72,59,47,36,31,32,40,46,52,53,52,43,34,23,17},
    {0,0,20,40,50,43,32,22,19,16,12,7,3,0,0,0,0,0,0,0,0,0,0,0,0,0,3,8,16,26,39,55,68,77,83,91,109,130,142,133,108,84,70,68,63,55,44,34,25,21,23,29,35,41,43,43,36,29,20,16},
    {0,3,28,52,66,60,49,39,35,30,24,16,9,4,1,0,1,1,0,0,0,0,0,0,0,0,0,4,9,16,26,39,51,63,73,82,94,104,106,96,76,58,49,48,44,38,30,22,16,13,14,19,24,28,30,31,26,21,15,11},
    {0,4,32,59,75,71,61,52,50,44,35,24,15,8,3,2,3,2,0,0,0,0,0,0,0,0,0,0,0,3,9,17,26,35,44,52,58,60,57,48,36,28,25,25,23,20,15,10,6,4,5,8,11,15,16,17,14,11,7,5},
    {0,3,30,56,74,72,67,61,62,57,48,35,23,14,8,5,6,5,1,0,0,0,0,0,0,0,0,0,0,0,2,5,8,12,15,18,20,19,15,11,7,7,8,10,10,8,5,2,0,0,0,2,4,6,6,7,5,3,0,0},
    {0,0,22,45,61,62,62,62,67,66,58,46,34,22,15,12,12,11,7,3,0,0,0,0,4,9,14,17,18,16,15,14,14,12,10,7,4,1,0,0,0,0,0,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,14,33,47,52,59,68,80,84,80,69,56,41,32,28,29,28,26,21,17,15,17,24,35,46,57,62,62,56,50,46,42,34,26,17,9,3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,7,22,36,44,57,74,94,105,108,100,86,68,57,53,57,59,58,53,49,46,49,61,79,97,112,118,114,102,90,80,72,60,46,33,22,12,4,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,3,16,30,40,58,81,108,126,135,131,118,98,87,85,94,101,104,100,93,87,90,104,125,145,159,161,150,130,110,94,82,68,52,38,25,16,8,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,0,10,22,32,51,76,105,129,145,147,139,121,112,115,132,144,150,147,138,126,124,134,152,165,171,165,149,123,99,80,66,53,40,28,19,12,6,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,0,4,14,23,38,61,89,115,136,145,143,129,127,137,161,178,189,186,174,155,146,145,153,156,153,143,125,102,80,63,52,42,32,23,15,8,4,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,0,0,5,11,23,41,65,89,113,127,130,123,126,141,169,189,202,198,185,161,145,136,139,137,136,129,118,103,88,77,70,64,56,44,29,15,5,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,0,0,0,3,11,24,41,62,83,98,104,102,109,127,155,175,187,184,171,146,128,119,129,142,157,163,163,158,151,147,144,140,129,107,74,39,13,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,0,0,0,0,2,10,22,36,53,65,71,72,80,96,120,137,147,145,134,112,99,100,130,167,205,227,236,236,234,233,232,229,216,183,129,70,24,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,0,0,0,0,0,1,8,17,28,36,41,43,51,65,84,97,106,104,96,79,72,84,129,185,239,255,255,255,255,255,255,255,255,231,165,91,33,4,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,0,0,0,0,0,0,1,6,12,16,20,22,29,40,53,63,70,69,63,51,48,63,108,163,214,243,255,255,255,255,255,255,243,212,153,86,31,3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,0,0,0,0,0,0,0,0,3,6,9,11,16,24,34,42,47,47,42,34,31,41,72,110,144,164,172,173,172,172,172,172,165,145,105,59,21,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,0,0,0,0,0,0,0,0,0,0,1,3,6,11,18,23,26,26,24,18,15,19,32,50,66,76,79,79,79,79,79,79,76,67,48,26,7,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,6,9,11,11,9,6,4,4,7,12,17,20,21,20,20,20,20,20,19,17,11,3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
    {0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0},
  };

  void paintHome(HDC dc,int w,int h) {
    double cx=w/2.0, cy=h*0.29;
    double rx=w*0.106, ry=rx*0.75, R=(rx+ry)/2.0;
    double band=6.5;
    double eyeW=rx*0.095, eyeH=ry*0.27, eyeDX=rx*0.365, eyeCY=cy;
    double mx=(double)mouseX, my=(double)mouseY;
    double shx=0, shy=0;
    if (mouseX!=0 || mouseY!=0) {
      double dxm=mx-cx, dym=my-cy; double hl=std::sqrt(dxm*dxm+dym*dym);
      if (hl>1.0) { double s=std::min(1.0,hl/(R*0.35))*R*0.16; shx=dxm/hl*s; shy=dym/hl*s; }
    }
    auto eyeAt=[&](int side,double &ex,double &ey) {
      ex=cx+side*eyeDX; ey=eyeCY;
      if (mouseX==0 && mouseY==0) return;
      double dx=mx-ex, dy=my-ey; double len=std::sqrt(dx*dx+dy*dy);
      double s=std::min(1.0,len/(R*0.35))*R*0.26;
      if (len>1.0) { ex+=dx/len*s; ey+=dy/len*s; }
    };
    double ex1,ey1,ex2,ey2; eyeAt(-1,ex1,ey1); eyeAt(1,ex2,ey2);
    double tt=(double)(GetTickCount64()%1000000)/1000.0;
    int bw=340, bh=50, bx=(w-bw)/2, b1y=h-200, b2y=b1y+bh+14;

    int pw=(int)(w*Ui), ph=(int)(h*Ui);
    BITMAPINFO bmi{};
    bmi.bmiHeader.biSize=sizeof(BITMAPINFOHEADER);
    bmi.bmiHeader.biWidth=pw; bmi.bmiHeader.biHeight=-ph;
    bmi.bmiHeader.biPlanes=1; bmi.bmiHeader.biBitCount=32; bmi.bmiHeader.biCompression=BI_RGB;
    void* bits=nullptr;
    HDC md=CreateCompatibleDC(dc);
    HBITMAP bm=CreateDIBSection(dc,&bmi,DIB_RGB_COLORS,&bits,nullptr,0);
    HGDIOBJ obm=SelectObject(md,bm);
    DWORD bgc=(DWORD)(GetRValue(P.window) | (GetGValue(P.window)<<8) | (GetBValue(P.window)<<16));
    DWORD* px=(DWORD*)bits;
    for (int i=0;i<pw*ph;i++) px[i]=bgc;
    const int G=6;
    for (int gy=TOP+6; gy<h-6; gy+=G) for (int gx=4; gx<w-4; gx+=G) {
      if (gx>=bx-4 && gx<bx+bw+4 && ((gy>=b1y-4&&gy<b1y+bh+4)||(gy>=b2y-4&&gy<b2y+bh+4))) continue;
      double dx=gx-cx-shx, dy=gy-cy-shy;
      double qx=dx/rx, qy=dy/ry, q=std::sqrt(qx*qx+qy*qy);
      double d=std::fabs(q-1.0)*R;
      double b=0.0;
      if (d<band) b=1.0; else { double t=(d-band)/(R*0.12); b=std::exp(-t*t); }
      for (int k=0;k<2;k++) {
        double ex=k?ex2:ex1, ey=k?ey2:ey1;
        double u=(gx-ex)/eyeW, v=(gy-ey)/eyeH, q2=std::sqrt(u*u+v*v);
        double bb = q2<=1.0 ? 1.0 : std::exp(-std::pow(((q2-1.0)*eyeH)/(R*0.08),2));
        if (bb>b) b=bb;
      }
      if (q > 1.0 + band/R) {
        double fx=(gx/(double)w)*60.0-0.5 + tt*3.0;
        double fy=(gy/(double)h)*30.0-0.5 + tt*0.6;
        int x0=(int)std::floor(fx), y0=(int)std::floor(fy);
        double tx=fx-x0, ty=fy-y0;
        auto at=[&](int ix,int iy)->double { ix=((ix%60)+60)%60; iy=((iy%30)+30)%30; return kHomeWave[iy][ix]/255.0; };
        double f=(at(x0,y0)*(1-tx)+at(x0+1,y0)*tx)*(1-ty)+(at(x0,y0+1)*(1-tx)+at(x0+1,y0+1)*tx)*ty;
        double bg=0.025+0.64*f;
        if (bg>b) b=bg;
      }
      if (trans==1) {
        double ddx=gx-transX, ddy=gy-transY; double dr=std::sqrt(ddx*ddx+ddy*ddy);
        double age=nowS()-transT;
        double ring=std::exp(-std::pow((dr-age*900.0)/70.0,2));
        double rb=ring*std::max(0.0,1.0-age/0.72);
        if (rb>b) b=rb;
      }
      if (b<0.025) continue;
      if (b>1.0) b=1.0;
      int v;
      if (darkTheme) v=(int)(255*b); else v=(int)(250 - (250-24)*b);
      double rad=1.15+0.75*b;
      int pcx=(int)(gx*Ui), pcy=(int)(gy*Ui), pr=(int)(rad*Ui+0.5);
      DWORD col=(DWORD)((v<<16)|(v<<8)|v);
      for (int yy=-pr; yy<=pr; ++yy) { int y=pcy+yy; if (y<0||y>=ph) continue; int dy2=yy*yy; DWORD* row=px+y*pw; for (int xx=-pr; xx<=pr; ++xx) if (xx*xx+dy2<=pr*pr) { int x=pcx+xx; if (x>=0&&x<pw) row[x]=col; } }
    }
    BitBlt(dc,0,0,pw,ph,md,0,0,SRCCOPY);
    SelectObject(md,obm); DeleteObject(bm); DeleteDC(md);

    spacedText(dc,word,darkTheme?RGB(244,244,248):RGB(20,20,24),w/2,(int)(h*0.452),L"TRITIUM",16);
    spacedText(dc,small,darkTheme?RGB(186,186,194):RGB(100,101,110),w/2,(int)(h*0.612),L"ADAPTIVE CHESS INTELLIGENCE",4);

    bool hov1 = mouseX>=bx && mouseX<bx+bw && mouseY>=b1y && mouseY<b1y+bh;
    bool hov2 = mouseX>=bx && mouseX<bx+bw && mouseY>=b2y && mouseY<b2y+bh;
    COLORREF pbg = darkTheme ? (hov1?RGB(255,255,255):RGB(240,240,243)) : (hov1?RGB(88,117,236):RGB(72,102,224));
    box(dc,bx,b1y,bw,bh,pbg,14);
    text(dc,btn,darkTheme?RGB(12,12,14):RGB(255,255,255),bx,b1y,bw,bh,L"Configure settings",DT_CENTER);
    hot(bx,b1y,bw,bh,A_HOME_CONFIGURE);
    COLORREF sbg = darkTheme ? (hov2?RGB(30,30,34):RGB(16,16,18)) : (hov2?RGB(222,223,230):RGB(236,237,241));
    box(dc,bx,b2y,bw,bh,sbg,14);
    frame(dc,bx,b2y,bw,bh,darkTheme?(hov2?RGB(76,76,86):RGB(46,46,52)):RGB(200,202,212),14);
    text(dc,btn,darkTheme?RGB(225,225,232):RGB(30,30,36),bx,b2y,bw,bh,L"Attach supported platforms",DT_CENTER);
    hot(bx,b2y,bw,bh,A_HOME_ATTACH);
  }

  void paint(HDC dc,int w,int h) {
    clientW=w; clientH=h; hots.clear(); feedbackEdit=false;
    box(dc,0,0,w,h,P.window);
    if (home) { topBar(dc,w); paintHome(dc,w,h); if (!feedbackEdit) ShowWindow(edit,SW_HIDE); return; }
    if (attachView) { topBar(dc,w); paintAttachView(dc,w,h); if (!feedbackEdit) ShowWindow(edit,SW_HIDE); return; }
    paintSidebar(dc,h);
    topBar(dc,w);
    int x=286, y=26+TOP, cw=w-x-30;
    switch (page) {
      case 0: paintGeneral(dc,x,y,cw); break;
      case 1: paintEngine(dc,x,y,cw); break;
      case 2: paintAppearance(dc,x,y,cw); break;
      case 3: paintDeuterium(dc,x,y,cw); break;
      case 4: paintFeedback(dc,x,y,cw); break;
      case 5: paintAbout(dc,x,y,cw); break;
    }
    if (!feedbackEdit) ShowWindow(edit,SW_HIDE);
  }

  void render() {
    PAINTSTRUCT ps;
    HDC dst=BeginPaint(win,&ps);
    RECT r; GetClientRect(win,&r);
    static HDC dc=nullptr; static HBITMAP buffer=nullptr; static HGDIOBJ old=nullptr; static int bw=0,bh=0;
    if (!dc || bw!=r.right || bh!=r.bottom) {
      if (dc) { SelectObject(dc,old); DeleteObject(buffer); DeleteDC(dc); }
      dc=CreateCompatibleDC(dst); buffer=CreateCompatibleBitmap(dst,r.right,r.bottom); old=SelectObject(dc,buffer); bw=r.right; bh=r.bottom;
    }
    paint(dc,(int)(r.right/Ui),(int)(r.bottom/Ui));
    double fade=0;
    if (trans==1) fade=std::min(0.85,std::max(0.0,(nowS()-transT-0.08)/0.55));
    else if (trans==2) fade=std::max(0.0,1.0-(nowS()-transT)/0.35);
    if (fade>0.01) fadeBlack(dc,(int)(r.right/Ui),(int)(r.bottom/Ui),fade);
    BitBlt(dst,0,0,r.right,r.bottom,dc,0,0,SRCCOPY);
    EndPaint(win,&ps);
  }

  double nowS() const { return (double)GetTickCount64()/1000.0; }
  void startTransition(int to) {
    trans=1; transTo=to; transT=nowS(); transX=clientW/2.0;
    double hh=clientH;
    transY=(to==1)? hh-200+25 : hh-200+50+14+25;
    SetTimer(win,1,25,nullptr);
    invalidate();
  }
  void tick() {
    if (trans==1) { if (nowS()-transT>=0.72) { home=false; if (transTo==1) { attachView=false; page=0; } else attachView=true; trans=2; transT=nowS(); } invalidate(); }
    else if (trans==2) { if (nowS()-transT>=0.35) { trans=0; SetTimer(win,1,70,nullptr); } invalidate(); }
    else if (home) invalidate();
  }
  void fadeBlack(HDC dc,int w,int h,double alpha) {
    if (alpha<=0.01) return;
    int W=(int)(w*Ui), H=(int)(h*Ui);
    static HDC md=nullptr; static HBITMAP bm=nullptr;
    if (!md) { md=CreateCompatibleDC(dc); bm=CreateCompatibleBitmap(dc,1,1); auto o=SelectObject(md,bm); RECT rr{0,0,1,1}; FillRect(md,&rr,(HBRUSH)GetStockObject(BLACK_BRUSH)); SelectObject(md,o); }
    BLENDFUNCTION bf; bf.BlendOp=AC_SRC_OVER; bf.BlendFlags=0; bf.SourceConstantAlpha=(BYTE)(alpha*255); bf.AlphaFormat=0;
    AlphaBlend(dc,0,0,W,H,md,0,0,1,1,bf);
  }

  void setEloFromX(int clickX) {
    double t=(double)(clickX-eloX)/eloW; t=std::max(0.0,std::min(1.0,t));
    int v=800+(int)(t*2000+0.5);
    UCI::Options["Elo"].set(std::to_string(v));
    saveEngineSettings();
    invalidate();
  }

  void act(int action,long param) {
    switch (action) {
      case A_PAGE: page=(int)param; invalidate(); break;
      case A_THEME: applyTheme(!darkTheme); saveTheme(darkTheme);
        if (gDwm) { BOOL d=darkTheme?TRUE:FALSE; gDwm(win,20,&d,sizeof(d)); }
        setWindowIcons(win);
        invalidate(); break;
      case A_ELO: setEloFromX((int)param); break;
      case A_HASH_DN: UCI::Options["Hash"].set(std::to_string(std::max(1,opt("Hash")/2))); invalidate(); break;
      case A_HASH_UP: UCI::Options["Hash"].set(std::to_string(std::min(33554432,opt("Hash")*2))); invalidate(); break;
      case A_THREADS_DN: UCI::Options["Threads"].set(std::to_string(std::max(1,opt("Threads")-1))); invalidate(); break;
      case A_THREADS_UP: UCI::Options["Threads"].set(std::to_string(std::min(1024,opt("Threads")+1))); invalidate(); break;
      case A_MPV_DN: UCI::Options["MultiPV"].set(std::to_string(std::max(1,opt("MultiPV")-1))); invalidate(); break;
      case A_MPV_UP: UCI::Options["MultiPV"].set(std::to_string(std::min(224,opt("MultiPV")+1))); invalidate(); break;
      case A_HUMAN: { bool h=std::string(UCI::Options["HumanLike"])==std::string("true");
        UCI::Options["HumanLike"].set(h?"false":"true"); invalidate(); break; }
      case A_SEND: sendFeedback(); break;
      case A_HOME_CONFIGURE: if (home && !trans) startTransition(1); break;
      case A_HOME_ATTACH: if (home && !trans) startTransition(2); break;
      case A_ATTACH_BACK: attachView=false; home=true; invalidate(); break;
      case A_MIN: ShowWindow(win,SW_MINIMIZE); break;
      case A_MAX: ShowWindow(win,IsZoomed(win)?SW_RESTORE:SW_MAXIMIZE); break;
      case A_CLOSE: PostMessageW(win,WM_CLOSE,0,0); break;
    }
    saveEngineSettings();
  }

  void click(int x,int y) {
    x=(int)(x/Ui); y=(int)(y/Ui);
    if (trans) return;
    for (size_t i=0;i<hots.size();++i) {
      RECT &r=hots[i].r;
      if (x>=r.left && x<r.right && y>=r.top && y<r.bottom) {
        if (hots[i].action==A_ELO) { dragging=true; SetCapture(win); setEloFromX(x); return; }
        act(hots[i].action,hots[i].param); return;
      }
    }
  }

  void sendFeedback() {
    wchar_t message[451]{};
    GetWindowTextW(edit,message,451);
    if (wstring(message).find_first_not_of(L" \t\r\n")==wstring::npos) { SetFocus(edit); return; }
    char bytes[2048]{};
    int n=WideCharToMultiByte(CP_UTF8,0,message,-1,bytes,sizeof(bytes),nullptr,nullptr);
    wstring url=L"mailto:cymevan@gmail.com?subject=Tritium%20feedback&body=";
    const wchar_t* hex=L"0123456789ABCDEF";
    for (int i=0;i<n-1;i++) { unsigned char c=bytes[i]; url+=L'%'; url+=hex[c>>4]; url+=hex[c&15]; }
    if (url.size()>2000 || (INT_PTR)ShellExecuteW(win,L"open",url.c_str(),nullptr,nullptr,SW_SHOWNORMAL)<=32)
      MessageBoxW(win,L"Use a shorter message and try again. Nothing was sent.",L"Tritium feedback",MB_OK);
  }

  void layout() {
    RECT r; GetClientRect(win,&r);
    // feedback edit is positioned in paintFeedback
    InvalidateRect(win,nullptr,FALSE);
  }

  void create() {
    applyTheme(loadDark());
    font=face(16); bold=face(17,FW_SEMIBOLD); small=face(14); heading=face(32,FW_SEMIBOLD); btn=face(18,FW_SEMIBOLD); word=face(46,FW_SEMIBOLD);
    edit=CreateWindowExW(0,L"EDIT",L"",WS_CHILD|WS_VSCROLL|ES_MULTILINE|ES_AUTOVSCROLL|ES_WANTRETURN,
      0,0,0,0,win,(HMENU)(INT_PTR)901,GetModuleHandleW(nullptr),nullptr);
    SendMessageW(edit,WM_SETFONT,(WPARAM)font,FALSE);
    SendMessageW(edit,EM_SETLIMITTEXT,450,0);
    ShowWindow(edit,SW_HIDE);
  }
  void close() { for (HFONT f : {font,bold,heading,small,btn,word}) DeleteObject(f); }
};

Desktop app;

LRESULT CALLBACK windowProc(HWND hwnd,UINT msg,WPARAM w,LPARAM l) {
  switch (msg) {
    case WM_CREATE: app.win=hwnd; app.create(); return 0;
    case WM_GETMINMAXINFO: {
      auto* mm=reinterpret_cast<MINMAXINFO*>(l);
      mm->ptMinTrackSize={ (LONG)(900*Ui), (LONG)(600*Ui) };
      return 0; }
    case WM_SIZE: if (w!=SIZE_MINIMIZED) app.layout(); return 0;
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: app.render(); return 0;
    case WM_CTLCOLOREDIT:
      SetTextColor((HDC)w,P.text); SetBkColor((HDC)w,P.panel); SetDCBrushColor((HDC)w,P.panel);
      return (LRESULT)GetStockObject(DC_BRUSH);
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
    case WM_MOUSEMOVE: {
      int lx=(int)(LOWORD(l)/Ui), ly=(int)(HIWORD(l)/Ui);
      app.mouseX=lx; app.mouseY=ly;
      if (app.dragging) app.setEloFromX(lx);
      app.invalidate();
      return 0; }
    case WM_LBUTTONUP: if (app.dragging) { app.dragging=false; ReleaseCapture(); } return 0;
    case WM_COMMAND: return 0;
    case WM_TIMER: app.tick(); return 0;
    case WM_DESTROY: app.close(); PostQuitMessage(0); return 0;
  }
  return DefWindowProcW(hwnd,msg,w,l);
}
} // namespace

int runNativeGui() {
  installInterFonts();
  {
    auto setCtx=reinterpret_cast<BOOL(WINAPI*)(void*)>(
      GetProcAddress(GetModuleHandleW(L"user32.dll"),"SetProcessDpiAwarenessContext"));
    if (setCtx) setCtx((void*)-4);  // PER_MONITOR_AWARE_V2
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
  wc.lpszClassName=L"TritiumDesktop";
  if (!RegisterClassW(&wc)) return 1;
  auto hwnd=CreateWindowExW(0,wc.lpszClassName,L"",WS_POPUP|WS_THICKFRAME|WS_MINIMIZEBOX|WS_MAXIMIZEBOX|WS_CLIPCHILDREN,
     CW_USEDEFAULT,CW_USEDEFAULT,(int)(1040*Ui),(int)(730*Ui),nullptr,nullptr,wc.hInstance,nullptr);
  if (!hwnd) return 1;
  auto dwm=reinterpret_cast<LONG(WINAPI*)(HWND,DWORD,LPCVOID,DWORD)>(
    GetProcAddress(LoadLibraryW(L"dwmapi.dll"),"DwmSetWindowAttribute"));
  gDwm=dwm;
  if (dwm) {
    BOOL on=darkTheme?TRUE:FALSE;
    dwm(hwnd,20,&on,sizeof(on));
    DWORD corner=2;  // DWMWCP_ROUND
    dwm(hwnd,33,&corner,sizeof(corner));
    DWORD borderNone=0xFFFFFFFE;  // DWMWA_COLOR_NONE
    dwm(hwnd,34,&borderNone,sizeof(borderNone));  // DWMWA_BORDER_COLOR
  }
  ShowWindow(hwnd,SW_SHOW);
  setWindowIcons(hwnd);
  SetTimer(hwnd,1,70,nullptr);
  MSG m;
  while (GetMessageW(&m,nullptr,0,0)>0) { TranslateMessage(&m); DispatchMessageW(&m); }
  return 0;
}
#endif
