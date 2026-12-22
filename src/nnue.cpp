#include "nnue.h"
#include "bitboard.h"
#include "incbin.h"
#include "position.h"
#include "util.h"

#include <iostream>
#include <fstream>
#include <vector>

#if defined(__APPLE__)
// Mach-O section syntax; the upstream INCBIN Apple branch emits invalid directives.
#define TRITIUM_INCBIN_STR1(x) #x
#define TRITIUM_INCBIN_STR(x) TRITIUM_INCBIN_STR1(x)
extern const unsigned char gEmbeddedNNUEData[];
__asm__(
  ".section __DATA,__const\n"
  ".globl _gEmbeddedNNUEData\n"
  ".p2align 6\n"
  "_gEmbeddedNNUEData:\n"
  ".incbin \"" TRITIUM_INCBIN_STR(EvalFile) "\"\n"
);
#undef TRITIUM_INCBIN_STR
#undef TRITIUM_INCBIN_STR1
#else
INCBIN(EmbeddedNNUE, EvalFile);
#endif

#define AsVecI(x) *(VecI*)(&x)
#define AsVecF(x) *(VecF*)(&x)

namespace NNUE {

  constexpr int FloatInVec = sizeof(VecI) / sizeof(float);
  constexpr int I16InVec = sizeof(VecI) / sizeof(int16_t);
  constexpr int I8InVec = sizeof(VecI) / sizeof(int8_t);

  constexpr int FtShift = 9;

  struct Net {
    alignas(64) int16_t FeatureWeights[KingBuckets][2][6][64][L1];
    alignas(64) int16_t FeatureBiases[L1];

    union {
      alignas(64) int8_t L1Weights[OutputBuckets][L1][L2];
      alignas(64) int8_t L1WeightsAlt[OutputBuckets][L1 * L2];
    }; 
    alignas(64) float L1Biases[OutputBuckets][L2];

    alignas(64) float L2Weights[OutputBuckets][L2 * 2][L3];
    alignas(64) float L2Biases[OutputBuckets][L3];

    alignas(64) float L3Weights[OutputBuckets][L3];
    alignas(64) float L3Biases[OutputBuckets];
  };

  Net* Weights;

  // For every possible uint16 number, store the count of active bits,
  // and the index of each active bit
  alignas(Alignment) uint16_t nnzTable[256][8];


  bool needRefresh(Color side, Square oldKing, Square newKing) {
    // Crossed half?
    if ((oldKing & 0b100) != (newKing & 0b100))
      return true;

    return   KingBucketsScheme[relative_square(side, oldKing)]
          != KingBucketsScheme[relative_square(side, newKing)];
  }

  inline VecI* featureAddress(Square kingSq, Color side, Piece pc, Square sq) {
    if (kingSq & 0b100)
      sq = Square(sq ^ 7);

    return (VecI*) Weights->FeatureWeights
            [KingBucketsScheme[relative_square(side, kingSq)]]
            [side != piece_color(pc)]
            [piece_type(pc)-1]
            [relative_square(side, sq)];
  }

  template <int InputSize>
  inline void multiAdd(VecI* output, VecI* input, VecI* add0){
    for (int i = 0; i < InputSize / I16InVec; ++i)
      output[i] = addEpi16(input[i], add0[i]);
  }

  template <int InputSize>
  inline void multiSub(VecI* output, VecI* input, VecI* sub0){
    for (int i = 0; i < InputSize / I16InVec; ++i)
      output[i] = subEpi16(input[i], sub0[i]);
  }

  template <int InputSize>
  inline void multiAddAdd(VecI* output, VecI* input, VecI* add0, VecI* add1){
    for (int i = 0; i < InputSize / I16InVec; ++i)
      output[i] = addEpi16(input[i], addEpi16(add0[i], add1[i]));
  }

  template <int InputSize>
  inline void multiSubAdd(VecI* output, VecI* input, VecI* sub0, VecI* add0) {
    for (int i = 0; i < InputSize / I16InVec; ++i)
      output[i] = subEpi16(addEpi16(input[i], add0[i]), sub0[i]);
  }

  template <int InputSize>
  inline void multiSubAddSub(VecI* output, VecI* input, VecI* sub0, VecI* add0, VecI* sub1) {
    for (int i = 0; i < InputSize / I16InVec; ++i)
      output[i] = subEpi16(addEpi16(input[i], add0[i]), addEpi16(sub0[i], sub1[i]));
  }

  template <int InputSize>
  inline void multiSubAddSubAdd(VecI* output, VecI* input, VecI* sub0, VecI* add0, VecI* sub1, VecI* add1) {
    for (int i = 0; i < InputSize / I16InVec; ++i)
      output[i] = addEpi16(input[i], subEpi16(addEpi16(add0[i], add1[i]), addEpi16(sub0[i], sub1[i])));
  }

  void Accumulator::addPiece(Square kingSq, Color side, Piece pc, Square sq) {
    multiAdd<L1>((VecI*) colors[side], (VecI*) colors[side], featureAddress(kingSq, side, pc, sq));
  }

  void Accumulator::movePiece(Square kingSq, Color side, Piece pc, Square from, Square to) {
    multiSubAdd<L1>((VecI*) colors[side], (VecI*) colors[side],
     featureAddress(kingSq, side, pc, from), featureAddress(kingSq, side, pc, to));
  }

  void Accumulator::removePiece(Square kingSq, Color side, Piece pc, Square sq) {
    multiSub<L1>((VecI*) colors[side], (VecI*) colors[side], featureAddress(kingSq, side, pc, sq));
  }

  void Accumulator::doUpdates(Square kingSq, Color side, Accumulator& input) {
    DirtyPieces dp = this->dirtyPieces;
    if (dp.type == DirtyPieces::CASTLING) 
    {
      multiSubAddSubAdd<L1>((VecI*) colors[side], (VecI*) input.colors[side], 
        featureAddress(kingSq, side, dp.sub0.pc, dp.sub0.sq),
        featureAddress(kingSq, side, dp.add0.pc, dp.add0.sq),
        featureAddress(kingSq, side, dp.sub1.pc, dp.sub1.sq),
        featureAddress(kingSq, side, dp.add1.pc, dp.add1.sq));
    } else if (dp.type == DirtyPieces::CAPTURE) 
    { 
      multiSubAddSub<L1>((VecI*) colors[side], (VecI*) input.colors[side], 
        featureAddress(kingSq, side, dp.sub0.pc, dp.sub0.sq),
        featureAddress(kingSq, side, dp.add0.pc, dp.add0.sq),
        featureAddress(kingSq, side, dp.sub1.pc, dp.sub1.sq));
    } else
    {
      multiSubAdd<L1>((VecI*) colors[side], (VecI*) input.colors[side], 
        featureAddress(kingSq, side, dp.sub0.pc, dp.sub0.sq),
        featureAddress(kingSq, side, dp.add0.pc, dp.add0.sq));
    }
    updated[side] = true;
  }

  void Accumulator::reset(Color side) {
    memcpy(colors[side], Weights->FeatureBiases, sizeof(Weights->FeatureBiases));
  }

  void Accumulator::refresh(Position& pos, Color side) {
    reset(side);
    const Square kingSq = pos.kingSquare(side);
    Bitboard occupied = pos.pieces();
    while (occupied) {
      const Square sq = popLsb(occupied);
      addPiece(kingSq, side, pos.board[sq], sq);
    }
    updated[side] = true;
  }

  void FinnyEntry::reset() {
    memset(byColorBB, 0, sizeof(byColorBB));
    memset(byPieceBB, 0, sizeof(byPieceBB));
    acc.reset(WHITE);
    acc.reset(BLACK);
  }

  static void installWeights(Net* rawContent) {
    if (!Weights)
      Weights = (Net*) Util::allocAlign(sizeof(Net));

    // dpbusd preprocessing:
    memcpy(Weights, rawContent, sizeof(Net));
    for (int bucket = 0; bucket < OutputBuckets; bucket++)
      for (int i = 0; i < L1; i += 4)
        for (int j = 0; j < L2; ++j)
          for (int k = 0; k < 4; k ++)
            Weights->L1WeightsAlt[bucket][i * L2
            + j * 4
            + k] = rawContent->L1Weights[bucket][i + k][j];
    // Init NNZ table
    memset(nnzTable, 0, sizeof(nnzTable));
    for (int i = 0; i < 256; i++) {
      int j = 0;
      Bitboard bits = i;
      while (bits)
        nnzTable[i][j++] = popLsb(bits);
    }
    
    // Transpose weights so that we don't need to permute after packus, because
    // it interleaves each 128 block from a and each 128 block from b, alternately.
    // Instead we want it to concatenate a and b

    constexpr int weightsPerBlock = sizeof(Simd128) / sizeof(int16_t);
    constexpr int NumRegs = sizeof(VecI) / 8;
    Simd128 regs[NumRegs];

    Simd128* ftWeights = (Simd128*) Weights->FeatureWeights;
    Simd128* ftBiases = (Simd128*) Weights->FeatureBiases;

    for (int i = 0; i < KingBuckets * 768 * L1 / weightsPerBlock; i += NumRegs) {
      for (int j = 0; j < NumRegs; j++)
            regs[j] = ftWeights[i + j];

        for (int j = 0; j < NumRegs; j++)
            ftWeights[i + j] = regs[PackusOrder[j]];
    }

    for (int i = 0; i < L1 / weightsPerBlock; i += NumRegs) {
      for (int j = 0; j < NumRegs; j++)
            regs[j] = ftBiases[i + j];

        for (int j = 0; j < NumRegs; j++)
            ftBiases[i + j] = regs[PackusOrder[j]];
    }
  }

  bool loadWeights(const std::string& evalFile) {
    static_assert(sizeof(Net) == 30905920, "unexpected NNUE file layout");

    Net* rawContent = new Net();
    if (evalFile.empty()) {
      memcpy(rawContent, gEmbeddedNNUEData, sizeof(Net));
    } else {
      std::ifstream file(evalFile, std::ios::binary | std::ios::ate);
      if (!file) {
        std::cout << "info string EvalFile failed: cannot open " << evalFile << std::endl;
        delete rawContent;
        return false;
      }
      const auto size = file.tellg();
      if (size != static_cast<std::streamoff>(sizeof(Net))) {
        std::cout << "info string EvalFile failed: expected " << sizeof(Net)
                  << " bytes, got " << size << " (" << evalFile << ")" << std::endl;
        delete rawContent;
        return false;
      }
      file.seekg(0, std::ios::beg);
      if (!file.read(reinterpret_cast<char*>(rawContent), sizeof(Net))) {
        std::cout << "info string EvalFile failed: could not read " << evalFile << std::endl;
        delete rawContent;
        return false;
      }
      file.close();
      std::cout << "info string EvalFile loaded " << evalFile << std::endl;
    }
    installWeights(rawContent);
    delete rawContent;
    return true;
  }

  Score evaluate(Position& pos, Accumulator& accumulator) {

    constexpr int divisor = (32 + OutputBuckets - 1) / OutputBuckets;
    int bucket = (BitCount(pos.pieces()) - 2) / divisor;

    VecF vecfZero = setzeroPs();
    VecF vecfOne = set1Ps(1.0f);
    VecI veciZero = setzeroSi();
    VecI veciOne = set1Epi16(NetworkQA);

    // L1 propagation is int8 -> float, so we multiply 4 ft outputs at a time
    uint16_t nnzIndexes[L1 / 4];
    int nnzCount = 0;
    uint16_t nnzBase = 0;

    alignas(Alignment) uint8_t ftOut[L1];
    alignas(Alignment) float l1Out[L2 * 2];
    alignas(Alignment) float l2Out[L3];
    float l3Out;

    constexpr float L1Mul = 1.0f / float(NetworkQA * NetworkQA * NetworkQB >> FtShift);
    VecF L1MulVec = set1Ps(L1Mul);

    // activate FT
    for (int them = 0; them <= 1; ++them) 
    {
      int16_t* acc = accumulator.colors[pos.sideToMove ^ them];
      for (int i = 0; i < L1 / 2; i += I8InVec) 
      {
        VecI c0 = minEpi16(maxEpi16(AsVecI(acc[i]), veciZero), veciOne);
        VecI c1 = minEpi16(AsVecI(acc[i + L1/2]), veciOne);

        VecI d0 = minEpi16(maxEpi16(AsVecI(acc[i + I16InVec]), veciZero), veciOne);
        VecI d1 = minEpi16(AsVecI(acc[i + L1/2 + I16InVec]), veciOne);

        VecI cProd = mulhiEpi16(slliEpi16(c0, 16 - FtShift), c1);
        VecI dProd = mulhiEpi16(slliEpi16(d0, 16 - FtShift), d1);

        VecI packed = packusEpi16(cProd, dProd);
        AsVecI(ftOut[them * L1 / 2 + i]) = packed;

        // A bit mask where each bit is 1 if the xth int32 in the product is > 0.
        uint16_t nnzMask = getNnzMask(packed);
        for (int bit = 0; bit < FloatInVec; ++bit)
          if (nnzMask & (1u << bit)) nnzIndexes[nnzCount++] = uint16_t(nnzBase + bit);
        nnzBase += uint16_t(FloatInVec);
      }
    }

    { // propagate l1

      alignas(Alignment) int32_t sums[L2];
      memset(sums, 0, sizeof(sums));

      for (int i = 0; i < nnzCount; i++) {
        int l1in = nnzIndexes[i]*4;
        VecI vecFtOut = set1Epi32( *(uint32_t*)(ftOut + l1in) );
        for (int j = 0; j < L2; j += FloatInVec) {
          VecI vecWeight = AsVecI(Weights->L1Weights[bucket][l1in + j/4]);
          AsVecI(sums[j]) = dpbusdEpi32(AsVecI(sums[j]), vecFtOut, vecWeight);
        }
      }

      for (int i = 0; i < L2; i += FloatInVec) {
        VecF vecBias = AsVecF(Weights->L1Biases[bucket][i]);
        VecF prod = mulAddPs(castEpi32ToPs(AsVecI(sums[i])), L1MulVec, vecBias);
        VecF squared = mulPs(prod, prod);

        AsVecF(l1Out[i]) = minPs(maxPs(prod, vecfZero), vecfOne);
        AsVecF(l1Out[i + L2]) = minPs(squared, vecfOne);
      }
    }

    constexpr int Chunks = 64 / sizeof(VecF);

    { // propagate l2
      alignas(Alignment) float sums[L3];
      memcpy(sums, Weights->L2Biases[bucket], sizeof(sums));

      for (int i = 0; i < L2 * 2; ++i) {
        VecF vecL1Out = set1Ps(l1Out[i]);
        for (int j = 0; j < L3; j += FloatInVec)
          AsVecF(sums[j]) = mulAddPs(AsVecF(Weights->L2Weights[bucket][i][j]), vecL1Out, AsVecF(sums[j]));
      }

      for (int i = 0; i < L3; i += FloatInVec)
        AsVecF(l2Out[i]) = minPs(maxPs(AsVecF(sums[i]), vecfZero), vecfOne);
    }

    { // propagate l3
      VecF sums[Chunks];
      for (int j = 0; j < Chunks; j++)
        sums[j] = vecfZero;
      for (int i = 0; i < L3; i += FloatInVec * Chunks) {
        for (int j = 0; j < Chunks; j++)
          sums[j] = mulAddPs(AsVecF(l2Out[i + j * FloatInVec]), AsVecF( Weights->L3Weights[bucket][i + j * FloatInVec]), sums[j]);
      }
      
      VecF l3Sum = sums[0];
      for (int j = 1; j < Chunks; j++) l3Sum = addPs(l3Sum, sums[j]);
      l3Out = Weights->L3Biases[bucket] + reduceAddPs(l3Sum);
    }

    return l3Out * NetworkScale;
  }

}
