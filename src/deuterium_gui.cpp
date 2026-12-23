#ifdef _WIN32
#include "inter_fonts.h"
#include "types.h"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cerrno>
#include <string>
#include <vector>
#include <array>
#include <cwctype>
#include <charconv>
#ifndef NOMINMAX
#define NOMINMAX
#endif
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include "github_updates.h"
#include "deuterium_link.h"
#include "subsystems.h"
#include "home_wave.h"
#include "plugin_faces.h"
#include "calibration.h"
#include "../third_party/miniz/miniz.h"

namespace {
using std::wstring;

struct Palette { COLORREF window, sidebar, panel, line, text, muted, accent, accentText, sel, hover; };
Palette P;
bool darkTheme = true;
double Ui = 1.0;
LONG (WINAPI* gDwm)(HWND,DWORD,LPCVOID,DWORD) = nullptr;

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

enum Action { A_ATTACH=1000, A_DETACH, A_MIN, A_MAX, A_CLOSE, A_SETUP, A_HOME, A_TRAIN, A_RESIGN, A_NEXT, A_BOARD, A_CHECK, A_FUS_CPU, A_FUS_GPU, A_FUS_TIME, A_FUS_START, A_FUS_STOP, A_FUS_TRI, A_FUS_DEUT, A_FUS_XEN, A_CHECK_UPDATES };
struct Hot { RECT r; int action; };
const int TOP=36;

struct App {
  HWND win{};
  HFONT font{}, bold{}, heading{}, small{};
  const Subsystems::Module* module=nullptr;
  Subsystems::Check check=nullptr;
  HICON mark{};
  wstring result;
  bool attached=false,failed=false;
bool attaching=false; int attachPercent=0; ULONGLONG attachStart=0;
  std::vector<Hot> hots;

  void invalidate() { if (win) InvalidateRect(win,nullptr,FALSE); }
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
    if (focus==action) frame(dc,x-4,y-4,w+8,42,P.text,12);
    hot(x,y,w,34,action);
  }

  void topBar(HDC dc,int w) {
    box(dc,0,0,w,TOP,P.window);
    box(dc,0,TOP-1,w,1,P.line);
    int bw=46, x0=w-bw*3, cy=TOP/2;
    if (!module) {
      // Disabled placeholder, deliberately excluded from pointer and keyboard actions.
      box(dc,10,5,92,26,P.panel,12);
      frame(dc,10,5,92,26,P.line,12);
      text(dc,small,P.muted,10,5,92,26,L"Settings",DT_CENTER);
    }
    box(dc,x0+16,cy,15,1,P.text); hot(x0,0,bw,TOP,A_MIN);
    frame(dc,x0+bw+16,cy-7,14,14,P.text,3); hot(x0+bw,0,bw,TOP,A_MAX);
    { HPEN pen=CreatePen(PS_SOLID,(int)Ui,P.text); auto op=SelectObject(dc,pen);
      int cx=x0+2*bw+23, c=6;
      MoveToEx(dc,(int)((cx-c)*Ui),(int)((cy-c)*Ui),nullptr); LineTo(dc,(int)((cx+c)*Ui),(int)((cy+c)*Ui));
      MoveToEx(dc,(int)((cx+c)*Ui),(int)((cy-c)*Ui),nullptr); LineTo(dc,(int)((cx-c)*Ui),(int)((cy+c)*Ui));
      SelectObject(dc,op); DeleteObject(pen); }
    hot(x0+2*bw,0,bw,TOP,A_CLOSE);
    if (isXenon() && page==Home) {
      const bool hover=mouseX>=10 && mouseX<112 && mouseY>=5 && mouseY<31;
      box(dc,10,5,102,26,hover?RGB(55,15,22):RGB(21,8,12),12);
      frame(dc,10,5,102,26,RGB(255,90,90),12);
      text(dc,small,RGB(255,188,188),10,5,102,26,L"Settings",DT_CENTER);
      if (focus==A_SETUP) frame(dc,7,2,108,32,RGB(255,200,200),14);
      hot(10,5,102,26,A_SETUP);
    }
    if(isFusion()) {
      const int uw=GitHubUpdates::buttonWidth();
      const bool hover=mouseX>=10 && mouseX<10+uw && mouseY>=5 && mouseY<31;
      box(dc,10,5,uw,26,hover?P.hover:P.panel,12);
      frame(dc,10,5,uw,26,GitHubUpdates::hasUpdate()?P.accent:P.line,12);
      text(dc,small,GitHubUpdates::hasUpdate()?P.accent:P.text,10,5,uw,26,
           GitHubUpdates::buttonLabel(),DT_CENTER);
      hot(10,5,uw,26,A_CHECK_UPDATES);
    }
  }

  enum Page { Home, Setup, Practice };
  Page page=Home,previousPage=Home;
  int mouseX=-1, mouseY=-1, focus=-1;
  int waveX=0,waveY=0;
  ULONGLONG started=0;
  bool motion=true;
  HDC buffer{};
  HBITMAP bitmap{};
  uint32_t* pixels=nullptr;
  HGDIOBJ saved{};
  int width=0,height=0;
  HFONT nameFont{},tagFont{};
  int nameSize=0;

  void releaseBuffer() {
    if (!buffer) return;
    SelectObject(buffer,saved);
    DeleteObject(bitmap);
    DeleteDC(buffer);
    buffer=nullptr;
  }

  void schedule() {
    if (!win) return;
    if (motion && !IsIconic(win) && (page==Home || started))
      SetTimer(win,1,started?20:40,nullptr);
    else KillTimer(win,1);
  }

  void navigate(Page to) {
    if (page==Practice && to!=Practice) pauseGame();
    if (fusDrag) { fusDrag=0;if(win && GetCapture()==win) ReleaseCapture(); }
    previousPage=page;
    page=to;
    if(isFusion() && to==Setup) loadFusionTrainTargets();
    focus=-1;
    started=motion?GetTickCount64():0;
    hots.clear();
    schedule();
    invalidate();
  }

  bool isFusion() const { return module && std::string(module->id)=="fusion"; }
  bool isXenon() const { return module && std::string(module->id)=="xenon"; }

  void dots(HDC,int w,int h,double progress) {
    GdiFlush();
    const auto style=HomeWave::pluginStyle(module?module->id:"deuterium");
    HomeWave::draw(pixels,width,height,w,h,TOP,Ui,true,motion?GetTickCount64()*.00058:0,
                   motion && page==Home?mouseX:-1,mouseY,started?progress:-1,waveX,waveY,page!=Home,style.tint,style.pattern);
  }

  void tracked(HDC dc,HFONT f,int cx,int cy,int gap,COLORREF color,const wstring& s) {
    auto old=SelectObject(dc,f);
    SetBkMode(dc,TRANSPARENT);SetTextColor(dc,color);
    SIZE size{};
    GetTextExtentPoint32W(dc,s.data(),int(s.size()),&size);
    int x=int(cx*Ui)-(size.cx+gap*int(s.size()-1))/2;
    for (auto letter:s) {
      GetTextExtentPoint32W(dc,&letter,1,&size);
      TextOutW(dc,x,int(cy*Ui)-size.cy/2,&letter,1);
      x+=size.cx+gap;
    }
    SelectObject(dc,old);
  }

  void splashButton(HDC dc,int x,int y,int w,int h,const wchar_t* label,bool primary,int action,bool red=false,int percent=-1) {
    const bool hover=mouseX>=x && mouseX<x+w && mouseY>=y && mouseY<y+h;
    const COLORREF white=RGB(255,255,255);
    auto tint=HomeWave::pluginStyle(module?module->id:"deuterium");
    COLORREF primaryFill=white,primaryHover=RGB(220,220,220);
    if (tint.pattern==HomeWave::Pattern::Xenon) {
      primaryFill=RGB(255,90,90);primaryHover=RGB(255,140,140);
    } else if (tint.pattern==HomeWave::Pattern::Fusion) {
      primaryFill=RGB(85,255,153);primaryHover=RGB(134,255,185);
    }
    if (red) {
      box(dc,x,y,w,h,hover?RGB(24,0,0):RGB(0,0,0),h);
      frame(dc,x,y,w,h,RGB(235,60,60),h);
    } else {
      box(dc,x,y,w,h,primary?(hover?primaryHover:primaryFill):(hover?RGB(38,38,38):0),h);
      if (!primary) frame(dc,x,y,w,h,white,h);
    }
    if (focus==action) frame(dc,x-4,y-4,w+8,h+8,white,h+8);
    if (percent>=0) {
      text(dc,small,0,x,y+1,w,18,label,DT_CENTER);
      text(dc,small,0,x,y+h-21,w,18,std::to_wstring(percent)+L"%",DT_CENTER);
    } else text(dc,font,primary?0:white,x,y,w,h,label,DT_CENTER);
    hot(x,y,w,h,action);
  }

  double gazeX=0,gazeY=0;
  // Xenon's mark: a neon synthwave ring whose circumference distorts and moves,
  // with a cyan/magenta chromatic fringe and glowing eyes.
  void xenonMark(HDC dc,int x,int y,int size,ULONGLONG now) {
    const double t=motion?double(now)*.001:0.;
    const double cx=x+size*.5,cy=y+size*.5,R=size*.40;
    const double dx=double(gazeX)*size*.04,dy=double(gazeY)*size*.04;
    const int N=110;
    auto ring=[&](double thickness,COLORREF col,double ox,double oy,double amp){
      for (int i=0;i<N;++i) {
        const double a=2.*3.14159265358979*i/N;
        const double wob=PluginFaces::xenonRadius(a,t,amp);
        const double px=cx+dx+ox+std::cos(a)*R*wob,py=cy+dy+oy+std::sin(a)*R*wob;
        const int rr=std::max(1,int(thickness/2));
        box(dc,int(px-rr),int(py-rr),rr*2,rr*2,col,rr);
      }
    };
    ring(size*.115,RGB(46,0,22),0,0,.75);
    ring(size*.075,RGB(120,8,42),0,0,.9);
    ring(size*.040,RGB(0,150,190),-size*.014,0,1.);
    ring(size*.040,RGB(200,30,160), size*.014,0,1.);
    ring(size*.030,RGB(255,64,92),0,0,1.);
    ring(size*.012,RGB(255,190,170),0,0,1.05);
    const int ew=std::max(2,int(size*.075)),eh=int(size*.16);
    const int top=int(y+size*.44-eh/2);
    for (double ex:{-0.095,0.095}) {
      box(dc,int(cx+dx+ex*size-ew/2.-1),top+1,ew,eh,RGB(0,150,190),ew/2);
      box(dc,int(cx+dx+ex*size-ew/2.+1),top-1,ew,eh,RGB(200,30,160),ew/2);
      box(dc,int(cx+dx+ex*size-ew/2.),top,ew,eh,RGB(255,80,100),ew/2);
      box(dc,int(cx+dx+ex*size-ew/4.),top+eh/4,ew/2,eh/2,RGB(255,200,185),ew/4);
    }
  }

  void fusionMark(HDC dc,int x,int y,int size,ULONGLONG now) {
const double cx=x+size*.5,cy=y+size*.5,R=size*.30;
const double dx=double(gazeX)*size*.085,dy=double(gazeY)*size*.065;
const COLORREF green=RGB(90,245,160),light=RGB(205,255,225);
auto dot=[&](double ptx,double pty,int rr,COLORREF col){ box(dc,int(ptx-rr),int(pty-rr),rr*2,rr*2,col,rr); };
auto edge=[&](double ax,double ay,double bx,double by,COLORREF col,int thick){
const int N=std::max(4,int(std::hypot(bx-ax,by-ay)/(thick*.30)));
for(int i=0;i<=N;++i){ double u=double(i)/N; dot(ax+(bx-ax)*u,ay+(by-ay)*u,std::max(1,thick/2),col); }
};
const double px[6]={cx,cx+R*.866,cx+R*.866,cx,cx-R*.866,cx-R*.866};
const double py[6]={cy-R,cy-R*.5,cy+R*.5,cy+R,cy+R*.5,cy-R*.5};
const int w=std::max(2,int(size*.045));
for(int i=0;i<6;++i) edge(px[i],py[i],px[(i+1)%6],py[(i+1)%6],green,w);
edge(cx,cy,px[0],py[0],green,w); edge(cx,cy,px[2],py[2],green,w); edge(cx,cy,px[4],py[4],green,w);
const int ew=std::max(3,int(size*.055)),eh=std::max(5,int(size*.115));
const int ey=int(cy+size*.066+dy);
for(int s:{-1,1}) box(dc,int(cx+s*size*.060+dx)-ew/2,ey-eh/2,ew,eh,light,ew/2);
}
ULONGLONG lastPose=0;
  void splash(HDC dc,int w,int h) {
    int span=std::min({h-TOP,int(w*.69),960});
    int size=int(span*.235),cx=w/2,cy=(h+TOP)/2;
    int y=cy-int(span*.23)-10;
    // Animate the mark independently so the wordmark and targets stay fixed.
    auto now=GetTickCount64();
    if (motion) {
      double ease=1-std::exp(-double(now-lastPose)/105.);
      double gx=mouseX<0?0:std::tanh((double(mouseX)/w-.5)*4);
      double gy=mouseX<0?0:std::tanh((double(mouseY)/h-.38)*4);
      gazeX+=(gx-gazeX)*ease;
      gazeY+=(gy-gazeY)*ease;
    } else gazeX=gazeY=0;
    lastPose=now;
    int iconX=cx-size/2+int(std::round(size*.17*gazeX));
    int iconY=y+int(std::round(size*(.07*gazeY+(motion?.04*std::sin(now*.002):0))));
    if (module && std::string(module->id)=="xenon") {
      xenonMark(dc,iconX,iconY,size,now);
    } else if (module && std::string(module->id)=="fusion") {
      fusionMark(dc,iconX,iconY,size,now);
    } else if (module) {
      const int side=int(size*Ui);
      if (!mark) mark=(HICON)LoadImageW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(std::string(module->id)=="fusion" ? 11 : module->icon),
IMAGE_ICON,256,256,LR_SHARED);
      if (mark) DrawIconEx(dc,int(iconX*Ui),int(iconY*Ui),mark,side,side,0,nullptr,DI_NORMAL);
    } else {
      box(dc,iconX,iconY,size,size,RGB(255,255,255),size/3);
      int dx=int(std::round(size*.105*gazeX)),dy=int(std::round(size*.085*gazeY));
      for (int eye : {21,61})
        box(dc,iconX+size*eye/100+dx,iconY+size/5+dy,size*18/100,size*31/100,0,size/10);
    }
    int title=std::max(25,int(span*.070));
    if (title!=nameSize) {
      if (nameFont) DeleteObject(nameFont);
      if (tagFont) DeleteObject(tagFont);
      nameSize=title;
      nameFont=face(title); tagFont=face(std::max(11,int(title*.34)));
    }
    int space=int(title*.29*Ui);
    int ty=y+size+title/2;
    const bool xenonTheme=module && std::string(module->id)=="xenon";
    const bool fusionTheme=module && std::string(module->id)=="fusion";
    tracked(dc,nameFont,cx,ty+title/2+4,space,fusionTheme?RGB(90,255,160):xenonTheme?RGB(255,90,90):RGB(255,255,255),module?module->wordmark:L"DEUTERIUM");
    tracked(dc,tagFont,cx,ty+title+title/4+11,std::max(2,space/4),fusionTheme?RGB(150,230,180):xenonTheme?RGB(255,160,160):RGB(191,191,191),module?module->tagline:L"ADAPTIVE CHESS TRAINING SUB-ENGINE FOR TRITIUM");
    int bw=std::clamp(int(span*.25),146,240);
    int by=ty+title*2+14,bh=std::clamp(span/15,38,60);
    if (failed) text(dc,small,RGB(255,150,150),0,TOP+4,w,23,L"Could not update attachment. Check the folder permissions.",DT_CENTER);
    if (isFusion()) {
      const bool enginePresent=fusionEngineOrSubEnginePresent();
      box(dc,cx-bw/2,by,bw,bh,enginePresent?RGB(85,255,153):0,bh);
      if(!enginePresent) frame(dc,cx-bw/2,by,bw,bh,RGB(255,255,255),bh);
      text(dc,font,enginePresent?0:RGB(255,255,255),cx-bw/2,by,bw,bh,
           enginePresent?L"Attached":L"No engine detected",DT_CENTER);
      int linkY=std::min(h-36,by+bh+10);
      text(dc,font,RGB(255,255,255),cx-bw/2,linkY,bw,30,L"Settings",DT_CENTER);
      if(focus==A_SETUP) frame(dc,cx-bw/2,linkY,bw,30,RGB(255,255,255),12);
      hot(cx-bw/2,linkY,bw,30,A_SETUP);
      return;
    }
    if (attaching) {
      attachPercent=std::min(100,(int)((GetTickCount64()-attachStart)*100/600));
      if (attachPercent>=100) finishAttach();
    }
    if (attached) {
      splashButton(dc,cx-bw/2,by,bw,bh,L"Unattach",false,A_DETACH,true);
      if (!isXenon()) {
        int linkY=std::min(h-36,by+bh+10);
        const int secondary=A_SETUP;
        text(dc,font,RGB(255,255,255),cx-bw/2,linkY,bw,30,L"Settings",DT_CENTER);
        if (focus==secondary) frame(dc,cx-bw/2,linkY,bw,30,RGB(255,255,255),12);
        hot(cx-bw/2,linkY,bw,30,secondary);
      }
    }
    else if (attaching) splashButton(dc,cx-bw/2,by,bw,bh,L"Attaching",true,A_ATTACH,false,attachPercent);
    else splashButton(dc,cx-bw/2,by,bw,bh,L"Attach",true,A_ATTACH);
  }

  Deuterium::Level level;
  Deuterium::Game game;
  std::filesystem::path progressFile;
  bool active=false,saveError=false,calibrating=false;
  int fusCpu=95,fusGpu=95,fusMinutes=30;
  bool fusRunning=false;
  std::array<bool,3> fusTrainTargets{{true,true,true}};
  ULONGLONG fusStart=0;
  HANDLE fusProc=nullptr,fusJob=nullptr;
  wstring fusStatus=L"Ready";
  wstring fusState;
  std::filesystem::path fusStatusPath;
  FILETIME fusStatusBaseline{};
int fusGames=-1;
int fusPositions=-1,fusLanes=-1,fusTrainRows=-1,fusEpochs=-1,fusValGames=-1;
double fusPosPerSec=-1,fusTrainLoss=-1,fusValScore=-1;
double fusCpuNow=-1,fusCpuAvg=-1,fusCpuMax=-1,fusGpuNow=-1,fusGpuAvg=-1,fusGpuMax=-1,fusFusionCpu=-1;
wstring fusBackend,fusDevice,fusDecision,fusCandidate;
struct BudgetTrack { int action=0,left=0,right=0; };
  std::array<BudgetTrack,3> fusTracks{};
  int fusDrag=0;
  int roundNo=0;
  int cursor=56,selected=-1,boardX=0,boardY=0,cell=0;
  HFONT pieces{};
  int glyphSize=0;

  static std::string coordinate(int square) {
    return {char('a'+square%8),char('8'-square/8)};
  }
  void pauseGame() {
    if (win) KillTimer(win,2);
    game.stop();
  }
  void drive() {
    if (game.outcome) {
      if (active && calibrating && level.record(game.outcome))
        saveError=!level.save(progressFile);
      active=false;focus=-1;selected=-1;
      pauseGame();
    } else if (!game.humanTurn() && game.reason.empty()) {
      game.requestReply();
      if (win && !SetTimer(win,2,32,nullptr)) {
        game.stop();game.reason=L"Timer unavailable";
      }
    }
    invalidate();
  }
  void playGame() {
    if (!attached || module) return;
    if (!active) {
      calibrating=!level.ready();
      roundNo=int(level.results.size())+1;
      bool black=calibrating?roundNo==2:(!game.board.empty() && !game.black);
      game.start(black,level.target());
      active=true;cursor=56;selected=-1;
    }
    if (page!=Practice) navigate(Practice);
    else { focus=-1;hots.clear(); }
    drive();
  }
  void trainingMove(int square) {
    if (!game.humanTurn()) return;
    const auto& legal=game.legal;
    auto to=coordinate(square);
    if (selected>=0) {
      auto move=coordinate(selected)+to;
      if (legal.find(" "+move+"q ")!=std::string::npos) {
        HMENU choices=CreatePopupMenu();
        if (!choices) return;
        AppendMenuW(choices,MF_STRING,1,L"Queen");
        AppendMenuW(choices,MF_STRING,2,L"Rook");
        AppendMenuW(choices,MF_STRING,3,L"Bishop");
        AppendMenuW(choices,MF_STRING,4,L"Knight");
        POINT at{LONG((boardX+cursor%8*cell)*Ui),LONG((boardY+cursor/8*cell)*Ui)};
        ClientToScreen(win,&at);
        int pick=TrackPopupMenu(choices,TPM_RETURNCMD,at.x,at.y,0,win,nullptr);
        DestroyMenu(choices);
        if (!pick || page!=Practice) return;
        move+=" qrbn"[pick];
      }
      if (game.play(move)) { selected=-1;drive();return; }
    }
    selected=selected==square || legal.find(" "+to)==std::string::npos?-1:square;
    invalidate();
  }
  void training(HDC dc,int w,int h) {
    cell=std::min({(w-316)/8,(h-TOP-44)/8,80});
    if (cell<10) return;
    boardX=(w-8*cell-279)/2;
    boardY=(h+TOP-8*cell)/2;
    if (glyphSize!=cell) {
      if (pieces) DeleteObject(pieces);
      glyphSize=cell;pieces=face(cell*4/5,FW_NORMAL,L"Segoe UI Symbol");
    }
    const std::string symbols="KQRBNPkqrbnp";
    const std::string targets=selected<0?"":" "+coordinate(selected);
    const auto& legal=game.legal;
    for(int i=0;i<64;++i) {
      int x=boardX+i%8*cell,y=boardY+i/8*cell;
      int sq=game.black?63-i:i;
      bool candidate=selected>=0 && legal.find(targets+coordinate(sq))!=std::string::npos;
      auto here=coordinate(sq);
      bool recent=game.last.substr(0,2)==here || (game.last.size()>=4 && game.last.substr(2,2)==here);
      auto color=selected==sq?RGB(246,199,98):candidate?RGB(122,218,183):
        recent?RGB(196,197,109):(i/8+i%8)%2?RGB(101,147,143):RGB(221,234,225);
      box(dc,x,y,cell,cell,color);
      auto k=symbols.find(game.board[sq]);
      if (k!=std::string::npos) {
        if (k<6) text(dc,pieces,RGB(255,255,248),x,y,cell,cell,wstring(1,wchar_t(0x265a+k)),DT_CENTER);
        text(dc,pieces,RGB(20,28,40),x,y,cell,cell,wstring(1,wchar_t(0x2654+k)),DT_CENTER);
      }
      if (focus==A_BOARD && cursor==i) {
        frame(dc,x+1,y+1,cell-2,cell-2,RGB(0,0,0),3);
        frame(dc,x+2,y+2,cell-4,cell-4,RGB(255,255,255),3);
      }
      if (!(i%8)) text(dc,small,P.muted,boardX-18,y,16,cell,wstring(1,wchar_t('8'-sq/8)),DT_CENTER);
      if (i>=56) text(dc,small,P.muted,x,boardY+cell*8,cell,20,wstring(1,wchar_t('a'+sq%8)),DT_CENTER);
    }
    int x=boardX+8*cell+25,y=(h+TOP-290)/2;
    pillButton(dc,x,y,100,L"Back",false,A_SETUP);
    wstring phase=calibrating?L"Calibration "+std::to_wstring(roundNo)+L" of 2":L"Training game";
    text(dc,small,P.muted,x+108,y,148,34,phase,DT_RIGHT);
    wstring status=game.outcome=='W'?L"You won":game.outcome=='L'?L"You lost":
      game.outcome=='D'?L"Draw":!game.reason.empty()?game.reason:
      game.thinking?L"Tritium is thinking...":game.check?L"Your move - check":L"Your move";
    text(dc,bold,P.text,x,y+48,258,28,status);
    text(dc,font,P.muted,x,y+80,258,26,wstring(game.black?L"Black":L"White")+L"   /   Tritium "+std::to_wstring(game.opponent));
    wstring note;
    if (game.outcome) {
      note=game.reason+L". ";
      if (calibrating && level.ready())
        note+=L"Provisional Elo: "+std::to_wstring(level.target())+L". A rough training level from two games only.";
      else if (calibrating)
        note+=L"Next, play Black against level "+std::to_wstring(level.target())+L".";
      else note+=L"Play the other colour next.";
    } else if (!game.reason.empty()) note=L"Retry the engine move. This game has not been scored.";
    else {
      if (!game.last.empty()) note=L"Last move: "+wstring(game.last.begin(),game.last.end())+L"\n";
      note+=L"Choose a piece and destination. Use the mouse or arrow keys and Enter.";
    }
    RECT bounds{LONG(x*Ui),LONG((y+116)*Ui),LONG((x+258)*Ui),LONG((y+210)*Ui)};
    auto old=SelectObject(dc,font);
    SetTextColor(dc,P.muted);SetBkMode(dc,TRANSPARENT);
    DrawTextW(dc,note.c_str(),-1,&bounds,DT_WORDBREAK|DT_NOPREFIX);
    SelectObject(dc,old);
    if (saveError) text(dc,small,P.text,x,y+214,258,22,L"Progress is session-only.");
    if (game.outcome)
      pillButton(dc,x,y+246,240,level.ready()?L"Play training game":L"Play game 2",true,A_NEXT);
    else if (!game.reason.empty()) pillButton(dc,x,y+246,200,L"Retry",true,A_NEXT);
    else pillButton(dc,x,y+246,128,L"Resign",false,A_RESIGN);
  }

  void key(WPARAM key) {
    if (key==VK_ESCAPE && page!=Home) {result.clear();navigate(page==Practice?Setup:Home);return;}
    if (page==Practice && !game.outcome && key>=VK_LEFT && key<=VK_DOWN) {
      if (focus==A_BOARD) {
        if (key==VK_LEFT  && cursor%8>0) --cursor;
        if (key==VK_RIGHT && cursor%8<7) ++cursor;
        if (key==VK_UP    && cursor>=8) cursor-=8;
        if (key==VK_DOWN  && cursor<56) cursor+=8;
      }
      focus=A_BOARD;invalidate();return;
    }
    if (page==Practice && focus==A_BOARD && (key==VK_RETURN || key==VK_SPACE)) {
      trainingMove(game.black?63-cursor:cursor);return;
    }
    std::vector<int> actions;
    if (page==Practice && !game.outcome) actions.push_back(A_BOARD);
    for (auto hit:hots)
      if (hit.action!=A_MIN && hit.action!=A_MAX && hit.action!=A_CLOSE) actions.push_back(hit.action);
    if (actions.empty()) return;
    if (isFusion() && page==Setup && isFusionSlider(focus) && !fusRunning) {
      if(key==VK_LEFT || key==VK_RIGHT || key==VK_HOME || key==VK_END) {
        int value=fusionValue(focus);
        if(key==VK_HOME) value=fusionMin(focus);
        else if(key==VK_END) value=fusionMax(focus);
        else value+=(key==VK_RIGHT?1:-1)*fusionStep(focus);
        setFusionValue(focus,value);return;
      }
    }
    if (key==VK_TAB || key==VK_LEFT || key==VK_RIGHT) {
      auto current=std::find(actions.begin(),actions.end(),focus);
      focus=current==actions.end() || ++current==actions.end()?actions.front():*current;
      invalidate();
    } else if (key==VK_RETURN || key==VK_SPACE) {
      if (focus<0 && page==Practice && !game.outcome) {focus=A_BOARD;invalidate();return;}
      if (focus<0 && page==Practice && game.outcome) focus=A_NEXT;
      if (focus<0 && page!=Practice && attached) focus=module?A_SETUP:A_TRAIN;
      if (focus<0 && page==Home && isXenon()) focus=A_ATTACH;
      for (const auto& hit:hots) if (hit.action==(focus<0?actions.front():focus)) {
        waveX=(hit.r.left+hit.r.right)/2;waveY=(hit.r.top+hit.r.bottom)/2;
        act(hit.action);return;
      }
    }
  }

  // All controls share the same configuration used to build the worker CLI.
  int& fusionValue(int action) {
    if (action==A_FUS_CPU) return fusCpu;
    if (action==A_FUS_GPU) return fusGpu;
    return fusMinutes;
  }
  static int fusionMin(int action) {
    return action==A_FUS_GPU?0:action==A_FUS_TIME?5:1;
  }
  static int fusionMax(int action) { return action==A_FUS_TIME?120:95; }
  static int fusionStep(int action) { return action==A_FUS_TIME?5:1; }
  static bool isFusionSlider(int action) {
    return action==A_FUS_CPU || action==A_FUS_GPU || action==A_FUS_TIME;
  }
  void setFusionValue(int action,int value) {
    if (fusRunning || !isFusionSlider(action)) return;
    const int lo=fusionMin(action),hi=fusionMax(action),step=fusionStep(action);
    fusionValue(action)=std::clamp(lo+int(std::lround(double(value-lo)/step))*step,lo,hi);
    invalidate();
  }
  void setFusionFromX(int action,int x) {
    if (fusRunning) return;
    for (const auto& track:fusTracks) if (track.action==action && track.right>track.left) {
      const double t=std::clamp(double(x-track.left)/(track.right-track.left),0.,1.);
      setFusionValue(action,int(std::lround(fusionMin(action)+t*(fusionMax(action)-fusionMin(action)))));
      return;
    }
  }
  wstring fusionBudgetArgs() const {
    return L" --minutes "+std::to_wstring(fusMinutes)+L" --cpu "+std::to_wstring(fusCpu)
      +L" --gpu "+std::to_wstring(fusGpu)+L" --gpu-cycle "+(fusGpu?L"1":L"0");
  }
  static std::filesystem::path fusionTrainTargetsPath() {
    const auto exe=Deuterium::executable();
    if(exe.empty()) return {};
    return std::filesystem::path(exe).parent_path()/L"fusion-train-targets.txt";
  }
  void loadFusionTrainTargets() {
    fusTrainTargets={{true,true,true}};
    std::ifstream in(fusionTrainTargetsPath());
    std::string line; bool any=false;
    while(std::getline(in,line)) {
      const bool on=!line.empty() && line.back()=='1';
      if(line.rfind("tritium=",0)==0) { fusTrainTargets[0]=on; any=true; }
      else if(line.rfind("deuterium=",0)==0) { fusTrainTargets[1]=on; any=true; }
      else if(line.rfind("xenon=",0)==0) { fusTrainTargets[2]=on; any=true; }
    }
    if(any && !fusTrainTargets[0] && !fusTrainTargets[1] && !fusTrainTargets[2]) fusTrainTargets[0]=true;
  }
  void saveFusionTrainTargets() const {
    const auto path=fusionTrainTargetsPath();
    if(path.empty()) return;
    std::ofstream out(path,std::ios::trunc);
    if(!out) return;
    out << "tritium=" << (fusTrainTargets[0]?1:0) << "\n"
        << "deuterium=" << (fusTrainTargets[1]?1:0) << "\n"
        << "xenon=" << (fusTrainTargets[2]?1:0) << "\n";
  }
  static bool fusionEngineOrSubEnginePresent() {
    const auto exe=Deuterium::executable();
    if(exe.empty()) return false;
    // The running Fusion executable is itself a Tritium sub-engine with the
    // embedded core, so the app is always attached and can provision Tritium.exe.
    return true;
  }
  void paintFusionSettings(HDC dc,int w,int h) {
    const bool compact=h<500;
    const int content=std::min(w-48,780),x=(w-content)/2;
    const int y=TOP+std::clamp((h-TOP-440)/2,12,36);
    const COLORREF accent=darkTheme?RGB(93,242,157):RGB(27,127,80);
    const COLORREF accentText=darkTheme?RGB(7,27,16):RGB(255,255,255);
    const COLORREF panel=darkTheme?RGB(15,22,19):RGB(246,250,248);
    const COLORREF border=darkTheme?RGB(40,58,48):RGB(209,225,216);
    const COLORREF trackColor=darkTheme?RGB(49,66,56):RGB(213,226,218);
    const COLORREF subdued=darkTheme?RGB(153,176,163):RGB(86,108,96);
    auto card=[&](int left,int top,int width,int height) {
      box(dc,left,top,width,height,panel,18);
      frame(dc,left,top,width,height,border,18);
    };
    auto button=[&](int left,int top,int width,const wchar_t* label,int action,bool primary,bool enabled) {
      const bool hover=enabled && mouseX>=left && mouseX<left+width && mouseY>=top && mouseY<top+34;
      const auto fill=primary?(hover?(darkTheme?RGB(132,255,183):RGB(38,145,94)):accent)
        :(hover?P.hover:panel);
      box(dc,left,top,width,34,fill,12);
      if(!primary) frame(dc,left,top,width,34,border,12);
      text(dc,bold,enabled?(primary?accentText:P.text):P.muted,left,top,width,34,label,DT_CENTER);
      if(enabled) {
        if(focus==action) frame(dc,left-3,top-3,width+6,40,accent,14);
        hot(left,top,width,34,action);
      }
    };
    button(x,y+4,78,L"Back",A_HOME,false,true);
    text(dc,compact?bold:heading,P.text,x+94,y,content-232,42,L"Training settings");
    text(dc,bold,fusRunning?accent:subdued,x+content-130,y+3,130,36,
         fusRunning?L"Running":fusStatus,DT_RIGHT);

    auto slider=[&](size_t slot,int action,int left,int top,int width,int height,
                    const wchar_t* label,const wchar_t* unit,const wchar_t* hint) {
      card(left,top,width,height);
      const int value=fusionValue(action),lo=fusionMin(action),hi=fusionMax(action);
      const int tx=left+18,tw=width-36,ty=top+height-(compact?30:39);
      const double fraction=double(value-lo)/(hi-lo);
      const int thumb=tx+int(std::lround(tw*fraction));
      text(dc,bold,P.text,left+16,top+10,width-110,25,label);
      const wstring valueText=action==A_FUS_GPU && !value?L"Off":std::to_wstring(value)+unit;
      text(dc,bold,accent,left+width-100,top+8,84,28,valueText,DT_RIGHT);
      if(!compact && height>=110) text(dc,small,subdued,left+16,top+39,width-32,22,hint);
      box(dc,tx,ty-3,tw,6,trackColor,6);
      if(thumb>tx) box(dc,tx,ty-3,thumb-tx,6,fusRunning?subdued:accent,6);
      box(dc,thumb-7,ty-7,14,14,fusRunning?subdued:accent,14);
      frame(dc,thumb-7,ty-7,14,14,darkTheme?RGB(218,255,233):RGB(18,86,50),14);
      text(dc,small,subdued,tx,ty+7,100,compact?16:22,std::to_wstring(lo)+unit);
      text(dc,small,subdued,left+width-118,ty+7,100,compact?16:22,std::to_wstring(hi)+unit,DT_RIGHT);
      fusTracks[slot]={action,tx,tx+tw};
      if(!fusRunning) {
        if(focus==action) frame(dc,left-3,top-3,width+6,height+6,accent,20);
        hot(tx-10,ty-17,tw+20,34,action);
      }
    };
    const int rowY=y+50, gap=12, half=(content-gap)/2;
    const int resourceHeight=compact?90:118;
    slider(0,A_FUS_CPU,x,rowY,half,resourceHeight,L"CPU",L"%",L"System processor budget");
    slider(1,A_FUS_GPU,x+half+gap,rowY,content-half-gap,resourceHeight,L"GPU",L"%",L"0% disables GPU training");
    const int durationY=rowY+resourceHeight+gap;
    const int durationHeight=compact?72:96;
    slider(2,A_FUS_TIME,x,durationY,content,durationHeight,L"Session duration",L" min",L"Training time limit");

    const int targetsY=durationY+durationHeight+gap;
    text(dc,small,P.text,x,targetsY+4,122,30,L"Train targets");
    const int targetWidth=std::clamp((content-122-16)/3,76,150);
    const wchar_t* targetLabels[3]={L"Tritium",L"Deuterium",L"Xenon"};
    const int targetActions[3]={A_FUS_TRI,A_FUS_DEUT,A_FUS_XEN};
    for(int i=0;i<3;++i)
      button(x+122+i*(targetWidth+8),targetsY,targetWidth,targetLabels[i],targetActions[i],fusTrainTargets[i],!fusRunning);
    const int buttonsY=targetsY+44;
    button(x+content-218,buttonsY,112,fusRunning?L"Pause":L"Start",A_FUS_START,true,true);
    button(x+content-94,buttonsY,94,L"Stop",A_FUS_STOP,false,fusRunning);
    wstring status=fusStatus==L"Ready"?L"":fusStatus;
    if(fusRunning) {
      const auto secs=(GetTickCount64()-fusStart)/1000;
      status=L"Elapsed "+std::to_wstring(secs/60)+L"m "+std::to_wstring(secs%60)+L"s";
      if(fusGames>=0) status+=L"  /  "+std::to_wstring(fusGames)+L" games";
    }
    text(dc,font,P.text,x,buttonsY,content-230,34,status);
    text(dc,small,subdued,x,buttonsY+36,content,22,
         L"CPU cap applies to the worker tree. GPU allocation is a worker request.");
    if(fusGames>=0 || fusPositions>=0) {
      const int iy=buttonsY+66;
      wstring l1=L"Self-play: ";
      if(fusPositions>=0) l1+=std::to_wstring(fusPositions)+L" positions";
      if(fusPosPerSec>=0) l1+=L" | "+fusionFixed(fusPosPerSec,1)+L" pos/s";
      if(fusLanes>=0) l1+=L" | "+std::to_wstring(fusLanes)+L" lanes";
      if(!fusBackend.empty()) l1+=L" | backend "+fusBackend;
      text(dc,small,P.text,x,iy,content,22,l1);
      wstring l2=L"Training: ";
      if(fusTrainRows>=0) l2+=std::to_wstring(fusTrainRows)+L" rows";
      if(fusEpochs>=0) l2+=L" | "+std::to_wstring(fusEpochs)+L" epochs";
      if(fusTrainLoss>=0) l2+=L" | loss "+fusionFixed(fusTrainLoss,4);
      if(!fusDevice.empty()) l2+=L" | "+fusDevice;
      text(dc,small,P.text,x,iy+24,content,22,l2);
      wstring l3=L"Validation: ";
      if(!fusDecision.empty()) l3+=fusDecision;
      if(!fusCandidate.empty()) l3+=L" | candidate "+fusCandidate;
      if(fusValGames>=0) l3+=L" | "+std::to_wstring(fusValGames)+L" games";
      if(fusValScore>=0) l3+=L" | score "+fusionFixed(fusValScore,3);
      text(dc,small,subdued,x,iy+48,content,22,l3);
      if(fusCpuNow>=0 || fusGpuNow>=0) {
        wstring l4=L"CPU now ";
        l4+=fusCpuNow>=0?fusionFixed(fusCpuNow,1)+L"%":L"n/a";
        if(fusCpuAvg>=0) l4+=L" | avg "+fusionFixed(fusCpuAvg,1)+L"% | peak "+fusionFixed(fusCpuMax,1)+L"%";
        if(fusFusionCpu>=0) l4+=L" | Fusion worker "+fusionFixed(fusFusionCpu,1)+L"%";
        text(dc,small,accent,x,iy+72,content,22,l4);
        wstring l5=L"GPU now ";
        l5+=fusGpuNow>=0?fusionFixed(fusGpuNow,1)+L"%":L"n/a";
        if(fusGpuAvg>=0) l5+=L" | avg "+fusionFixed(fusGpuAvg,1)+L"% | burst peak "+fusionFixed(fusGpuMax,1)+L"%";
        l5+=L"  (0% between short CUDA bursts)";
        text(dc,small,accent,x,iy+96,content,22,l5);
      }
    }
  }

  void stopFusion(const wchar_t* status) {
    if(fusJob) { TerminateJobObject(fusJob,0);CloseHandle(fusJob);fusJob=nullptr; }
    else if(fusProc) TerminateProcess(fusProc,0);
    if(fusProc) {CloseHandle(fusProc);fusProc=nullptr;}
    fusRunning=false;fusStatus=status;
    if(win) KillTimer(win,3);
    invalidate();
  }
  static FILETIME fusionStatusTime(const std::filesystem::path& path) {
    WIN32_FILE_ATTRIBUTE_DATA data{};
    if(GetFileAttributesExW(path.c_str(),GetFileExInfoStandard,&data)) return data.ftLastWriteTime;
    return {};
  }
  static int fusionJsonInt(const std::string& s,const char* key,int fallback) {
    std::string pat=std::string("\"")+key+"\"";
    auto p=s.find(pat); if(p==std::string::npos) return fallback;
    p=s.find(':',p+pat.size()); if(p==std::string::npos) return fallback;
    p=s.find_first_not_of(" \t\r\n",p+1); if(p==std::string::npos) return fallback;
    char* end=nullptr; long v=std::strtol(s.c_str()+p,&end,10);
    return end==s.c_str()+p?fallback:int(v);
  }
  static double fusionJsonDouble(const std::string& s,const char* key,double fallback) {
    std::string pat=std::string("\"")+key+"\"";
    auto p=s.find(pat); if(p==std::string::npos) return fallback;
    p=s.find(':',p+pat.size()); if(p==std::string::npos) return fallback;
    p=s.find_first_not_of(" \t\r\n",p+1); if(p==std::string::npos) return fallback;
    char* end=nullptr; double v=std::strtod(s.c_str()+p,&end);
    return end==s.c_str()+p?fallback:v;
  }
  static std::string fusionJsonString(const std::string& s,const char* key) {
    std::string pat=std::string("\"")+key+"\"";
    auto p=s.find(pat); if(p==std::string::npos) return {};
    p=s.find(':',p+pat.size()); if(p==std::string::npos) return {};
    p=s.find_first_not_of(" \t\r\n",p+1); if(p==std::string::npos || s[p]!='"') return {};
    auto end=s.find('"',p+1); if(end==std::string::npos) return {};
    return s.substr(p+1,end-p-1);
  }
  static wstring fusionJobName(const std::filesystem::path& dir) {
    unsigned long long h=1469598103934665603ULL;
    for(wchar_t c : dir.lexically_normal().wstring()) { h^=(unsigned)c; h*=1099511628211ULL; }
    return L"Local\\TritiumFusion-"+std::to_wstring(h);
  }
  void adoptExistingFusion(const std::filesystem::path& dir) {
    std::ifstream in(fusStatusPath,std::ios::binary);
    if(!in) return;
    std::string status(65536,'\0');
    in.read(status.data(),std::streamsize(status.size()));
    status.resize(size_t(in.gcount()));
    if(fusionJsonString(status,"state")!="running") return;
    // The named job dies with its last handle. Adopt by the worker PID that
    // fusion-status.json publishes (cpuCap.supervisorChildPid) instead: this
    // lets the reopened window wait on it and Stop it via TerminateProcess.
    const int pid=fusionJsonInt(status,"supervisorChildPid",-1);
    if(pid<=0) return;
    HANDLE worker=OpenProcess(SYNCHRONIZE|PROCESS_TERMINATE|PROCESS_QUERY_LIMITED_INFORMATION,FALSE,DWORD(pid));
    if(!worker) return;
    fusProc=worker; fusRunning=true; fusStatus=L"Running"; fusStart=GetTickCount64();
    fusStatusBaseline={};
    refreshFusionProgress();
    if(win && SetTimer(win,3,500,nullptr)) invalidate();
  }
  static wstring fusionFixed(double v,int decimals) {
    long long scale=1;
    for(int i=0;i<decimals;i++) scale*=10;
    long long t=std::llround(v*scale);
    if(t<0) return std::to_wstring(v);
    wstring s=std::to_wstring(t/scale);
    if(decimals>0) { wstring f=std::to_wstring(t%scale); while(int(f.size())<decimals) f=L"0"+f; s+=L"."+f; }
    return s;
  }
  void refreshFusionProgress() {
    const auto stamp=fusionStatusTime(fusStatusPath);
    if(CompareFileTime(&stamp,&fusStatusBaseline)<=0) return;
    std::ifstream in(fusStatusPath,std::ios::binary);
    std::string status(65536,'\0');
    in.read(status.data(),std::streamsize(status.size()));
    status.resize(size_t(in.gcount()));
    if(status.empty()) return;
    { const std::string st=fusionJsonString(status,"state"); if(!st.empty()) fusState=wstring(st.begin(),st.end()); }
    const int g=fusionJsonInt(status,"games",-1); if(g>=0) fusGames=g;
    const int p=fusionJsonInt(status,"positions",-1); if(p>=0) fusPositions=p;
    const int ln=fusionJsonInt(status,"lanes",-1); if(ln>=0) fusLanes=ln;
    const double pps=fusionJsonDouble(status,"positionsPerSec",-1); if(pps>=0) fusPosPerSec=pps;
    const int tr=fusionJsonInt(status,"trainRows",-1); if(tr>=0) fusTrainRows=tr;
    const int ep=fusionJsonInt(status,"epochsRun",-1); if(ep>=0) fusEpochs=ep;
    const double l=fusionJsonDouble(status,"gpuLoss",-1); if(l>=0) fusTrainLoss=l;
    for(const char* bv : {"cuda","cpu","starting","tritium-selfplay-only"}) {
      if(status.find(std::string("\"backend\":\"")+bv+"\"")!=std::string::npos) { fusBackend=wstring(bv,bv+strlen(bv)); break; }
    }
    const std::string d=fusionJsonString(status,"deviceName"); if(!d.empty()) fusDevice=wstring(d.begin(),d.end());
    const std::string dec=fusionJsonString(status,"decision"); if(!dec.empty()) fusDecision=wstring(dec.begin(),dec.end());
    const std::string cand=fusionJsonString(status,"candidateId"); if(!cand.empty()) fusCandidate=wstring(cand.begin(),cand.end());
    const int vg=fusionJsonInt(status,"gamesPlayed",-1); if(vg>=0) fusValGames=vg;
    const double vs=fusionJsonDouble(status,"score",-1); if(vs>=0) fusValScore=vs;
    auto tpos=status.find("\"telemetry\":");
    if(tpos!=std::string::npos) {
      std::string tel=status.substr(tpos);
      const double v1=fusionJsonDouble(tel,"cpuUtilPct",-1); if(v1>=0) fusCpuNow=v1;
      const double v2=fusionJsonDouble(tel,"cpuAvgPct",-1); if(v2>=0) fusCpuAvg=v2;
      const double v3=fusionJsonDouble(tel,"cpuMaxPct",-1); if(v3>=0) fusCpuMax=v3;
      const double v4=fusionJsonDouble(tel,"gpuUtilPct",-1); if(v4>=0) fusGpuNow=v4;
      const double v5=fusionJsonDouble(tel,"gpuAvgPct",-1); if(v5>=0) fusGpuAvg=v5;
      const double v6=fusionJsonDouble(tel,"gpuMaxPct",-1); if(v6>=0) fusGpuMax=v6;
      const double v7=fusionJsonDouble(tel,"fusionCpuUtilPct",-1); if(v7>=0) fusFusionCpu=v7;
    }
  }
  void pollFusion() {
    if(!fusRunning) return;
    if(!fusProc) {
      // Adopted worker after this window was closed and reopened. The worker
      // (not this window) owns the run now; detect completion from its status.
      refreshFusionProgress();
      if(fusState==L"completed") stopFusion(L"Session completed");
      else if(fusState==L"error") stopFusion(L"Worker stopped with an error");
      invalidate();
      return;
    }
    if(WaitForSingleObject(fusProc,0)==WAIT_OBJECT_0) {
      DWORD code=1;GetExitCodeProcess(fusProc,&code);
      stopFusion(code==0?L"Session completed":L"Worker stopped with an error");
    } else if((GetTickCount64()-fusStart)/60000>=ULONGLONG(fusMinutes)) {
      stopFusion(L"Time limit reached");
    } else {refreshFusionProgress();invalidate();}
  }
  static std::filesystem::path fusionEngineFor(const std::filesystem::path& exe) {
    if(exe.empty()) return {};
    std::wstring name=exe.filename().wstring(),lower=name;
    for(auto& ch:lower) ch=wchar_t(std::towlower(ch));
    std::error_code ec;
    const auto dir=exe.parent_path();
    // Fusion-named executables launch their desktop, including under piped
    // stdin. The trainer requires the matching Tritium executable for UCI.
    if(lower.rfind(L"fusion",0)!=0) return exe;
    auto candidate=dir/(L"Tritium"+name.substr(6));
    if(std::filesystem::is_regular_file(candidate,ec)) return candidate;
    auto plain=dir/L"Tritium.exe";
    if(std::filesystem::is_regular_file(plain,ec)) return plain;
    // Also accept a Tritium executable from another version in this folder.
    for(std::filesystem::directory_iterator it(dir,ec),end; !ec && it!=end; it.increment(ec)) {
      if(!it->is_regular_file(ec)) continue;
      std::wstring file=it->path().filename().wstring(), lf=file;
      for(auto& ch:lf) ch=wchar_t(std::towlower(ch));
      if(lf.rfind(L"tritium",0)==0 && lf.size()>4 && lf.substr(lf.size()-4)==L".exe") return it->path();
    }
    return {};
  }
  // Standalone Fusion exes carry the worker tools + NNUE in an RCDATA bundle
  // (fusion-bundle.zip). On first Start, extract beside the exe and self-copy
  // the shared core as Tritium.exe if needed, so a single exe sets itself up.
  static bool extractFusionWorkerBundle(const std::filesystem::path& dir) {
    HMODULE module=GetModuleHandleW(nullptr);
    HRSRC resource=FindResourceW(module,MAKEINTRESOURCEW(200),MAKEINTRESOURCEW(10));
    if(!resource) return false;
    DWORD size=SizeofResource(module,resource);
    HGLOBAL loaded=LoadResource(module,resource);
    if(!loaded || !size) return false;
    const void* data=LockResource(loaded);
    if(!data) return false;
    mz_zip_archive zip{};
    if(!mz_zip_reader_init_mem(&zip,data,size,0)) return false;
    bool ok=true;
    for(mz_uint i=0;i<mz_zip_reader_get_num_files(&zip)&&ok;i++){
      mz_zip_archive_file_stat st{};
      if(!mz_zip_reader_file_stat(&zip,i,&st)){ok=false;break;}
      std::string name(st.m_filename);
      for(char& c:name) if(c=='\\') c='/';
      if(name.empty()||name[0]=='/'||name.find(':')!=std::string::npos){ok=false;break;}
      std::filesystem::path out=dir;
      bool bad=false;
      size_t start=0;
      while(start<=name.size()){
        size_t slash=name.find('/',start);
        std::string part=name.substr(start,slash==std::string::npos?std::string::npos:slash-start);
        if(part==".."){bad=true;break;}
        if(!part.empty()&&part!=".") out/=(wstring(part.begin(),part.end()));
        if(slash==std::string::npos) break;
        start=slash+1;
      }
      if(bad){ok=false;break;}
      std::error_code ec;
      if(st.m_is_directory||(!name.empty()&&name.back()=='/')){std::filesystem::create_directories(out,ec);if(ec){ok=false;break;}continue;}
      std::filesystem::create_directories(out.parent_path(),ec);
      if(ec){ok=false;break;}
      size_t outSize=0;
      void* buf=mz_zip_reader_extract_to_heap(&zip,i,&outSize,0);
      if(!buf||outSize!=st.m_uncomp_size){if(buf)std::free(buf);ok=false;break;}
      HANDLE f=CreateFileW(out.c_str(),GENERIC_WRITE,0,nullptr,CREATE_ALWAYS,FILE_ATTRIBUTE_NORMAL,nullptr);
      if(f==INVALID_HANDLE_VALUE){std::free(buf);ok=false;break;}
      DWORD written=0;
      ok=(outSize==0||WriteFile(f,buf,DWORD(outSize),&written,nullptr)&&written==DWORD(outSize));
      CloseHandle(f);std::free(buf);
    }
    mz_zip_reader_end(&zip);
    return ok;
  }
  static void provisionFusionWorker(const std::filesystem::path& exe, const std::filesystem::path& dir) {
    std::error_code ec;
    const auto script=dir/L"tools"/L"fusion_worker.mjs";
    if(!std::filesystem::is_regular_file(script,ec)) extractFusionWorkerBundle(dir);
    const auto core=dir/L"Tritium.exe";
    if(!std::filesystem::is_regular_file(core,ec)) CopyFileW(exe.c_str(),core.c_str(),TRUE);
  }
  // Ask Windows Graphics settings for the high-performance GPU for this exe
  // (HKCU ...\DirectX\UserGpuPreferences "GpuPreference=2;"). Needed on
  // Optimus/Standard GPU mode laptops so the dGPU is used, not the iGPU.
  static void preferHighPerformanceGpu() {
    wchar_t exe[32768];
    DWORD n=GetModuleFileNameW(nullptr,exe,32768);
    if(!n || n>=32768) return;
    HKEY key=nullptr;
    if(RegCreateKeyExW(HKEY_CURRENT_USER,L"Software\\Microsoft\\DirectX\\UserGpuPreferences",0,nullptr,0,KEY_SET_VALUE,nullptr,&key,nullptr)!=ERROR_SUCCESS) return;
    const wchar_t value[]=L"GpuPreference=2;";
    RegSetValueExW(key,exe,0,REG_SZ,reinterpret_cast<const BYTE*>(value),sizeof(value));
    RegCloseKey(key);
  }
  void startFusion() {
    if(fusRunning) return;
    preferHighPerformanceGpu();
    const auto exe=Deuterium::executable();
    const auto dir=std::filesystem::path(exe).parent_path();
    const auto script=dir/L"tools"/L"fusion_worker.mjs";
    std::error_code ec;
    if(exe.empty()) {fusStatus=L"Training worker missing";invalidate();return;}
    if(!std::filesystem::is_regular_file(script,ec)) provisionFusionWorker(exe,dir);
    if(!std::filesystem::is_regular_file(script,ec)) {
      fusStatus=L"Training worker missing";invalidate();return;
    }
    auto engine=fusionEngineFor(exe);
    if(engine.empty()) { provisionFusionWorker(exe,dir); engine=fusionEngineFor(exe); }
    if(engine.empty()) {fusStatus=L"Matching Tritium engine missing";invalidate();return;}
    // The worker's command-line contract is shared with the training backend.
    // A portable release carries node.exe beside Fusion.exe; source checkouts
    // without the bundled runtime fall back to node on PATH.
    const auto bundledNode=dir/L"node.exe";
    const wstring nodeCmd=GetFileAttributesW(bundledNode.c_str())!=INVALID_FILE_ATTRIBUTES
      ?L"\""+bundledNode.wstring()+L"\"" : L"node";
    wstring exeName=std::filesystem::path(exe).filename().wstring();
    for(auto& ch:exeName) ch=wchar_t(std::towlower(ch));
    const bool cpuEdition=exeName.find(L"cpu")!=wstring::npos;
    if(cpuEdition) fusGpu=0;
    wstring cmd=nodeCmd+L" \""+script.wstring()+L"\""+fusionBudgetArgs()
      +L" --engine \""+engine.wstring()+L"\" --dir \""+(dir/L"fusion-runs").wstring()
      +L"\" --status \""+(dir/L"fusion-status.json").wstring()+L"\" --lanes 12";
    if(cpuEdition) cmd+=L" --cpu-train 1";
    if(exeName.find(L"ada")!=wstring::npos) cmd+=L" --edition ada";
    else if(exeName.find(L"blackwell")!=wstring::npos) cmd+=L" --edition blackwell";
    wstring pyPath;
    wchar_t pyenv[1024];
    DWORD len=GetEnvironmentVariableW(L"FUSION_PYTHON",pyenv,1024);
    if(len>0 && len<1024) pyPath=pyenv;
    if(pyPath.empty()) {
      HKEY envkey=nullptr;
      if(RegOpenKeyExW(HKEY_CURRENT_USER,L"Environment",0,KEY_QUERY_VALUE,&envkey)==ERROR_SUCCESS) {
        wchar_t buf[2048]; DWORD cb=sizeof(buf); DWORD type=0;
        if(RegQueryValueExW(envkey,L"FUSION_PYTHON",nullptr,&type,reinterpret_cast<BYTE*>(buf),&cb)==ERROR_SUCCESS && (type==REG_SZ||type==REG_EXPAND_SZ)) pyPath.assign(buf);
        RegCloseKey(envkey);
      }
    }
    if(pyPath.empty()) {
      auto pf=dir/L"fusion-python.txt";
      HANDLE fh=CreateFileW(pf.c_str(),GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr);
      if(fh!=INVALID_HANDLE_VALUE) {
        char buf[2048]; DWORD got=0;
        if(ReadFile(fh,buf,sizeof(buf)-1,&got,nullptr) && got>0) {
          buf[got]=0; std::string s(buf); while(!s.empty() && (s.back()=='\r'||s.back()=='\n'||s.back()==' ')) s.pop_back();
          int wn=MultiByteToWideChar(CP_UTF8,0,s.c_str(),int(s.size()),nullptr,0);
          if(wn>0){ wchar_t wb[2048]; MultiByteToWideChar(CP_UTF8,0,s.c_str(),int(s.size()),wb,wn); pyPath.assign(wb,size_t(wn)); }
        }
        CloseHandle(fh);
      }
    }
    if((fusGpu || cpuEdition) && !pyPath.empty()) cmd+=L" --python \""+pyPath+L"\"";

    // Optional persisted start time (epoch milliseconds) written by fusion_schedule.mjs.
    {
      std::ifstream sf(dir/L"fusion-schedule.txt");
      std::string scheduleLine;
      if(std::getline(sf,scheduleLine)) {
        const long long at=std::strtoll(scheduleLine.c_str(),nullptr,10);
        if(at>0) cmd+=L" --start-at-ms "+std::to_wstring(at);
      }
    }

    // Persisted training-target selection from the main Attach table.
    {
      std::ifstream tf(dir/L"fusion-train-targets.txt");
      std::string line, targets;
      while(std::getline(tf,line)) {
        while(!line.empty() && (line.back()=='\r'||line.back()==' ')) line.pop_back();
        if (line.rfind("tritium=",0)==0 && line.size()>=9 && line[8]=='1') targets+="tritium,";
        else if (line.rfind("deuterium=",0)==0 && line.size()>=11 && line[10]=='1') targets+="deuterium,";
        else if (line.rfind("xenon=",0)==0 && line.size()>=7 && line[6]=='1') targets+="xenon,";
      }
      if(!targets.empty()) { targets.pop_back(); cmd+=L" --targets "+wstring(targets.begin(),targets.end()); }
    }

    // A dedicated job makes Pause, Stop, closing the GUI and the session limit
    // apply to the worker's entire subprocess tree as well as the parent.
    // Named job, without kill-on-close: closing this window/tab must leave
    // training running. A reopened Fusion window adopts the surviving named
    // job (adoptExistingFusion) and can still Stop the whole process tree.
    HANDLE job=CreateJobObjectW(nullptr,fusionJobName(dir).c_str());
    if(!job) { fusStatus=L"Could not prepare worker";invalidate();return; }
    // CPU rate control lives in the worker's fusion_jobcap wrapper (it writes
    // report/stats for telemetry). Applying a second nested 95% cap here made
    // the effective cap unstable; this job only keeps KILL_ON_JOB_CLOSE.
    fusStatusPath=dir/L"fusion-status.json";
    fusStatusBaseline=fusionStatusTime(fusStatusPath);
    fusGames=-1;
    fusPositions=-1;fusLanes=-1;fusTrainRows=-1;fusEpochs=-1;fusValGames=-1;
    fusPosPerSec=-1;fusTrainLoss=-1;fusValScore=-1;
    fusCpuNow=-1;fusCpuAvg=-1;fusCpuMax=-1;fusGpuNow=-1;fusGpuAvg=-1;fusGpuMax=-1;fusFusionCpu=-1;
    fusBackend.clear();fusDevice.clear();fusDecision.clear();fusCandidate.clear();
    STARTUPINFOW si{sizeof(si)};
    PROCESS_INFORMATION pi{};
    if(!CreateProcessW(nullptr,cmd.data(),nullptr,nullptr,FALSE,CREATE_NO_WINDOW|CREATE_SUSPENDED,
                      nullptr,dir.c_str(),&si,&pi)) {
      CloseHandle(job);fusStatus=L"Could not start worker";invalidate();return;
    }
    if(!AssignProcessToJobObject(job,pi.hProcess) || ResumeThread(pi.hThread)==DWORD(-1)) {
      TerminateProcess(pi.hProcess,1);CloseHandle(pi.hThread);CloseHandle(pi.hProcess);CloseHandle(job);
      fusStatus=L"Could not supervise worker";invalidate();return;
    }
    CloseHandle(pi.hThread);fusProc=pi.hProcess;fusJob=job;
    fusRunning=true;fusStart=GetTickCount64();fusStatus=L"Running";
    if(win && !SetTimer(win,3,500,nullptr)) {stopFusion(L"Timer unavailable");return;}
    invalidate();
  }

  void paint(HDC dc,int w,int h) {
    hots.clear();
    if (h<=TOP || w<=0) return;
    double progress=started?(GetTickCount64()-started)/640.:0;
    if (progress>=1) {started=0;schedule();}
    bool leaving=started && previousPage==Home && progress<.32;
    bool landing=page==Home || leaving;
    box(dc,0,0,w,h,landing?0:P.window);
    topBar(dc,w);
    if (landing || (started && darkTheme)) dots(dc,w,h,progress);
    if (landing) {
      splash(dc,w,h);
      if (leaving) hots.resize(3); // Keep only title bar controls active during exit.
      return;
    }
    if (page==Practice) {training(dc,w,h);return;}
    if (isFusion()) {paintFusionSettings(dc,w,h);return;}
    int x=(w-520)/2,y=(h+TOP-250)/2;
    if (started) y+=int(14*(1-progress));
    box(dc,x-20,y-18,560,288,P.window,20);
    pillButton(dc,x,y,106,L"Back",false,A_HOME);
    text(dc,heading,P.text,x,y+56,520,46,module?module->name:L"Deuterium");
    if (isXenon()) {
      text(dc,bold,P.text,x,y+112,520,25,L"Performance settings");
      text(dc,font,P.muted,x,y+142,520,25,attached?L"Connected. Normal mode ready.":L"Available. Attach to connect with Tritium.");
      text(dc,small,P.muted,x,y+172,520,23,L"Boost and Maximum are experimental and off by default.");
      pillButton(dc,x,y+216,150,L"Back",false,A_HOME);
      pillButton(dc,x+166,y+216,168,attached?L"Unattach":L"Attach",!attached,attached?A_DETACH:A_ATTACH);
      return;
    }
    if (module) {
      text(dc,bold,P.text,x,y+112,520,25,module->check);
      text(dc,font,P.muted,x,y+142,520,25,result);
      text(dc,small,P.muted,x,y+172,520,23,L"Offline check only. No changes to play or training.");
      pillButton(dc,x,y+216,150,L"Unattach",false,A_DETACH);
      pillButton(dc,x+166,y+216,168,L"Run again",true,A_CHECK);
      return;
    }
    if (module) {
      text(dc,bold,P.text,x,y+112,520,25,module->check);
      text(dc,font,P.muted,x,y+142,520,25,result);
      text(dc,small,P.muted,x,y+172,520,23,L"Local diagnostic");
      pillButton(dc,x,y+216,150,L"Unattach",false,A_DETACH);
      pillButton(dc,x+166,y+216,168,L"Run again",true,A_CHECK);
      return;
    }
    wstring intro=level.ready()?L"Provisional training Elo: "+std::to_wstring(level.target()):
      level.results.empty()?L"No calibration games yet":L"Calibration in progress";
    text(dc,bold,P.text,x,y+112,520,25,attached?intro:L"Not attached");
    text(dc,font,P.muted,x,y+148,520,25,attached?L"Play games on an attached platform. Deuterium adjusts from your results.":L"Keep Deuterium and Tritium in the same folder.");
    if (failed) text(dc,small,P.text,x,y+176,520,22,L"Could not save the setting. Check folder or state file.");
    if (attached) splashButton(dc,x,y+216,220,34,L"Unattach",false,A_DETACH,true);
    else pillButton(dc,x,y+216,220,L"Attach to Tritium",true,A_ATTACH);
  }

  void render() {
    PAINTSTRUCT ps;
    HDC dst=BeginPaint(win,&ps);
    RECT r; GetClientRect(win,&r);
    if (width!=r.right || height!=r.bottom || !buffer) {
      releaseBuffer();
      width=r.right;height=r.bottom;
      buffer=CreateCompatibleDC(dst);
      BITMAPINFO info{};
      auto& bi=info.bmiHeader;
      bi.biSize=sizeof(bi);bi.biWidth=width;bi.biHeight=-height;
      bi.biPlanes=1;bi.biBitCount=32;bi.biCompression=BI_RGB;
      void* bits=nullptr;
      bitmap=CreateDIBSection(dst,&info,DIB_RGB_COLORS,&bits,nullptr,0);
      pixels=static_cast<uint32_t*>(bits);
      if (!bitmap || !buffer) {
        if (bitmap) DeleteObject(bitmap);
        if (buffer) DeleteDC(buffer);
        buffer=nullptr;
        EndPaint(win,&ps);
        return;
      }
      saved=SelectObject(buffer,bitmap);
    }
    paint(buffer,int(width/Ui),int(height/Ui));
    BitBlt(dst,0,0,width,height,buffer,0,0,SRCCOPY);
    EndPaint(win,&ps);
  }


  void finishAttach() {
    if (!attaching) return;
    failed=!Deuterium::save(true);
    attached=Deuterium::attached();
    failed=failed || !attached;
    attaching=false; attachPercent=100;
    invalidate();
  }
  void act(int action) {
    switch (action) {
      case A_SETUP:
        if (module && attached && !isXenon() && !isFusion())
          result=check?check(*module):L"Check unavailable";
        navigate(Setup);break;
      case A_HOME: result.clear(); navigate(Home); break;
      case A_TRAIN: playGame();break;
      case A_RESIGN:
        if (active && MessageBoxW(win,L"Resign this game? It will count as a loss.",L"Deuterium",
              MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION)==IDYES && active && page==Practice) {
          game.resign();drive();focus=-1;
        }
        break;
      case A_NEXT:
        if (active) {game.reason.clear();drive();}
        else playGame();
        break;
      case A_CHECK:
        if (module && attached) {
          result=check?check(*module):L"Check unavailable";
          if (page==Home) navigate(Setup);
          else invalidate();
        }
        break;
      case A_ATTACH: case A_DETACH:
        if (module) {
          bool on=action==A_ATTACH;
          failed=!Deuterium::save(on,module);
          attached=Deuterium::attached(module);
          if (failed || attached!=on) {failed=true;navigate(Home);break;}
          if (on) { result.clear(); invalidate(); }
          else { result.clear();navigate(Home); }
          break;
        }
        if (action==A_ATTACH) {
          if (attached || attaching) break;
          if (!motion) { failed=!Deuterium::save(true); attached=Deuterium::attached(); failed=failed || !attached; focus=-1; invalidate(); break; }
          attaching=true; attachPercent=0; attachStart=GetTickCount64(); focus=-1; invalidate();
        } else {
          if (attaching) break;
          failed=!Deuterium::save(false);
          attached=Deuterium::attached();
          failed=failed || attached;
          focus=-1; invalidate();
        }
        break;
      case A_FUS_CPU: case A_FUS_GPU: case A_FUS_TIME:
        focus=action;invalidate();break;
      case A_FUS_START:
        if(fusRunning) stopFusion(L"Paused");
        else startFusion();
        break;
      case A_FUS_STOP: if(fusRunning) stopFusion(L"Stopped");break;
      case A_CHECK_UPDATES:
        GitHubUpdates::checkInBackground(engineVersion,win);
        GitHubUpdates::openReleasePage();
        break;
      case A_FUS_TRI: case A_FUS_DEUT: case A_FUS_XEN: {
        if(fusRunning) break;
        const int i=action==A_FUS_TRI?0:action==A_FUS_DEUT?1:2;
        bool anyOther=false;
        for(int j=0;j<3;++j) if(j!=i && fusTrainTargets[j]) anyOther=true;
        if(fusTrainTargets[i] && !anyOther) break;
        fusTrainTargets[i]=!fusTrainTargets[i];
        saveFusionTrainTargets();
        invalidate(); break;
      }
      case A_MIN: ShowWindow(win,SW_MINIMIZE); break;
      case A_MAX: ShowWindow(win,IsZoomed(win)?SW_RESTORE:SW_MAXIMIZE); break;
      case A_CLOSE: PostMessageW(win,WM_CLOSE,0,0); break;
    }
  }
  void click(int x,int y) {
    x=(int)(x/Ui); y=(int)(y/Ui);
    if (page==Practice && game.humanTurn() && cell>0 && x>=boardX && y>=boardY &&
        x<boardX+8*cell && y<boardY+8*cell) {
      int i=(y-boardY)/cell*8+(x-boardX)/cell;
      cursor=i;focus=A_BOARD;
      trainingMove(game.black?63-i:i);return;
    }
    waveX=x;waveY=y;
    for (size_t i=0;i<hots.size();++i) {
      RECT &r=hots[i].r;
      if (x>=r.left && x<r.right && y>=r.top && y<r.bottom) {
        if(isFusion() && page==Setup && isFusionSlider(hots[i].action) && !fusRunning) {
          focus=fusDrag=hots[i].action;
          setFusionFromX(fusDrag,x);
          if(win) SetCapture(win);
        } else act(hots[i].action);
        return;
      }
    }
  }
  void create() {
    applyTheme(loadDark());
    BOOL enabled=TRUE;
    SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION,0,&enabled,0);
    motion=enabled!=FALSE;
    schedule();
    Deuterium::migrateLegacyConnection(module);
    attached=Deuterium::attached(module);
    if(isFusion()) { attached=true; loadFusionTrainTargets(); }
    if (!module) {
      if (auto root=_wgetenv(L"LOCALAPPDATA"))
        progressFile=std::filesystem::path(root)/L"Tritium"/L"deuterium-level-v1.txt";
      saveError=progressFile.empty() || !level.load(progressFile);
    }
    font=face(16); bold=face(17,FW_SEMIBOLD); small=face(14); heading=face(32,FW_SEMIBOLD);
    if(isFusion()) {
      const auto exe=Deuterium::executable();
      if(!exe.empty()) {
        const auto dir=std::filesystem::path(exe).parent_path();
        fusStatusPath=dir/L"fusion-status.json";
        adoptExistingFusion(dir);
      }
    }
  }
  void close() { pauseGame(); if (pieces) DeleteObject(pieces); if (win) KillTimer(win,1); releaseBuffer(); for (HFONT f : {font,bold,heading,small,nameFont,tagFont}) DeleteObject(f); }
};

App app;

LRESULT CALLBACK windowProc(HWND hwnd,UINT msg,WPARAM w,LPARAM l) {
  switch (msg) {
    case WM_ACTIVATE:
      if (LOWORD(w)!=WA_INACTIVE && app.win) {
        app.attached=Deuterium::attached(app.module);
        if (app.module && !app.attached && app.page==App::Setup) app.navigate(App::Home);
        if (!app.attached && app.page==App::Practice) app.navigate(App::Setup);
        app.invalidate();
      }
      break;
    case WM_CREATE: app.win=hwnd; app.create(); return 0;
    case WM_GETMINMAXINFO: { auto* mm=reinterpret_cast<MINMAXINFO*>(l); mm->ptMinTrackSize={(LONG)(600*Ui),(LONG)(360*Ui)}; return 0; }
    case WM_SIZE: app.schedule(); app.invalidate(); return 0;
    case WM_TIMER:
      if (w==1) app.invalidate();
      if (w==2 && app.game.poll()) { KillTimer(hwnd,2);app.drive(); }
      if (w==3) app.pollFusion();
      return 0;
    case WM_KEYDOWN: if (!(l & (1L<<30))) app.key(w); return 0;
    case WM_MOUSEMOVE: {
      app.mouseX=int((short)LOWORD(l)/Ui); app.mouseY=int((short)HIWORD(l)/Ui);
      if(app.fusDrag) {app.setFusionFromX(app.fusDrag,app.mouseX);return 0;}
      TRACKMOUSEEVENT track{sizeof(track),TME_LEAVE,hwnd,0};
      TrackMouseEvent(&track);
      if (!app.motion) app.invalidate();
      return 0;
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
    case WM_MOUSELEAVE: app.mouseX=app.mouseY=-1; app.invalidate();return 0;
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: app.render(); return 0;
    case GitHubUpdates::UpdateMessage: InvalidateRect(hwnd,nullptr,FALSE); return 0;
    case WM_NCCALCSIZE: if (w) return 0; break;
    case WM_NCHITTEST: {
      POINT pt{(short)LOWORD(l),(short)HIWORD(l)};
      ScreenToClient(hwnd,&pt);
      RECT rc; GetClientRect(hwnd,&rc);
      int bw=(int)(46*Ui), top=(int)(TOP*Ui), edge=(int)(5*Ui);
      const bool headerButton=((!app.module || app.isXenon()) && pt.x>=10*Ui && pt.x<(app.isXenon()?112:102)*Ui)
        || (app.isFusion() && pt.x>=10*Ui && pt.x<(10+GitHubUpdates::buttonWidth())*Ui);
      if (pt.y<top && (pt.x>=rc.right-bw*3 || headerButton)) return HTCLIENT;
      if (pt.y<top) return HTCAPTION;
      bool L=pt.x<edge, R=pt.x>=rc.right-edge, T=pt.y<edge, B=pt.y>=rc.bottom-edge;
      if (T&&L) return HTTOPLEFT; if (T&&R) return HTTOPRIGHT;
      if (B&&L) return HTBOTTOMLEFT; if (B&&R) return HTBOTTOMRIGHT;
      if (L) return HTLEFT; if (R) return HTRIGHT; if (T) return HTTOP; if (B) return HTBOTTOM;
      return HTCLIENT;
    }
    case WM_LBUTTONDOWN: app.click(LOWORD(l),HIWORD(l)); return 0;
    case WM_LBUTTONUP: if(app.fusDrag) {app.fusDrag=0;if(GetCapture()==hwnd) ReleaseCapture();} return 0;
    case WM_CAPTURECHANGED: app.fusDrag=0;break;
    case WM_DESTROY: app.close(); PostQuitMessage(0); return 0;
  }
  return DefWindowProcW(hwnd,msg,w,l);
}
} // namespace

int runDeuteriumGui(bool practice,const Subsystems::Module* module,Subsystems::Check check) {
  app.module=module;
  app.check=check;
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
  RECT work{};
  SystemParametersInfoW(SPI_GETWORKAREA,0,&work,0);
  int initialW=std::clamp(int((work.right-work.left)/Ui)-32,600,960);
  int initialH=std::clamp(int((work.bottom-work.top)/Ui)-32,360,590);
  auto hwnd=CreateWindowExW(0,wc.lpszClassName,module?module->name:L"Deuterium",WS_POPUP|WS_THICKFRAME|WS_MINIMIZEBOX|WS_MAXIMIZEBOX|WS_CLIPCHILDREN,
     CW_USEDEFAULT,CW_USEDEFAULT,(int)(initialW*Ui),(int)(initialH*Ui),nullptr,nullptr,wc.hInstance,nullptr);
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
    { HICON bi=(HICON)LoadImageW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(module?module->icon:3),IMAGE_ICON,GetSystemMetrics(SM_CXICON),GetSystemMetrics(SM_CYICON),0);
    HICON si=(HICON)LoadImageW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(module?module->icon:3),IMAGE_ICON,GetSystemMetrics(SM_CXSMICON),GetSystemMetrics(SM_CYSMICON),0);
    if (bi) SendMessageW(hwnd,WM_SETICON,ICON_BIG,(LPARAM)bi);
    if (si) SendMessageW(hwnd,WM_SETICON,ICON_SMALL,(LPARAM)si); }
  if (practice && app.attached) app.playGame();
  ShowWindow(hwnd,SW_SHOW);
  if(app.isFusion()) GitHubUpdates::checkInBackground(engineVersion,hwnd);
  MSG m;
  while (GetMessageW(&m,nullptr,0,0)>0) { TranslateMessage(&m); DispatchMessageW(&m); }
  return 0;
}
#endif
