# Tritium Fusion Mobile — iOS source (uncompiled on this host)

Minimum supported device: **iPhone XS** (A12, 4 GB). Modern target: iPhone 17 Pro.
Deployment target: iOS 16.0, with runtime availability checks for newer APIs.

This Windows host has no Xcode/Swift/iOS simulator. These SwiftUI source files are
Milestone 2 groundwork only and have **not been compiled or device-tested**. On a Mac,
create an Xcode app target (bundle id `org.tritium.fusionmobile`) including this folder,
set iOS 16.0 deployment, and run on iPhone XS + iPhone 17 Pro. XcodeGen spec is in
`project.yml` for convenience.

The app is standalone: no Tritium desktop installation is required. It will embed a
mobile-safe C++ search core. Only compiled-in task handlers run; no downloaded code.

App Store posture: explicit volunteer consent before any compute, visible status,
immediate pause/stop, no hidden background computation, no audio/location misuse, no
third-party tracking, no manipulative streaks. Background work will use Apple's
official BackgroundTasks APIs only; iOS decides whether/when it runs.
