// Windows only. Link against the engine objects excluding main and both GUIs.
// Run from an isolated test directory with no previously saved attachment.
#ifdef _WIN32
#include <cassert>
#include "../src/native_gui.cpp"
int main(int argc,char** argv) {
  assert(!std::filesystem::exists(Deuterium::stateFile()));
  auto settings=Deuterium::stateFile().parent_path()/L"tritium-settings.txt";
  assert(!std::filesystem::exists(settings));
  for (auto& m:Subsystems::catalog) assert(!std::filesystem::exists(Deuterium::stateFile(&m)));
  // The living home orb: attached plugin faces stay inside the interior,
  // never overlap, keep moving, and change their gaze with the pointer.
  {
    HomeScene::Layout L=HomeScene::layout(1200,675,36);
    HomeScene::State s;
    for (int count=1;count<=HomeScene::PetCount;++count) {
      HomeScene::Mask mask{}; for(int i=0;i<count;++i) mask[i]=true;
      const uint32_t bits=HomeScene::maskOf(mask);
      HomeScene::initPositions(s,L,bits,10.0);
      for(int step=1;step<=1200;++step) {
        HomeScene::update(s,L,bits,true,10.0+step/60.0);
        for(int i=0;i<count;++i) {
          const double r=std::hypot(s.x[i]-L.cx,s.y[i]-L.cy);
          assert(std::isfinite(r) && r<=L.limit+1e-3);
          for(int j=i+1;j<count;++j)
            assert(std::hypot(s.x[i]-s.x[j],s.y[i]-s.y[j])>=2*L.tokenR-0.02);
        }
      }
    }
    HomeScene::Mask all{}; all.fill(true);
    auto render=[&](double mx,double my,double t) {
      HomeScene::State copy=s;
      std::vector<uint32_t> pixels(1200*675,0xff000000u);
      HomeScene::draw(copy,pixels.data(),1200,675,1200,675,36,1.0,true,true,t,mx,my,all);
      return pixels;
    };
    const double t=10.0+1200/60.0;
    s.lastT=t;
    auto none=render(-1,-1,t), left=render(10,190,t), right=render(1190,190,t);
    assert(none!=left && none!=right && left!=right);
    assert(std::equal(none.begin(),none.begin()+36*1200,left.begin()));
    assert(std::equal(none.begin(),none.begin()+36*1200,right.begin()));
    size_t changed=0;
    for(size_t i=36*1200;i<none.size();++i) if(none[i]!=left[i]) ++changed;
    assert(changed>1000);
  }
  installInterFonts(); UCI::init();
  HDC dc=CreateCompatibleDC(nullptr);
  Desktop ui;
  for (int w:{900,1200,1920}) {
    int h=w==900?600:w*9/16;
    Ui=w==1920?1.5:1;
    ui.font=Desktop::face(16);ui.btn=Desktop::face(18);ui.bold=Desktop::face(17,FW_SEMIBOLD);
    ui.small=Desktop::face(14);ui.heading=Desktop::face(32,FW_SEMIBOLD);ui.word=Desktop::face(46);ui.icons=Desktop::face(18,FW_NORMAL,L"Segoe MDL2 Assets");
    BITMAPINFO info{};
    auto& bi=info.bmiHeader;
    bi.biSize=sizeof(bi);bi.biWidth=LONG(w*Ui);bi.biHeight=-LONG(h*Ui);
    bi.biPlanes=1;bi.biBitCount=32;bi.biCompression=BI_RGB;
    void* pixels=nullptr;
    auto image=CreateDIBSection(dc,&info,DIB_RGB_COLORS,&pixels,nullptr,0);
    assert(image && pixels);
    auto old=SelectObject(dc,image);
    ui.pixelWidth=bi.biWidth;ui.pixelHeight=-bi.biHeight;
    ui.pixels=static_cast<uint32_t*>(pixels);
    auto render=[&] {
      ui.hots.clear();
      ui.box(dc,0,0,w,h,P.window);
      ui.topBar(dc,w);ui.paintHome(dc,w,h);GdiFlush();
      assert(ui.hots.size()>=5);
      assert(ui.hots.back().action==A_HOME_ATTACH);
      assert(ui.hots.back().r.bottom<h);
      const int count=ui.pixelWidth*ui.pixelHeight;
      return std::vector<uint32_t>(ui.pixels,ui.pixels+count);
    };
    applyTheme(true);ui.motion=false;
    auto first=render();
    assert(render()==first);
    if (argc>1 && w==1200) {
      const int n=int(first.size())*4;
      BITMAPFILEHEADER header{0x4D42,DWORD(54+n),0,0,54};
      auto f=std::fopen(argv[1],"wb");assert(f);
      std::fwrite(&header,sizeof(header),1,f);std::fwrite(&bi,sizeof(bi),1,f);
      std::fwrite(pixels,1,n,f);std::fclose(f);
    }
    ui.motion=true;
    auto a=render();Sleep(65);auto b=render();
    assert(a!=b);
    assert(std::equal(a.begin(),a.begin()+int(TOP*Ui)*ui.pixelWidth,b.begin()));
    applyTheme(false);assert(render()!=a);
    ui.hots.clear();ui.paintDeuterium(dc,270,60,w-300);
    assert(ui.hots.size()==1 && ui.hots.front().action==A_DEUTERIUM);
    assert(Deuterium::save(true) && Deuterium::attached());
    ui.hots.clear();ui.paintDeuterium(dc,270,60,w-300);
    assert(ui.hots.size()==2 && ui.hots.front().action==A_PRACTICE);
    assert(Deuterium::save(false) && !Deuterium::attached());
    ui.home=false;
    for (bool dark:{true,false}) for (int page=0;page<PAGE_COUNT;++page) {
      applyTheme(dark);
      ui.act(A_PAGE,page);ui.paint(dc,w,h);GdiFlush();
      size_t modules=0;
      for(auto hit:ui.hots) {
        if (hit.action==A_MODULE) assert(hit.param==long(modules++));
        assert(hit.r.left>=0 && hit.r.right<=w && hit.r.top>=0 && hit.r.bottom<=h);
        if (hit.action==A_THEME && page==2) {
          assert((hit.r.left>w/2)==dark);
        }
      }
      assert(modules==(page==6?std::size(Subsystems::catalog):0));
      if (w==1200 && argc>2 && ((dark && page==1)||(!dark && page==0))) {
        auto name=std::string(argv[2])+(dark?"-engine.bmp":"-general.bmp");
        int n=ui.pixelWidth*ui.pixelHeight*4;
        BITMAPFILEHEADER header{0x4D42,DWORD(54+n),0,0,54};
        auto f=std::fopen(name.c_str(),"wb");assert(f);
        std::fwrite(&header,sizeof(header),1,f);std::fwrite(&bi,sizeof(bi),1,f);
        std::fwrite(pixels,1,n,f);std::fclose(f);
      }
    }
    auto boron=Subsystems::find("boron"), argon=Subsystems::find("argon");
    assert(boron && argon);
    ui.act(A_PAGE,PLUGINS_PAGE);
    assert(std::count(ui.linkedPlugins.begin(),ui.linkedPlugins.end(),true)==0);
    assert(Deuterium::save(true,boron) && Deuterium::save(true,argon) && Deuterium::save(true));
    ui.refreshPlugins();
    assert(ui.linkedPlugins[0] && ui.linkedPlugins[4] && ui.linkedPlugins[5]);
    for (bool dark:{false,true}) {
      applyTheme(dark);
      ui.paint(dc,w,h);GdiFlush();
      std::vector<long> order;
      for (auto hit:ui.hots) {
        if (hit.action==A_DEUTERIUM) order.push_back(-1);
        if (hit.action==A_MODULE) order.push_back(hit.param);
      }
      assert((order==std::vector<long>{-1,3,4,0,1,2,5,6}));
      if (argc>2 && w==1200) {
        auto name=std::string(argv[2])+(dark?"-plugins-dark.bmp":"-plugins-light.bmp");
        int n=ui.pixelWidth*ui.pixelHeight*4;
        BITMAPFILEHEADER header{0x4D42,DWORD(54+n),0,0,54};
        auto f=std::fopen(name.c_str(),"wb");assert(f);
        std::fwrite(&header,sizeof(header),1,f);std::fwrite(&bi,sizeof(bi),1,f);
        std::fwrite(pixels,1,n,f);std::fclose(f);
      }
    }
    assert(Deuterium::save(false,boron));
    ui.refreshPlugins();
    assert(ui.linkedPlugins[0] && !ui.linkedPlugins[4] && ui.linkedPlugins[5]);
    assert(Deuterium::save(false,argon) && Deuterium::save(false));
    auto path=Deuterium::stateFile(boron);
    std::ofstream(path)<<"unrelated";
    assert(!Deuterium::save(true,boron) && !Deuterium::save(false,boron));
    assert(!Deuterium::attached(boron) && std::filesystem::file_size(path)==9);
    std::filesystem::remove(path);
    ui.page=1; ui.paint(dc,w,h);
    ui.setEloFromX(ui.eloX); assert(ui.elo()==800);
    ui.setEloFromX(ui.eloX+ui.eloW); assert(ui.elo()==2800);
    ui.act(A_MPV_UP,0);assert(ui.opt("MultiPV")==2);
    ui.act(A_MPV_DN,0);assert(ui.opt("MultiPV")==1);
    ui.act(A_HUMAN,0);assert(std::string(UCI::Options["HumanLike"])=="true");
    ui.act(A_HUMAN,0);assert(std::string(UCI::Options["HumanLike"])=="false");
    assert(std::filesystem::exists(settings));
    std::filesystem::remove(settings);
    ui.home=true;
    GdiFlush();SelectObject(dc,old);DeleteObject(image);ui.close();
  }
  DeleteDC(dc);
}
#endif
