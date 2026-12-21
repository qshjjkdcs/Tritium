// Windows only. Link against the engine objects excluding main and both GUIs.
// Run from an isolated test directory with no previously saved attachment.
#ifdef _WIN32
#include <cassert>
#include "../src/native_gui.cpp"
int main(int argc,char** argv) {
  auto registry=Deuterium::stateFile().parent_path()/L"test-connections";
  assert(!std::filesystem::exists(registry));
  assert(_wputenv_s(L"TRITIUM_PLUGIN_STATE_DIR",registry.c_str())==0);
  assert(!std::filesystem::exists(Deuterium::stateFile()));
  auto settings=Deuterium::stateFile().parent_path()/L"tritium-settings.txt";
  assert(!std::filesystem::exists(settings));
  for (auto& m:Subsystems::catalog) assert(!std::filesystem::exists(Deuterium::stateFile(&m)));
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
    // Check the actual rendered plugin glyphs in both display themes.
    for (bool dark:{true,false}) {
      applyTheme(dark);
      for(size_t id=0;id<ui.linkedPlugins.size();++id) {
        ui.box(dc,0,0,w,h,dark?RGB(0,0,0):RGB(255,255,255));
        ui.paintPluginFace(dc,id,{60,60,42},0);
        GdiFlush();
        bool drawn=false,colored=false,red=false,green=false;
        const uint32_t bg=dark?0:0xffffff;
        for (int y=int(32*Ui);y<int(88*Ui);++y) {
          for (int x=int(32*Ui);x<int(88*Ui);++x) {
            uint32_t px=ui.pixels[y*ui.pixelWidth+x]&0xffffff;
            int r=(px>>16)&255,g=(px>>8)&255,b=px&255;
            drawn|=px!=bg;
            colored|=r!=g || g!=b;
            red|=r>g+35 && r>b+20;
            green|=g>r+35 && g>b+20;
          }
        }
        assert(drawn);
        const auto module=id?&Subsystems::catalog[id-1]:nullptr;
        if (module && std::string_view(module->id)=="xenon") assert(colored && red);
        else if (module && std::string_view(module->id)=="fusion") assert(colored && green);
        else assert(!colored);
      }
    }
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
    applyTheme(true);ui.motion=false;ui.refreshPlugins();
    auto first=render();
    assert(render()==first);
    assert(ui.attachedFaceIds().empty());
    // The icon contents come only from the validated attachment registry.
    auto xenon=Subsystems::find("xenon");
    assert(xenon && Deuterium::save(true,xenon));
    ui.refreshPlugins();
    const size_t xenonId=size_t(xenon-Subsystems::catalog)+1;
    assert((ui.attachedFaceIds()==std::vector<size_t>{xenonId}));
    assert(render()!=first);
    assert(Deuterium::save(false,xenon));
    ui.refreshPlugins();
    assert(ui.attachedFaceIds().empty() && render()==first);
    assert(Deuterium::save(true));
    for(auto& module:Subsystems::catalog) assert(Deuterium::save(true,&module));
    ui.refreshPlugins();
    auto ids=ui.attachedFaceIds();
    assert(ids.size()==1+std::size(Subsystems::catalog));
    // Exercise every count, phase and cursor direction within the inner ring.
    for(size_t count=1;count<=ids.size();++count) {
      for(int frame=0;frame<160;++frame) {
        std::vector<PluginFaces::Pose> poses;
        for(size_t slot=0;slot<count;++slot) {
          auto pose=PluginFaces::position(slot,count,slot,100,100,75,69,frame*.09,true);
          const double norm=std::hypot((pose.x-100)/75,(pose.y-100)/69);
          assert(norm+pose.size*.55/69<.96);
          for(auto other:poses)
            assert(std::hypot(pose.x-other.x,pose.y-other.y)>(pose.size+other.size)*.48);
          poses.push_back(pose);
          auto right=PluginFaces::gaze(pose,500,pose.y,true);
          auto left=PluginFaces::gaze(pose,0,pose.y,true);
          assert(right.x>0 && left.x<0 && right.y==0 && left.y==0);
          assert(PluginFaces::gaze(pose,500,500,false).x==0);
        }
      }
    }
    auto still=PluginFaces::position(0,1,0,100,100,75,69,0,false);
    auto stillLater=PluginFaces::position(0,1,0,100,100,75,69,9,false);
    assert(still.x==stillLater.x && still.y==stillLater.y);
    auto moving=PluginFaces::position(0,1,0,100,100,75,69,0,true);
    auto movingLater=PluginFaces::position(0,1,0,100,100,75,69,1,true);
    assert(moving.x!=movingLater.x || moving.y!=movingLater.y);
    auto allFaces=render();
    assert(render()==allFaces && allFaces!=first);
    ui.motion=true;ui.mouseX=0;ui.mouseY=h/2;
    auto animated=render();
    Sleep(180);
    assert(render()!=animated);
    ui.motion=false;ui.mouseX=ui.mouseY=-1;
    render();
    if (argc>2 && w==1200) {
      auto path=std::string(argv[2])+"-connected-home.bmp";
      const int n=int(allFaces.size())*4;
      BITMAPFILEHEADER header{0x4D42,DWORD(54+n),0,0,54};
      auto f=std::fopen(path.c_str(),"wb");assert(f);
      std::fwrite(&header,sizeof(header),1,f);std::fwrite(&bi,sizeof(bi),1,f);
      std::fwrite(pixels,1,n,f);std::fclose(f);
    }
    assert(Deuterium::save(false,xenon));
    ui.refreshPlugins();
    assert(ui.attachedFaceIds().size()==ids.size()-1);
    auto remaining=ui.attachedFaceIds();
    assert(std::find(remaining.begin(),remaining.end(),xenonId)==remaining.end());
    assert(Deuterium::save(false));
    for(auto& module:Subsystems::catalog) assert(Deuterium::save(false,&module));
    ui.refreshPlugins();
    assert(ui.attachedFaceIds().empty() && render()==first);
    auto shared=Deuterium::connectionFile(xenon);
    std::ofstream(shared)<<"unrelated";
    ui.refreshPlugins();
    assert(ui.attachedFaceIds().empty() && render()==first);
    std::filesystem::remove(shared);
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
    assert(ui.hots.size()==1 && ui.hots.front().action==A_DEUTERIUM);
    assert(Deuterium::save(false) && !Deuterium::attached());
    ui.home=false;
    for (bool dark:{true,false}) for (int page=0;page<PAGE_COUNT;++page) {
      applyTheme(dark);
      ui.act(A_PAGE,page);ui.paint(dc,w,h);GdiFlush();
      size_t modules=0;
      const std::vector<long> expectedModules{0,1,2,3,4,6}; // Fusion id 5 omitted
      for(auto hit:ui.hots) {
        if (hit.action==A_MODULE) {
          assert(page==PLUGINS_PAGE && modules<expectedModules.size());
          assert(hit.param==expectedModules[modules++]);
        }
        assert(hit.r.left>=0 && hit.r.right<=w && hit.r.top>=0 && hit.r.bottom<=h);
        if (hit.action==A_THEME && page==2) {
          assert((hit.r.left>w/2)==dark);
        }
      }
      // Fusion is a subsystem companion, not a plugin: Plugins has 7 rows.
      assert(modules==(page==PLUGINS_PAGE?expectedModules.size():0));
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
      // Fusion (catalog id 5) is omitted; Xenon (id 6) remains a plugin.
      assert((order==std::vector<long>{-1,3,4,0,1,2,6}));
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
