#pragma once

// Xenon - internal adaptive computational-boost controller for the main engine.
// Operating-mode state, authorization and compliance helpers. No strength
// claim is made for these helpers.

#include <cctype>
#include <string>

namespace Xenon {

  enum class Mode { Normal = 0, Boost = 1, Maximum = 2 };

  inline Mode currentMode = Mode::Normal;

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

  // Xenon is part of the main engine. An explicit non-Normal UCI mode is the
  // only authorization; no separate subsystem attachment or marker is needed.
  // Normal mode never changes anything.
  inline bool boostAuthorized() {
    return currentMode != Mode::Normal;
  }

  // Live-game analysis: watches the engine's own evaluation magnitude
  // (side-to-move perspective) and search stability, and decides whether a
  // performance burst is worth spending. Normal / unattached is always a no-op.
  inline int liveLastEval = 0;
  inline bool liveHaveEval = false;
  inline int liveSwing = 0;
  inline int liveMoves = 0;
  inline void newGame() { liveLastEval = 0; liveHaveEval = false; liveSwing = 0; liveMoves = 0; }
  inline bool burstDecision(int score, int stability, int depth) {
    if (!boostAuthorized()) return false;
    const int mag = score < 0 ? -score : score;
    if (liveHaveEval) {
      const int delta = score - liveLastEval;
      liveSwing = delta < 0 ? -delta : delta;
    }
    liveLastEval = score;
    liveHaveEval = true;
    ++liveMoves;
    if (depth < 3) return false;              // too early; avoid noising every search
    if (liveSwing >= 70) return true;          // evaluation swung sharply
    if (mag <= 60 && stability <= 1) return true; // close game, recently unstable
    return false;
  }

  // Organizer-imposed limits. Any capability the profile does not explicitly
  // allow is disabled (ambiguous rules default to off).
  struct Compliance {
    int maxThreads = 1;
    long long maxHashMB = 64;
    bool allowBoost = false;
    bool allowMaximum = false;
  };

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

} // namespace Xenon
