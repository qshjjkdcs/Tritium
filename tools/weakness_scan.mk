# Run from the repository root. Reuse engine flags and object selection.
include Makefile

.PHONY: weakness-scan
weakness-scan: download-net $(TESTOBJS) tools/weakness_scan.cpp
	g++ $(FLAGS) -Isrc tools/weakness_scan.cpp $(TESTOBJS) -o weakness_scan$(suffix $(EXE))
