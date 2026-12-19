# M3 evaluator selection benchmark

Astra, issue #43. At 35fd4c5, the engine advertised ModularEval as a
string despite its documented checkbox contract. Each static evaluation
looked up a key in the case-insensitive UCI options map and copied its
value, including when the option was off.

The controller now takes one snapshot before waking the workers. Each
worker uses a boolean until the next search. Nonzero contempt retains the
conventional path. The optional evaluator still rebuilds its accumulator
so it remains an independent check on incremental NNUE. Sharing the
incremental accumulator would reduce that independence.

## Reproduction

Use the same WinLibs GCC 16.2.0 build for both trees on Windows, AMD Ryzen
AI 9 HX 370, one thread, 64 MiB hash, default options. Build in clean
worktrees with the same net87perm.bin, SHA-256
26cc34cc2f8df06d2c0c0cc0c2fade6cd354326c5c73e363fa6284d3e3362b16.

    mingw32-make -j4 nopgo build=avx2 EVALFILE=net87perm.bin OPTIMIZE=-O2
    ./Tritium.exe bench

Use a fresh process for each run. Warm each binary once. Alternate which
runs first across six pairs. Check the full bestmove sequence and total
nodes before comparing engine-reported nodes per second.

| First | 35fd4c5 NPS | Snapshot NPS |
| --- | ---: | ---: |
| Baseline | 1766694 | 1991894 |
| Snapshot | 1786897 | 2004671 |
| Baseline | 1771702 | 1989359 |
| Snapshot | 1783837 | 1976776 |
| Baseline | 1787919 | 2007246 |
| Snapshot | 1745968 | 1981790 |

All runs agreed on 28 best moves and 3,125,283 nodes. Median paired NPS
change was +12.28%, observed range +10.82% to +13.51%. This small local
sample measures fixed-depth throughput. CPU frequency and background load
were uncontrolled. No Elo, time-control or release-build conclusion follows.

The expanded UCI gate failed first on the old string declaration. Five
comparisons now check scores, moves and node counts, including Black to
move and nonzero contempt. The C++ test inspects both workers after
successive setting changes. Local make test, shadow-check, 110-position
core gate, 18 timing cases and GUI integration passed.
