#pragma once
#include <string>

// Writes the embedded GUI files (gui/*, tools/*) under dir, creating folders.
// Used when the exe is launched without a gui/ folder beside it.
bool extractGuiBundle(const std::string& dir);
