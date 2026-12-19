# M7 and M8 offline search experiment

Run `make -f tools/shadow.mk shadow-check build=avx2` from the repository root.
This runs detector and ranking fixtures plus a deterministic search comparison.
Use only synthetic data or authorised local post-game data. Keep logs private.
For one opponent per process, pipe rows like these into `./shadow_lab --confirmed`
and end the stream with EOF.

```
game g1 b 1 e2e4 e7e5
game g2 w 0 d2d4 g8f6
query e2e4
```

Each game has a unique local ID, opponent colour, our final outcome (-1, 0, 1)
and a legal startpos prefix in UCI notation. Query gives our decision position.
The caller must verify labels, distinct games, consent, identity, freshness
and applicability. The lab checks move legality and rejects repeated IDs,
prefixes beyond 1024 plies, halfmove clocks reaching 100 and roots without
legal moves. It does no result adjudication. No profile is saved or transmitted.
Omitting --confirmed disables hypothetical changes. Exit 2 means invalid input
or no usable search snapshot.

## Interaction hypothesis

Does check change the rate of SEE-losing captures differently with queens
present? Report flagged choices / opportunities in order (no check, no queen),
(no check, queen), (check, no queen), (check, queen). Count the first opportunity
per game per cell where both a flagged and unflagged legal choice exist.
SEE covers normal captures. An unflagged move can still lose. With at least
20 games in each cell, report rate[3] - rate[2] - rate[1] + rate[0] and
simultaneous 95% Hoeffding bounds assuming independent games and a fixed sample.
Zero inside the interval leaves the direction unresolved. Treat even a positive
lower bound as exploratory. This study never feeds the strategy memory.

## Search comparison

After conventional bestmove, compare up to four completed root lines from
one single-thread depth-six iteration. All lab arms use full-depth aspiration
retries because normal fail-high retries can reduce depth. Normal UCI retains
its own retry policy. Exclude interrupted, timed and tablebase-root snapshots.
Require legal, distinct candidates, ordinary scores, at most 72 internal units
(30 cp), and at least 20 game outcomes per compared move at this position.
Count only our first occurrence per game. Require a challenger's lower bound
to exceed the best move's upper bound before applying AdaptiveStrategy.
The simultaneous Hoeffding bounds use outcomes in [-1,1] and 5% family error
for this fixed comparison. The tool outputs only a change flag and reason.

Windows AVX2 GCC -O2, net87perm.bin, base 6bc1625. Startpos had 12,948 nodes
and e2e4 in all three arms (empty, unconfirmed, confirmed). Only confirmed
changed its hypothetical choice under 40 artificial losses versus 40 wins.
Normal bench had 3,125,283 nodes. These checks measure isolation and sensitivity.
Outcome selection bias, repeated games under different IDs and correlated games
can invalidate inference. No evidence of strength gain or validated weakness.
Before any live use, test chronological and opponent-disjoint holdouts, precision,
false positives, latency and paired games against conventional and prior policies.
