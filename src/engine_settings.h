#pragma once

// Persisted engine settings edited through the native settings GUI.
// Stored next to the exe as tritium-settings.txt; loaded into UCI options at startup.
void saveEngineSettings();
void loadEngineSettings();
