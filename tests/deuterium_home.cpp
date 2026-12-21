// Standalone Win32 off-screen rendering and navigation tests.
// Compile without NDEBUG. Run the test binary in its own writable directory.
#ifdef _WIN32
#include <cassert>
#include <sstream>
#include <set>
#include <iostream>
#include "../src/cuckoo.h"
#include "../src/threads.h"
#include "../src/tt.h"
#include "../src/uci.h"
#include "../src/deuterium_gui.cpp"

static void reply(Deuterium::Game& game) {
  assert(game.thinking);
  for (int i=0;i<5000;++i) {
    if (game.poll()) {assert(!game.last.empty() && game.reason.empty());return;}
    Sleep(2);
  }
  assert(false);
}
static void calibrationTests() {
  Deuterium::Game g;
  int initialElo=int(UCI::Options["Elo"]);
  for (bool black:{false,true}) {
    g.start(black,black?1000:1400);
    bool interrupted=false;
    int plies=0;
    for (;plies<400 && !g.outcome;++plies) {
      if (g.humanTurn()) {
        std::istringstream moves(g.legal);
        std::string first;
        moves>>first;
        assert(g.play(first));
      } else {
        g.requestReply();
        if (!interrupted) {
          g.stop();interrupted=true;
          assert(!g.thinking && !g.outcome);
          g.requestReply();
        }
        for (int i=0;!g.poll();++i) {assert(i<5000);Sleep(1);}
        assert(g.outcome || g.humanTurn());
      }
    }
    assert(interrupted && g.outcome && int(UCI::Options["Elo"])==initialElo);
    std::printf("Full game %s: %d plies, %c\n",black?"black":"white",plies,g.outcome);
  }
  for (bool black:{false,true}) {
    g.start(black,1400);
    assert(!g.play("e2e5") && g.board[60]=='K' && g.board[4]=='k');
    for (auto m:{"f2f3","e7e5","g2g4","d8h4"}) assert(g.play(m));
    assert(g.outcome==(black?'W':'L') && g.reason==L"Checkmate" && !g.play("a2a3"));
    g.start(black,1400);
    for (int i=0;i<2;++i)
      for (auto m:{"g1f3","g8f6","f3g1","f6g8"}) assert(g.play(m));
    assert(g.outcome=='D' && g.reason==L"Threefold repetition");
  }
  g.start(false,1400);
  for (auto m:{"e2e4","a7a6","e4e5","d7d5","e5d6"}) assert(g.play(m));
  assert(g.board[19]=='P' && g.board[27]=='.');
  g.start(false,1400);
  for (auto m:{"e2e4","e7e5","g1f3","b8c6","f1c4","g8f6","e1g1"}) assert(g.play(m));
  assert(g.board[62]=='K' && g.board[61]=='R');
  for (auto promotion:{"b7a8n","b7a8r","b7a8q","b7a8b"}) {
    g.start(false,1400);
    for(auto m:{"a2a4","h7h5","a4a5","h5h4","a5a6","h4h3","a6b7","h3g2"}) assert(g.play(m));
    assert(g.play(promotion) && g.board[0]==std::toupper(promotion[4]));
  }
  for (char first:std::string("LDW")) for (char second:std::string("LDW")) {
    Deuterium::Level l;
    assert(!l.record('?') && l.record(first) && !l.ready());
    int target=l.target();
    assert(target==(first=='L'?1000:first=='D'?1400:1800));
    assert(l.record(second) && l.ready() && !l.record('W'));
    assert(l.target()==target+(second=='L'?-200:second=='W'?200:0));
  }
}


int main(int argc,char** argv) {
  auto registry=Deuterium::stateFile().parent_path()/L"test-connections";
  assert(!std::filesystem::exists(registry));
  assert(_wputenv_s(L"TRITIUM_PLUGIN_STATE_DIR",registry.c_str())==0);
  if (std::filesystem::exists(Deuterium::stateFile())) return 2;
  {
    auto path=Deuterium::stateFile();
    std::ofstream(path,std::ios::binary)<<"other";
    assert(!Deuterium::save(true) && !Deuterium::save(false));
    std::string content;
    std::ifstream(path)>>content;
    assert(content=="other");
    std::filesystem::remove(path);
  }
  Zobrist::init();Bitboards::init();positionInit();Cuckoo::init();
  Search::init();UCI::init();Threads::setThreadCount(1);TT::resize(16);NNUE::loadWeights();
  calibrationTests();
  // Each density field has a distinct stationary composition and evolves over time.
  std::set<std::vector<int>> patterns;
  for (const auto id:{"deuterium","protium","helium","beryllium","boron","argon","fusion","xenon"}) {
    auto style=HomeWave::pluginStyle(id);
    std::vector<int> first,second;
    for (int y=0;y<6;++y) for (int x=0;x<6;++x) {
      first.push_back(int(HomeWave::pluginBand(style.pattern,(x+.5)/6,(y+.5)/6,0)*100000));
      second.push_back(int(HomeWave::pluginBand(style.pattern,(x+.5)/6,(y+.5)/6,1.2)*100000));
    }
    assert(first!=second && patterns.insert(first).second);
  }
  applyTheme(true);
  installInterFonts();
  auto dc=CreateCompatibleDC(nullptr);
  assert(dc);
  for (auto size : {std::pair<int,int>{960,590},{600,360},{1440,800}}) {
    Ui=size.first==1440?1.5:1.;
    int w=size.first,h=size.second;
    BITMAPINFO info{};
    auto& bi=info.bmiHeader;
    bi.biSize=sizeof(bi);
    bi.biWidth=LONG(w*Ui);bi.biHeight=-LONG(h*Ui);
    bi.biPlanes=1;bi.biBitCount=32;bi.biCompression=BI_RGB;
    void* pixels=nullptr;
    auto image=CreateDIBSection(dc,&info,DIB_RGB_COLORS,&pixels,nullptr,0);
    assert(image && pixels);
    auto previous=SelectObject(dc,image);
    App a;
    a.progressFile=Deuterium::stateFile().parent_path()/L"test-level.txt";
    assert(!std::filesystem::exists(a.progressFile));
    {
      std::ofstream(a.progressFile)<<"unrelated";
      Deuterium::Level stale;
      assert(!stale.load(a.progressFile) && stale.record('W') && !stale.save(a.progressFile));
      std::string data;
      std::ifstream(a.progressFile)>>data;
      assert(data=="unrelated");
      std::filesystem::remove(a.progressFile);
    }
    a.pixels=static_cast<uint32_t*>(pixels);a.width=bi.biWidth;a.height=-bi.biHeight;
    a.motion=false;
    a.font=App::face(16);a.bold=App::face(17,FW_SEMIBOLD);
    a.heading=App::face(32,FW_SEMIBOLD);a.small=App::face(14);
    auto render=[&]{
      a.paint(dc,w,h);
      GdiFlush();
      size_t expected=a.page==App::Home?(a.attached?5:4):
        a.page==App::Setup && (a.attached || a.module)?6:5;
      if (a.page==App::Setup && a.isFusion()) expected=a.fusRunning?6:8;
      if (a.page==App::Home && a.isXenon()) expected=5;
      assert(a.hots.size()==expected);
      for (auto hit:a.hots) {
        assert(hit.r.left>=0 && hit.r.right<=w && hit.r.top>=0 && hit.r.bottom<=h);
      }
    };
    render();
    assert(a.page==App::Home && !a.attached);
    if (argc==2 && w==960) {
      const int bytes=w*h*4;
      BITMAPFILEHEADER header{0x4D42,DWORD(54+bytes),0,0,54};
      auto file=std::fopen(argv[1],"wb");
      assert(file);
      std::fwrite(&header,sizeof(header),1,file);
      std::fwrite(&bi,sizeof(bi),1,file);
      std::fwrite(pixels,1,bytes,file);
      std::fclose(file);
    }
    auto capture=[&](const char* name) {
      if (argc!=2 || w!=960) return;
      const int bytes=w*h*4;
      BITMAPFILEHEADER header{0x4D42,DWORD(54+bytes),0,0,54};
      auto path=std::string(argv[1])+"-"+name+".bmp";
      auto file=std::fopen(path.c_str(),"wb");
      assert(file);
      std::fwrite(&header,sizeof(header),1,file);
      std::fwrite(&bi,sizeof(bi),1,file);
      std::fwrite(pixels,1,bytes,file);
      std::fclose(file);
    };
    auto hit=[&](int action) {
      for (auto item:a.hots) if(item.action==action) {
        a.click(int((item.r.left+5)*Ui),int((item.r.top+5)*Ui));return;
      }
      assert(false);
    };
    assert(!Deuterium::attached());
    hit(A_ATTACH);render();assert(a.page==App::Home && a.attached && Deuterium::attached());
    assert(a.hots[3].action==A_DETACH && a.hots.back().action==A_TRAIN);
    hit(A_DETACH);render();assert(!a.attached && !Deuterium::attached());
    assert(a.hots.back().action==A_ATTACH);
    a.motion=true;
    hit(A_ATTACH);assert(a.attaching && a.page==App::Home);
    a.attachStart=GetTickCount64()-700; render();
    assert(!a.attaching && a.attached && Deuterium::attached() && a.page==App::Home);
    a.motion=false;
    capture("attached");
    a.click(int(52*Ui),int(18*Ui));render();
    assert(a.attached && a.page==App::Home && !a.active && !a.attaching);
    assert(a.hots[3].action==A_DETACH && a.hots.back().action==A_TRAIN);
    hit(A_TRAIN);render();
    assert(a.page==App::Practice && !a.game.black && a.game.opponent==1400);
    int elo=int(UCI::Options["Elo"]);
    auto choose=[&](int i) {
      a.click(int((a.boardX+i%8*a.cell+4)*Ui),int((a.boardY+i/8*a.cell+4)*Ui));
    };
    choose(52);a.key(VK_UP);a.key(VK_UP);a.key(VK_RETURN);
    assert(a.game.thinking && a.game.last=="e2e4");
    reply(a.game);a.drive();render();
    capture("game");
    assert(a.game.humanTurn() && int(UCI::Options["Elo"])==elo);

    hit(A_SETUP);render();
    assert(a.level.results.empty() && !std::filesystem::exists(a.progressFile));
    hit(A_TRAIN);render();
    assert(a.game.board[36]=='P');
    a.game.resign();a.drive();render();
    assert(a.level.results=="L" && !a.saveError);
    Deuterium::Level reloaded;
    assert(reloaded.load(a.progressFile) && reloaded.results=="L");
    assert(!reloaded.save(a.progressFile));
    hit(A_NEXT);render();
    assert(a.game.black && a.game.opponent==1000 && a.game.thinking);
    reply(a.game);a.drive();render();
    assert(a.game.humanTurn());
    a.game.resign();a.drive();render();
    capture("complete");
    assert(reloaded.load(a.progressFile) && reloaded.results=="LL" && reloaded.target()==800);
    hit(A_NEXT);render();
    assert(!a.calibrating && a.game.opponent==800);
    a.game.resign();a.drive();
    assert(a.level.results=="LL");
    std::filesystem::remove(a.progressFile);
    hit(A_SETUP);render();
    hit(A_DETACH);render();
    hit(A_HOME);render();
    auto button=a.hots.back().r;
    a.mouseX=0;a.mouseY=h-1;render();
    assert(a.gazeX==0 && a.gazeY==0);
    a.motion=true;
    for(int side:{-1,1}) {
      a.mouseX=side<0?0:w-1;
      a.lastPose=GetTickCount64()-500;
      render();
      assert(side*a.gazeX>.90 && a.gazeY>.90);
      assert(EqualRect(&button,&a.hots.back().r));
    }
    a.mouseX=-1;a.lastPose=GetTickCount64()-600;render();
    assert(std::abs(a.gazeX)<.01 && std::abs(a.gazeY)<.01);
    hit(A_ATTACH); assert(a.attaching && a.page==App::Home);
    a.attachStart=GetTickCount64()-700; render();
    assert(!a.attaching && a.attached && Deuterium::attached() && a.page==App::Home);
    hit(A_DETACH); assert(!Deuterium::attached());
    a.motion=false;
    a.check=[](const Subsystems::Module& m){return std::wstring(m.name);};
    for (auto& m:Subsystems::catalog) {
      assert(Subsystems::find(m.id)==&m);
      assert(!std::filesystem::exists(Deuterium::stateFile(&m)));
      a.module=&m;
      a.mark=nullptr;
      render();
      assert((a.mark || std::string(m.id)=="xenon" || std::string(m.id)=="fusion") && a.hots.back().action==A_ATTACH);
      capture(m.id);
      if (a.isXenon()) {
        hit(A_SETUP);render();
        assert(a.page==App::Setup && !a.attached && !Deuterium::attached(&m));
        hit(A_HOME);render();
      }
      hit(A_ATTACH);render();
      assert(a.page==App::Home && a.attached && Deuterium::attached(&m));
      assert(a.hots.back().action==(a.isXenon()?A_DETACH:A_SETUP));
      hit(A_SETUP);render();assert(a.page==App::Setup);
      if (a.isFusion()) {
        // Test all three sliders through the same hit-testing and keyboard
        // routes as the desktop. No actual training is started.
        auto slide=[&](int action,bool high) {
          for(const auto& track:a.fusTracks) if(track.action==action)
            for(const auto& target:a.hots) if(target.action==action) {
              a.click(int((high?track.right:track.left)*Ui),int((target.r.top+target.r.bottom)*Ui/2));
              a.fusDrag=0;
              return;
            }
          assert(false);
        };
        slide(A_FUS_CPU,false);assert(a.fusCpu==1);
        a.key(VK_RIGHT);assert(a.fusCpu==2);
        a.key(VK_END);assert(a.fusCpu==95);
        slide(A_FUS_GPU,false);assert(a.fusGpu==0);
        assert(a.fusionBudgetArgs().find(L"--gpu 0 --gpu-cycle 0")!=wstring::npos);
        slide(A_FUS_GPU,true);assert(a.fusGpu==95);
        slide(A_FUS_TIME,true);assert(a.fusMinutes==120);
        a.key(VK_HOME);assert(a.fusMinutes==5);
        a.setFusionValue(A_FUS_CPU,65);a.setFusionValue(A_FUS_GPU,80);a.setFusionValue(A_FUS_TIME,30);
        assert(a.fusionBudgetArgs()==L" --minutes 30 --cpu 65 --gpu 80 --gpu-cycle 1");
        render();capture("fusion-settings");
        a.fusRunning=true;
        a.setFusionValue(A_FUS_CPU,20);assert(a.fusCpu==65);
        render();
        for(auto hit:a.hots) assert(!a.isFusionSlider(hit.action));
        a.fusRunning=false;
        render();

        if (w==960) {
          // A tiny synthetic worker verifies the real Windows launch path,
          // resource arguments, process-tree CPU cap and Stop behaviour.
          auto dir=Deuterium::stateFile().parent_path();
          auto tools=dir/L"tools";
          assert(!std::filesystem::exists(tools));
          std::filesystem::create_directory(tools);
          std::ofstream(tools/L"fusion_worker.mjs")<<R"JS(
import {writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
const args=process.argv.slice(2);
const get=n=>args[args.indexOf('--'+n)+1];
const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});
writeFileSync('child.pid',String(child.pid));
writeFileSync('worker-args.txt',args.join(' '));
writeFileSync(get('status'),JSON.stringify({state:'running',games:3}));
setInterval(()=>{},1000);
)JS";
          a.startFusion();
          if(!a.fusRunning) std::wcerr<<a.fusStatus<<L"\n";
          assert(a.fusRunning && a.fusProc && a.fusJob);
          JOBOBJECT_CPU_RATE_CONTROL_INFORMATION cap{};
          assert(QueryInformationJobObject(a.fusJob,JobObjectCpuRateControlInformation,&cap,sizeof(cap),nullptr));
          assert(cap.CpuRate==6500 && (cap.ControlFlags&JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP));
          for(int i=0;i<500 && a.fusGames!=3;++i) {Sleep(10);a.refreshFusionProgress();}
          assert(a.fusGames==3);
          int pid=0;std::ifstream(dir/L"child.pid")>>pid;
          HANDLE child=OpenProcess(SYNCHRONIZE,FALSE,DWORD(pid));
          assert(child && WaitForSingleObject(child,0)==WAIT_TIMEOUT);
          HANDLE worker=nullptr;
          assert(DuplicateHandle(GetCurrentProcess(),a.fusProc,GetCurrentProcess(),&worker,0,FALSE,DUPLICATE_SAME_ACCESS));
          std::ifstream args(dir/L"worker-args.txt");
          std::string cli;std::getline(args,cli);
          assert(cli.find("--minutes 30 --cpu 65 --gpu 80 --gpu-cycle 1")!=std::string::npos);
          a.stopFusion(L"Stopped");
          assert(!a.fusRunning && !a.fusProc && !a.fusJob);
          assert(WaitForSingleObject(worker,5000)==WAIT_OBJECT_0);
          assert(WaitForSingleObject(child,5000)==WAIT_OBJECT_0);
          CloseHandle(child);CloseHandle(worker);
        }
      }
      if (!a.isFusion() && !a.isXenon()) {
        assert(a.result==m.name);
        hit(A_CHECK);render();assert(a.result==m.name);
      }
      hit(A_HOME);render();
      hit(A_DETACH);render();
      assert(a.page==App::Home && !a.attached && !std::filesystem::exists(Deuterium::stateFile(&m)));
    }

    a.close();
    SelectObject(dc,previous);DeleteObject(image);
  }
  DeleteDC(dc);
  Threads::setThreadCount(0);
}
#endif
