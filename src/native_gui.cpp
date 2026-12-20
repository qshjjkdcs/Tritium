#ifdef _WIN32
#include "movegen.h"
#include "threads.h"
#include "uci.h"

#include <algorithm>
#include <string>
#include <vector>
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <commctrl.h>
#include <shellapi.h>

#ifndef TRITIUM_ELO_LOCK
#define TRITIUM_ELO_LOCK 0
#endif

namespace {
using std::wstring;
const char* start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
wstring wide(const std::string& s) { return {s.begin(),s.end()}; }

struct Game {
  Position pos{};
  std::vector<Position> past;
  std::vector<Move> moves, legal;
  std::vector<wstring> notation;
  wstring result, reason;

  void refresh() {
    MoveList list;
    getStageMoves(pos, ADD_ALL_MOVES, &list);
    legal.clear();
    for (auto m : list) if (pos.isLegal(m.move)) legal.push_back(m.move);
    result = L"*";
    reason.clear();
    if (legal.empty() && pos.checkers) {
      result = pos.sideToMove == WHITE ? L"0-1" : L"1-0";
      reason = pos.sideToMove == WHITE ? L"Black wins by mate" : L"White wins by mate";
      return;
    }
    if (legal.empty()) reason = L"Draw by stalemate";
    else if (pos.is50mrDraw()) reason = L"Draw by 50 moves";
    else if (std::count_if(past.begin(), past.end(), [&](const Position& p){
      return p.key == pos.key;
    }) >= 2) reason = L"Draw by repetition";
    else if (!(pos.pieces(PAWN) | pos.pieces(ROOK) | pos.pieces(QUEEN))) {
      auto bishops = pos.pieces(BISHOP), minors = bishops | pos.pieces(KNIGHT);
      constexpr uint64_t dark = 0xAA55AA55AA55AA55ULL;
      if (!(minors & (minors-1)) || (minors == bishops && (!(bishops & dark) || !(bishops & ~dark))))
        reason = L"Draw by material";
    }
    if (!reason.empty()) result = L"1/2-1/2";
  }

  void reset() {
    pos.setToFen(start);
    past.clear(); moves.clear(); notation.clear();
    refresh();
  }

  wstring san(Move m) const {
    int a = move_from(m), b = move_to(m);
    if (move_type(m) == MT_CASTLING) return b > a ? L"O-O" : L"O-O-O";
    const auto pt = piece_type(pos.board[a]);
    const wchar_t* names = L" PNBRQK";
    const bool capture = pos.board[b] != NO_PIECE || move_type(m) == MT_EN_PASSANT;
    wstring s;
    if (pt != PAWN) {
      s += names[pt];
      bool ambiguous=false, file=false, rank=false;
      for (auto alt : legal) {
        int other = move_from(alt);
        if (other == a || move_to(alt) != b || pos.board[other] != pos.board[a]) continue;
        ambiguous = true;
        file |= a%8 == other%8;
        rank |= a/8 == other/8;
      }
      if (ambiguous && (!file || rank)) s += wchar_t('a'+a%8);
      if (file) s += wchar_t('1'+a/8);
    } else if (capture) s += wchar_t('a'+a%8);
    if (capture) s += L'x';
    s += wide(UCI::squareToString(Square(b)));
    if (move_type(m) == MT_PROMOTION) { s += L'='; s += names[promo_type(m)]; }
    return s;
  }

  bool play(Move m) {
    if (!reason.empty() || std::find(legal.begin(),legal.end(),m)==legal.end()) return false;
    auto s = san(m);
    past.push_back(pos);
    moves.push_back(m);
    DirtyPieces dirty;
    pos.doMove(m,dirty);
    refresh();
    if (pos.checkers) s += legal.empty() ? L'#' : L'+';
    notation.push_back(s);
    return true;
  }

  void undo() {
    if (past.empty()) return;
    pos = past.back(); past.pop_back(); moves.pop_back(); notation.pop_back();
    refresh();
  }

  wstring pgn() const {
    wstring s = L"[Result \""+result+L"\"]\r\n\r\n";
    for (size_t i=0;i<notation.size();++i) {
      if (i%2==0) s += std::to_wstring(i/2+1)+L". ";
      s += notation[i]+L" ";
    }
    return s+result;
  }
};

constexpr COLORREF bg=RGB(22,22,22), card=RGB(31,31,31), ink=RGB(237,237,237),
  muted=RGB(148,152,157), mint=RGB(111,211,184), deep=RGB(14,20,18),
  line=RGB(49,49,49), raised=RGB(43,43,43);
enum Control { WhiteGame=101, BlackGame, Undo, Flip, Copy, Feedback, Strength, Editor, Send, Back };
struct Desktop {
  HWND win{}, slider{}, edit{};
  HFONT font{}, bold{}, heading{}, piece{}, small{};
  Game game;
  bool thinking=false, flipped=false, feedback=false;
  Color human=WHITE;
  int selected=-1, elo=TRITIUM_ELO_LOCK?TRITIUM_ELO_LOCK:2800, cell=0, left=0, top=0, panel=0, panelY=0;
  Move reply=MOVE_NONE;
  wstring note;

  void invalidate() { InvalidateRect(win,nullptr,FALSE); }
  void status() {
    wstring text = game.reason.empty() ? (thinking ? L"Tritium is thinking" :
      game.pos.checkers ? L"Your move in check" : L"Your move") : game.reason;
    SetWindowTextW(win,(L"Tritium  |  "+text+L"  |  "+std::to_wstring(game.moves.size())+L" plies").c_str());
    invalidate();
  }

  void cancel() {
    if (!thinking) return;
    KillTimer(win,1);
    Threads::stopSearch();
    Threads::waitForSearch();
    thinking=false;
  }
  void turn() {
    selected=-1;
    note.clear();
    if (game.reason.empty() && game.pos.sideToMove != human) {
      std::vector<Key> keys;
      const size_t n=std::min(game.past.size(),size_t(game.pos.halfMoveClock));
      for (size_t i=game.past.size()-n;i<game.past.size();++i) keys.push_back(game.past[i].key);
      UCI::startDesktopSearch(game.pos,keys,elo,reply);
      thinking=true;
      SetTimer(win,1,30,nullptr);
    }
    status();
  }
  void tick() {
    if (!thinking) return;
    auto* worker=Threads::mainThread();
    {
      std::lock_guard<std::mutex> guard(worker->mutex);
      if (worker->searching) return;
    }
    Threads::waitForSearch();
    KillTimer(win,1);
    thinking=false;
    if (game.play(reply)) turn();
    else { note=L"No reply. Undo or restart."; status(); }
  }
  void begin(Color c) {
    cancel();
    human=c;
    flipped=c==BLACK;
    game.reset();
    turn();
  }
  int square(int col,int row) const {
    return flipped ? 8*row+7-col : 8*(7-row)+col;
  }
  void click(int x,int y) {
    if (thinking || !game.reason.empty() || game.pos.sideToMove!=human ||
        x<left || y<top || x>=left+8*cell || y>=top+8*cell) return;
    int sq=square((x-left)/cell,(y-top)/cell);
    for (Move m : game.legal) {
      if (move_from(m)!=selected || move_to(m)!=sq) continue;
      if (move_type(m)==MT_PROMOTION && promo_type(m)!=QUEEN) continue;
      if (game.play(m)) turn();
      return;
    }
    Piece p=game.pos.board[sq];
    selected = sq!=selected && p!=NO_PIECE && piece_color(p)==human ? sq : -1;
    invalidate();
  }

  static void box(HDC dc,int x,int y,int w,int h,COLORREF color,int radius=0) {
    auto brush=SelectObject(dc,GetStockObject(DC_BRUSH));
    auto pen=SelectObject(dc,GetStockObject(NULL_PEN));
    SetDCBrushColor(dc,color);
    if (radius) RoundRect(dc,x,y,x+w+1,y+h+1,radius,radius);
    else Rectangle(dc,x,y,x+w+1,y+h+1);
    SelectObject(dc,brush); SelectObject(dc,pen);
  }
  static void text(HDC dc,HFONT face,COLORREF color,int x,int y,int w,int h,
                   const wstring& label,UINT align=DT_LEFT) {
    auto old=SelectObject(dc,face);
    SetBkMode(dc,TRANSPARENT); SetTextColor(dc,color);
    RECT r{x,y,x+w,y+h};
    DrawTextW(dc,label.c_str(),-1,&r,align|DT_VCENTER|DT_SINGLELINE|DT_NOPREFIX|DT_END_ELLIPSIS);
    SelectObject(dc,old);
  }
  static HFONT face(int size,int weight=FW_NORMAL,const wchar_t* name=L"Segoe UI") {
    return CreateFontW(-size,0,0,0,weight,FALSE,FALSE,FALSE,DEFAULT_CHARSET,
      OUT_DEFAULT_PRECIS,CLIP_DEFAULT_PRECIS,ANTIALIASED_QUALITY,DEFAULT_PITCH,name);
  }
  void drawBoard(HDC dc) {
    Move last=game.moves.empty()?MOVE_NONE:game.moves.back();
    box(dc,left-2,top-2,8*cell+4,8*cell+4,line,12);
    for (int r=0;r<8;++r) for (int c=0;c<8;++c) {
      int sq=square(c,r),x=left+cell*c,y=top+cell*r;
      bool light=(r+c)%2==0;
      auto color=light?RGB(233,234,236):RGB(128,144,161);
      if (last && (sq==move_from(last)||sq==move_to(last))) color=light?RGB(248,229,147):RGB(209,189,97);
      if (selected==sq) color=RGB(111,211,184);
      Piece p=game.pos.board[sq];
      if (p!=NO_PIECE && game.pos.checkers && piece_type(p)==KING &&
          piece_color(p)==game.pos.sideToMove) color=RGB(235,110,105);
      box(dc,x,y,cell,cell,color);
      bool target=std::any_of(game.legal.begin(),game.legal.end(),[&](Move m){
        return move_from(m)==selected && move_to(m)==sq;
      });
      if (target) {
        int inset=p==NO_PIECE?cell*2/5:2;
        box(dc,x+inset,y+inset,cell-2*inset,cell-2*inset,RGB(84,165,144),cell);
        if (p!=NO_PIECE) box(dc,x+6,y+6,cell-12,cell-12,color,cell);
      }
      if (p!=NO_PIECE) {
        const wchar_t glyph=wchar_t(0x265f+1-piece_type(p));
        const bool white=piece_color(p)==WHITE;
        text(dc,piece,RGB(22,25,32),x,y,cell,cell,wstring(1,glyph),DT_CENTER);
        if (white) {
          text(dc,piece,RGB(250,250,252),x,y,cell,cell,wstring(1,glyph),DT_CENTER);
          text(dc,piece,RGB(22,25,32),x,y,cell,cell,wstring(1,wchar_t(glyph-6)),DT_CENTER);
        }
      }
      if (!c) text(dc,small,muted,left-20,y,16,cell,wstring(1,wchar_t('1'+sq/8)),DT_CENTER);
      if (r==7) text(dc,small,muted,x,top+8*cell+2,cell,20,wstring(1,wchar_t('a'+sq%8)),DT_CENTER);
    }
  }
  void paint(HDC dc,int width,int height) {
    box(dc,0,0,width,height,bg);
    drawBoard(dc);
    int x=panel,y=panelY;
    text(dc,heading,ink,x,y,215,42,L"Tritium");
    box(dc,x+206,y+9,70,28,raised,14);
    text(dc,small,muted,x+206,y+9,70,28,L"DESKTOP",DT_CENTER);
    box(dc,x,y+54,276,82,line,18);
    box(dc,x+1,y+55,274,80,card,17);
    text(dc,bold,mint,x+16,y+63,246,28,game.reason.empty()?
      (thinking?L"Tritium is thinking":game.pos.checkers?L"Check   /   Your move":L"Your move"):game.reason);
    text(dc,font,muted,x+16,y+93,246,28,note.empty()?
         (human==WHITE?L"Playing as White":L"Playing as Black"):note);
    if (feedback) {
      text(dc,bold,ink,x,y+160,276,28,L"Feedback for Evan");
      text(dc,font,muted,x,y+196,276,25,L"Only your message goes in the draft.");
      text(dc,font,muted,x,y+402,276,25,L"Review and send in your mail app.");
      text(dc,font,muted,x,y+429,276,25,L"Your sender address will be visible.");
      text(dc,font,mint,x,y+460,276,25,L"cymevan@gmail.com");
      return;
    }
    text(dc,small,muted,x,y+152,120,26,L"TARGET ELO");
    text(dc,bold,mint,x+102,y+152,174,26,TRITIUM_ELO_LOCK?std::to_wstring(elo)+L" (locked)":(elo==2800?L"Full strength":std::to_wstring(elo)),DT_RIGHT);
    text(dc,small,muted,x,y+215,276,24,L"800       Estimated skill tiers       2800",DT_CENTER);
    text(dc,small,muted,x,y+252,276,24,L"RECENT MOVES");
    int end=int(game.notation.size());
    if (!end) text(dc,font,muted,x,y+286,276,24,L"Select a piece, then a destination.");
    for (int i=std::max(0,((end+1)/2-3)*2),row=0;i<end;i+=2,++row) {
      int yy=y+280+row*26;
      text(dc,font,muted,x,yy,60,25,std::to_wstring(i/2+1)+L".");
      text(dc,font,ink,x+63,yy,100,25,game.notation[i]);
      if (i+1<end) text(dc,font,ink,x+166,yy,110,25,game.notation[i+1]);
    }
    text(dc,small,muted,x,y+365,276,20,L"CONTROLS");
  }
  void render() {
    PAINTSTRUCT ps;
    HDC dst=BeginPaint(win,&ps);
    RECT r; GetClientRect(win,&r);
    HDC dc=CreateCompatibleDC(dst);
    auto buffer=CreateCompatibleBitmap(dst,r.right,r.bottom);
    auto old=SelectObject(dc,buffer);
    paint(dc,r.right,r.bottom);
    BitBlt(dst,0,0,r.right,r.bottom,dc,0,0,SRCCOPY);
    SelectObject(dc,old); DeleteObject(buffer); DeleteDC(dc);
    EndPaint(win,&ps);
  }
  void layout(int w,int h) {
    cell=std::max(1,std::min(w-368,h-60)/8);
    left=(w-8*cell-314)/2;
    top=(h-8*cell)/2;
    panel=left+8*cell+38;
    panelY=(h-545)/2;
    if (piece) DeleteObject(piece);
    piece=face(cell*83/100,FW_NORMAL,L"Segoe UI Symbol");
    for (int id=WhiteGame;id<=Feedback;++id) {
      HWND button=GetDlgItem(win,id);
      int i=id-WhiteGame;
      MoveWindow(button,panel+i%2*142,panelY+392+i/2*51,134,41,TRUE);
      ShowWindow(button,feedback?SW_HIDE:SW_SHOW);
    }
    MoveWindow(slider,panel,panelY+183,276,31,TRUE);
    ShowWindow(slider,feedback?SW_HIDE:SW_SHOW);
    MoveWindow(edit,panel,panelY+232,276,156,TRUE);
    for (int id=Send;id<=Back;++id)
      MoveWindow(GetDlgItem(win,id),panel+(id-Send)*142,panelY+501,134,41,TRUE);
    for (int id=Editor;id<=Back;++id) ShowWindow(GetDlgItem(win,id),feedback?SW_SHOW:SW_HIDE);
    invalidate();
  }
  void create() {
    font=face(15); bold=face(16,FW_SEMIBOLD); small=face(13,FW_SEMIBOLD);
    heading=face(32,FW_SEMIBOLD);
    auto control=[&](int id,const wchar_t* type,const wchar_t* label,DWORD style) {
      HWND h=CreateWindowExW(0,type,label,WS_CHILD|WS_TABSTOP|style,0,0,0,0,win,
        (HMENU)(INT_PTR)id,GetModuleHandleW(nullptr),nullptr);
      SendMessageW(h,WM_SETFONT,(WPARAM)font,FALSE);
      return h;
    };
    const wchar_t* labels[]={L"Play White",L"Play Black",L"Undo turn",L"Flip board",L"Copy PGN",L"Feedback"};
    for (int i=0;i<6;++i) control(WhiteGame+i,L"BUTTON",labels[i],BS_OWNERDRAW);
    control(Send,L"BUTTON",L"Open draft",BS_OWNERDRAW);
    control(Back,L"BUTTON",L"Back",BS_OWNERDRAW);
    edit=control(Editor,L"EDIT",L"",WS_BORDER|ES_MULTILINE|ES_AUTOVSCROLL|ES_WANTRETURN|WS_VSCROLL);
    SendMessageW(edit,EM_SETLIMITTEXT,450,0);
    slider=control(Strength,TRACKBAR_CLASSW,L"Target Elo",TBS_NOTICKS);
  #if TRITIUM_ELO_LOCK
    SendMessageW(slider,TBM_SETRANGE,FALSE,MAKELPARAM(TRITIUM_ELO_LOCK/100,TRITIUM_ELO_LOCK/100));
    SendMessageW(slider,TBM_SETPOS,TRUE,TRITIUM_ELO_LOCK/100);
    EnableWindow(slider,FALSE);
  #else
    SendMessageW(slider,TBM_SETRANGE,FALSE,MAKELPARAM(8,28));
    SendMessageW(slider,TBM_SETPOS,TRUE,28);
  #endif
    SendMessageW(slider,TBM_SETPAGESIZE,0,1);
    begin(WHITE);
  }
  void drawButton(DRAWITEMSTRUCT& item) {
    wchar_t label[64]{};
    GetWindowTextW(item.hwndItem,label,64);
    auto dc=item.hDC;
    bool primary=item.CtlID==Send || (human==WHITE?item.CtlID==WhiteGame:item.CtlID==BlackGame);
    int w=item.rcItem.right,h=item.rcItem.bottom;
    box(dc,0,0,w,h,bg);
    const bool pressed=(item.itemState&ODS_SELECTED)!=0;
    if (primary) {
      box(dc,0,0,w-1,h-1,pressed?RGB(89,178,155):mint,14);
      text(dc,font,deep,0,0,w,h,label,DT_CENTER);
    } else {
      box(dc,0,0,w-1,h-1,line,14);
      box(dc,1,1,w-3,h-3,pressed?raised:card,13);
      text(dc,font,ink,0,0,w,h,label,DT_CENTER);
    }
    if (item.itemState&ODS_FOCUS) {RECT r{5,5,w-5,h-5}; DrawFocusRect(dc,&r);}
  }

  void copy() {
    auto s=game.pgn();
    auto bytes=(s.size()+1)*sizeof(wchar_t);
    HGLOBAL mem=GlobalAlloc(GMEM_MOVEABLE,bytes);
    void* ptr=mem?GlobalLock(mem):nullptr;
    if (ptr) {
      memcpy(ptr,s.c_str(),bytes);
      GlobalUnlock(mem);
      if (OpenClipboard(win)) {
        if (EmptyClipboard() && SetClipboardData(CF_UNICODETEXT,mem)) mem=nullptr;
        CloseClipboard();
      }
    }
    note=mem || !ptr ? L"Could not copy PGN" : L"PGN copied";
    if (mem) GlobalFree(mem);
    invalidate();
  }
  void draft() {
    wchar_t message[451]{};
    GetWindowTextW(edit,message,451);
    if (wstring(message).find_first_not_of(L" \t\r\n")==wstring::npos) {
      SetFocus(edit); return;
    }
    char bytes[2048]{};
    int n=WideCharToMultiByte(CP_UTF8,0,message,-1,bytes,sizeof(bytes),nullptr,nullptr);
    wstring url=L"mailto:cymevan@gmail.com?subject=Tritium%20feedback&body=";
    const wchar_t* hex=L"0123456789ABCDEF";
    for (int i=0;i<n-1;i++) {
      unsigned char c=bytes[i];
      url+=L'%'; url+=hex[c>>4]; url+=hex[c&15];
    }
    if (url.size()>2000 || (INT_PTR)ShellExecuteW(win,L"open",url.c_str(),nullptr,nullptr,SW_SHOWNORMAL)<=32)
      MessageBoxW(win,L"Use a shorter message or email cymevan@gmail.com directly. Nothing was sent.",L"Tritium feedback",MB_OK);
  }
  void command(int id) {
    switch (id) {
      case WhiteGame: case BlackGame:
        if (!game.moves.empty() && game.reason.empty() &&
            MessageBoxW(win,L"End this game and start another?",L"New game",MB_YESNO|MB_DEFBUTTON2)!=IDYES) return;
        begin(id==WhiteGame?WHITE:BLACK); break;
      case Flip: flipped=!flipped; invalidate(); break;
      case Undo:
        if (game.moves.size()<=size_t(human==BLACK)) return;
        cancel();
        game.undo();
        if (game.pos.sideToMove!=human) game.undo();
        turn(); break;
      case Copy: copy(); break;
      case Feedback: case Back: {
        feedback=id==Feedback;
        RECT r; GetClientRect(win,&r); layout(r.right,r.bottom);
        SetFocus(feedback?edit:win);
        break;
      }
      case Send: draft(); break;
    }
  }
  void close() {
    cancel();
    for (HFONT f : {font,bold,heading,small,piece}) DeleteObject(f);
  }
};

Desktop app;
LRESULT CALLBACK windowProc(HWND hwnd,UINT msg,WPARAM w,LPARAM l) {
  switch (msg) {
    case WM_CREATE: app.win=hwnd; app.create(); return 0;
    case WM_GETMINMAXINFO: reinterpret_cast<MINMAXINFO*>(l)->ptMinTrackSize={840,640}; return 0;
    case WM_SIZE: if (w!=SIZE_MINIMIZED) app.layout(LOWORD(l),HIWORD(l)); return 0;
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: app.render(); return 0;
    case WM_DRAWITEM: app.drawButton(*reinterpret_cast<DRAWITEMSTRUCT*>(l)); return TRUE;
    case WM_CTLCOLORSTATIC:
      SetBkColor((HDC)w,bg); SetDCBrushColor((HDC)w,bg);
      return (LRESULT)GetStockObject(DC_BRUSH);
    case WM_CTLCOLOREDIT:
      SetTextColor((HDC)w,ink); SetBkColor((HDC)w,card); SetDCBrushColor((HDC)w,card);
      return (LRESULT)GetStockObject(DC_BRUSH);
    case WM_HSCROLL:
      app.elo=TRITIUM_ELO_LOCK?TRITIUM_ELO_LOCK:100*(int)SendMessageW(app.slider,TBM_GETPOS,0,0);
      app.invalidate(); return 0;
    case WM_LBUTTONDOWN: app.click(LOWORD(l),HIWORD(l)); return 0;
    case WM_COMMAND: if (HIWORD(w)==BN_CLICKED) app.command(LOWORD(w)); return 0;
    case WM_TIMER: app.tick(); return 0;
    case WM_DESTROY: app.close(); PostQuitMessage(0); return 0;
  }
  return DefWindowProcW(hwnd,msg,w,l);
}
} // namespace

int runNativeGui() {
  INITCOMMONCONTROLSEX controls{sizeof(controls),ICC_BAR_CLASSES};
  if (!InitCommonControlsEx(&controls)) return 1;
  WNDCLASSW wc{};
  wc.lpfnWndProc=windowProc;
  wc.hInstance=GetModuleHandleW(nullptr);
  wc.hCursor=LoadCursorW(nullptr,MAKEINTRESOURCEW(32512));
  wc.lpszClassName=L"TritiumDesktop";
  if (!RegisterClassW(&wc)) return 1;
  auto hwnd=CreateWindowExW(0,wc.lpszClassName,L"Tritium",WS_OVERLAPPEDWINDOW|WS_CLIPCHILDREN,
     CW_USEDEFAULT,CW_USEDEFAULT,1024,730,nullptr,nullptr,wc.hInstance,nullptr);
  if (!hwnd) return 1;
  // Dark title bar to match the dark app chrome (Windows 10 20H1+ / 11).
  auto darkTitle=reinterpret_cast<LONG(WINAPI*)(HWND,DWORD,LPCVOID,DWORD)>(
    GetProcAddress(LoadLibraryW(L"dwmapi.dll"),"DwmSetWindowAttribute"));
  if (darkTitle) { BOOL on=TRUE; darkTitle(hwnd,20,&on,sizeof(on)); }
  ShowWindow(hwnd,SW_SHOW);
  MSG m;
  while (GetMessageW(&m,nullptr,0,0)>0) {
    if (m.message==WM_KEYDOWN && m.wParam==VK_TAB) {
      SetFocus(GetNextDlgTabItem(hwnd,GetFocus(),GetKeyState(VK_SHIFT)<0)); continue;
    }
    TranslateMessage(&m);
    DispatchMessageW(&m);
  }
  return 0;
}
#endif
