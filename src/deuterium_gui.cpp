#ifdef _WIN32
#include "inter_fonts.h"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cerrno>
#include <cctype>
#include <iomanip>
#include <sstream>
#include <string>
#include <vector>
#ifndef NOMINMAX
#define NOMINMAX
#endif
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include "deuterium_link.h"
#include "subsystems.h"
#include "home_wave.h"
#include "plugin_faces.h"
#include "calibration.h"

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

enum Action { A_ATTACH=1000, A_DETACH, A_MIN, A_MAX, A_CLOSE, A_SETUP, A_HOME, A_TRAIN, A_RESIGN, A_NEXT, A_BOARD, A_CHECK, A_FUS_CPU, A_FUS_GPU, A_FUS_TIME, A_FUS_START, A_FUS_STOP };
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
    previousPage=page;
    page=to;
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
    tracked(dc,tagFont,cx,ty+title+title/4+11,std::max(2,space/4),fusionTheme?RGB(150,230,180):xenonTheme?RGB(255,160,160):RGB(191,191,191),module?module->tagline:L"ADAPTIVE CHESS TRAINING SUB-ENGINE");
    int bw=std::clamp(int(span*.25),146,240);
    int by=ty+title*2+14,bh=std::clamp(span/15,38,60);
    if (failed) text(dc,small,RGB(255,150,150),0,TOP+4,w,23,L"Could not update attachment. Check the folder permissions.",DT_CENTER);
    if (attaching) {
      attachPercent=std::min(100,(int)((GetTickCount64()-attachStart)*100/600));
      if (attachPercent>=100) finishAttach();
    }
    if (attached) {
      splashButton(dc,cx-bw/2,by,bw,bh,L"Unattach",false,A_DETACH,true);
      if (!isXenon()) {
        int linkY=std::min(h-36,by+bh+10);
        const int secondary=module?A_SETUP:A_TRAIN;
        text(dc,font,RGB(255,255,255),cx-bw/2,linkY,bw,30,module?L"Settings":L"Play games",DT_CENTER);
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
  int fusCpu=95,fusGpu=95,fusMinutes=30; bool fusRunning=false; ULONGLONG fusStart=0; HANDLE fusProc=nullptr;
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
    int x=(w-520)/2,y=(h+TOP-250)/2;
    if (started) y+=int(14*(1-progress));
    bool fusionDetail=isFusion() && h>=560;
    int panelH=288;
    if (fusionDetail) { panelH=432; y=std::min(y,h-420); }
    box(dc,x-20,y-18,560,panelH,P.window,20);
    pillButton(dc,x,y,106,L"Back",false,A_HOME);
    text(dc,heading,P.text,x,y+56,520,46,module?module->name:L"Deuterium");
    if (isFusion()) {
      if (fusRunning && fusProc && WaitForSingleObject(fusProc,0)==WAIT_OBJECT_0) { CloseHandle(fusProc); fusProc=nullptr; fusRunning=false; if (win) KillTimer(win,3); }
      text(dc,bold,P.text,x,y+112,520,25,L"Training budget");
      text(dc,font,P.text,x,y+142,330,28,L"CPU  "+std::to_wstring(fusCpu)+L"%   (max 95%)");
      pillButton(dc,x+330,y+142,90,L"change",false,A_FUS_CPU);
      text(dc,font,P.text,x,y+174,330,28,L"GPU  "+std::to_wstring(fusGpu)+L"%   (max 95%)");
      pillButton(dc,x+330,y+174,90,L"change",false,A_FUS_GPU);
      text(dc,font,P.text,x,y+206,330,28,L"Time limit  "+std::to_wstring(fusMinutes)+L" min");
      pillButton(dc,x+330,y+206,90,L"change",false,A_FUS_TIME);
      pillButton(dc,x,y+246,150,fusRunning?L"Pause":L"Start",!fusRunning,A_FUS_START);
      pillButton(dc,x+166,y+246,120,L"Stop",false,A_FUS_STOP);
      std::string j;
      { wchar_t ep[MAX_PATH]; GetModuleFileNameW(nullptr,ep,MAX_PATH); std::wstring sd(ep); sd=sd.substr(0,sd.find_last_of(L"\\/")+1)+L"fusion-status.json";
        if(FILE* fp=_wfopen(sd.c_str(),L"rb")){ std::vector<char> buf(262144); size_t n=fread(buf.data(),1,buf.size()-1,fp); fclose(fp); j.assign(buf.data(),n); }
      }
      // fusion-status.json is generated by tools/fusion_worker.mjs. Values are
      // read verbatim from the worker; an absent file simply shows stopped.
      auto field=[&](const char* key,bool last=false)->std::string {
        if(j.empty()) return {};
        std::string pat="\""+std::string(key)+"\":"; size_t pos=last?j.rfind(pat):j.find(pat);
        if(pos==std::string::npos) return {}; pos+=pat.size();
        while(pos<j.size() && std::isspace((unsigned char)j[pos])) ++pos;
        if(pos>=j.size()) return {};
        if(j[pos]=='"'){ size_t end=j.find('"',pos+1); if(end==std::string::npos) return {}; return j.substr(pos+1,end-pos-1); }
        size_t end=pos; while(end<j.size() && j[end]!=',' && j[end]!='}' && !std::isspace((unsigned char)j[end])) ++end;
        return j.substr(pos,end-pos);
      };
      auto fmt=[&](const char* key,int decimals)->std::wstring {
        std::string v=field(key); if(v.empty() || v=="null") return L"n/a";
        char* end=nullptr; double n=std::strtod(v.c_str(),&end);
        if(end==v.c_str() || *end!='\0' || !std::isfinite(n)) return L"n/a";
        std::wostringstream os; os<<std::fixed<<std::setprecision(decimals)<<n; return os.str();
      };
      auto label=[&](const char* key,const wchar_t* fallback)->std::wstring {
        std::string v=field(key); if(v.empty() || v=="null") return fallback; return std::wstring(v.begin(),v.end());
      };
      std::wstring st;
      if(!j.empty()) {
        st=label("state",L"unknown"); std::wstring phase=label("phase",L"");
        if(!phase.empty() && phase!=st) st+=L" · "+phase;
        st+=L" · "+fmt("elapsedSec",1)+L"s · "+fmt("games",0)+L" games (+"+fmt("gamesThisRun",0)+L")";
      } else {
        st=fusRunning? L"Running" : L"Stopped (no worker status file)";
      }
      text(dc,small,P.muted,x,y+292,520,22,st,DT_LEFT);
      if (fusionDetail && !j.empty()) {
        std::wstring cap=L"Fusion CPU "+fmt("fusionCpuUtilPct",1)+L"% · cap "+fmt("requestedPct",0)+L"% "+(field("enforced")=="true"?L"ON":L"OFF")
          +L" · GPU "+fmt("gpuUtilPct",0)+L"% · RAM "+fmt("ramUsedPct",0)+L"% · VRAM "+fmt("vramPeakMiB",0)+L" MB";
        text(dc,small,P.muted,x,y+316,520,22,cap,DT_LEFT);
        std::wstring trainLine;
        if(field("trainLoss").empty() || field("trainLoss")=="null") trainLine=L"NNUE "+label("backend",L"starting")+L" · waiting for first training cycle";
        else trainLine=L"NNUE "+label("backend",L"?")+L" · epoch "+fmt("epoch",0)+L" · loss "+fmt("trainLoss",4)+L" · val "+fmt("valLoss",4)
          +L" · "+fmt("rowsPerSec",1)+L" rows/s · "+fmt("trainRows",0)+L"/"+fmt("valRows",0)+L" rows";
        text(dc,small,P.muted,x,y+340,520,22,trainLine,DT_LEFT);
        std::string ck=field("checkpoint"); if(ck.empty() || ck=="null") ck=field("lastCheckpoint");
        size_t slash=ck.find_last_of("\\/"); if(slash!=std::string::npos) ck=ck.substr(slash+1);
        if(ck.empty() || ck=="null") ck="-";
        std::wstring ds=L"Dataset "+fmt("labelledRows",0)+L" labelled · "+fmt("trainRows",0)+L" train / "+fmt("valRows",0)+L" val · cycles "+fmt("cycles",0)
          +L" · checkpoint "+std::wstring(ck.begin(),ck.end());
        text(dc,small,P.muted,x,y+364,520,22,ds,DT_LEFT);
        std::wstring gate; std::string cid=field("candidateId");
        if(!cid.empty() && cid!="null") {
          std::string reason=field("reason"), why;
          if(reason=="degenerate-bootstrap-sample") why="sample degenerate";
          else if(reason=="lower-bound-not-above-zero") why="lower bound <= 0";
          else if(reason=="identical-to-champion") why="same as champion";
          else if(reason=="validation-error") why="validation error";
          else why=reason;
          gate=L"Last gate "+std::wstring(cid.begin(),cid.end())+L" "+label("decision",L"?")+L" ("+std::wstring(why.begin(),why.end())+L")";
        }
        else gate=L"No engine gate yet";
        std::string champion=field("championId",true);
        if(!champion.empty() && champion!="null") gate+=L" · champ "+std::wstring(champion.begin(),champion.end());
        text(dc,small,P.muted,x,y+388,520,22,gate,DT_LEFT);
      } else if (fusionDetail) {
        text(dc,small,P.muted,x,y+316,520,22,L"No worker status yet. Choose Start to begin Tritium training.",DT_LEFT);
      } else {
        text(dc,small,P.muted,x,y+316,520,22,L"Tritium worker: self-play bursts + GPU NNUE training, validation and promotion.",DT_LEFT);
      }
      return;
    }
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
      level.results.empty()?L"Play two calibration games":L"One more calibration game";
    text(dc,bold,P.text,x,y+112,520,25,attached?intro:L"Not attached");
    text(dc,font,P.muted,x,y+148,520,25,attached?L"Play full games against Tritium. Results stay on this device.":L"Keep Deuterium and Tritium in the same folder.");
    if (failed) text(dc,small,P.text,x,y+176,520,22,L"Could not save the setting. Check folder or state file.");
    if (attached) pillButton(dc,x+232,y+216,220,active?L"Resume game":level.ready()?L"Play training game":level.results.empty()?L"Play game 1":L"Play game 2",true,A_TRAIN);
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
      case A_FUS_CPU: fusCpu = fusCpu==95?75:fusCpu==75?50:fusCpu==50?25:95; invalidate(); break;
      case A_FUS_GPU: fusGpu = fusGpu==95?75:fusGpu==75?50:fusGpu==50?25:95; invalidate(); break;
      case A_FUS_TIME: fusMinutes = fusMinutes==30?15:fusMinutes==15?5:fusMinutes==5?60:fusMinutes==60?120:30; invalidate(); break;
      case A_FUS_START: if(fusRunning){ if(fusProc){TerminateProcess(fusProc,0); CloseHandle(fusProc); fusProc=nullptr;} fusRunning=false; if(win)KillTimer(win,3); } else {
          wchar_t exe[MAX_PATH]; GetModuleFileNameW(nullptr,exe,MAX_PATH);
          std::wstring dir(exe); dir=dir.substr(0,dir.find_last_of(L"\\/")+1);
          // Fusion.exe is the desktop entry point; self-play/validation use the
          // sibling Tritium.exe UCI entry when present (the same binary).
          std::wstring engineExe=exe;
          { std::wstring sibling=dir+L"Tritium.exe"; if(GetFileAttributesW(sibling.c_str())!=INVALID_FILE_ATTRIBUTES) engineExe=sibling; }
          std::wstring nodeCmd=GetFileAttributesW((dir+L"node.exe").c_str())!=INVALID_FILE_ATTRIBUTES?L"\""+dir+L"node.exe\"":L"node";
          std::wstring worker=L"\"" + dir + L"tools\\fusion_worker.mjs\" --minutes " + std::to_wstring(fusMinutes) + L" --cpu " + std::to_wstring(fusCpu) + L" --gpu " + std::to_wstring(fusGpu) + L" --engine \"" + engineExe + L"\" --dir \"" + dir + L"fusion-runs\" --status \"" + dir + L"fusion-status.json\" --lanes 12";
      { wchar_t pyenv[1024]; DWORD pylen=GetEnvironmentVariableW(L"FUSION_PYTHON",pyenv,1024); if(pylen>0 && pylen<1024) worker += L" --python \"" + std::wstring(pyenv) + L"\""; }
          std::wstring jobcap=dir+L"tools\\fusion_jobcap.exe", report=dir+L"fusion-jobcap.txt", stats=dir+L"fusion-job-stats.txt", cmd;
          if(GetFileAttributesW(jobcap.c_str())!=INVALID_FILE_ATTRIBUTES)
            cmd=L"\""+jobcap+L"\" --percent "+std::to_wstring(fusCpu)+L" --report \""+report+L"\" --stats \""+stats+L"\" -- "+nodeCmd+L" "+worker+L" --cap-enforced --jobcap-report \""+report+L"\" --jobcap-stats \""+stats+L"\"";
          else cmd=nodeCmd+L" "+worker;
          STARTUPINFOW si{sizeof(si)}; PROCESS_INFORMATION pi{};
          if(CreateProcessW(nullptr,cmd.data(),nullptr,nullptr,FALSE,CREATE_NO_WINDOW,nullptr,dir.c_str(),&si,&pi)){ CloseHandle(pi.hThread); fusProc=pi.hProcess; fusRunning=true; fusStart=GetTickCount64(); if(win)SetTimer(win,3,500,nullptr); }
        } invalidate(); break;
      case A_FUS_STOP: if(fusRunning){ if(fusProc){TerminateProcess(fusProc,0); CloseHandle(fusProc); fusProc=nullptr;} fusRunning=false; if(win)KillTimer(win,3);} invalidate(); break;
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
      if (x>=r.left && x<r.right && y>=r.top && y<r.bottom) { act(hots[i].action); return; }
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
    if (!module) {
      if (auto root=_wgetenv(L"LOCALAPPDATA"))
        progressFile=std::filesystem::path(root)/L"Tritium"/L"deuterium-level-v1.txt";
      saveError=progressFile.empty() || !level.load(progressFile);
    }
    font=face(16); bold=face(17,FW_SEMIBOLD); small=face(14); heading=face(32,FW_SEMIBOLD);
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
      return 0;
    case WM_KEYDOWN: if (!(l & (1L<<30))) app.key(w); return 0;
    case WM_MOUSEMOVE: {
      app.mouseX=int((short)LOWORD(l)/Ui); app.mouseY=int((short)HIWORD(l)/Ui);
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
    case WM_NCCALCSIZE: if (w) return 0; break;
    case WM_NCHITTEST: {
      POINT pt{(short)LOWORD(l),(short)HIWORD(l)};
      ScreenToClient(hwnd,&pt);
      RECT rc; GetClientRect(hwnd,&rc);
      int bw=(int)(46*Ui), top=(int)(TOP*Ui), edge=(int)(5*Ui);
      if (pt.y<top && (pt.x>=rc.right-bw*3 || ((!app.module || app.isXenon()) && pt.x>=10*Ui && pt.x<(app.isXenon()?112:102)*Ui))) return HTCLIENT;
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
  MSG m;
  while (GetMessageW(&m,nullptr,0,0)>0) { TranslateMessage(&m); DispatchMessageW(&m); }
  return 0;
}
#endif
