#pragma once
// Tritium main-home "living icon": an aurora-glass orb that holds attached
// plugin marks as little autonomous faces.  Everything here is software
// rendered into the home page's top-down 32-bit DIB, so it scales with DPI and
// works in both themes without extra runtime dependencies.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <vector>

namespace HomeScene {
constexpr double Pi = 3.14159265358979323846;
constexpr int PetCount = 8;
using Mask = std::array<bool, PetCount>;

struct Layout {
  int diameter;
  double cx, cy, R, ringW, tokenR, limit;
  int titleY, subtitleY, button1Y, button2Y, buttonW, buttonH, titleSize;
};

inline Layout layout(int w, int h, int top = 36) {
  const double avail = std::max(1.0, double(h - top));
  double D = std::floor(std::clamp(std::min(avail * 0.48, w * 0.30), 236.0, 348.0));
  const double gap = std::max(16.0, D * 0.075);
  const double block = D + gap + 122.0 + 50.0 + 14.0 + 50.0;
  const double pad = std::max(10.0, (avail - block) * 0.32);
  const double orbTop = top + pad;
  const double cx = w * 0.5, cy = orbTop + D * 0.5, R = D * 0.5;
  const double ringW = std::max(6.0, R * 0.060);
  const double tokenR = std::clamp(D * 0.168, 40.0, 55.0) * 0.5;
  // Wobble can shrink the ring radius by a few percent; bounce inside the
  // smallest possible interior so a pet never crosses the visible rim.
  const double limit = R * 0.945 - ringW - tokenR - 2.0;
  const int titleY = int(std::lround(orbTop + D + gap));
  const int b1 = titleY + 122;
  return {int(D), cx, cy, R, ringW, tokenR, limit, titleY, titleY + 60,
          b1, b1 + 64, 348, 50, 46};
}

inline double clamp01(double v) { return v < 0.0 ? 0.0 : (v > 1.0 ? 1.0 : v); }
inline uint32_t rgb(int r, int g, int b) {
  return (uint32_t(std::clamp(r, 0, 255)) << 16) |
         (uint32_t(std::clamp(g, 0, 255)) << 8) | uint32_t(std::clamp(b, 0, 255));
}
inline uint32_t mix(uint32_t a, uint32_t b, double t) {
  t = clamp01(t);
  const double r = ((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t;
  const double g = ((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t;
  const double bl = (a & 255) * (1 - t) + (b & 255) * t;
  return rgb(int(r + 0.5), int(g + 0.5), int(bl + 0.5));
}
inline void blend(uint32_t& dst, uint32_t c, double alpha) {
  if (alpha <= 0.0) return;
  alpha = clamp01(alpha);
  const double r = ((dst >> 16) & 255) * (1 - alpha) + ((c >> 16) & 255) * alpha;
  const double g = ((dst >> 8) & 255) * (1 - alpha) + ((c >> 8) & 255) * alpha;
  const double b = (dst & 255) * (1 - alpha) + (c & 255) * alpha;
  dst = (dst & 0xff000000u) | (uint32_t(r + 0.5) << 16) |
        (uint32_t(g + 0.5) << 8) | uint32_t(b + 0.5);
}
inline void add(uint32_t& dst, uint32_t c, double alpha) {
  if (alpha <= 0.0) return;
  const int r = std::min(255, int(((dst >> 16) & 255) + ((c >> 16) & 255) * alpha + 0.5));
  const int g = std::min(255, int(((dst >> 8) & 255) + ((c >> 8) & 255) * alpha + 0.5));
  const int b = std::min(255, int((dst & 255) + (c & 255) * alpha + 0.5));
  dst = (dst & 0xff000000u) | (uint32_t(r) << 16) | (uint32_t(g) << 8) | uint32_t(b);
}

inline uint32_t maskOf(const Mask& m) {
  uint32_t v = 0;
  for (int i = 0; i < PetCount; ++i) if (m[i]) v |= (1u << i);
  return v;
}
inline bool active(const Mask& m, int i) { return m[i]; }

// ---------------- palette ----------------
// Slot 0 is Deuterium; 1..7 follow Subsystems::catalog (Protium..Xenon).
inline constexpr uint32_t PetAccent[PetCount] = {
  0xFFE4F0FFu, // Deuterium - glacier white
  0xFFFFCF70u, // Protium - warm gold
  0xFFFF9297u, // Helium - coral
  0xFF7BD4FFu, // Beryllium - sky
  0xFFBDA6FFu, // Boron - violet
  0xFF78F1CCu, // Argon - aqua
  0xFF5AF5A0u, // Fusion - green
  0xFFFF6B96u  // Xenon - rose
};

// ---------------- layout / animation state ----------------
struct State {
  bool initialized = false;
  uint32_t mask = 0;
  double cx = 0, cy = 0, R = 0, tokenR = 0, limit = 0, lastT = 0;
  std::array<double, PetCount> x{}, y{}, vx{}, vy{};
};

inline double wobble(double theta, double t) {
  return 1.0 + 0.026 * std::sin(5 * theta + t * 1.6)
             + 0.016 * std::sin(3 * theta - t * 1.1)
             + 0.008 * std::sin(9 * theta + t * 2.2);
}

inline void initPositions(State& s, const Layout& L, uint32_t mask, double t) {
  std::vector<int> slots;
  for (int i = 0; i < PetCount; ++i) if (mask & (1u << i)) slots.push_back(i);
  const int n = int(slots.size());
  for (int k = 0; k < n; ++k) {
    const int slot = slots[k];
    const double ang = n == 1 ? Pi / 2 : -Pi / 2 + 2 * Pi * k / n;
    // Three or fewer pets form a loose triangle around the face. Larger
    // groups spread around the outer ring, clear of the eyes at rest.
    const double rad = L.limit * (n == 1 ? 0.62 : n <= 3 ? 0.72 : 0.90);
    s.x[slot] = L.cx + std::cos(ang) * rad;
    s.y[slot] = L.cy + std::sin(ang) * rad;
    const double dir = ang + Pi * 0.62 + 0.23 * std::sin(slot * 3.1 + 1.0);
    const double speed = L.R * (0.46 + 0.04 * ((slot * 7) % 5) / 4.0);
    s.vx[slot] = std::cos(dir) * speed;
    s.vy[slot] = std::sin(dir) * speed;
  }
  s.initialized = true;
  s.mask = mask;
  s.cx = L.cx; s.cy = L.cy; s.R = L.R; s.tokenR = L.tokenR; s.limit = L.limit;
  s.lastT = t;
}

inline bool sameLayout(const State& s, const Layout& L, uint32_t mask) {
  return s.initialized && s.mask == mask && std::abs(s.cx - L.cx) < 1e-6 &&
         std::abs(s.cy - L.cy) < 1e-6 && std::abs(s.R - L.R) < 1e-6 &&
         std::abs(s.limit - L.limit) < 1e-6;
}

inline void bounceWall(State& s, const Layout& L, int i) {
  double dx = s.x[i] - L.cx, dy = s.y[i] - L.cy;
  double d = std::hypot(dx, dy);
  if (d <= L.limit || d < 1e-9) return;
  const double nx = dx / d, ny = dy / d;
  s.x[i] = L.cx + nx * L.limit;
  s.y[i] = L.cy + ny * L.limit;
  const double vn = s.vx[i] * nx + s.vy[i] * ny;
  if (vn > 0) { s.vx[i] -= 2 * vn * nx; s.vy[i] -= 2 * vn * ny; }
}

inline void integrate(State& s, const Layout& L, double dt) {
  int slots[PetCount], n = 0;
  for (int i = 0; i < PetCount; ++i) if (s.mask & (1u << i)) slots[n++] = i;
  for (int k = 0; k < n; ++k) {
    const int i = slots[k];
    s.x[i] += s.vx[i] * dt; s.y[i] += s.vy[i] * dt;
  }
  for (int pass = 0; pass < 2; ++pass) {
    for (int k = 0; k < n; ++k) bounceWall(s, L, slots[k]);
    const double minD = 2 * L.tokenR + 1.0;
    for (int a = 0; a < n; ++a) for (int b = a + 1; b < n; ++b) {
      const int i = slots[a], j = slots[b];
      double dx = s.x[j] - s.x[i], dy = s.y[j] - s.y[i];
      double d = std::hypot(dx, dy);
      if (d >= minD) continue;
      double nx = d > 1e-9 ? dx / d : std::cos(0.9 + 0.7 * (i + j));
      double ny = d > 1e-9 ? dy / d : std::sin(0.9 + 0.7 * (i + j));
      const double overlap = (minD - d) * 0.5;
      s.x[i] -= nx * overlap; s.y[i] -= ny * overlap;
      s.x[j] += nx * overlap; s.y[j] += ny * overlap;
      const double rvx = s.vx[j] - s.vx[i], rvy = s.vy[j] - s.vy[i];
      const double vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        s.vx[i] += vn * nx; s.vy[i] += vn * ny;
        s.vx[j] -= vn * nx; s.vy[j] -= vn * ny;
      }
    }
  }
  for (int k = 0; k < n; ++k) bounceWall(s, L, slots[k]);
}

inline void update(State& s, const Layout& L, uint32_t mask, bool motion, double t) {
  if (!sameLayout(s, L, mask)) initPositions(s, L, mask, t);
  if (!motion) { initPositions(s, L, mask, t); return; }
  double dt = t - s.lastT;
  s.lastT = t;
  if (dt <= 0.0 || dt > 0.25) return;
  const int steps = std::min(10, std::max(1, int(std::ceil(dt / 0.012))));
  const double h = dt / steps;
  for (int i = 0; i < steps; ++i) integrate(s, L, h);
}

// ---------------- home backdrop ----------------
inline void backdrop(uint32_t* pixels, int pw, int ph, int w, int h, int top,
                     double Ui, bool dark) {
  if (!pixels) return;
  const Layout L = layout(w, h, top);
  const int y0 = std::max(0, int(top * Ui));
  for (int y = y0; y < ph; ++y) {
    const double ly = (y + 0.5) / Ui;
    for (int x = 0; x < pw; ++x) {
      const double lx = (x + 0.5) / Ui;
      double r, g, b;
      if (dark) {
        const double nx = (lx - L.cx) / (w * 0.56);
        const double ny = (ly - L.cy) / (h * 0.72);
        const double core = std::exp(-(nx * nx + ny * ny) * 1.45);
        r = 3.0 + 10.0 * core; g = 5.0 + 20.0 * core; b = 9.0 + 20.0 * core;
        const double vx = (lx - w * 0.14) / (w * 0.30);
        const double vy = (ly - h * 0.90) / (h * 0.22);
        const double violet = std::exp(-(vx * vx + vy * vy));
        r += 5.0 * violet; g += 1.0 * violet; b += 14.0 * violet;
        const double cx = (lx - w * 0.88) / (w * 0.26);
        const double cy = (ly - (top + h * 0.18)) / (h * 0.26);
        const double cool = std::exp(-(cx * cx + cy * cy));
        r += 1.0 * cool; g += 6.0 * cool; b += 14.0 * cool;
        // A tiny ordered dither prevents visible banding in the dark gradient.
        const int dither = ((x * 3 + y * 5) & 3) - 1;
        pixels[y * pw + x] = 0xff000000u | rgb(int(r) + dither, int(g) + dither, int(b) + dither);
      } else {
        const double dx = (lx - L.cx) / (L.R * 3.0), dy = (ly - L.cy) / (L.R * 3.0);
        const double halo = std::exp(-(dx * dx + dy * dy) * 1.3);
        r = 248.0 - 22.0 * halo; g = 249.0 - 3.0 * halo; b = 252.0 - 14.0 * halo;
        const double vx = (lx - w * 0.14) / (w * 0.28);
        const double vy = (ly - h * 0.90) / (h * 0.22);
        const double violet = std::exp(-(vx * vx + vy * vy)) * 0.50;
        r += (238.0 - r) * violet; g += (237.0 - g) * violet; b += (252.0 - b) * violet;
        const double cx = (lx - w * 0.87) / (w * 0.25);
        const double cy = (ly - (top + h * 0.16)) / (h * 0.24);
        const double cool = std::exp(-(cx * cx + cy * cy)) * 0.50;
        r += (226.0 - r) * cool; g += (243.0 - g) * cool; b += (250.0 - b) * cool;
        pixels[y * pw + x] = 0xff000000u | rgb(int(r + 0.5), int(g + 0.5), int(b + 0.5));
      }
    }
  }
}

// ---------------- vector primitives ----------------
struct Point { double x, y; };

inline double segmentDistance(double px, double py, const Point& a, const Point& b) {
  const double dx = b.x - a.x, dy = b.y - a.y;
  const double len2 = dx * dx + dy * dy;
  double t = len2 > 1e-12 ? ((px - a.x) * dx + (py - a.y) * dy) / len2 : 0.0;
  t = std::clamp(t, 0.0, 1.0);
  return std::hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

// pts holds pairs of endpoints (2*segments points), already in physical px.
inline void stroke(uint32_t* pixels, int pw, int ph, const Point* pts, int segments,
                   double width, uint32_t color, double alpha = 1.0) {
  if (segments <= 0) return;
  double minx = pts[0].x, maxx = pts[0].x, miny = pts[0].y, maxy = pts[0].y;
  for (int i = 0; i < 2 * segments; ++i) {
    minx = std::min(minx, pts[i].x); maxx = std::max(maxx, pts[i].x);
    miny = std::min(miny, pts[i].y); maxy = std::max(maxy, pts[i].y);
  }
  const int x0 = std::max(0, int(std::floor(minx - width * 0.5 - 1)));
  const int x1 = std::min(pw - 1, int(std::ceil(maxx + width * 0.5 + 1)));
  const int y0 = std::max(0, int(std::floor(miny - width * 0.5 - 1)));
  const int y1 = std::min(ph - 1, int(std::ceil(maxy + width * 0.5 + 1)));
  for (int y = y0; y <= y1; ++y) for (int x = x0; x <= x1; ++x) {
    const double px = x + 0.5, py = y + 0.5;
    double best = 1e9;
    for (int i = 0; i < segments; ++i)
      best = std::min(best, segmentDistance(px, py, pts[2 * i], pts[2 * i + 1]));
    const double cov = clamp01(width * 0.5 - best + 0.5);
    if (cov > 0) blend(pixels[y * pw + x], color, cov * alpha);
  }
}

inline void eye(uint32_t* pixels, int pw, int ph, double cxLogical, double cyLogical,
                double rxLogical, double ryLogical, double Ui, uint32_t color, double alpha = 1.0) {
  if (rxLogical <= 0 || ryLogical <= 0) return;
  const double cx = cxLogical * Ui, cy = cyLogical * Ui;
  const double rx = std::max(0.5, rxLogical * Ui), ry = std::max(0.5, ryLogical * Ui);
  const int x0 = std::max(0, int(std::floor(cx - rx - 1)));
  const int x1 = std::min(pw - 1, int(std::ceil(cx + rx + 1)));
  const int y0 = std::max(0, int(std::floor(cy - ry - 1)));
  const int y1 = std::min(ph - 1, int(std::ceil(cy + ry + 1)));
  const double norm = std::min(rx, ry);
  for (int y = y0; y <= y1; ++y) for (int x = x0; x <= x1; ++x) {
    const double dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
    const double d = std::sqrt(dx * dx + dy * dy);
    const double cov = clamp01(0.5 - (d - 1.0) * norm);
    if (cov > 0) blend(pixels[y * pw + x], color, cov * alpha);
  }
}

inline double roundedSquareDistance(double dx, double dy, double half, double radius) {
  const double qx = std::abs(dx) - (half - radius);
  const double qy = std::abs(dy) - (half - radius);
  return std::hypot(std::max(qx, 0.0), std::max(qy, 0.0)) + std::min(std::max(qx, qy), 0.0) - radius;
}

inline void filledRoundedSquare(uint32_t* pixels, int pw, int ph, double cxLogical, double cyLogical,
                                double half, double radius, double Ui, uint32_t color, uint32_t topColor) {
  const double cx = cxLogical * Ui, cy = cyLogical * Ui;
  const int x0 = std::max(0, int(std::floor((cxLogical - half) * Ui - 1)));
  const int x1 = std::min(pw - 1, int(std::ceil((cxLogical + half) * Ui + 1)));
  const int y0 = std::max(0, int(std::floor((cyLogical - half) * Ui - 1)));
  const int y1 = std::min(ph - 1, int(std::ceil((cyLogical + half) * Ui + 1)));
  for (int y = y0; y <= y1; ++y) for (int x = x0; x <= x1; ++x) {
    const double dx = (x + 0.5 - cx) / Ui, dy = (y + 0.5 - cy) / Ui;
    const double d = roundedSquareDistance(dx, dy, half, radius);
    const double cov = clamp01(0.5 - d * Ui);
    if (cov <= 0) continue;
    const double grad = clamp01((dy + half) / (2 * half));
    blend(pixels[y * pw + x], mix(topColor, color, grad), cov);
  }
}

inline double blinkFactor(int slot, double t, bool motion) {
  if (!motion) return 1.0;
  const double p = std::fmod(t + slot * 0.71, 4.9);
  if (p >= 0.16) return 1.0;
  return std::max(0.15, std::abs(p - 0.08) / 0.08);
}

// ---------------- plugin marks as tiny animated faces ----------------
inline void drawPet(uint32_t* pixels, int pw, int ph, int slot, double lx, double ly,
                    double tr, double Ui, bool dark, bool motion, double t,
                    double mouseX, double mouseY) {
  const uint32_t accent = PetAccent[slot];
  const double cx = lx * Ui, cy = ly * Ui, rp = tr * Ui;
  const int x0 = std::max(0, int(std::floor(cx - rp * 1.9)));
  const int x1 = std::min(pw - 1, int(std::ceil(cx + rp * 1.9)));
  const int y0 = std::max(0, int(std::floor(cy - rp * 1.9)));
  const int y1 = std::min(ph - 1, int(std::ceil(cy + rp * 1.9)));

  // Glassy bubble and soft accent halo.
  for (int y = y0; y <= y1; ++y) for (int x = x0; x <= x1; ++x) {
    const double pxc = x + 0.5, pyc = y + 0.5;
    const double dx = (pxc - cx) / rp, dy = (pyc - cy) / rp;
    const double rr = std::hypot(dx, dy);
    if (rr > 1.9) continue;
    auto& dst = pixels[y * pw + x];
    const double halo = std::exp(-std::pow((rr - 1.0) / 0.42, 2));
    if (dark) add(dst, accent, 0.15 * halo);
    else blend(dst, mix(accent, rgb(24, 73, 77), 0.42), 0.24 * halo);
    const double dpx = rr * rp;
    const double cov = clamp01(rp - dpx + 0.5);
    if (cov <= 0) continue;
    const double inside = clamp01(1.0 - rr);
    uint32_t body = mix(rgb(13, 20, 28), accent, 0.085 + 0.055 * inside);
    const double hl = std::exp(-std::pow((dx + 0.34) / 0.48, 2) - std::pow((dy + 0.48) / 0.28, 2));
    body = mix(body, accent, 0.08 + 0.16 * hl);
    blend(dst, body, cov);
    const double borderPx = std::max(1.25, tr * 0.070 * Ui);
    const double bCov = clamp01(borderPx * 0.5 - std::abs(dpx - (rp - borderPx * 0.5)) + 0.5);
    if (bCov > 0) blend(dst, mix(accent, rgb(255, 255, 255), 0.24), bCov);
  }

  // Direction to the pointer, shared by all eyes on this pet.
  double ux = 0, uy = 0;
  if (motion && mouseX >= 0) {
    const double dx = mouseX - lx, dy = mouseY - ly;
    const double d = std::hypot(dx, dy);
    if (d > 1e-6) { ux = dx / d; uy = dy / d; }
  }
  const double blink = blinkFactor(slot, t, motion);
  const uint32_t softWhite = mix(accent, rgb(255, 255, 255), 0.66);

  if (slot == 0) { // Deuterium: filled rounded square, dark tracking eyes
    filledRoundedSquare(pixels, pw, ph, lx, ly, tr * 0.54, tr * 0.20, Ui, accent, rgb(255, 255, 255));
    const double gs = tr * 0.086;
    const uint32_t ink = rgb(15, 23, 33);
    eye(pixels, pw, ph, lx - tr * 0.215 + ux * gs, ly + tr * 0.015 + uy * gs,
        tr * 0.080, tr * 0.135 * blink, Ui, ink);
    eye(pixels, pw, ph, lx + tr * 0.215 + ux * gs, ly + tr * 0.015 + uy * gs,
        tr * 0.080, tr * 0.135 * blink, Ui, ink);
    return;
  }
  if (slot == 7) { // Xenon: icy tile, rose ring with a cyan shadow, pink eyes
    filledRoundedSquare(pixels, pw, ph, lx, ly, tr * 0.55, tr * 0.21, Ui, rgb(232, 252, 247), rgb(255, 255, 255));
    Point ring[2 * 32];
    const double rr = tr * 0.355;
    for (int i = 0; i < 32; ++i) {
      const double a = 2 * Pi * i / 32, b = 2 * Pi * (i + 1) / 32;
      // Rose ring; slight cyan under-edge gives the mark its chromatic pop.
      ring[2 * i] = {(lx + rr * std::cos(a)) * Ui - 1.2, (ly + rr * std::sin(a)) * Ui - 0.5};
      ring[2 * i + 1] = {(lx + rr * std::cos(b)) * Ui - 1.2, (ly + rr * std::sin(b)) * Ui - 0.5};
    }
    stroke(pixels, pw, ph, ring, 32, std::max(1.2, tr * 0.075 * Ui), rgb(97, 218, 235), 0.65);
    for (int i = 0; i < 32; ++i) {
      const double a = 2 * Pi * i / 32, b = 2 * Pi * (i + 1) / 32;
      ring[2 * i] = {(lx + rr * std::cos(a)) * Ui, (ly + rr * std::sin(a)) * Ui};
      ring[2 * i + 1] = {(lx + rr * std::cos(b)) * Ui, (ly + rr * std::sin(b)) * Ui};
    }
    stroke(pixels, pw, ph, ring, 32, std::max(1.2, tr * 0.075 * Ui), rgb(255, 88, 124));
    const double gs = tr * 0.070;
    eye(pixels, pw, ph, lx - tr * 0.12 + ux * gs, ly + tr * 0.005 + uy * gs,
        tr * 0.060, tr * 0.105 * blink, Ui, rgb(255, 88, 124));
    eye(pixels, pw, ph, lx + tr * 0.12 + ux * gs, ly + tr * 0.005 + uy * gs,
        tr * 0.060, tr * 0.105 * blink, Ui, rgb(255, 88, 124));
    return;
  }
  if (slot == 6) { // Fusion: green wireframe cube with tiny bright eyes
    Point e[12];
    const double vx[6] = {0, 1, 1, 0, -1, -1};
    const double vy[6] = {-1, -0.5, 0.5, 1, 0.5, -0.5};
    const double gr = tr * 0.61;
    for (int i = 0; i < 6; ++i) {
      const int j = (i + 1) % 6;
      e[2 * i] = {(lx + vx[i] * gr) * Ui, (ly + vy[i] * gr) * Ui};
      e[2 * i + 1] = {(lx + vx[j] * gr) * Ui, (ly + vy[j] * gr) * Ui};
    }
    const double w = std::max(1.4, tr * 0.085 * Ui);
    stroke(pixels, pw, ph, e, 6, w, accent);
    for (int k : {0, 2, 4}) {
      e[2 * k] = {lx * Ui, ly * Ui};
      e[2 * k + 1] = {(lx + vx[k] * gr) * Ui, (ly + vy[k] * gr) * Ui};
    }
    stroke(pixels, pw, ph, e, 3, w, accent);
    const double gs = tr * 0.072;
    eye(pixels, pw, ph, lx - tr * 0.175 + ux * gs, ly + tr * 0.105 + uy * gs,
        tr * 0.060, tr * 0.115 * blink, Ui, softWhite);
    eye(pixels, pw, ph, lx + tr * 0.175 + ux * gs, ly + tr * 0.105 + uy * gs,
        tr * 0.060, tr * 0.115 * blink, Ui, softWhite);
    return;
  }

  // Protium (triangle), Helium (pentagon), Beryllium (hexagon), Boron
  // (heptagon), Argon (octagon): a single neon wire frame.
  const int n = slot == 1 ? 3 : slot == 2 ? 5 : slot == 3 ? 6 : slot == 4 ? 7 : 8;
  const double rot = (n % 2) ? -Pi / 2 : -Pi / 2 + Pi / n;
  const double gr = tr * 0.61;
  Point edges[16];
  for (int i = 0; i < n; ++i) {
    const double a = rot + 2 * Pi * i / n, b = rot + 2 * Pi * (i + 1) / n;
    edges[2 * i] = {(lx + gr * std::cos(a)) * Ui, (ly + gr * std::sin(a)) * Ui};
    edges[2 * i + 1] = {(lx + gr * std::cos(b)) * Ui, (ly + gr * std::sin(b)) * Ui};
  }
  stroke(pixels, pw, ph, edges, n, std::max(1.5, tr * 0.075 * Ui), accent);
  const double gs = tr * 0.088;
  const double ey = ly + tr * 0.035 + uy * gs, sep = tr * 0.215;
  eye(pixels, pw, ph, lx - sep + ux * gs, ey, tr * 0.078, tr * 0.132 * blink, Ui, softWhite);
  eye(pixels, pw, ph, lx + sep + ux * gs, ey, tr * 0.078, tr * 0.132 * blink, Ui, softWhite);
}

inline void drawOrbBase(uint32_t* pixels, int pw, int ph, int top, double Ui, bool dark,
                        const Layout& L, double t) {
  const double maxR = L.R * 1.58;
  const int x0 = std::max(0, int(std::floor((L.cx - maxR) * Ui)));
  const int x1 = std::min(pw - 1, int(std::ceil((L.cx + maxR) * Ui)));
  const int y0 = std::max(int(top * Ui), int(std::floor((L.cy - maxR) * Ui)));
  const int y1 = std::min(ph - 1, int(std::ceil((L.cy + maxR) * Ui)));
  for (int y = y0; y <= y1; ++y) for (int x = x0; x <= x1; ++x) {
    const double dx = (x + 0.5) / Ui - L.cx, dy = (y + 0.5) / Ui - L.cy;
    const double rho = std::hypot(dx, dy);
    if (rho > maxR) continue;
    const double th = std::atan2(dy, dx);
    const double outer = L.R * wobble(th, t);
    const double ringCenter = outer - L.ringW * 0.5;
    const double glassEdge = outer - L.ringW;
    auto& dst = pixels[y * pw + x];
    // Floating halo around the ring, before glass and pets.
    const double halo = std::exp(-std::pow((rho - ringCenter) / (L.R * 0.25), 2));
    if (dark) add(dst, rgb(67, 226, 194), 0.15 * halo);
    else blend(dst, rgb(153, 224, 207), 0.34 * halo);
    if (rho >= glassEdge + 1.0) continue;
    const double cov = clamp01((glassEdge - rho) * Ui + 0.5);
    if (cov <= 0) continue;
    const double u = clamp01(rho / std::max(glassEdge, 1.0));
    uint32_t glass;
    if (dark) {
      glass = mix(rgb(13, 38, 41), rgb(4, 13, 20), std::pow(u, 1.35));
      const double hl = std::exp(-std::pow((dx + L.R * 0.28) / (L.R * 0.46), 2)
                                 -std::pow((dy + L.R * 0.45) / (L.R * 0.27), 2));
      glass = mix(glass, rgb(95, 185, 168), 0.20 * hl);
      // faint inner reflection near the bottom rim
      const double lip = std::exp(-std::pow((rho - (glassEdge - L.R * 0.045)) / (L.R * 0.030), 2));
      glass = mix(glass, rgb(72, 194, 171), 0.10 * lip * clamp01(dy / (L.R * 0.4)));
    } else {
      glass = mix(rgb(253, 255, 254), rgb(221, 243, 236), std::pow(u, 1.35));
      const double hl = std::exp(-std::pow((dx + L.R * 0.28) / (L.R * 0.46), 2)
                                 -std::pow((dy + L.R * 0.45) / (L.R * 0.27), 2));
      glass = mix(glass, rgb(255, 255, 255), 0.22 * hl);
    }
    blend(dst, glass, cov);
    // Soft dotted orbital guide inside the glass; a quiet home for plugins.
    const double orbit = glassEdge * 0.70;
    const double band = std::exp(-std::pow((rho - orbit) / (L.R * 0.008), 2));
    const double dash = 0.5 + 0.5 * std::cos(th * 18.0 + t * 0.38);
    if (band > 0.01) {
      const double a = (dark ? 0.10 : 0.17) * band * (0.25 + 0.75 * dash * dash);
      blend(dst, dark ? rgb(105, 234, 204) : rgb(25, 145, 127), a * cov);
    }
  }
}

inline void drawOrbFace(uint32_t* pixels, int pw, int ph, int top, double Ui, bool dark,
                        const Layout& L, double t, bool motion, double mouseX, double mouseY) {
  const double maxR = L.R + L.ringW + 4;
  const int x0 = std::max(0, int(std::floor((L.cx - maxR) * Ui)));
  const int x1 = std::min(pw - 1, int(std::ceil((L.cx + maxR) * Ui)));
  const int y0 = std::max(int(top * Ui), int(std::floor((L.cy - maxR) * Ui)));
  const int y1 = std::min(ph - 1, int(std::ceil((L.cy + maxR) * Ui)));
  for (int y = y0; y <= y1; ++y) for (int x = x0; x <= x1; ++x) {
    const double dx = (x + 0.5) / Ui - L.cx, dy = (y + 0.5) / Ui - L.cy;
    const double rho = std::hypot(dx, dy);
    const double th = std::atan2(dy, dx);
    const double outer = L.R * wobble(th, t);
    const double ringCenter = outer - L.ringW * 0.5;
    const double hw = L.ringW * 0.5;
    const double cov = clamp01((hw - std::abs(rho - ringCenter)) * Ui + 0.5);
    if (cov <= 0) continue;
    const double a = 0.5 + 0.5 * std::cos(th - 0.45 + t * 0.10);
    const double sheen = 0.5 + 0.5 * std::cos(th * 2.0 + t * 0.22);
    uint32_t col;
    if (dark) {
      col = mix(rgb(134, 242, 214), rgb(132, 182, 255), a);
      col = mix(col, rgb(232, 253, 247), 0.24 + 0.24 * sheen);
    } else {
      col = mix(rgb(15, 99, 92), rgb(43, 65, 120), a);
      col = mix(col, rgb(233, 253, 246), 0.12 + 0.20 * sheen);
    }
    blend(pixels[y * pw + x], col, cov);
  }
  // Eyes sit above the pets so the orb always feels like Tritium. They blink
  // and follow the pointer within the centre, just like the application icon.
  double ox = 0, oy = 0;
  if (motion && mouseX >= 0) {
    const double dx = mouseX - L.cx, dy = mouseY - L.cy;
    const double scale = 0.092 / std::max(L.R, std::hypot(dx, dy));
    ox = dx * scale * L.R; oy = dy * scale * L.R;
  }
  double blink = 1.0;
  if (motion) {
    const double p = std::fmod(t + 1.1, 5.4);
    if (p < 0.15) blink = std::max(0.15, std::abs(p - 0.075) / 0.075);
  }
  const uint32_t eyeColor = dark ? rgb(243, 255, 250) : rgb(13, 28, 33);
  const double eyeRx = L.R * 0.118, eyeRy = L.R * 0.195 * blink;
  const double eyeY = L.cy - L.R * 0.105 + oy;
  eye(pixels, pw, ph, L.cx - L.R * 0.305 + ox, eyeY, eyeRx, eyeRy, Ui, eyeColor);
  eye(pixels, pw, ph, L.cx + L.R * 0.305 + ox, eyeY, eyeRx, eyeRy, Ui, eyeColor);
}

inline void draw(State& state, uint32_t* pixels, int pw, int ph, int w, int h, int top,
                 double Ui, bool dark, bool motion, double t, double mouseX, double mouseY,
                 const Mask& attached) {
  if (!pixels) return;
  const Layout L = layout(w, h, top);
  const uint32_t mask = maskOf(attached);
  update(state, L, mask, motion, t);
  drawOrbBase(pixels, pw, ph, top, Ui, dark, L, t);
  // Draw the face before the pets so a pet bouncing across the centre stays
  // whole and readable; at rest the ring positions keep every eye clear.
  drawOrbFace(pixels, pw, ph, top, Ui, dark, L, t, motion, mouseX, mouseY);
  for (int slot = 0; slot < PetCount; ++slot) {
    if (!(mask & (1u << slot))) continue;
    double gx = state.x[slot], gy = state.y[slot];
    // Keep a late-integration pet safely inside when limited by rounding.
    const double dx = gx - L.cx, dy = gy - L.cy, d = std::hypot(dx, dy);
    if (d > L.limit) { gx = L.cx + dx / d * L.limit; gy = L.cy + dy / d * L.limit; }
    drawPet(pixels, pw, ph, slot, gx, gy, L.tokenR, Ui, dark, motion, t, mouseX, mouseY);
  }
}

} // namespace HomeScene
