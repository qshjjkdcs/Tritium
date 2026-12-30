#include "uci.h"
#include "fathom/src/tbprobe.h"
#include "nnue.h"
#include "threads.h"
#include "tt.h"
#include "xenon.h"

#include <cassert>
#include <charconv>
#include <iostream>
#include <ostream>
#include <sstream>

using std::string;

namespace UCI {

OptionsMap Options;

bool parseInteger(const string& text, int& result) {
  if (text.empty()) return false;
  const char* start = text.data();
  const char* end = start + text.size();
  if (*start == '+' && (++start == end || *start == '-')) return false;
  int value;
  const auto parsed = std::from_chars(start, end, value);
  if (parsed.ec != std::errc{} || parsed.ptr != end) return false;
  result = value;
  return true;
}

int contemptValue = 0;

void xenonModeChanged(const Option& o) {
  const std::string requested = std::string(o);
  if (!Xenon::setMode(requested)) return;
  if (!Xenon::complianceEnforced || Xenon::mode() == Xenon::Mode::Normal) return;
  if (Xenon::permitted(Xenon::mode(), Xenon::complianceLimits)) {
    std::cout << "info string Xenon compliance: mode " << requested << " permitted" << std::endl;
    return;
  }
  Xenon::setMode("Normal");
  Options["Xenon Mode"].setCurrentValue("Normal");
  std::cout << "info string Xenon compliance: mode " << requested
            << " not permitted; using Normal" << std::endl;
}

void xenonTraceChanged(const Option& o) {
  Xenon::traceEnabled = std::string(o) == "true";
}

void clearHashClicked(const Option&)   {
   TT::clear();
}

void hashChanged(const Option& o) {
  const int requested = int(o);
  const long long capped = Xenon::complianceEnforced
      ? Xenon::clampHash(requested, Xenon::complianceLimits) : requested;
  if (capped != requested) {
    Options["Hash"].setCurrentValue(std::to_string(capped));
    std::cout << "info string Xenon compliance: Hash clamped from " << requested
              << " to " << capped << " MB" << std::endl;
  }
  TT::resize(size_t(capped));
}

void threadsChanged(const Option& o) {
  const int requested = int(o);
  const int count = Xenon::complianceEnforced
      ? Xenon::clampThreads(requested, Xenon::complianceLimits) : requested;
  if (count != requested) {
    Options["Threads"].setCurrentValue(std::to_string(count));
    std::cout << "info string Xenon compliance: Threads clamped from " << requested
              << " to " << count << std::endl;
  }
  Threads::setThreadCount(count);
  //NNUE::loadWeights(count > 32); // CCC and TCEC
}

void refreshXenonCompliance(bool announce) {
  Xenon::complianceEnforced = std::string(Options["Xenon Compliance"]) == "Tournament";
  Xenon::complianceLimits.maxThreads = int(Options["Xenon Max Threads"]);
  Xenon::complianceLimits.maxHashMB = int(Options["Xenon Max Hash"]);
  Xenon::complianceLimits.allowBoost = std::string(Options["Xenon Allow Boost"]) == "true";
  Xenon::complianceLimits.allowMaximum = std::string(Options["Xenon Allow Maximum"]) == "true";

  if (!Xenon::complianceEnforced) {
    if (announce) std::cout << "info string Xenon compliance Off" << std::endl;
    return;
  }

  if (Xenon::mode() != Xenon::Mode::Normal
      && !Xenon::permitted(Xenon::mode(), Xenon::complianceLimits)) {
    const std::string previous = Xenon::modeName(Xenon::mode());
    Xenon::setMode("Normal");
    Options["Xenon Mode"].setCurrentValue("Normal");
    std::cout << "info string Xenon compliance: mode " << previous
              << " not permitted; using Normal" << std::endl;
  }

  if (int(Options["Threads"]) > Xenon::complianceLimits.maxThreads)
    threadsChanged(Options["Threads"]);
  if (int(Options["Hash"]) > Xenon::complianceLimits.maxHashMB)
    hashChanged(Options["Hash"]);

  std::cout << "info string Xenon compliance Tournament: threads<="
            << Xenon::complianceLimits.maxThreads
            << " hash<=" << Xenon::complianceLimits.maxHashMB << "MB boost="
            << (Xenon::complianceLimits.allowBoost ? "yes" : "no")
            << " maximum=" << (Xenon::complianceLimits.allowMaximum ? "yes" : "no")
            << std::endl;
}

void xenonComplianceChanged(const Option&) { refreshXenonCompliance(true); }
void xenonComplianceLimitsChanged(const Option&) { refreshXenonCompliance(false); }

void evalFileChanged(const Option& o) {
  const std::string path = o;
  if (!NNUE::loadWeights(path))
    std::cout << "info string keeping previous NNUE weights" << std::endl;
}

void syzygyPathChanged(const Option& o) {
  std::string str = o;
  tb_init(str.c_str());
  if (TB_LARGEST)
    std::cout << "info string Syzygy tablebases loaded. Pieces: " << TB_LARGEST << std::endl;
  else
    std::cout << "info string Syzygy tablebases failed to load" << std::endl;
}

void refreshContemptImpl() {
  contemptValue = Options["Contempt"];

  std::string uciOppString = Options["UCI_Opponent"];
  std::string overrides = Options["ContemptOverrides"];

  if (uciOppString.empty() || overrides.empty())
    return;

  std::string opponent = "";
  {
    std::string token;
    std::istringstream iss(uciOppString);
    iss >> token; // title|none
    iss >> token; // elo|none
    iss >> token; // computer|human
    while (iss >> token)
      opponent += (opponent.empty() ? "" : " ") + token;
  }

  std::stringstream ss(overrides);
  std::string pair; // engine=value

  while (std::getline(ss, pair, ',')) {
    std::string key = pair.substr(0, pair.find('='));
    std::string value = pair.substr(pair.find('=') + 1);
    if (key == opponent) {
      int parsed;
      if (pair.find('=') != string::npos && parseInteger(value, parsed)
          && parsed >= -512 && parsed <= 512)
        contemptValue = parsed;
      break;
    }
  }
}

void refreshContempt(const Option&) {
  int oldContempt = contemptValue;
  refreshContemptImpl();
  if (contemptValue != oldContempt)
    std::cout << "Contempt updated to " << contemptValue << std::endl;
}

bool CaseInsensitiveLess::operator() (const string& s1, const string& s2) const {

  return std::lexicographical_compare(s1.begin(), s1.end(), s2.begin(), s2.end(),
         [](unsigned char c1, unsigned char c2) { return tolower(c1) < tolower(c2); });
}


void init() {

  constexpr int MaxHashMB = 33554432;

  Options["Contempt"]          = Option(0, 0, 512, refreshContempt);
  Options["ContemptOverrides"] = Option("", refreshContempt);
  Options["Hash"]              = Option(64, 1, MaxHashMB, hashChanged);
  Options["Clear Hash"]        = Option(clearHashClicked);
  Options["Threads"]           = Option(1, 1, 1024, threadsChanged);
  Options["EvalFile"]          = Option("", evalFileChanged);
  Options["Move Overhead"]     = Option(10, 0, 1000);
  Options["SyzygyPath"]        = Option("", syzygyPathChanged);
  Options["Minimal"]           = Option("false");
  Options["ModularEval"]       = Option(false);
  Options["HumanLike"]         = Option(false);
  Options["HumanSkill"]        = Option("beginner casual intermediate advancedclub expert master", "casual");
  Options["HumanStyle"]        = Option("balanced aggressive conservative positional material-oriented risk-taking simplification complication", "balanced");
#if defined(TRITIUM_ELO_LOCK)
  Options["Elo"]               = Option(TRITIUM_ELO_LOCK, TRITIUM_ELO_LOCK, TRITIUM_ELO_LOCK);
#else
  Options["Elo"]               = Option(2800, 800, 2800);   // Elo adjuster: <2800 caps search depth by human-like tier
#endif
  Options["MultiPV"]           = Option(1, 1, MAX_MOVES);
  Options["UCI_Opponent"]      = Option("", refreshContempt);
  Options["Xenon Mode"]         = Option("Normal Boost Maximum", "Normal", xenonModeChanged);
  Options["Xenon Trace"]        = Option(false, xenonTraceChanged);
  Options["Xenon Compliance"]   = Option("Off Tournament", "Off", xenonComplianceChanged);
  Options["Xenon Max Threads"]  = Option(1, 1, 1024, xenonComplianceLimitsChanged);
  Options["Xenon Max Hash"]     = Option(64, 1, MaxHashMB, xenonComplianceLimitsChanged);
  Options["Xenon Allow Boost"]  = Option(false, xenonComplianceLimitsChanged);
  Options["Xenon Allow Maximum"] = Option(false, xenonComplianceLimitsChanged);
}


std::ostream& operator<<(std::ostream& os, const OptionsMap& om) {

  for (const auto& [name, opt] : om) {
    os << "\noption name " << name << " type " << opt.type;

    if (opt.type == "string" || opt.type == "check")
      os << " default " << opt.defaultValue;
    if (opt.type == "combo") {
      os << " default " << opt.comboDefault;
      std::istringstream ss(opt.defaultValue);
      std::string token;
      while (ss >> token) os << " var " << token;
    }

    if (opt.type == "spin")
      os << " default " << int(stof(opt.defaultValue))
         << " min "     << opt.min
         << " max "     << opt.max;
  }

  return os;
}


Option::Option(const char* v, OnChange f) : type("string"), min(0), max(0), on_change(f)
{ defaultValue = currentValue = v; }

Option::Option(bool v, OnChange f) : type("check"), min(0), max(0), on_change(f)
{ defaultValue = currentValue = (v ? "true" : "false"); }

Option::Option(OnChange f) : type("button"), min(0), max(0), on_change(f)
{}

Option::Option(double v, int minv, int maxv, OnChange f) : type("spin"), min(minv), max(maxv), on_change(f)
{ defaultValue = currentValue = std::to_string(v); }

Option::Option(const char* v, const char* cur, OnChange f) : type("combo"), min(0), max(0), on_change(f)
{ defaultValue = v; currentValue = cur; comboDefault = cur; }

Option::operator int() const {
  assert(type == "check" || type == "spin");
  return (type == "spin" ? std::stoi(currentValue) : currentValue == "true");
}

Option::operator std::string() const {
  // go() reads check and combo options as strings (Minimal, HumanLike,
  // HumanSkill, HumanStyle), so accept those types too.
  assert(type == "string" || type == "check" || type == "combo" || type == "spin");
  return currentValue;
}

bool Option::operator==(const char* s) const {
  assert(type == "combo");
  return   !CaseInsensitiveLess()(currentValue, s)
        && !CaseInsensitiveLess()(s, currentValue);
}

void Option::set(const string& v) {

  assert(!type.empty());
  int parsed;

  if (   (type != "button" && type != "string" && v.empty())
      || (type == "check" && v != "true" && v != "false")
      || (type == "spin" && (!parseInteger(v, parsed) || !acceptsSpin(parsed))))
      return;

  if (type == "combo")
  {
      OptionsMap comboMap; // To have case insensitive compare
      string token;
      std::istringstream ss(defaultValue);
      while (ss >> token)
          comboMap[token] = Option();
      if (!comboMap.count(v) || v == "var")
          return;
  }

  if (type != "button")
      currentValue = v;

  if (on_change)
      on_change(*this);
}

}
