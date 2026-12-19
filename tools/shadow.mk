include Makefile

.PHONY: shadow-check
shadow-check: download-net $(TESTOBJS)
	g++ $(FLAGS) -Isrc tools/shadow_lab.cpp $(TESTOBJS) -o shadow_lab$(suffix $(EXE))
	./shadow_lab$(suffix $(EXE)) --selftest
	node tests/shadow.test.mjs
