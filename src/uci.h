#pragma once

#include "position.h"
#include "types.h"

#include <map>
#include <string>
#include <vector>

namespace UCI {

  class Option;

  /// Define a custom comparator, because the UCI options should be case-insensitive
  struct CaseInsensitiveLess {
    bool operator() (const std::string&, const std::string&) const;
  };

  /// The options container is defined as a std::map
  using OptionsMap = std::map<std::string, Option, CaseInsensitiveLess>;

  /// The Option class implements each option as specified by the UCI protocol
  class Option {

    using OnChange = void (*)(const Option&);

  public:
    Option(OnChange = nullptr);

    Option(bool v, OnChange = nullptr);

    Option(const char* v, OnChange = nullptr);

    Option(double v, int minv, int maxv, OnChange = nullptr);

    Option(const char* v, const char* cur, OnChange = nullptr);

    bool acceptsSpin(int value) const { return type == "spin" && min <= value && value <= max; }

    void set(const std::string&);

    // Used by persisted GUI settings: make the stored value the reported default.
    void setDefaultValue(const std::string& v) { defaultValue = v; currentValue = v; }

    // Reflect an effective value (for example a compliance clamp) without
    // changing the advertised default or invoking the change callback.
    void setCurrentValue(const std::string& v) { currentValue = v; }

    // For combo options the default *choice* is stored separately from the
    // allowed-values list (defaultValue). Update both choice and current value.
    void setComboDefault(const std::string& v) { comboDefault = v; currentValue = v; }

    operator int() const;

    operator std::string() const;

    bool operator==(const char*) const;

  private:
    friend std::ostream& operator<<(std::ostream&, const OptionsMap&);

    std::string defaultValue, currentValue, type;
    std::string comboDefault;
    int min, max;
    OnChange on_change;
  };

  bool parseInteger(const std::string& text, int& result);

  void init();

  void resetDesktopGame();
  void startDesktopSearch(Position& pos, const std::vector<Key>& history, int elo, Move& result);
  void loop(int argc, char* argv[]);

  int normalizeToCp(Score v);

  std::string scoreToString(Score v);

  std::string squareToString(Square s);

  std::string moveToString(Move m);

  Move stringToMove(const Position& pos, std::string& str);

  extern OptionsMap Options;

  extern int contemptValue;

} // namespace UCI
