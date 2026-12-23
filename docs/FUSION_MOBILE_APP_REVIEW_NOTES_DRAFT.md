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
- After explicit compute consent, the app registers an official `BGProcessingTask`
  for occasional bounded local position-eval work. iOS decides whether and when
  it runs; there is no promise of continuous background work.
- Settings also contains an optional experimental coordinator URL and network
  consent toggle. Nothing is sent until both consents are enabled and the user
  presses **Run one coordinator task**. No coordinator is configured by default.
- The background handler currently runs only the local demo task; the network
  coordinator task is manual-only at this stage.

## Transparency and safety

- Explicit consent before work; visible status; immediate Stop.
- No hidden computation, no audio/location/VoIP background tricks, no ads or
  tracking, no downloaded executable code/scripts/plugins.
- Task payloads are data only (positions/settings), validated and bounded.
- Experimental GPU/ML/federated features are not active.

## Not yet present in this preview

- No production network server, account system, signed TestFlight build, or
  background network task loop.
- No physical-device background/thermal validation evidence yet.
- This draft is for the implementation team; do not submit until the signed
  build, privacy policy URL, screenshots and device testing are real.
