// Tritium.cpp : main entry point (baseline imported from Obsidian).
//

#include "cuckoo.h"
#include "threads.h"
#include "tt.h"
#include "uci.h"

#include <iomanip>
#include <iostream>
#include <sstream>
#include <vector>

int main(int argc, char** argv)
{
  std::cout << "Tritium " << engineVersion << " (based on Obsidian 16.0 by Gabriele Lombardo)" << std::endl;

  Zobrist::init();

  Bitboards::init();

  positionInit();

  Cuckoo::init();

  Search::init();

  UCI::init();

  Threads::setThreadCount(UCI::Options["Threads"]);
  TT::resize(UCI::Options["Hash"]);

  NNUE::loadWeights();

  UCI::loop(argc, argv);

  Threads::setThreadCount(0);

  return 0;
}
