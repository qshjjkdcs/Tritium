#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <string_view>

// Shared, resolution-independent lattice. Coordinates are logical pixels.
// Call after flushing drawing commands targeting this top-down 32-bit buffer.
namespace HomeWave {
  inline double bell(double x) {return std::exp(-x*x);}
  enum class Pattern { Legacy, Deuterium, Protium, Helium, Beryllium, Boron, Argon, Fusion, Xenon };
  struct Style { Pattern pattern; uint32_t tint; };
  inline Style pluginStyle(std::string_view id) {
    if (id=="protium")   return {Pattern::Protium,   0xffc57au};
    if (id=="helium")    return {Pattern::Helium,    0x9ad8ffu};
    if (id=="beryllium") return {Pattern::Beryllium, 0xc3b7ffu};
    if (id=="boron")     return {Pattern::Boron,     0x78eddbu};
    if (id=="argon")     return {Pattern::Argon,     0xe0a4ffu};
    if (id=="fusion")    return {Pattern::Fusion,    0x55ff99u};
    if (id=="xenon")     return {Pattern::Xenon,     0xff5a5au};
    return {Pattern::Deuterium,0xffffffu};
  }

  // Density fields use normalized screen coordinates so the composition
  // survives changes in window size. The browser uses the same equations.
  inline double pluginBand(Pattern pattern,double u,double v,double t) {
    const auto band=[&](double center,double width) { return bell((v-center)/width); };
    switch (pattern) {
      case Pattern::Deuterium: {
        // Two long, soft waves.
        const double swell=.115*std::sin(6.1*u+t*.47);
        return .90*band(.24+swell,.083)+.9*band(.76-swell,.083);
      }
      case Pattern::Protium: {
        // Branching tactical chevrons.
        const double edge=.11+.66*std::abs(u-.5);
        const double drift=.025*std::sin(t*.86+12*u);
        return 1.24*band(edge+drift,.033)+1.05*band(1-edge+drift,.033)
          +.56*band(edge+.115+drift,.035)+.56*band(1-edge-.115+drift,.035);
      }
      case Pattern::Helium: {
        // Intersecting orbital waves centered outside the wordmark.
        const double a=std::hypot((u-.10)*1.27,v-.50);
        const double b=std::hypot((u-.90)*1.27,v-.50);
        const double drift=.036*std::sin(t*.55);
        return .98*bell((a-.29-drift)/.042)+.75*bell((a-.47-drift)/.034)
          +.98*bell((b-.29+drift)/.042)+.75*bell((b-.47+drift)/.034);
      }
      case Pattern::Beryllium: {
        // Layered contour lines.
        const double rise=.085*std::cos(7.5*u+t*.38);
        const double furl=.055*std::sin(13*u-t*.34);
        return .88*band(.17+rise,.045)+.72*band(.30+rise+furl,.040)
          +1.05*band(.72-rise,.047)+.72*band(.85-rise-furl,.040);
      }
      case Pattern::Boron: {
        // Parallel diagonal currents with asynchronous pulses.
        const double current=.24+.48*u+.04*std::sin(u*9-t*.75);
        const double pulse=.72+.24*std::sin(u*15-t*1.1);
        return pulse*(band(current-.24,.034)+1.15*band(current,.040)+band(current+.24,.034));
      }
      case Pattern::Argon: {
        // A two-armed spiral drifting around the central mark.
        const double x=(u-.5)*1.30,y=v-.50;
        const double rad=std::hypot(x,y), angle=std::atan2(y,x);
        const double arm=.5+.5*std::cos(2*angle-rad*23+t*.75);
        return 1.30*arm*arm*arm*bell((rad-.48)/.19);
      }
      case Pattern::Fusion: {
        // Two converging streams that weave through each other.
        const double stream=.13+.68*u+.065*std::sin(8*u+t*.72);
        const double other=.87-.68*u+.065*std::sin(8*u-t*.72);
        return 1.03*band(stream,.055)+.48*band(stream+.105,.035)
          +1.03*band(other,.055)+.48*band(other-.105,.035);
      }
      case Pattern::Xenon: {
        // Shock fronts sweep outward from the upper-right corner.
        const double rad=std::hypot((u-1.04)*1.25,v-.10);
        const double front=.59+.07*std::sin(t*1.08);
        const double pulse=.88+.26*std::sin(8*v-t*1.4);
        return pulse*(1.55*bell((rad-front)/.037)+.80*bell((rad-front-.145)/.044)
          +.45*bell((rad-front-.29)/.044))+.36*band(.86-.10*u,.050);
      }
      default: return 0;
    }
  }

  inline void draw(uint32_t* pixels,int width,int height,int w,int h,int top,double Ui,
                   bool dark,double t,double mouseX,double mouseY,
                   double progress,double waveX,double waveY,bool leaving,uint32_t tint=0xffffffu,Pattern pattern=Pattern::Legacy) {
    if (w<=0 || h<=top) return;
    const double gap=std::max(10.,std::sqrt(double(w)*h/4100));
    const double radius=progress*std::hypot(w,h);
    if (!pixels) return;
    for (int i=0;i*gap<w+gap;i++) {
      const double u=i*gap/w;
      const double crest=.55-.105*std::sin(11*u+t*.55)-.49*bell((u-.935)/.202);
      const double under=.75+.112*std::cos(8*u+1.5+t*.46);
      const double side=bell((u-.155)/.167)+bell((u-.812)/.183);
      const double low=bell((u-.70)/.159);
      for (int j=-2;j*gap<h+gap*2;j++) {
        const double v=j*gap/h;
        const double band=pattern==Pattern::Legacy
          ? side*bell((v-crest)/.095)+low*bell((v-under)/.084)
          : pluginBand(pattern,u,v,t);
        const double phase=i*.53+j*.92+t;
        double x=i*gap+gap*(.16*std::sin(phase)+.44*std::cos(phase*.58))*band;
        double y=j*gap+gap*(.38*std::sin(phase*1.3)+1.6*std::sin(12*u+t))*band;
        const double seed=.5+.5*std::sin(i*73.3+j*21.89+std::sin(double(i*j)));
        double level=.025+.085*seed+band*(.76+.75*seed);
        // Leave the wordmark readable while the crests move past it.
        double mask=1-.94*bell((u-.5)/.175)*bell((v-.50)/.39);
        level*=mask;
        if (mouseX>=0) {
          const double dx=x-mouseX,dy=y-mouseY,halo=std::exp(-(dx*dx+dy*dy)/13225.);
          x+=dx*.33*halo; y+=dy*.33*halo; level+=.54*halo*mask;
        }
        if (progress>=0) {
          const double dx=x-waveX,dy=y-waveY,d=std::sqrt(dx*dx+dy*dy);
          const double pulse=bell((d-radius)/50)*(1-progress);
          x+=dx*24*pulse/(d+1); y+=dy*24*pulse/(d+1); level+=pulse*1.65;
          if (leaving) level*=1-progress;
        }
        double px=x*Ui,py=y*Ui;
        double r=(.79+std::min(1.55,level)*1.36)*gap*Ui/17;
        if (py-r<top*Ui) continue;
        for (int yy=std::max(0,int(py-r-.5));yy<=std::min(height-1,int(py+r+.5));++yy) {
          for (int xx=std::max(0,int(px-r-.5));xx<=std::min(width-1,int(px+r+.5));++xx) {
            double dist=std::sqrt((px-xx)*(px-xx)+(py-yy)*(py-yy));
            double coverage=std::clamp(r+.5-dist,0.,1.);
            if (coverage==0) continue;
            auto& pixel=pixels[yy*width+xx];
            auto grey=uint32_t(std::min(1.,level)*coverage*255);
            if (dark) {
              const uint32_t tr=(tint>>16)&255,tg=(tint>>8)&255,tb=tint&255;
              const uint32_t r=std::max((pixel>>16)&255u,grey*tr/255);
              const uint32_t g=std::max((pixel>>8)&255u,grey*tg/255);
              const uint32_t b=std::max(pixel&255u,grey*tb/255);
              pixel=(pixel&0xff000000u)|(r<<16)|(g<<8)|b;
            }
            else pixel=std::min(pixel&0xffffffu,(250-grey*226/255)*0x010101u);
          }
        }
      }
    }
  }

  // Tritium home background: flowing neon ribbons (a distinct style from the dotted lattice).
  inline void drawRibbons(uint32_t* pixels,int width,int height,int w,int h,int top,double Ui,double t) {
    if(!pixels) return;
    for (int xx=0;xx<width;++xx) {
      const double u=(xx/Ui)/std::max(1,w);
      for (int k=0;k<3;k++) {
        const double base=h*(.67+.095*k);
        const double yk=base + h*.05*std::sin((u*2.1+k*.35)*6.2831853 + t*(.55+.18*k) + k*1.4)*(1.-.22*k);
        const double sigma=h*.016;
        const int lo=std::max(int(top*Ui),int((yk-2.4*sigma)*Ui));
        const int hi=std::min(height-1,int((yk+2.4*sigma)*Ui));
        for (int yy=lo;yy<=hi;++yy) {
          const double d=yy/Ui-yk;
          const double glow=std::exp(-(d*d)/(2.*sigma*sigma));
          const double a=std::min(.8,glow*.7)*(1.-.18*k);
          auto& px=pixels[yy*width+xx];
          uint32_t b=px&255,g=(px>>8)&255,r=(px>>16)&255;
          if(k==1){ r=uint32_t(r*(1-a)+170*a); g=uint32_t(g*(1-a)+120*a); b=uint32_t(b*(1-a)+255*a); }
          else { r=uint32_t(r*(1-a)+70*a); g=uint32_t(g*(1-a)+190*a); b=uint32_t(b*(1-a)+255*a); }
          px=(px&0xff000000u)|(r<<16)|(g<<8)|b;
        }
      }
    }
  }

}
