#include "../src/xenon.h"

#include <cassert>
#include <iostream>

int main() {
  using namespace Xenon;
  newGame();
  setMode("Normal");
  assert(mode() == Mode::Normal);
  assert(!boostAuthorized());
  assert(setMode("Boost"));
  assert(mode() == Mode::Boost);
  assert(boostAuthorized());
  assert(setMode("Maximum"));
  assert(boostAuthorized());
  assert(!setMode("invalid"));
  assert(mode() == Mode::Maximum);

  Compliance restricted;
  assert(permitted(Mode::Normal, restricted));
  assert(!permitted(Mode::Boost, restricted));
  assert(!permitted(Mode::Maximum, restricted));
  restricted.allowBoost = true;
  assert(permitted(Mode::Boost, restricted));
  assert(!permitted(Mode::Maximum, restricted));
  restricted.allowMaximum = true;
  assert(permitted(Mode::Maximum, restricted));
  assert(clampThreads(16, restricted) == 1);
  assert(clampHash(1024, restricted) == 64);

  setMode("Normal");
  assert(!boostAuthorized());

  // A signed evaluation swing must be detected even when |score| is unchanged.
  newGame();
  setMode("Boost");
  assert(!burstDecision(100, 5, 1));
  assert(!burstDecision(100, 5, 2));
  assert(burstDecision(-100, 5, 3));
  assert(!burstDecision(-100, 5, 4));
  newGame();
  assert(!burstDecision(-1, 5, 4));
  newGame();
  assert(!burstDecision(100, 5, 1));
  assert(!burstDecision(100, 5, 2));
  assert(!burstDecision(100, 0, 3)); // instability alone is not enough
  assert(!burstDecision(100, 2, 4)); // sustained stability is not instability
  newGame();
  assert(!burstDecision(20, 5, 1));
  assert(!burstDecision(20, 5, 2));
  assert(burstDecision(20, 0, 3));   // close and unstable after depth 3

  setMode("Normal");
  std::cout << "xenon core selftest: OK\n";
  return 0;
}
