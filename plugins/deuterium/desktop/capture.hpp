// SPDX-License-Identifier: GPL-3.0-only
// Local, user-authorised screen-region capture primitives for Deuterium.
#pragma once

#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <cstdint>
#include <string>

namespace deuterium {

inline constexpr int kMinCaptureSize = 32;
inline constexpr int kMaxCaptureDimension = 16384;
inline constexpr long long kMaxCapturePixels = 32000000LL;
inline constexpr int kMinCaptureIntervalMs = 250;
inline constexpr int kMaxCaptureIntervalMs = 10000;
inline constexpr int kDefaultCaptureIntervalMs = 1000;
inline constexpr int kMaxCaptureCoordinate = 1000000;

struct CaptureRegion {
  int x = 0;
  int y = 0;
  int width = 0;
  int height = 0;
};

enum class CaptureSource {
  LocalScreen,
  SyntheticSelfTest,
};

// Structural validation. A region also has to fit the current virtual screen
// before capture can start.
bool validateCaptureRegion(const CaptureRegion& region, std::wstring& error);
bool captureRegionFitsVirtualScreen(const CaptureRegion& region, std::wstring& error);

// Writes the region-selection JSON contract consumed by Deuterium's CLI.
bool writeCaptureRegionFile(const std::wstring& path, const CaptureRegion& region,
                            std::wstring& error);
std::string captureRegionJson(const CaptureRegion& region);

// A capture session owns one private directory. Samples are compared with the
// previous sample; only a changed board region is written as PNG. Every sample,
// changed or not, is logged so later reconstruction can distinguish idle time
// from missing capture. No analysis or network operation occurs here.
class CaptureSession {
 public:
  CaptureSession(std::wstring root, CaptureRegion region, int intervalMs,
                 CaptureSource source = CaptureSource::LocalScreen);
  ~CaptureSession();
  CaptureSession(const CaptureSession&) = delete;
  CaptureSession& operator=(const CaptureSession&) = delete;

  bool start(std::wstring& error);
  bool acceptSample(const BYTE* bgraPixels, std::wstring& error);
  bool stop(bool failed, const std::wstring& failure, std::wstring& error);

  bool active() const { return active_; }
  const std::wstring& directory() const { return directory_; }
  const std::wstring& id() const { return id_; }
  uint64_t elapsedMs() const;
  uint64_t sampleCount() const { return sampleCount_; }
  uint64_t frameCount() const { return frameCount_; }
  const CaptureRegion& region() const { return region_; }

 private:
  bool writeManifest(const std::string& status, const std::wstring& failure,
                     const std::string& endedAtUtc, std::wstring& error);
  bool ensurePngEncoder(std::wstring& error);

  std::wstring root_;
  CaptureRegion region_;
  int intervalMs_ = kDefaultCaptureIntervalMs;
  CaptureSource source_ = CaptureSource::LocalScreen;
  std::wstring id_;
  std::wstring directory_;
  std::string startedAtUtc_;
  uint64_t startTick_ = 0;
  uint64_t sampleCount_ = 0;
  uint64_t frameCount_ = 0;
  HANDLE frameLog_ = INVALID_HANDLE_VALUE;
  bool active_ = false;
  bool pngEncoderReady_ = false;
  CLSID pngEncoder_{};
  std::string previousPixels_;
};

} // namespace deuterium
