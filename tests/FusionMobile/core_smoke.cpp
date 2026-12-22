// Headless portability smoke test for the Tritium core intended for iOS embedding.
#include "bitboard.h"
#include "cuckoo.h"
#include "nnue.h"
#include "position.h"
#include "search.h"
#include "threads.h"
#include "tt.h"
#include "uci.h"
#include "zobrist.h"
#include <cstring>
#include <iostream>

#if defined(__aarch64__)
static void checkSimd(bool ok, const char* name, int t) {
  if (!ok) std::cerr << "SIMD FAIL " << name << " case=" << t << "\n";
}
static void runSimdSelfTests() {
  uint32_t state = 0x12345678u;
  auto rnd = [&]() { state = state * 1664525u + 1013904223u; return state; };
  for (int t = 0; t < 64; ++t) {
    int16_t a[8], b[8], out16[8], exp16[8];
    uint8_t xb[16], pout[16];
    int8_t yb[16];
    int32_t sum[4], out32[4], exp32[4];
    for (int i = 0; i < 8; ++i) { a[i] = int16_t(rnd()); b[i] = int16_t(rnd()); }
    VecI va = vld1q_s16(a), vb = vld1q_s16(b);
    vst1q_s32(out32, vreinterpretq_s32_s16(maddEpi16(va, vb)));
    for (int i = 0; i < 4; ++i) exp32[i] = int32_t(a[2*i])*int32_t(b[2*i]) + int32_t(a[2*i+1])*int32_t(b[2*i+1]);
    checkSimd(std::memcmp(out32, exp32, 16) == 0, "madd", t);
    vst1q_s16(out16, mulhiEpi16(va, vb));
    for (int i = 0; i < 8; ++i) exp16[i] = int16_t((int32_t(a[i])*int32_t(b[i])) >> 16);
    checkSimd(std::memcmp(out16, exp16, 16) == 0, "mulhi", t);
    alignas(16) uint8_t expu[16];
    for (int i = 0; i < 8; ++i) {
      int av = int16_t(rnd()), bv = int16_t(rnd());
      a[i] = int16_t(av); b[i] = int16_t(bv);
      int cv = av < 0 ? 0 : av > 255 ? 255 : av;
      int dv = bv < 0 ? 0 : bv > 255 ? 255 : bv;
      expu[i] = uint8_t(cv); expu[i + 8] = uint8_t(dv);
    }
    va = vld1q_s16(a); vb = vld1q_s16(b);
    vst1q_u8(pout, vreinterpretq_u8_s16(packusEpi16(va, vb)));
    checkSimd(std::memcmp(pout, expu, 16) == 0, "packus", t);
    for (int i = 0; i < 16; ++i) { xb[i] = uint8_t(rnd() % 256); yb[i] = int8_t(rnd() % 256); }
    int16_t expMub[8], gotMub[8];
    for (int i = 0; i < 8; ++i) {
      int sv = int(xb[2*i])*int(yb[2*i]) + int(xb[2*i+1])*int(yb[2*i+1]);
      expMub[i] = int16_t(std::max(-32768, std::min(32767, sv)));
    }
    va = vld1q_s16(reinterpret_cast<int16_t*>(xb));
    vb = vld1q_s16(reinterpret_cast<int16_t*>(yb));
    vst1q_s16(gotMub, maddubsEpi16(va, vb));
    checkSimd(std::memcmp(gotMub, expMub, 16) == 0, "maddubs", t);
    if (t == 0) {
      std::cerr << "maddubs0 x"; for (int i=0;i<16;++i) std::cerr << " " << int(xb[i]);
      std::cerr << " y"; for (int i=0;i<16;++i) std::cerr << " " << int(yb[i]);
      std::cerr << " got"; for (int i=0;i<8;++i) std::cerr << " " << gotMub[i];
      std::cerr << " exp"; for (int i=0;i<8;++i) std::cerr << " " << expMub[i];
      std::cerr << "\n";
    }
    for (int i = 0; i < 4; ++i) { sum[i] = int32_t(rnd()); exp32[i] = sum[i]; out32[i] = sum[i]; }
    for (int i = 0; i < 16; ++i) exp32[i/4] += int(xb[i])*int(yb[i]);
    va = vld1q_s16(reinterpret_cast<int16_t*>(xb));
    vb = vld1q_s16(reinterpret_cast<int16_t*>(yb));
    VecI vs = vld1q_s16(reinterpret_cast<int16_t*>(sum));
    vst1q_s32(out32, vreinterpretq_s32_s16(dpbusdEpi32(vs, va, vb)));
    checkSimd(std::memcmp(out32, exp32, 16) == 0, "dpbusd", t);
    if (t == 0) {
      std::cerr << "dpbusd0 sum"; for (int i=0;i<4;++i) std::cerr << " " << sum[i];
      std::cerr << " got"; for (int i=0;i<4;++i) std::cerr << " " << out32[i];
      std::cerr << " exp"; for (int i=0;i<4;++i) std::cerr << " " << exp32[i];
      std::cerr << "\n";
    }
  }
}
#endif

int main() {
  Zobrist::init();
  Bitboards::init();
  positionInit();
  Cuckoo::init();
  Search::init();
  UCI::init();
  Threads::setThreadCount(1);
  TT::resize(16);
  NNUE::loadWeights();
#if defined(__aarch64__)
  runSimdSelfTests();
#endif
  Position pos;
  if (!tryLoadFen(pos, "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")) return 2;
  std::cout << "FusionMobile core smoke: FEN ok, key=" << pos.key << "\n";
  NNUE::Accumulator acc;
  acc.refresh(pos, WHITE);
  acc.refresh(pos, BLACK);
  std::cout << "staticEval=" << NNUE::evaluate(pos, acc) << "\n";
  Search::Settings settings;
  settings.position = pos;
  settings.depth = 4;
  settings.startTime = timeMillis();
  Move best = 0;
  settings.selectedMove = &best;
  TT::nextSearch();
  Threads::startSearch(settings);
  Threads::waitForSearch();
  std::cout << "depth4 best=" << best << " nodes=" << settings.nodes
            << " totalNodes=" << Threads::totalNodes() << "\n";
  return 0;
}
