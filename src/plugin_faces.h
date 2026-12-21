#pragma once
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <string_view>

namespace PluginFaces {
inline constexpr double pi=3.14159265358979323846;

// Same red blob geometry used by the full-sized Xenon home.
inline double xenonRadius(double angle,double time,double amplitude=1.) {
  return 1.+amplitude*(.035*std::sin(5*angle+time*1.9)
    +.022*std::sin(3*angle-time*1.3)+.012*std::sin(9*angle+time*2.6));
}

struct Pose {double x,y,size;};
inline double bounce(double time) {
  return 1.-4.*std::abs(std::fmod(time,1.)-.5);
}

// Each face has a sector of the inner ellipse. The triangular movement
// reverses at its bounds; independent phases avoid a synchronized orbit.
inline Pose position(std::size_t slot,std::size_t count,std::size_t id,
                     double cx,double cy,double rx,double ry,double time,bool motion) {
  const double angle=pi*.5+2*pi*double(slot)/double(count)+(motion?std::fmod(time*.29,2*pi):0.);
  const double radialBase=count>4?.68:.70;
  const double phase=double(id+1)*.137;
  const double radial=radialBase+(motion?.04*bounce(time*(.31+.026*id)+phase):0.);
  const double lateral=motion?(count>4?.075:.125)*bounce(time*(.27+.033*id)+phase*.73):0.;
  const double size=std::min(rx,ry)*(count>4?.29:.35);
  return {cx+rx*(radial*std::cos(angle)-lateral*std::sin(angle)),
          cy+ry*(radial*std::sin(angle)+lateral*std::cos(angle)),size};
}

inline Pose gaze(const Pose& pose,double mouseX,double mouseY,bool motion) {
  if (!motion || mouseX<0) return {0,0,0};
  const double dx=mouseX-pose.x,dy=mouseY-pose.y;
  const double scale=pose.size*.10/std::max(pose.size,std::hypot(dx,dy));
  return {dx*scale,dy*scale,0};
}
}
