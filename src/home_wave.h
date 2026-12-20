#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>

// Shared, resolution-independent lattice. Coordinates are logical pixels.
// Call after flushing drawing commands targeting this top-down 32-bit buffer.
namespace HomeWave {
  inline double bell(double x) {return std::exp(-x*x);}
  inline void draw(uint32_t* pixels,int width,int height,int w,int h,int top,double Ui,
                   bool dark,double t,double mouseX,double mouseY,
                   double progress,double waveX,double waveY,bool leaving,uint32_t tint=0xffffffu) {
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
        const double band=side*bell((v-crest)/.095)+low*bell((v-under)/.084);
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
