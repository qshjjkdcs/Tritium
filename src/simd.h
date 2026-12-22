#pragma once

#include <algorithm>
#include <cstdint>
#if defined(_M_X64) || defined(__x86_64__) || defined(__i386__)
#include <immintrin.h>
#elif defined(__aarch64__)
#include <arm_neon.h>
#endif

namespace SIMD {

#if defined(__AVX512F__) && defined(__AVX512BW__)

  using VecI = __m512i;
  using VecF = __m512;
  using Simd128 = __m128i;

  constexpr int PackusOrder[8] = {0, 2, 4, 6, 1, 3, 5, 7};

  inline VecI addEpi16(VecI x, VecI y) { return _mm512_add_epi16(x, y); }

  inline VecI addEpi32(VecI x, VecI y) { return _mm512_add_epi32(x, y); }

  inline VecF addPs(VecF x, VecF y) { return _mm512_add_ps(x, y); }

  inline VecI subEpi16(VecI x, VecI y) { return _mm512_sub_epi16(x, y); }

  inline VecI minEpi16(VecI x, VecI y) { return _mm512_min_epi16(x, y); }

  inline VecI maxEpi16(VecI x, VecI y) { return _mm512_max_epi16(x, y); }

  inline VecI mulloEpi16(VecI x, VecI y) { return _mm512_mullo_epi16(x, y); }

  inline VecI maddEpi16(VecI x, VecI y) { return _mm512_madd_epi16(x, y); }

  inline VecI set1Epi16(int16_t x) { return _mm512_set1_epi16(x); }

  inline VecI set1Epi32(int x) { return _mm512_set1_epi32(x); }

  inline VecI setzeroSi() { return _mm512_setzero_si512(); }

  inline VecI maddubsEpi16(VecI x, VecI y) { return _mm512_maddubs_epi16(x, y); }

  inline VecI slliEpi16(VecI x, int y) { return _mm512_slli_epi16(x, y); }

  inline VecI mulhiEpi16(VecI x, VecI y) { return _mm512_mulhi_epi16(x, y); }

  inline VecI packusEpi16(VecI x, VecI y) { return _mm512_packus_epi16(x, y); }

  inline uint16_t getNnzMask(VecI x) { return _mm512_cmpgt_epi32_mask(x, _mm512_setzero_si512()); }

  inline VecF setzeroPs() { return _mm512_setzero_ps(); }

  inline VecF set1Ps(float x) { return _mm512_set1_ps(x); }

  inline VecF minPs(VecF x, VecF y) { return _mm512_min_ps(x, y); }
  
  inline VecF maxPs(VecF x, VecF y) { return _mm512_max_ps(x, y); }

  inline VecF mulPs(VecF x, VecF y) { return _mm512_mul_ps(x, y); }

  inline VecF mulAddPs(VecF x, VecF y, VecF z) { return _mm512_fmadd_ps(x, y, z); }

  inline VecF castEpi32ToPs(VecI x) { return _mm512_cvtepi32_ps(x); }

  inline float reduceAddPs(VecF vec) {
    return _mm512_reduce_add_ps(vec);
  }

#elif defined(__AVX2__)

  using VecI = __m256i;
  using VecF = __m256;
  using Simd128 = __m128i;

  constexpr int PackusOrder[4] = {0, 2, 1, 3};

  inline VecI addEpi16(VecI x, VecI y) { return _mm256_add_epi16(x, y); }

  inline VecI addEpi32(VecI x, VecI y) { return _mm256_add_epi32(x, y); }

  inline VecF addPs(VecF x, VecF y) { return _mm256_add_ps(x, y); }

  inline VecI subEpi16(VecI x, VecI y) { return _mm256_sub_epi16(x, y); }

  inline VecI minEpi16(VecI x, VecI y) { return _mm256_min_epi16(x, y); }

  inline VecI maxEpi16(VecI x, VecI y) { return _mm256_max_epi16(x, y); }

  inline VecI mulloEpi16(VecI x, VecI y) { return _mm256_mullo_epi16(x, y); }

  inline VecI maddEpi16(VecI x, VecI y) { return _mm256_madd_epi16(x, y); }

  inline VecI set1Epi16(int16_t x) { return _mm256_set1_epi16(x); }

  inline VecI set1Epi32(int x) { return _mm256_set1_epi32(x); }

  inline VecI setzeroSi() { return _mm256_setzero_si256(); }

  inline VecI maddubsEpi16(VecI x, VecI y) { return _mm256_maddubs_epi16(x, y); }

  inline VecI slliEpi16(VecI x, int y) { return _mm256_slli_epi16(x, y); }

  inline VecI mulhiEpi16(VecI x, VecI y) { return _mm256_mulhi_epi16(x, y); }

  inline VecI packusEpi16(VecI x, VecI y) { return _mm256_packus_epi16(x, y); }

  inline uint8_t getNnzMask(VecI x) {
    return _mm256_movemask_ps(_mm256_castsi256_ps(
              _mm256_cmpgt_epi32(x, _mm256_setzero_si256())));
  }

  inline VecF setzeroPs() { return _mm256_setzero_ps(); }

  inline VecF set1Ps(float x) { return _mm256_set1_ps(x); }

  inline VecF minPs(VecF x, VecF y) { return _mm256_min_ps(x, y); }
  
  inline VecF maxPs(VecF x, VecF y) { return _mm256_max_ps(x, y); }

  inline VecF mulPs(VecF x, VecF y) { return _mm256_mul_ps(x, y); }

  inline VecF mulAddPs(VecF x, VecF y, VecF z) { return _mm256_fmadd_ps(x, y, z); }

  inline VecF castEpi32ToPs(VecI x) { return _mm256_cvtepi32_ps(x); }

  inline float reduceAddPs(VecF vec) {
    __m128 sum_128 = _mm_add_ps(_mm256_castps256_ps128(vec), _mm256_extractf128_ps(vec, 1));

    __m128 upper_64 = _mm_movehl_ps(sum_128, sum_128);
    __m128 sum_64 = _mm_add_ps(sum_128, upper_64);

    __m128 upper_32 = _mm_shuffle_ps(sum_64, sum_64, 1);
    __m128 sum_32 = _mm_add_ss(sum_64, upper_32);

    return _mm_cvtss_f32(sum_32);
  }

#elif defined(__aarch64__)

  using VecI = int16x8_t;
  using VecF = float32x4_t;
  using Simd128 = int16x8_t;

  // NEON packus concatenates its operands; no 128-bit lane interleave to undo.
  constexpr int PackusOrder[2] = {1, 0};

  inline VecI addEpi16(VecI x, VecI y) { return vaddq_s16(x, y); }
  inline VecI addEpi32(VecI x, VecI y) {
    return vreinterpretq_s16_s32(vaddq_s32(vreinterpretq_s32_s16(x), vreinterpretq_s32_s16(y)));
  }
  inline VecF addPs(VecF x, VecF y) { return vaddq_f32(x, y); }
  inline VecI subEpi16(VecI x, VecI y) { return vsubq_s16(x, y); }
  inline VecI minEpi16(VecI x, VecI y) { return vminq_s16(x, y); }
  inline VecI maxEpi16(VecI x, VecI y) { return vmaxq_s16(x, y); }
  inline VecI mulloEpi16(VecI x, VecI y) { return vmulq_s16(x, y); }
  inline VecI maddEpi16(VecI x, VecI y) {
    int32x4_t lo = vmull_s16(vget_low_s16(x), vget_low_s16(y));
    int32x4_t hi = vmull_s16(vget_high_s16(x), vget_high_s16(y));
    return vreinterpretq_s16_s32(vpaddq_s32(lo, hi));
  }
  inline VecI set1Epi16(int16_t x) { return vdupq_n_s16(x); }
  inline VecI set1Epi32(int x) { return vreinterpretq_s16_s32(vdupq_n_s32(x)); }
  inline VecI setzeroSi() { return vdupq_n_s16(0); }
  inline VecI maddubsEpi16(VecI x, VecI y) {
    alignas(16) uint8_t xb[16];
    alignas(16) int8_t yb[16];
    vst1q_u8(xb, vreinterpretq_u8_s16(x));
    vst1q_s8(yb, vreinterpretq_s8_s16(y));
    int16_t out[8];
    for (int i = 0; i < 8; ++i) {
      int sum = int(xb[2 * i]) * int(yb[2 * i]) + int(xb[2 * i + 1]) * int(yb[2 * i + 1]);
      out[i] = int16_t(std::max(-32768, std::min(32767, sum)));
    }
    return vld1q_s16(out);
  }
  inline VecI slliEpi16(VecI x, int y) { return vshlq_s16(x, vdupq_n_s16(int16_t(y))); }
  inline VecI mulhiEpi16(VecI x, VecI y) {
    int32x4_t lo = vmull_s16(vget_low_s16(x), vget_low_s16(y));
    int32x4_t hi = vmull_s16(vget_high_s16(x), vget_high_s16(y));
    return vcombine_s16(vshrn_n_s32(lo, 16), vshrn_n_s32(hi, 16));
  }
  inline VecI packusEpi16(VecI x, VecI y) {
    return vreinterpretq_s16_u8(vcombine_u8(vqmovun_s16(x), vqmovun_s16(y)));
  }
  inline uint16_t getNnzMask(VecI x) {
    uint32_t words[4];
    vst1q_u32(words, vreinterpretq_u32_s16(x));
    uint16_t mask = 0;
    for (int i = 0; i < 4; ++i) if (words[i] != 0) mask |= uint16_t(1u << i);
    return mask;
  }
  inline VecF setzeroPs() { return vdupq_n_f32(0.0f); }
  inline VecF set1Ps(float x) { return vdupq_n_f32(x); }
  inline VecF minPs(VecF x, VecF y) { return vminq_f32(x, y); }
  inline VecF maxPs(VecF x, VecF y) { return vmaxq_f32(x, y); }
  inline VecF mulPs(VecF x, VecF y) { return vmulq_f32(x, y); }
  inline VecF mulAddPs(VecF x, VecF y, VecF z) { return vfmaq_f32(z, x, y); }
  inline VecF castEpi32ToPs(VecI x) { return vcvtq_f32_s32(vreinterpretq_s32_s16(x)); }
  inline float reduceAddPs(VecF vec) { return vaddvq_f32(vec); }

#endif

  constexpr int Alignment = sizeof(VecI);

  inline VecI dpbusdEpi32(VecI sum, VecI x, VecI y) {
    VecI prod16 = maddubsEpi16(x, y);
    VecI prod32 = maddEpi16(prod16, set1Epi16(1));
    return addEpi32(sum, prod32);
  }

}
