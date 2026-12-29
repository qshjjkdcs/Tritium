#pragma once

// Xenon - internal adaptive computational-boost controller for the main engine.
// Operating modes, authorization, adaptive-burst state and tournament
// compliance limits. No strength claim is made for these helpers.

#include <cctype>
#include <string>

namespace Xenon {

  enum class Mode { Normal = 0, Boost = 1, Maximum = 2 };

  inline Mode currentMode = Mode::Normal;
  inline bool traceEnabled = false;

  inline const char* modeName(Mode m) {
    switch (m) {
      case Mode::Normal: return "Normal";
      case Mode::Boost: return "Boost";
      case Mode::Maximum: return "Maximum";
    }
    return "Normal";
  }

  inline bool parseMode(std::string text, Mode& out) {
    for (auto& c : text) c = char(std::tolower(static_cast<unsigned char>(c)));
    if (text == "normal") { out = Mode::Normal; return true; }
    if (text == "boost") { out = Mode::Boost; return true; }
    if (text == "maximum") { out = Mode::Maximum; return true; }
    return false;
  }

  inline bool setMode(const std::string& text) {
    Mode m;
    if (!parseMode(text, m)) return false;
    currentMode = m;
    return true;
  }

  inline Mode mode() { return currentMode; }

  // Root scores are engine units (240 per pawn). UCI centipawns are
  // 100 * score / 240. Burst thresholds are defined in UCI centipawns, so
  // convert the magnitude before comparing.
  inline int toCpMagnitude(int score) {
    const long long magnitude = score < 0 ? -static_cast<long long>(score) : score;
    return int(magnitude * 100 / 240);
  }

  // Organizer-imposed limits. Any capability the profile does not explicitly
  // allow is disabled (ambiguous rules default to off). These values are inert
  // unless an organizer enables the profile through the UCI compliance option.
  struct Compliance {
    int maxThreads = 1;
    long long maxHashMB = 64;
    bool allowBoost = false;
    bool allowMaximum = false;
  };

  inline bool complianceEnforced = false;
  inline Compliance complianceLimits{};

  inline bool permitted(Mode m, const Compliance& c) {
    if (m == Mode::Normal) return true;
    if (m == Mode::Boost) return c.allowBoost;
    return c.allowMaximum;
  }

  inline int clampThreads(int requested, const Compliance& c) {
    if (requested < 1) requested = 1;
    return requested > c.maxThreads ? c.maxThreads : requested;
  }

  inline long long clampHash(long long requested, const Compliance& c) {
    if (requested < 1) requested = 1;
    return requested > c.maxHashMB ? c.maxHashMB : requested;
  }

  // Xenon is part of the main engine. An explicit non-Normal UCI mode is the
  // only authorization; no subsystem attachment or marker is needed. Normal
  // mode never changes anything, and an active organizer profile can disable
  // non-Normal modes even if they were previously selected.
  inline bool boostAuthorized() {
    return currentMode != Mode::Normal
        && (!complianceEnforced || permitted(currentMode, complianceLimits));
  }

  // Live-game analysis: watches the engine's own evaluation magnitude
  // (side-to-move perspective) and search stability, and decides whether a
  // performance burst is worth spending. Normal is always a no-op.
  inline int liveLastEval = 0;
  inline bool liveHaveEval = false;
  inline int liveSwing = 0;
  inline int liveMoves = 0;
  inline void newSearch() { liveLastEval = 0; liveHaveEval = false; liveSwing = 0; liveMoves = 0; }
  inline void newGame() { newSearch(); }
  inline bool burstDecision(int score, int stability, int depth) {
    if (!boostAuthorized()) return false;
    const int evalCp = toCpMagnitude(score);
    if (liveHaveEval) {
      const int delta = score - liveLastEval;
      liveSwing = delta < 0 ? -delta : delta;
    }
    liveLastEval = score;
    liveHaveEval = true;
    ++liveMoves;
    if (depth < 4) return false;              // time manager only calls this from depth 4
    if (toCpMagnitude(liveSwing) >= 70) return true;       // >= 70 UCI cp swing
    if (evalCp <= 60 && stability <= 1) return true;        // <= 60 UCI cp and unstable
    return false;
  }

} // namespace Xenon
