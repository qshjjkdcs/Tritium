ifeq ($(OS),Windows_NT)
	EXE := Tritium.exe
	TUNING_EXE := Tritium-tuning.exe
else
	EXE := Tritium
	TUNING_EXE := Tritium-tuning
endif

DEFAULT_NET = net89perm.bin

ifndef EVALFILE
	EVALFILE = $(DEFAULT_NET)
	DOWNLOAD_NET = true
endif

M64     = -m64 -mpopcnt
MSSE2   = $(M64) -msse -msse2
MSSSE3  = $(MSSE2) -mssse3
MAVX2   = $(MSSSE3) -msse4.1 -mbmi -mfma -mavx2
MAVX512 = $(MAVX2) -mavx512f -mavx512bw

FILES = $(filter-out src/gui_bundle.cpp,$(wildcard src/*.cpp)) src/fathom/src/tbprobe.c $(wildcard third_party/miniz/*.cpp)

OBJS = $(FILES:.cpp=.o)
OBJS := $(OBJS:.c=.o)

ifeq ($(OS),Windows_NT)
ICONOBJ := src/app_icon.o
OBJS += $(ICONOBJ)
src/app_icon.o: $(wildcard assets/icons/subsystems/*.ico) assets/icons/tritium-dark.ico assets/icons/tritium-light.ico assets/icons/deuterium.ico assets/icons/tritium.rc fusion-bundle.zip
	windres -I. -i assets/icons/tritium.rc -o $@
endif

OPTIMIZE = -O3 -fno-stack-protector -fno-math-errno -funroll-loops -fno-exceptions -flto -flto-partition=one

FLAGS = -s -pthread -std=c++17 -DNDEBUG -DEvalFile=\"$(EVALFILE)\" $(OPTIMIZE) $(EXTRA_FLAGS)

ifeq ($(OS),Windows_NT)
	FLAGS += -static
	DESKTOP_LIBS := -lgdi32 -luser32 -lshell32 -lcomctl32 -lmsimg32 -ladvapi32 -lwinhttp
endif

ifeq ($(build),)
	build = native
endif

ifeq ($(build), native)
    FLAGS += -march=native
else ifeq ($(findstring sse2, $(build)), sse2)
	FLAGS += $(MSSE2)
else ifeq ($(findstring ssse3, $(build)), ssse3)
	FLAGS += $(MSSSE3)
else ifeq ($(findstring avx2, $(build)), avx2)
	FLAGS += $(MAVX2)
else ifeq ($(findstring avx512, $(build)), avx512)
	FLAGS += $(MAVX512)
endif

ifeq ($(build), native)
	PROPS = $(shell echo | $(CC) -march=native -E -dM -)
	ifneq ($(findstring __BMI2__, $(PROPS)),)
		ifeq ($(findstring __znver1, $(PROPS)),)
			ifeq ($(findstring __znver2, $(PROPS)),)
				FLAGS += -DUSE_PEXT
			else ifeq ($(shell uname), Linux)
				ifneq ($(findstring AMD EPYC 7B, $(shell lscpu)),)
					FLAGS += -DUSE_PEXT
				endif
			endif
		endif
	endif
else ifeq ($(findstring avx512, $(build)), avx512)
	FLAGS += -DUSE_PEXT -mbmi2
else ifeq ($(findstring pext, $(build)), pext)
	FLAGS += -DUSE_PEXT -mbmi2
endif

%.o: %.cpp Makefile
	g++ $(FLAGS) -MMD -MP -c $< -o $@

%.o: %.c Makefile
	gcc $(FLAGS) -MMD -MP -c $< -o $@

make: download-net $(FILES)
	g++ $(FLAGS) $(FILES) -o $(EXE) $(DESKTOP_LIBS) -fprofile-generate="obs_pgo"
ifeq ($(OS),Windows_NT)
	$(EXE) bench
else
	./$(EXE) bench
endif
	g++ $(FLAGS) $(FILES) -o $(EXE) $(DESKTOP_LIBS) -fprofile-use="obs_pgo"
ifeq ($(OS),Windows_NT)
	powershell.exe -Command "Remove-Item -Recurse -Force obs_pgo"
else
	rm -rf obs_pgo
endif

nopgo: download-net $(OBJS)
	g++ $(FLAGS) $(OBJS) -o $(EXE) $(DESKTOP_LIBS)

# Separate executable for runtime search-parameter tuning (SPSA / experiments).
# It compiles all sources directly so tuning flags cannot contaminate normal .o
# files or the release executable.
tuning: download-net $(FILES)
	g++ $(FLAGS) -DDO_TUNING $(FILES) -o $(TUNING_EXE) $(DESKTOP_LIBS)

TESTOBJS = $(filter-out src/main.o src/native_gui.o src/deuterium_gui.o,$(OBJS))

ifeq ($(OS),Windows_NT)
	TESTEXE := tritium_test.exe
	TESTEXE2 := tritium_invariants.exe
	TESTEXE3 := tritium_opponent.exe
	TESTEXE4 := tritium_weakness.exe
	TESTEXE5 := tritium_prediction.exe
	TESTEXE6 := tritium_game_record.exe
	TESTEXE7 := tritium_probe.exe
	TESTEXE8 := tritium_weakness_analysis.exe
	TESTEXE9 := tritium_strategy.exe
	TESTEXE10 := tritium_evaluator_heads.exe
	TESTEXE11 := tritium_fen_validation.exe
	TESTEXE12 := tritium_nnue_parity.exe
	TESTEXE13 := tritium_draw_policy.exe
	TESTEXE14 := tritium_move_prior.exe
	TESTEXE15 := tritium_humanlike.exe
	TESTEXE16 := tritium_tt_mate_score.exe
	TESTEXE17 := tritium_timeman_tiny_clock.exe
	TESTEXE18 := tritium_captured_type.exe
else
	TESTEXE := tritium_test
	TESTEXE2 := tritium_invariants
	TESTEXE3 := tritium_opponent
	TESTEXE4 := tritium_weakness
	TESTEXE5 := tritium_prediction
	TESTEXE6 := tritium_game_record
	TESTEXE7 := tritium_probe
	TESTEXE8 := tritium_weakness_analysis
	TESTEXE9 := tritium_strategy
	TESTEXE10 := tritium_evaluator_heads
	TESTEXE11 := tritium_fen_validation
	TESTEXE12 := tritium_nnue_parity
	TESTEXE13 := tritium_draw_policy
	TESTEXE14 := tritium_move_prior
	TESTEXE15 := tritium_humanlike
	TESTEXE16 := tritium_tt_mate_score
	TESTEXE17 := tritium_timeman_tiny_clock
	TESTEXE18 := tritium_captured_type
endif

test: download-net $(TESTOBJS) tests/evaluator_selftest.cpp tests/position_invariants.cpp tests/opponent_store_selftest.cpp tests/weakness_selftest.cpp tests/prediction_selftest.cpp tests/game_record_selftest.cpp tests/probe_selftest.cpp tests/weakness_analysis_selftest.cpp tests/strategy_selftest.cpp tests/evaluator_heads_selftest.cpp tests/fen_validation_selftest.cpp tests/nnue_incremental_parity_selftest.cpp tests/draw_policy_selftest.cpp tests/move_prior_selftest.cpp tests/humanlike_selftest.cpp tests/tt_mate_score_selftest.cpp tests/timeman_tiny_clock_selftest.cpp
	g++ $(FLAGS) -Isrc tests/evaluator_selftest.cpp $(TESTOBJS) -o $(TESTEXE)
	./$(TESTEXE)
	g++ $(FLAGS) -Isrc tests/position_invariants.cpp $(TESTOBJS) -o $(TESTEXE2)
	./$(TESTEXE2)
	g++ $(FLAGS) -Isrc tests/opponent_store_selftest.cpp src/opponent.o -o $(TESTEXE3)
	./$(TESTEXE3)
	g++ $(FLAGS) -Isrc tests/weakness_selftest.cpp $(TESTOBJS) -o $(TESTEXE4)
	./$(TESTEXE4)
	g++ $(FLAGS) -Isrc tests/prediction_selftest.cpp $(TESTOBJS) -o $(TESTEXE5)
	./$(TESTEXE5)
	g++ $(FLAGS) -Isrc tests/game_record_selftest.cpp $(TESTOBJS) -o $(TESTEXE6)
	./$(TESTEXE6)
	g++ $(FLAGS) -Isrc tests/probe_selftest.cpp $(TESTOBJS) -o $(TESTEXE7)
	./$(TESTEXE7)
	g++ $(FLAGS) -Isrc tests/weakness_analysis_selftest.cpp $(TESTOBJS) -o $(TESTEXE8)
	./$(TESTEXE8)
	g++ $(FLAGS) -Isrc tests/strategy_selftest.cpp $(TESTOBJS) -o $(TESTEXE9)
	./$(TESTEXE9)
	g++ $(FLAGS) -Isrc tests/evaluator_heads_selftest.cpp $(TESTOBJS) -o $(TESTEXE10)
	./$(TESTEXE10)
	g++ $(FLAGS) -Isrc tests/fen_validation_selftest.cpp $(TESTOBJS) -o $(TESTEXE11)
	./$(TESTEXE11)
	g++ $(FLAGS) -Isrc tests/nnue_incremental_parity_selftest.cpp $(TESTOBJS) -o $(TESTEXE12)
	./$(TESTEXE12)
	g++ $(FLAGS) -Isrc tests/draw_policy_selftest.cpp $(TESTOBJS) -o $(TESTEXE13)
	./$(TESTEXE13)
	g++ $(FLAGS) -Isrc tests/move_prior_selftest.cpp $(TESTOBJS) -o $(TESTEXE14)
	./$(TESTEXE14)
	g++ $(FLAGS) -Isrc tests/humanlike_selftest.cpp $(TESTOBJS) -o $(TESTEXE15)
	./$(TESTEXE15)
	g++ $(FLAGS) -Isrc tests/tt_mate_score_selftest.cpp $(TESTOBJS) -o $(TESTEXE16)
	./$(TESTEXE16)
	g++ $(FLAGS) -Isrc tests/timeman_tiny_clock_selftest.cpp $(TESTOBJS) -o $(TESTEXE17)
	./$(TESTEXE17)
	g++ $(FLAGS) -Isrc tests/captured_type_selftest.cpp $(TESTOBJS) -o $(TESTEXE18)
	./$(TESTEXE18)

clean:
	rm -f $(OBJS) $(OBJS:.o=.d)
	
.PHONY: download-net tuning
src/nnue.o: | download-net

download-net:
ifdef DOWNLOAD_NET
	@if test -f "$(EVALFILE)"; then \
		echo "File $(EVALFILE) already exists, skipping download."; \
	else \
		echo Downloading net; \
		curl -sOL https://github.com/gab8192/Obsidian-nets/releases/download/nets/$(EVALFILE); \
	fi
endif

-include $(OBJS:.o=.d)
