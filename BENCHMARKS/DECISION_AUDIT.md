# M7/M8 offline decision audit

Freeze the legal candidate list, order and scores for both policies. The
baseline is the first highest-scoring legal candidate after score filtering.
Exclude MOVE_NONE decisions from denominators. Report the proportion of
changedMove() decisions, the proportion with positive objectiveCost, and
the mean cost per change. Preserve the input score units. Report ties
separately. Positions with forced results must never change.

An M7 isProbe match may leave the baseline move in place. An M8 adapted
flag means a lower objective score was chosen. A memory-driven tie break
changes the move at zero cost. The tests cover these cases separately.
These measurements describe behaviour only. They do not establish match
benefit, validate weakness evidence or enable live selection.
