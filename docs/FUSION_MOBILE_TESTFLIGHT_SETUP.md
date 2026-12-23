# Fusion Mobile — signed TestFlight build setup

Status: **workflow prepared, not executed**. The free Simulator CI does not sign
or submit an app. A real signed iPhone/iPad build and TestFlight upload require
an Apple Developer Program membership, an App Store Connect app record, and
Apple-issued signing credentials. Those are owner-provided secrets and are not
in this repository.

## What the owner must provide

Required GitHub Actions repository/environment secrets:

- `APPLE_TEAM_ID` — 10-character Apple Developer team ID.
- `APPLE_DISTRIBUTION_P12_BASE64` — a distribution certificate exported as
  password-protected `.p12`, then base64 encoded.
- `APPLE_DISTRIBUTION_P12_PASSWORD` — password for that `.p12`.
- `APPLE_PROVISIONING_PROFILE_BASE64` — an App Store distribution provisioning
  profile for the app’s bundle ID, base64 encoded.
- `APPLE_BUNDLE_ID` — optional override; defaults to `org.tritium.fusionmobile`.
  If set, the App Store Connect app record, App ID and provisioning profile must
  use the same bundle identifier.

For the optional TestFlight upload inputs, also set:

- `ASC_API_KEY_ID` — App Store Connect API key ID.
- `ASC_API_ISSUER_ID` — App Store Connect API issuer ID.
- `ASC_API_PRIVATE_KEY_BASE64` — the `.p8` private key, base64 encoded.

Never commit certificates, profiles, API keys or their passwords. GitHub Actions
secrets are masked and should be limited to repository/environment access.

## Apple-side setup checklist

1. Enrol in the Apple Developer Program (paid, owner approval required).
2. Create an explicit App ID / App Store Connect app record with bundle ID
   `org.tritium.fusionmobile` (or your chosen override).
3. Create an **Apple Distribution** certificate and download the `.p12`.
4. Create an **App Store** distribution provisioning profile for that App ID.
5. Create an App Store Connect API key with access allowed to manage builds.
6. Add the required secrets above.
7. Run the manual **Fusion Mobile signed TestFlight build** workflow from
   GitHub Actions. Leave `upload_to_testflight` off first; confirm the IPA
   export succeeds. Then enable it to upload to TestFlight.
8. Add the build to a TestFlight group and install on a physical iPhone XS (or
   later) and a modern device. Record thermal/battery/background evidence.

## What the workflow does

- checks out `develop`;
- fetches the current Tritium NNUE from the `fusion-sync` release;
- generates the Xcode project with XcodeGen;
- imports the distribution certificate into a temporary CI keychain and the
  provisioning profile into the runner;
- archives the Release app for generic iOS with manual signing;
- exports an `app-store-connect` IPA;
- optionally uploads it with `xcrun altool` using the App Store Connect API key.

## Not yet verified

The workflow has never run with real Apple credentials. Signing identities,
provisioning profile naming, App Store Connect API permissions and upload tool
behavior can still need adjustment on the first real run. No TestFlight build,
App Store submission, physical-device test or App Store approval exists yet.
