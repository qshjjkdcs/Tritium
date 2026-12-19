# Run from the repository root. Reuse engine flags and object selection.
include Makefile

.PHONY: holdout
holdout: download-net $(TESTOBJS) tools/holdout.cpp
	g++ $(FLAGS) -Isrc tools/holdout.cpp $(TESTOBJS) -o holdout$(suffix $(EXE))
