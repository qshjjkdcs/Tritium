#pragma once
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

// C ABI intended for Swift/Objective-C++ embedding of the Tritium core.
// Call tritium_mobile_init once before any other function. Returns 1 on success.
int tritium_mobile_init(void);

// All functions use one engine thread; caller must serialize calls.
// Invalid FEN returns the engine's SCORE_NONE sentinel (32002) for evaluate.
int32_t tritium_mobile_evaluate_fen(const char* fen);

// Fixed-depth search. Returns 1 on success. Optional out-parameters may be NULL.
// `best_move` is the engine's packed Move integer; expose a coordinate helper in
// the Swift wrapper later if needed.
int tritium_mobile_search_fen(const char* fen, int depth,
                              uint64_t* out_nodes, int32_t* out_best_move);

// Clear transposition-table state so independent searches/tests start cold.
void tritium_mobile_reset_search_state(void);

#ifdef __cplusplus
}
#endif
