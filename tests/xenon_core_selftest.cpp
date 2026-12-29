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

  // An active organizer profile can disable a previously selected mode.
  assert(!complianceEnforced);
  assert(boostAuthorized());                 // Maximum selected, profile off
  complianceLimits = restricted;             // restricted allows both modes here
  complianceEnforced = true;
  assert(boostAuthorized());
  complianceLimits.allowMaximum = false;
  assert(!boostAuthorized());
  complianceLimits.allowMaximum = true;
  complianceLimits.allowBoost = false;
  assert(setMode("Boost"));
  assert(!boostAuthorized());
  complianceLimits.allowBoost = true;
  assert(boostAuthorized());
  complianceEnforced = false;
  assert(boostAuthorized());
  complianceLimits = Compliance{};
  setMode("Normal");
  assert(!boostAuthorized());

  setMode("Normal");
  assert(!boostAuthorized());

  // A signed evaluation swing must be detected even when |score| is unchanged.
  newGame();
  setMode("Boost");
  assert(!burstDecision(100, 5, 1));
  assert(!burstDecision(100, 5, 2));
  assert(!burstDecision(100, 5, 3));
  assert(burstDecision(-100, 5, 4));
  assert(!burstDecision(-100, 5, 5));
  newGame();
  assert(!burstDecision(-1, 5, 4));
  newGame();
  assert(!burstDecision(100, 5, 1));
  assert(!burstDecision(100, 5, 2));
  assert(!burstDecision(100, 0, 4)); // instability alone is not enough
  assert(!burstDecision(100, 2, 4)); // sustained stability is not instability
  newGame();
  assert(!burstDecision(20, 5, 1));
  assert(!burstDecision(20, 5, 2));
  assert(!burstDecision(20, 0, 3));  // depth guard still applies
  assert(burstDecision(20, 0, 4));   // close and unstable at depth 4

  // A new search must not compare with the previous move's evaluation: the
  // sign flip would make an equal magnitude look like a huge swing.
  newGame();
  assert(!burstDecision(100, 5, 4));
  newSearch();
  assert(!burstDecision(-100, 5, 4));
  newSearch();
  assert(!burstDecision(100, 5, 4));
  assert(burstDecision(-100, 5, 5)); // genuine within-search swing
  newSearch();
  assert(burstDecision(20, 0, 4));   // close and recently unstable at depth 4

  setMode("Normal");
  std::cout << "xenon core selftest: OK\n";
  return 0;
}
