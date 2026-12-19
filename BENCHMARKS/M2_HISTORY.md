# M2 history boundary review at 35fd4c5

Astra reviewed the FEN validation and draw tests for issue #32. Counting
digits alone allowed values too large for signed clock arithmetic. The
search root indexed a 120-entry table with the full counter. Search also
copied the complete reversible game into a stack with room for 100 prior
keys plus MAX_PLY search keys.

Keep the newest 100 keys. Earlier positions cannot affect a non-root search
line before the existing fifty-move draw test, and a pawn move or capture
resets the clock. Preserve the position counters. Saturate only the table
bucket and evaluation scaling at 100. Reject UCI counters above INT_MAX / 4
to leave space for ply conversion and increments. This change keeps the
existing claim policy and allows analysis after the threshold.

Run node tools/history_gate.mjs ./Tritium. The original validator accepted
the first oversized field. With the fix the gate rejects all three large
counter cases and completes searches at clocks 119, 120, 150 and after
256 reversible plies, followed by a fresh search. CI repeats the test with
ASan and UBSan. Local Windows AVX2 GCC -O2 with net87perm.bin passed make
test, interactive core gate (110 positions), 24 differential cases at depth
two seed 1, and bench (3,125,283 nodes). No playing-strength inference.

Separate checks remain for FEN board consistency and direct game-record
callers that bypass the UCI validator.
