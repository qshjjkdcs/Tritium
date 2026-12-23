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
#ifndef NOMINMAX
#define NOMINMAX
#endif
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include "github_updates.h"
#include "deuterium_link.h"
#include "subsystems.h"
#include <array>
#include "home_wave.h"
#include "plugin_faces.h"
#include "en_croissant_link.h"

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
  if (dark) P = { RGB(0,0,0), RGB(14,16,19), RGB(24,27,31), RGB(47,51,57),
                  RGB(242,242,245), RGB(152,153,160), RGB(141,231,203), RGB(11,33,29),
                  RGB(25,53,47), RGB(34,38,44) };
  else      P = { RGB(250,250,252), RGB(240,240,244), RGB(255,255,255), RGB(222,222,230),
                  RGB(26,27,32), RGB(108,110,120), RGB(18,104,87), RGB(255,255,255),
                  RGB(211,238,229), RGB(232,235,239) };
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
              A_MPV_DN, A_MPV_UP, A_HUMAN, A_SEND, A_MIN, A_MAX, A_CLOSE, A_HOME_CONFIGURE, A_HOME_ATTACH, A_ATTACH_BACK, A_ATTACH_CROISSANT, A_DEUTERIUM, A_MODULE, A_TRAIN_TARGET, A_CHECK_UPDATES };
struct Hot { RECT r; int action; long param; };

const wchar_t* pages[] = { L"General", L"Engine", L"Appearance", L"Deuterium", L"Feedback", L"About", L"Plugins" };
constexpr int PLUGINS_PAGE=6;
const int PAGE_COUNT = int(std::size(pages));
const int TOP=36;

struct Desktop {
  HWND win{}, edit{};
  HFONT font{}, bold{}, heading{}, small{}, btn{}, word{},icons{};
  bool feedbackEdit=false;
  bool home=true; bool attachView=false; int mouseX=-1, mouseY=-1;
  int trans=0, transTo=0; double transT=0, transX=0, transY=0;
  bool dragging=false;
  int eloX=286, eloW=420;
  int page=0;
  std::vector<Hot> hots;
  int clientW=0, clientH=0;

  int elo() const { return static_cast<int>(UCI::Options["Elo"]); }
  int opt(const char* n) const { return static_cast<int>(UCI::Options[n]); }

  void invalidate() { if (win) InvalidateRect(win,nullptr,FALSE); }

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

  bool over(int x,int y,int w,int h) const {
    return mouseX>=x && mouseX<x+w && mouseY>=y && mouseY<y+h;
  }
  void card(HDC dc,int x,int y,int w,int h) {
    box(dc,x,y,w,h,P.panel,21);
    frame(dc,x,y,w,h,P.line,21);
  }
  int header(HDC dc,int x,int y,int w,const wchar_t* title,const wchar_t* desc) {
    text(dc,heading,P.text,x,y,w,42,title);
    text(dc,font,P.muted,x,y+48,w,24,desc);
    return y+96;
  }
  void rowText(HDC dc,int x,int y,int w,const wchar_t* title,const wchar_t* desc) {
    text(dc,bold,P.text,x,y,w-164,23,title);
    if (desc) text(dc,small,P.muted,x,y+24,w-164,20,desc);
  }
  void toggle(HDC dc,int x,int y,bool on) {
    box(dc,x,y,46,26,on?P.accent:P.line,26);
    box(dc,x+(on?23:3),y+3,20,20,on?P.accentText:P.text,20);
  }
  void pillButton(HDC dc,int x,int y,int w,const wchar_t* label,bool primary,int action,long param=0) {
    bool hov=over(x,y,w,38);
    box(dc,x,y,w,38,primary?(hov?P.text:P.accent):(hov?P.hover:P.panel),14);
    if (!primary) frame(dc,x,y,w,38,P.line,14);
    text(dc,font,primary?P.accentText:P.text,x,y,w,38,label,DT_CENTER);
    hot(x,y,w,38,action,param);
  }
  void spin(HDC dc,int x,int y,int value,int dn,int up) {
    box(dc,x,y,154,36,P.sidebar,14);
    frame(dc,x,y,154,36,P.line,14);
    text(dc,font,P.text,x+34,y,86,36,std::to_wstring(value),DT_CENTER);
    for(int i=0;i<2;++i) {
      int a=x+i*118;
      if(over(a,y,36,36)) box(dc,a+2,y+2,32,32,P.hover,10);
      text(dc,bold,P.text,a,y,36,36,i?L"+":L"\u2212",DT_CENTER);
      hot(a,y,36,36,i?up:dn);
    }
  }
  void paintSidebar(HDC dc,int h) {
    box(dc,0,TOP,240,h-TOP,P.sidebar);
    box(dc,239,TOP,1,h-TOP,P.line);
    frame(dc,26,TOP+30,33,30,P.text,30);
    for(int i=0;i<2;i++) box(dc,35+11*i,TOP+39,5,9,P.text,5);
    text(dc,btn,P.text,73,TOP+23,150,43,L"Tritium");
    text(dc,small,P.muted,26,TOP+92,196,22,L"SETTINGS");
    int y=TOP+126;
    const wchar_t* symbols[]={L"\ue80f",L"\ue9d9",L"\ue790",L"\ue7fc",L"\ue939",L"\ue946",L"\ue74c"};
    for (int i=0;i<PAGE_COUNT;i++) {
      bool sel=i==page;
      if (sel || over(14,y,212,43)) box(dc,14,y,212,43,sel?P.sel:P.hover,14);
      text(dc,icons,sel?P.accent:P.muted,25,y,26,43,symbols[i],DT_CENTER);
      text(dc,font,sel?P.accent:P.text,66,y,154,43,pages[i]);
      hot(14,y,212,43,A_PAGE,i);
      y+=48;
    }
    separator(dc,22,h-82,196);
    text(dc,icons,P.muted,24,h-69,28,50,L"\ue72b",DT_CENTER);
    text(dc,font,over(16,h-69,208,50)?P.accent:P.text,66,h-69,148,50,L"Back to home");
    hot(16,h-69,208,50,A_ATTACH_BACK);
  }

  void topBar(HDC dc,int w) {
    box(dc,0,0,w,TOP,P.window);
    box(dc,0,TOP-1,w,1,P.line);
    int bw=46, x0=w-bw*3, cy=TOP/2;
    {
      const int uw=GitHubUpdates::buttonWidth();
      const bool hover=over(10,5,uw,26);
      box(dc,10,5,uw,26,hover?P.hover:P.panel,12);
      frame(dc,10,5,uw,26,GitHubUpdates::hasUpdate()?P.accent:P.line,12);
      text(dc,small,GitHubUpdates::hasUpdate()?P.accent:P.text,10,5,uw,26,
           GitHubUpdates::buttonLabel(),DT_CENTER);
      hot(10,5,uw,26,A_CHECK_UPDATES);
    }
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

  std::array<bool,3> trainTargets{{true,true,true}};
  std::array<bool,7> subAvailability{};
  std::array<std::wstring,7> subAvailabilityText{};
  bool subChecked=false;
  std::filesystem::path trainTargetsPath() const {
    return std::filesystem::path(Deuterium::executable()).parent_path()/L"fusion-train-targets.txt";
  }
  void loadTrainTargets() {
    std::ifstream in(trainTargetsPath());
    std::string line; bool any=false;
    while (std::getline(in,line)) {
      while (!line.empty() && (line.back()=='\r' || line.back()==' ')) line.pop_back();
      const bool on = line.find("=0")==std::string::npos;
      if (line.rfind("tritium",0)==0) { trainTargets[0]=on; any=true; }
      else if (line.rfind("deuterium",0)==0) { trainTargets[1]=on; any=true; }
      else if (line.rfind("xenon",0)==0) { trainTargets[2]=on; any=true; }
    }
    if (any && !trainTargets[0] && !trainTargets[1] && !trainTargets[2]) trainTargets[0]=true;
  }
  void saveTrainTargets() const {
    std::ofstream out(trainTargetsPath(), std::ios::trunc);
    out << "tritium=" << (trainTargets[0]?1:0) << "\n"
        << "deuterium=" << (trainTargets[1]?1:0) << "\n"
        << "xenon=" << (trainTargets[2]?1:0) << "\n";
  }
  void refreshSubAvailability() {
    for (size_t i=0;i<std::size(Subsystems::catalog);++i) {
      subAvailabilityText[i]=Subsystems::runCheck(Subsystems::catalog[i]);
      subAvailability[i]=!subAvailabilityText[i].empty() && subAvailabilityText[i].find(L"Unavailable")==std::wstring::npos;
    }
    subChecked=true;
  }
  void paintAttachView(HDC dc,int w,int h) {
    int x=60, y=56, cw=w-120;
    if (!subChecked) refreshSubAvailability();
    text(dc,heading,P.text,x,y,cw,44,L"Training model selection");
    text(dc,small,P.muted,x,y+52,cw,20,L"Choose what Fusion should train. Unavailable models cannot be selected.");
    const int catCount=int(std::size(Subsystems::catalog));
    const int rows=2+catCount;
    int top=y+92, rowH=std::clamp((h-top-110)/rows,34,48);
    card(dc,x,top,cw,rowH*rows);
    for (int i=0;i<rows;++i) {
      int ry=top+i*rowH, cy=ry+rowH/2;
      if (i) separator(dc,x+20,ry,cw-40);
      const wchar_t* name=L""; const wchar_t* role=L""; bool avail=true; bool trainable=false; bool on=false;
      if (i==0) { name=L"Tritium"; role=L"MAIN MODEL - NEURAL EVALUATION"; trainable=true; on=trainTargets[0]; }
      else if (i==1) { name=L"Deuterium"; role=L"SUB MODEL - ADAPTIVE COACH"; trainable=true; on=trainTargets[1]; }
      else {
        auto& m=Subsystems::catalog[i-2]; name=m.name; role=m.tagline; avail=subAvailability[i-2];
        if (std::string(m.id)=="xenon") { trainable=avail; on=trainTargets[2]; }
      }
      box(dc,x+18,cy-17,34,34,0,10);
      text(dc,bold,P.text,x+64,ry,cw-420,rowH,name);
      text(dc,small,avail?P.muted:RGB(170,110,110),x+64+150,ry,cw-560,rowH,role);
      text(dc,small,avail?P.accent:RGB(210,100,100),x+cw-390,ry,150,rowH,avail?L"Available":L"Unavailable",DT_RIGHT);
      if (trainable) {
        int bx=x+cw-224, bw=200, bh=30;
        if (on) box(dc,bx,cy-bh/2,bw,bh,P.accent,15); else frame(dc,bx,cy-bh/2,bw,bh,P.line,15);
        text(dc,small,on?P.window:P.text,bx,cy-bh/2,bw,bh,on?L"Training ON":L"Train OFF",DT_CENTER);
        hot(bx,cy-bh/2,bw,bh,A_TRAIN_TARGET,i);
      } else {
        text(dc,small,P.muted,x+cw-224,ry,200,rowH,avail?L"No trainer yet":L"Unavailable",DT_RIGHT);
      }
    }
    // Platform attachment remains available; it is independent of model training.
    int fy=h-118;
    bool ac=EnCroissant::attached();
    pillButton(dc,x,fy,360,ac?L"En Croissant attached - update":L"Attach En Croissant",!ac,A_ATTACH_CROISSANT);
    box(dc,x,h-70,110,36,P.panel,10); frame(dc,x,h-70,110,36,P.line,10);
    text(dc,bold,P.text,x,h-70,110,36,L"Back",DT_CENTER);
    hot(x,h-70,110,36,A_ATTACH_BACK);
  }

  void paintGeneral(HDC dc,int x,int y,int w) {
    y=header(dc,x,y,w,L"General",L"Your engine, display and training preferences.");
    int gap=16,half=(w-gap)/2;
    for (int i=0;i<2;i++) {
      int xx=x+i*(half+gap);
      card(dc,xx,y,half,120);
      text(dc,small,P.muted,xx+22,y+18,half-44,24,i?L"ENGINE MEMORY":L"TARGET ELO");
      text(dc,heading,P.text,xx+22,y+47,half-44,46,i?std::to_wstring(opt("Hash"))+L" MB":
        elo()>=2800?L"Full strength":std::to_wstring(elo()));
    }
    y+=140;
    card(dc,x,y,w,237);
    const wchar_t* descriptions[]={L"Adjust playing strength and resources.",L"Choose a light or dark workspace.",L"Manage the optional training coach."};
    for (int i=0;i<3;i++) {
      int yy=y+79*i;
      if (i) separator(dc,x+22,yy,w-44);
      if (over(x+4,yy+3,w-8,73)) box(dc,x+4,yy+3,w-8,73,P.hover,15);
      rowText(dc,x+22,yy+17,w-44,pages[i+1],descriptions[i]);
      text(dc,icons,P.muted,x+w-54,yy,30,79,L"\ue76c",DT_CENTER);
      hot(x+4,yy+3,w-8,73,A_PAGE,i+1);
    }
  }

  void paintEngine(HDC dc,int x,int y,int w) {
    y=header(dc,x,y,w,L"Engine",L"Set a strength target and choose how Tritium searches.");
    int e=elo(),sx=x+26,sw=w-52,sy=y+66;
    card(dc,x,y,w,122);
    text(dc,bold,P.text,sx,y+18,206,26,L"Target Elo");
    wstring val=e>=2800?L"Full strength":std::to_wstring(e);
    if (TRITIUM_ELO_LOCK) val+=L" (locked)";
    text(dc,bold,P.accent,x+w-248,y+18,222,26,val,DT_RIGHT);
    eloX=sx;eloW=sw;
    box(dc,sx,sy,sw,6,P.line,6);
    int pos=std::clamp((e-800)*sw/2000,0,sw);
    if (pos) box(dc,sx,sy,pos,6,P.accent,6);
    box(dc,sx+pos-10,sy-7,20,20,P.accent,20);
    box(dc,sx+pos-5,sy-2,10,10,P.accentText,10);
    if (!TRITIUM_ELO_LOCK) hot(sx-10,sy-14,sw+20,34,A_ELO);
    text(dc,small,P.muted,sx,sy+18,60,20,L"800");
    text(dc,small,P.muted,sx,sy+18,sw,20,L"Estimated skill tiers",DT_CENTER);
    text(dc,small,P.muted,sx+sw-60,sy+18,60,20,L"2800",DT_RIGHT);
    y+=138;
    card(dc,x,y,w,264);
    const wchar_t* labels[]={L"Hash memory",L"CPU threads",L"Analysis lines",L"Human-like play"};
    const wchar_t* details[]={L"Search cache size in MB",L"Workers available for search",L"Candidate lines to show (MultiPV)",L"Use the human move selection model"};
    const char* options[]={"Hash","Threads","MultiPV"};
    for(int i=0;i<4;++i) {
      int yy=y+i*66;
      if (i) separator(dc,x+22,yy,w-44);
      rowText(dc,x+22,yy+11,w-44,labels[i],details[i]);
      if (i<3) spin(dc,x+w-176,yy+15,opt(options[i]),A_HASH_DN+i*2,A_HASH_UP+i*2);
      else {
        toggle(dc,x+w-68,yy+20,std::string(UCI::Options["HumanLike"])=="true");
        hot(x+w-82,yy+10,76,46,A_HUMAN);
      }
    }
  }
  void paintAppearance(HDC dc,int x,int y,int w) {
    y=header(dc,x,y,w,L"Appearance",L"Choose a theme for Tritium and Deuterium.");
    int half=(w-20)/2;
    for(int i=0;i<2;i++) {
      int xx=x+i*(half+20);
      bool active=darkTheme==(i==0);
      auto paper=i?RGB(244,245,248):RGB(16,18,21);
      auto block=i?RGB(217,220,226):RGB(50,53,59);
      card(dc,xx,y,half,202);
      box(dc,xx+14,y+14,half-28,122,paper,14);
      box(dc,xx+25,y+26,half/4,98,block,10);
      for(int j=0;j<3;j++) box(dc,xx+36+half/4,y+26+j*36,half-half/4-61,26,block,8);
      box(dc,xx+32,y+39,half/4-14,13,i?RGB(37,94,86):RGB(133,228,200),6);
      text(dc,bold,P.text,xx+22,y+148,half-74,38,i?L"Light":L"Dark");
      if (active) text(dc,icons,P.accent,xx+half-60,y+148,40,38,L"\ue73e",DT_CENTER);
      frame(dc,xx,y,half,202,active?P.accent:over(xx,y,half,202)?P.muted:P.line,21);
      if (!active) hot(xx,y,half,202,A_THEME);
    }
  }
  // Slot zero is the independent coach. The rest use stable catalog indexes.
  std::array<bool,1+std::size(Subsystems::catalog)> linkedPlugins{};
  void refreshPlugins() {
    auto next=linkedPlugins;
    Deuterium::migrateLegacyConnection();
    next[0]=Deuterium::attached();
    for (size_t i=1;i<next.size();++i) {
      auto module=&Subsystems::catalog[i-1];
      Deuterium::migrateLegacyConnection(module);
      next[i]=Deuterium::attached(module);
    }
    if (next!=linkedPlugins) { linkedPlugins=next;invalidate(); }
  }
  void paintPlugins(HDC dc,int x,int y,int w) {
    // Fusion is a subsystem companion, not a plugin; keep its attachment
    // state for the desktop face but omit it from this settings list.
    auto isPlugin=[&](size_t i) {
      return i==0 || std::string(Subsystems::catalog[i-1].id)!="fusion";
    };
    size_t pluginCount=0;
    int count=0;
    for (size_t i=0;i<linkedPlugins.size();++i) if (isPlugin(i)) {
      pluginCount++;
      if (linkedPlugins[i]) count++;
    }
    auto summary=std::to_wstring(count)+L" of "+std::to_wstring(pluginCount)+L" attached";
    text(dc,heading,P.text,x,y,w,42,L"Plugins");
    text(dc,bold,count?P.accent:P.muted,x+w-180,y,180,42,summary,DT_RIGHT);
    y+=58;
    int row=std::clamp((clientH-y-24)/int(pluginCount),44,82);
    card(dc,x,y,w,row*int(pluginCount));
    int n=0;
    for (bool linked:{true,false}) for (size_t i=0;i<linkedPlugins.size();++i) {
      if (!isPlugin(i) || linkedPlugins[i]!=linked) continue;
      const auto* m=i?&Subsystems::catalog[i-1]:nullptr;
      int top=y+row*n++,cy=top+row/2;
      if (top!=y) separator(dc,x+20,top,w-40);
      if (over(x+4,top+3,w-8,row-6)) box(dc,x+4,top+3,w-8,row-6,P.hover,15);
      box(dc,x+18,cy-21,42,42,0,14);
      auto icon=LoadIconW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(m?m->icon:3));
      if (icon) DrawIconEx(dc,int((x+23)*Ui),int((cy-16)*Ui),icon,int(32*Ui),int(32*Ui),0,nullptr,DI_NORMAL);
      // Plugin descriptions are intentionally omitted here; the row stays
      // focused on the plugin name, attachment state and icon.
      text(dc,bold,P.text,x+76,top,w-252,row,m?m->name:L"Deuterium");
      if (m && std::string(m->id)!="xenon") {
        // Deuterium and Xenon are available; the other prototype plugins
        // stay openable for their previews but are labelled as upcoming.
        int sx=x+w-174;
        box(dc,sx,cy-14,122,28,P.panel,28);
        frame(dc,sx,cy-14,122,28,P.line,28);
        text(dc,small,P.muted,sx,cy-14,122,28,L"Coming soon",DT_CENTER);
      } else {
        int sx=x+w-166;
        if (linked) box(dc,sx,cy-14,114,28,P.sel,28);
        box(dc,sx+11,cy-3,7,7,linked?P.accent:P.muted,7);
        text(dc,small,linked?P.accent:P.muted,sx+24,cy-14,90,28,linked?L"Attached":L"Available");
      }
      text(dc,icons,P.muted,x+w-48,top,30,row,L"\ue76c",DT_CENTER);
      hot(x+4,top+3,w-8,row-6,m?A_MODULE:A_DEUTERIUM,m?long(i-1):0);
    }
  }
  void paintDeuterium(HDC dc,int x,int y,int w) {
    y=header(dc,x,y,w,L"Deuterium",L"Play full training games against Tritium.");
    bool linked=Deuterium::attached();
    card(dc,x,y,w,184);
    rowText(dc,x+22,y+20,w-44,L"Training plugin",L"Two games to set your starting level");
    text(dc,font,linked?P.accent:P.muted,x+w-176,y+22,154,25,linked?L"Attached":L"Not attached",DT_RIGHT);
    separator(dc,x+22,y+84,w-44);
    pillButton(dc,x+22,y+114,200,linked?L"Manage Deuterium":L"Open Deuterium",!linked,A_DEUTERIUM);
    text(dc,small,P.muted,x,y+202,w,26,L"Training stays on this device. No game data is sent.");
  }
  void paintFeedback(HDC dc,int x,int y,int w) {
    y=header(dc,x,y,w,L"Feedback",L"Tell us what worked or what needs attention.");
    feedbackEdit=true;
    card(dc,x,y,w,194);
    if (edit) {
      MoveWindow(edit,int((x+16)*Ui),int((y+14)*Ui),int((w-32)*Ui),int(165*Ui),TRUE);
      ShowWindow(edit,SW_SHOW);
    }
    text(dc,small,P.muted,x,y+212,w,28,L"Review the draft in your mail app before sending. Your email address will be visible.");
    pillButton(dc,x,y+264,196,L"Open email draft",true,A_SEND);
  }
  void paintAbout(HDC dc,int x,int y,int w) {
    y=header(dc,x,y,w,L"About Tritium",L"Adaptive chess intelligence");
    card(dc,x,y,w,216);
    const wchar_t* labels[]={L"Desktop version",L"Engine protocol",L"License"};
    wstring version(engineVersion.begin(),engineVersion.end());
    const wchar_t* values[]={version.c_str(),L"UCI",L"GPL-3.0"};
    for(int i=0;i<3;++i) {
      int yy=y+72*i;
      if (i) separator(dc,x+22,yy,w-44);
      text(dc,font,P.text,x+22,yy,w/2,72,labels[i]);
      text(dc,font,P.muted,x+w/2,yy,w/2-22,72,values[i],DT_RIGHT);
    }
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

  bool motion=true;
  uint32_t* pixels=nullptr;
  int pixelWidth=0,pixelHeight=0;

  // The IDs used here are the same slots as the verified Plugins page.
  std::vector<size_t> attachedFaceIds() const {
    std::vector<size_t> ids;
    for(size_t i=0;i<linkedPlugins.size();++i)
      if(linkedPlugins[i]) ids.push_back(i);
    return ids;
  }

  void paintPluginFace(HDC dc,size_t id,const PluginFaces::Pose& pose,double time) {
    const auto* module=id?&Subsystems::catalog[id-1]:nullptr;
    const std::string_view name=module?module->id:"deuterium";
    const auto look=PluginFaces::gaze(pose,mouseX,mouseY,motion);
    const double cx=pose.x,cy=pose.y,r=pose.size*.46;
    // Match Tritium's monochrome mark. Xenon and Fusion retain their own colours.
    COLORREF ink=darkTheme?RGB(248,248,248):RGB(25,25,25);
    if (name=="xenon") ink=darkTheme?RGB(255,64,92):RGB(192,26,52);
    else if (name=="fusion") ink=darkTheme?RGB(85,255,153):RGB(38,132,80);
    auto point=[&](double x,double y) {return POINT{LONG(std::lround(x*Ui)),LONG(std::lround(y*Ui))};};
    auto line=[&](const std::vector<POINT>& points,COLORREF color,int width) {
      HPEN pen=CreatePen(PS_SOLID,width,color);
      auto old=SelectObject(dc,pen);
      Polyline(dc,points.data(),int(points.size()));
      SelectObject(dc,old);DeleteObject(pen);
    };
    const int width=std::max(1,int(std::lround(pose.size*.075*Ui)));
    const COLORREF eye=name=="deuterium"?(darkTheme?RGB(0,0,0):RGB(255,255,255)):ink;
    double eyeY=cy-pose.size*.06;
    if (name=="deuterium") {
      box(dc,int(cx-r),int(cy-r),int(2*r),int(2*r),ink,int(r*.42));
    } else if (name=="xenon") {
      std::vector<POINT> outline;outline.reserve(61);
      for(int i=0;i<=60;++i) {
        const double a=2*PluginFaces::pi*i/60;
        const double wob=PluginFaces::xenonRadius(a,motion?time:0.);
        outline.push_back(point(cx+r*wob*std::cos(a),cy+r*wob*std::sin(a)));
      }
      if(darkTheme) line(outline,RGB(100,12,40),width+2);
      line(outline,ink,width);
    } else {
      const int sides=name=="protium"?3:name=="helium"?5:
        name=="beryllium"?6:name=="boron"?7:name=="argon"?8:6;
      std::vector<POINT> outline;outline.reserve(sides+1);
      for(int i=0;i<=sides;++i) {
        const double offset=name=="beryllium" || name=="argon"?PluginFaces::pi/sides:0.;
        const double a=-PluginFaces::pi*.5+offset+2*PluginFaces::pi*i/sides;
        outline.push_back(point(cx+r*std::cos(a),cy+r*std::sin(a)));
      }
      line(outline,ink,width);
      if(name=="fusion") {
        const auto center=point(cx,cy);
        for(int i:{0,2,4}) line({center,outline[i]},ink,width);
        eyeY=cy+pose.size*.17;
      } else if(name=="protium") eyeY=cy+pose.size*.15;
    }
    // Two eyes translate together toward the cursor and stay inside the mark.
    int ew=std::max(2,int(pose.size*.12)),eh=std::max(3,int(pose.size*.19));
    for(double offset:{-.15,.15}) {
      const double dx=look.x*.65,dy=look.y*.65;
      box(dc,int(cx+offset*pose.size+dx-ew*.5),
          int(eyeY+dy-eh*.5),ew,eh,eye,ew);
    }
  }

  void paintHome(HDC dc,int w,int h) {
    if (!pixels || w<400 || h<320) return;
    const double clock=nowS();
    const double progress=trans==1?std::clamp((clock-transT)/.72,0.,1.):-1.;
    GdiFlush();
    HomeWave::draw(pixels,pixelWidth,pixelHeight,w,h,TOP,Ui,darkTheme,motion?clock*.58:0,
                   motion?mouseX:-1,mouseY,progress,transX,transY,false);
    // Match the ring and eyes from the application icon. The ring stays
    // stationary while the gaze follows the cursor within its inner bounds.
    const int block=std::clamp(h-TOP,500,880);
    const double cx=w*.5,cy=TOP+(h-TOP)*.5-block*.205;
    const auto faces=attachedFaceIds();
    const double rx=block*(faces.empty()?.122:.153),ry=rx*.92;
    const double dx=mouseX-cx,dy=mouseY-cy;
    const double gaze=(mouseX<0 || !motion)?0:rx*.095/std::max(rx,std::hypot(dx,dy));
    int margin=int((rx*1.10)*Ui)+2;
    for (int y=std::max(0,int(cy*Ui)-margin);y<std::min(pixelHeight,int(cy*Ui)+margin);++y) {
      for (int x=std::max(0,int(cx*Ui)-margin);x<std::min(pixelWidth,int(cx*Ui)+margin);++x) {
        const double ax=x/Ui-cx,ay=y/Ui-cy;
        double wob=1.;
        if (motion) { const double ang=std::atan2(ay,ax); wob=1.+.032*std::sin(5*ang+clock*1.9)+.02*std::sin(3*ang-clock*1.3)+.01*std::sin(9*ang+clock*2.6); }
        const double normalized=std::sqrt(ax*ax/(rx*rx)+ay*ay/(ry*ry));
        double ring=(std::abs(normalized/wob-1.)-.044)*ry;
        const double eyeWidth=faces.empty()?.13:.115, eyeHeight=faces.empty()?.21:.185;
        double ex=(std::abs(ax-dx*gaze)-rx*.33)/eyeWidth,ey=(ay-dy*gaze+ry*.12)/eyeHeight;
        double eye=(std::sqrt(ex*ex+ey*ey)-rx)*.13;
        double alpha=std::clamp(.5-std::min(ring,eye)*Ui,0.,1.);
        auto& px=pixels[y*pixelWidth+x];
        if (!faces.empty() && normalized<.94) {
          const double blend=.85*std::clamp((.94-normalized)/.11,0.,1.);
          const int bg=darkTheme?0:250;
          px=uint32_t((px&255)*(1-blend)+bg*blend)*0x010101u;
        }
        if (alpha>0)
          px=uint32_t((px&255)*(1-alpha)+(darkTheme?255:20)*alpha)*0x010101u;
      }
    }
    for(size_t slot=0;slot<faces.size();++slot) {
      const auto pose=PluginFaces::position(slot,faces.size(),faces[slot],cx,cy,rx,ry,clock,motion);
      paintPluginFace(dc,faces[slot],pose,clock);
    }
    int title=int(cy+ry+block*.042);
    int bw=340,bh=50,bx=(w-bw)/2,b1y=title+100+block/30,b2y=b1y+bh+14;
    spacedText(dc,word,darkTheme?RGB(244,244,248):RGB(20,20,24),w/2,title,L"TRITIUM",16);
    spacedText(dc,small,darkTheme?RGB(186,186,194):RGB(100,101,110),w/2,title+64,L"ADAPTIVE CHESS INTELLIGENCE",4);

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
    if (home) { topBar(dc,w); paintHome(dc,w,h); if (!feedbackEdit && edit) ShowWindow(edit,SW_HIDE); return; }
    if (attachView) { topBar(dc,w); paintAttachView(dc,w,h); if (!feedbackEdit && edit) ShowWindow(edit,SW_HIDE); return; }
    box(dc,0,TOP,w,h-TOP,darkTheme?RGB(10,12,15):P.window);
    paintSidebar(dc,h);
    topBar(dc,w);
    int cw=std::min(w-320,820), x=240+(w-240-cw)/2, y=TOP+std::clamp((h-552)/4,22,72);
    switch (page) {
      case 0: paintGeneral(dc,x,y,cw); break;
      case 1: paintEngine(dc,x,y,cw); break;
      case 2: paintAppearance(dc,x,y,cw); break;
      case 3: paintDeuterium(dc,x,y,cw); break;
      case 4: paintFeedback(dc,x,y,cw); break;
      case PLUGINS_PAGE: paintPlugins(dc,x,y,cw); break;
      case 5: paintAbout(dc,x,y,cw); break;
    }
    if (!feedbackEdit && edit) ShowWindow(edit,SW_HIDE);
  }

  void render() {
    PAINTSTRUCT ps;
    HDC dst=BeginPaint(win,&ps);
    RECT r; GetClientRect(win,&r);
    static HDC dc=nullptr; static HBITMAP buffer=nullptr; static HGDIOBJ old=nullptr; static int bw=0,bh=0;
    if (!dc || bw!=r.right || bh!=r.bottom) {
      if (dc) { SelectObject(dc,old); DeleteObject(buffer); DeleteDC(dc); }
      dc=CreateCompatibleDC(dst);
      pixelWidth=bw=r.right;pixelHeight=bh=r.bottom;
      BITMAPINFO bmi{};
      auto& bi=bmi.bmiHeader;
      bi.biSize=sizeof(bi);bi.biWidth=bw;bi.biHeight=-bh;
      bi.biPlanes=1;bi.biBitCount=32;bi.biCompression=BI_RGB;
      void* bits=nullptr;
      buffer=CreateDIBSection(dst,&bmi,DIB_RGB_COLORS,&bits,nullptr,0);
      if (!buffer || !dc) {
        if (buffer) DeleteObject(buffer);
        if (dc) DeleteDC(dc);
        dc=nullptr;EndPaint(win,&ps);return;
      }
      pixels=static_cast<uint32_t*>(bits);
      old=SelectObject(dc,buffer);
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
    if (!motion) {
      home=false;attachView=to==2;page=0;invalidate();return;
    }
    trans=1;transTo=to;transT=nowS();
    transX=mouseX;transY=mouseY;
    SetTimer(win,1,16,nullptr);
    invalidate();
  }
  void tick() {
    if (trans==1) { if (nowS()-transT>=0.72) { home=false; if (transTo==1) { attachView=false; page=0; } else attachView=true; trans=2; transT=nowS(); } invalidate(); }
    else if (trans==2) { if (nowS()-transT>=0.35) { trans=0; KillTimer(win,1); } invalidate(); }
    else if (home && !IsIconic(win)) invalidate();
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
    if (!dragging) saveEngineSettings();
    invalidate();
  }

  void act(int action,long param) {
    switch (action) {
      case A_PAGE:
        page=int(param);
        if (page==PLUGINS_PAGE) refreshPlugins();
        invalidate();break;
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
      case A_MODULE: {
        if (param<0 || size_t(param)>=std::size(Subsystems::catalog)) break;
        std::string id=Subsystems::catalog[param].id;
        if (!Deuterium::launch(false,std::wstring(id.begin(),id.end())))
          MessageBoxW(win,L"Could not open subsystem.",L"Tritium",MB_OK|MB_ICONERROR);
        break;
      }
      case A_DEUTERIUM:
        if (!Deuterium::launch(false))
          MessageBoxW(win,L"Could not open Deuterium.",L"Tritium",MB_OK|MB_ICONERROR);
        break;
      case A_SEND: sendFeedback(); break;
      case A_HOME_CONFIGURE: if (home && !trans) startTransition(1); break;
      case A_HOME_ATTACH: if (home && !trans) startTransition(2); break;
      case A_ATTACH_BACK: attachView=false; home=true; if (motion) SetTimer(win,1,25,nullptr); invalidate(); break;
      case A_TRAIN_TARGET: { int i=int(param); if (i>=0 && i<3) { bool anyOther=(i==0?trainTargets[1]:i==1?trainTargets[0]:trainTargets[0]) || (i==2?trainTargets[1]:trainTargets[2]); if (trainTargets[i] && !anyOther) break; trainTargets[i]=!trainTargets[i]; saveTrainTargets(); invalidate(); } break; }
      case A_ATTACH_CROISSANT: {
        std::string err;
        if (!EnCroissant::attach(engineVersion, err)) {
          std::wstring msg(err.begin(),err.end());
          MessageBoxW(win,msg.c_str(),L"En Croissant",MB_OK|MB_ICONERROR);
        }
        invalidate(); break;
      }
      case A_CHECK_UPDATES:
        GitHubUpdates::checkInBackground(engineVersion, win);
        GitHubUpdates::openReleasePage();
        break;
      case A_MIN: ShowWindow(win,SW_MINIMIZE); break;
      case A_MAX: ShowWindow(win,IsZoomed(win)?SW_RESTORE:SW_MAXIMIZE); break;
      case A_CLOSE: PostMessageW(win,WM_CLOSE,0,0); break;
    }
    if (action>=A_HASH_DN && action<=A_HUMAN) saveEngineSettings();
  }

  void click(int x,int y) {
    x=(int)(x/Ui); y=(int)(y/Ui);
    mouseX=x;mouseY=y;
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
    BOOL enabled=TRUE;
    SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION,0,&enabled,0);
    motion=enabled!=FALSE;
    applyTheme(loadDark());
    font=face(16); bold=face(17,FW_SEMIBOLD); small=face(14); heading=face(32,FW_SEMIBOLD); btn=face(18,FW_SEMIBOLD); word=face(46,FW_SEMIBOLD);
    edit=CreateWindowExW(0,L"EDIT",L"",WS_CHILD|WS_VSCROLL|ES_MULTILINE|ES_AUTOVSCROLL|ES_WANTRETURN,
      0,0,0,0,win,(HMENU)(INT_PTR)901,GetModuleHandleW(nullptr),nullptr);
    SendMessageW(edit,WM_SETFONT,(WPARAM)font,FALSE);
    SendMessageW(edit,EM_SETLIMITTEXT,450,0);
    ShowWindow(edit,SW_HIDE);
    refreshPlugins();
    if (win) SetTimer(win,2,1000,nullptr);
  }
  void close() { if (win) KillTimer(win,2); if (dragging && win) saveEngineSettings(); for (HFONT f : {font,bold,heading,small,btn,word,icons}) DeleteObject(f); }
};

Desktop app;

LRESULT CALLBACK windowProc(HWND hwnd,UINT msg,WPARAM w,LPARAM l) {
  switch (msg) {
    case WM_ACTIVATE:
      if (LOWORD(w)!=WA_INACTIVE) {
        app.refreshPlugins();
        InvalidateRect(hwnd,nullptr,FALSE);
      }
      break;
    case WM_CREATE: app.win=hwnd; app.create(); return 0;
    case WM_GETMINMAXINFO: {
      auto* mm=reinterpret_cast<MINMAXINFO*>(l);
      mm->ptMinTrackSize={ (LONG)(900*Ui), (LONG)(600*Ui) };
      return 0; }
    case WM_SIZE: if (w!=SIZE_MINIMIZED) app.layout(); return 0;
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: app.render(); return 0;
    case GitHubUpdates::UpdateMessage: InvalidateRect(hwnd,nullptr,FALSE); return 0;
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
      if (pt.y<top) {
        if (pt.x>=(int)(10*Ui) && pt.x<(int)((10+GitHubUpdates::buttonWidth())*Ui)) return HTCLIENT;
        return HTCAPTION;
      }
      bool L=pt.x<edge, R=pt.x>=rc.right-edge, T=pt.y<edge, B=pt.y>=rc.bottom-edge;
      if (T&&L) return HTTOPLEFT; if (T&&R) return HTTOPRIGHT;
      if (B&&L) return HTBOTTOMLEFT; if (B&&R) return HTBOTTOMRIGHT;
      if (L) return HTLEFT; if (R) return HTRIGHT; if (T) return HTTOP; if (B) return HTBOTTOM;
      return HTCLIENT;
    }
    case WM_SETCURSOR: {
      if (LOWORD(l)!=HTCLIENT) break;
      POINT pt;
      if (!GetCursorPos(&pt) || !ScreenToClient(hwnd,&pt)) break;
      pt.x=LONG(pt.x/Ui);pt.y=LONG(pt.y/Ui);
      for (auto hit:app.hots) if (PtInRect(&hit.r,pt)) {
        SetCursor(LoadCursorW(nullptr,MAKEINTRESOURCEW(32649)));return TRUE;
      }
      break;
    }
    case WM_LBUTTONDOWN: app.click(LOWORD(l),HIWORD(l)); return 0;
    case WM_MOUSELEAVE: app.mouseX=app.mouseY=-1;app.invalidate();return 0;
    case WM_MOUSEMOVE: {
      TRACKMOUSEEVENT track{sizeof(track),TME_LEAVE,hwnd,0};
      TrackMouseEvent(&track);
      int lx=(int)(LOWORD(l)/Ui), ly=(int)(HIWORD(l)/Ui);
      app.mouseX=lx; app.mouseY=ly;
      if (app.dragging) app.setEloFromX(lx);
      app.invalidate();
      return 0; }
    case WM_CAPTURECHANGED: if(app.dragging) saveEngineSettings(); app.dragging=false; return 0;
    case WM_LBUTTONUP: if (app.dragging) { ReleaseCapture(); } return 0;
    case WM_COMMAND: return 0;
    case WM_TIMER:
      if (w==1) app.tick();
      if (w==2 && !IsIconic(hwnd)) app.refreshPlugins();
      return 0;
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
  GitHubUpdates::checkInBackground(engineVersion,hwnd);
  if (app.motion) SetTimer(hwnd,1,25,nullptr);
  MSG m;
  while (GetMessageW(&m,nullptr,0,0)>0) { TranslateMessage(&m); DispatchMessageW(&m); }
  return 0;
}
#endif
