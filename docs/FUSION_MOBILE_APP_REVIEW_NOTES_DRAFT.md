# Tritium Fusion Mobile — App Review notes (DRAFT)

## What the app is

Tritium Fusion Mobile is an open-source volunteer-computing app for the Tritium
chess engine. Users explicitly consent to run short local chess-position
evaluations/self-play tasks using spare CPU time. The core is embedded in the app;
no Tritium desktop installation is required.

## Current preview / demo path

- Launch app → Settings → enable "I consent to voluntary CPU/GPU training work".
- Return Home → press **Start**.
- A bounded local static position-evaluation task runs on the start chess position.
  The result (55, side-to-move static NNUE) is shown on Home.
- **Pause / Stop** are available controls. No network connection or login is
  required for this preview path.
- No background activity is currently scheduled by this build; background support
  will use only Apple's official BackgroundTasks APIs and will be clearly visible.

## Transparency and safety

- Explicit consent before work; visible status; immediate Stop.
- No hidden computation, no audio/location/VoIP background tricks, no ads or
  tracking, no downloaded executable code/scripts/plugins.
- Task payloads are data only (positions/settings), validated and bounded.
- Experimental GPU/ML/federated features are not active.

## Not yet present in this preview

- No production network client/server, account system, or TestFlight build.
- No physical-device background/thermal validation evidence yet.
- This draft is for the implementation team; do not submit until the signed
  build, privacy policy URL, screenshots and device testing are real.
