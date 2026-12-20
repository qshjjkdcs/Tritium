// Standalone Win32 off-screen rendering and navigation tests.
// Compile without NDEBUG. Does not invoke attachment actions or launch a GUI.
#ifdef _WIN32
#include <cassert>
#include "../src/deuterium_gui.cpp"

int main(int argc,char** argv) {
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
      assert(a.hots.size()==5);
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
    hit(A_LEARN);render();assert(a.page==App::About);
    hit(A_GET);render();assert(a.page==App::Setup && !a.attached);
    hit(A_HOME);render();
    a.key(VK_TAB);a.key(VK_RETURN);render();
    assert(a.page==App::Setup && !a.started && !a.attached);
    a.key(VK_ESCAPE);render();assert(a.page==App::Home);
    a.key(VK_TAB);a.key(VK_TAB);a.key(VK_SPACE);render();
    assert(a.page==App::About);
    a.attached=true;
    hit(A_GET);render();assert(a.attached && a.hots.back().action==A_DETACH);
    hit(A_HOME); render();
    a.motion=true;
    a.mouseX=w/4;a.mouseY=h/2;
    render();
    hit(A_GET);assert(a.started && a.waveX>0 && a.waveY>0);
    a.paint(dc,w,h);assert(a.hots.size()==3);
    a.started=GetTickCount64()-900;
    render();assert(!a.started && a.page==App::Setup && a.attached);
    a.close();
    SelectObject(dc,previous);DeleteObject(image);
  }
  DeleteDC(dc);
}
#endif
