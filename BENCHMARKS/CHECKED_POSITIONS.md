# Checked position loading for UCI and opponent records

Astra review of 35fd4c5, issue #37. The field syntax check accepted
`4k3/8/8/8/8/8/8/4K3 w K - 0 1`. Depth-two perft listed e1g1 despite
the missing rook and counted 28 nodes. The game recorder and prediction
scorer also loaded external positions directly.

After initializing bitboards, position tables and Zobrist keys, use
tryLoadFen for external standard chess positions. It normalizes whitespace
and optional counters, checks board consistency, and commits only on success.
Keep setToFen for trusted internal positions. A rejected FEN leaves the
previous UCI board and history intact. Clients must handle the invalid fen
diagnostic before requesting search. Invalid replay starts return -1 without
updating a profile. PredictionMetrics.invalidPositions counts excluded FENs
separately from valid positions without predictions.

A castling right requires the matching king and rook, even if the path
is blocked. A double push may have no adjacent capturer. The loader checks
the target, vacated square, pawn, side and clock before accepting that case.
These checks do not prove complete move history or promotion reachability.
The long replay and search clock bounds in PR #33 remain separately required.

Windows AVX2 GCC -O2, net87perm.bin. The new interactive check failed first
on missing-rook castling. After the fix make test, eight holdout tests,
110 core positions, 120 malformed commands and 64 chess.js differential
positions (seed 1, depth two) passed. Bench stayed at 3,125,283 nodes.
No search strength or prediction quality claim.
