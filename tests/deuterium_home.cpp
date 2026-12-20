// Standalone Win32 off-screen rendering and navigation tests.
// Compile without NDEBUG. Run the test binary in its own writable directory.
#ifdef _WIN32
#include <cassert>
#include "../src/deuterium_gui.cpp"

int main(int argc,char** argv) {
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
    a.pixels=static_cast<uint32_t*>(pixels);a.width=bi.biWidth;a.height=-bi.biHeight;
    a.motion=false;
    a.font=App::face(16);a.bold=App::face(17,FW_SEMIBOLD);
    a.heading=App::face(32,FW_SEMIBOLD);a.small=App::face(14);
    auto render=[&]{
      a.paint(dc,w,h);
      GdiFlush();
      assert(a.hots.size()==size_t(a.page==App::Home?4:a.page==App::Practice || (a.page==App::Setup && a.attached)?6:5));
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
    auto hit=[&](int action) {
      for (auto item:a.hots) if(item.action==action) {
        a.click(int((item.r.left+5)*Ui),int((item.r.top+5)*Ui));return;
      }
      assert(false);
    };
    assert(!Deuterium::attached());
    hit(A_ATTACH);render();assert(a.page==App::Home && a.attached && Deuterium::attached());
    assert(a.hots.back().action==A_DETACH);
    hit(A_DETACH);render();assert(!a.attached && !Deuterium::attached());
    assert(a.hots.back().action==A_ATTACH);
    a.motion=true;
    hit(A_ATTACH);assert(a.attaching && a.page==App::Home);
    a.attachStart=GetTickCount64()-700; render();
    assert(!a.attaching && a.attached && Deuterium::attached() && a.page==App::Home);
    a.motion=false;
    a.navigate(App::Setup); render();
    hit(A_TRAIN);render();assert(a.page==App::Practice);
    for (const auto& lesson:Deuterium::lessons) {
      std::string answer=lesson.solutions;
      auto choose=[&](int offset) {
        int sq=(8-(answer[offset+1]-'0'))*8+answer[offset]-'a';
        int i=lesson.black?63-sq:sq;
        a.click(int((a.boardX+i%8*a.cell+4)*Ui),int((a.boardY+i/8*a.cell+4)*Ui));
      };
      choose(1);choose(3);
      assert(a.response.find(lesson.attack?L"Checkmate!":L"Immediate mate avoided.")!=wstring::npos);
      hit(A_HINT);assert(a.response==lesson.hint);
      hit(A_NEXT);render();
    }
    hit(A_SETUP);render();
    hit(A_HOME); render();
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
    hit(A_DETACH); render(); assert(!a.attached && !Deuterium::attached());
    hit(A_ATTACH); assert(a.attaching && a.page==App::Home);
    a.attachStart=GetTickCount64()-700; render();
    assert(!a.attaching && a.attached && Deuterium::attached() && a.page==App::Home);
    hit(A_DETACH); assert(!Deuterium::attached());
    a.close();
    SelectObject(dc,previous);DeleteObject(image);
  }
  DeleteDC(dc);
}
#endif
