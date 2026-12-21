#include "uci.h"
#include "fathom/src/tbprobe.h"
#include "nnue.h"
#include "threads.h"
#include "tt.h"
#include "xenon.h"

#include <cassert>
#include <charconv>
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
  Xenon::setMode(std::string(o));
}

void clearHashClicked(const Option&)   {
   TT::clear();
}

void hashChanged(const Option& o) {
   TT::resize(size_t(o));
}

void threadsChanged(const Option& o) {
  int count = int(o);
  Threads::setThreadCount(count);
  //NNUE::loadWeights(count > 32); // CCC and TCEC
}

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
