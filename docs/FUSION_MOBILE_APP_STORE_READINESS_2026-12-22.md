# Tritium Fusion Mobile — App Store readiness checklist (draft)

Status: early design; no build has been submitted. This checklist guides implementation so the
app is transparent volunteer computing, not hidden/misleading background activity.

## Transparency (must be true in the shipped app)

- Onboarding explains exactly what is computed, that it volunteers spare iPhone/iPad CPU/GPU,
  what leaves the device (task results/metrics), and how to stop/delete data.
- No work starts before explicit consent and pressing Start. A persistent, visible status
  explains idle/scheduled/running/paused-because-(thermal|battery|LowPowerMode|memory|Wi-Fi).
- Pause and Stop are immediate. No deceptive button labels, no disguised crypto/mining,
  no fake system alerts, no persistent re-prompting that fights the OS.
- Only official BackgroundTasks APIs. No audio/location/VoIP/remote-notification hacks to
  stay alive. Never claim continuous background training; iOS decides scheduling.
- No user tracking, ad SDK, contacts/location/browsing/files access. No account required for
  local use; an anonymous worker ID is sufficient for task assignment.
- Task packages are data only. No downloaded executable code/scripts/plug-ins. Only compiled-in
  task handlers run; unknown kinds are refused.
- App Store reviewer notes explain how to see a demo task without a production account;
  demo mode uses local data and does not need the server.

## Privacy deliverables

- `PrivacyInfo.xcprivacy` lists Device ID and Other Data Types for the optional
  coordinator flow (linked to the device, App Functionality, no tracking). The
  default offline demo sends no data. Update this declaration if the shipping
  data flow changes.
- Public privacy policy URL in App Store Connect and in-app About.
- Data-retention statement and delete-my-data flow; collected fields limited to device
  capability/OS/build, task performance and result hashes/data.
- No personal data in task payloads. No user-generated content beyond signed task results.
- Confirm third-party SDK list (aim for none except Apple frameworks) and required-reason APIs.
- Children's privacy: target audience 13+ or adult; no interest targeting.

## Info.plist / capabilities justification

- Background Modes only what is genuinely used (e.g. background processing/fetch as needed).
- `UIBackgroundModes` must not include audio/location/voip unless a real matching feature.
- If BackgroundTasks/continued processing is used, include availability checks (iOS 26+ APIs
  behind `if #available`) and a documented fallback for iPhone XS-supported OS.
- Sign in with Apple not needed if no account; if added later, comply with guideline.

## Demo / reviewer path

- A built-in **Demo Mode**: runs a tiny local self-play/position-eval task with clearly marked
  sample data, shows progress/statistics, and lets the reviewer pause/stop. No network/server
  credentials needed.
- README/App Review notes: list the screens, how to enable consent, run the demo, see where
  data goes, and where background work is requested.
- No login wall to review basic functionality.

## App completeness / quality

- App icon/name/branding consistent; screens Home, Contribution, Global Progress, Settings, About
  fully implemented (uncompiled SwiftUI skeleton exists).
- No placeholder/crash states; supports iPhone XS (minimum), modern iPhone 17 Pro; tested on
  both; respectful of Dynamic Type/VoiceOver/contrast.
- No fictitious global progress/statistics; show "not yet connected" honestly in preview.
- In-app link to privacy policy/support; version/build info.

## Pre-submission tests and evidence (must be on macOS + hardware)

1. Xcode build for iPhone XS target and iPhone 17 Pro; no private API usage.
2. Fresh install onboarding/consent: no compute before grant; visible status; pause/stop.
3. Thermal/battery/Low Power Mode/charging/memory-pressure test evidence (no exact temp claim
   without supported API).
4. Official background scheduling observed; interruption/expiration recovered; no continuous
   background claim.
5. Network failure/offline/Wi-Fi-only/cellular-off; task expiry; checkpoint resume.
6. Demo Mode review; accessibility audit; data-deletion flow.
7. TestFlight internal then external; privacy manifest validation; App Store screenshots
   showing transparency.
8. Do not submit until a real standalone iOS build exists; do not fabricate screenshots.

## Risk notes

- Apple may scrutinize background volunteer compute. Keep it foreground-first, user-started,
  transparent, bounded, and honest about iOS scheduling; use only sanctioned background APIs.
- A Mac with Xcode and Apple hardware is required to produce/verify an App Store build; this
  Windows host cannot.
