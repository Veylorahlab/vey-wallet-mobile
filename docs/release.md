# Releasing VEY Wallet

App name `VEY Wallet`, application ID / bundle ID `uk.co.veylorah.wallet` on both platforms.

## Build pipelines

| Workflow | Runs on | Output |
| --- | --- | --- |
| `CI` | Ubuntu | type check, unit tests, web build |
| `Android build` | Ubuntu | debug APK and unsigned release AAB (artifact `vey-wallet-android`) |
| `iOS build` | macOS | simulator build and unsigned archive (artifact `vey-wallet-ios`) |
| `Release Android (signed AAB)` | Ubuntu, manual | store-ready signed AAB |
| `Release iOS (signed IPA)` | macOS, manual | store-ready signed IPA, optional TestFlight upload |

The native wallet library is built from the Veylorah source revision pinned in
`scripts/core-version.txt` (the FCMP++ mainnet release). Change that file to move to a new revision.

## Secrets the owner adds

Repository settings, Secrets and variables, Actions. Values are never requested or handled by the build
tooling; only the owner enters them.

Android (`Release Android (signed AAB)`):

- `ANDROID_KEYSTORE_BASE64` upload keystore, base64 encoded
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

Create the upload keystore once with `keytool -genkeypair -v -keystore upload.keystore -alias upload -keyalg RSA -keysize 4096 -validity 10000`, keep a backup offline, and enrol in Play App Signing when creating the app in Play Console.

iOS (`Release iOS (signed IPA)`):

- `IOS_TEAM_ID` Apple developer team ID
- `IOS_DISTRIBUTION_CERT_BASE64` Apple Distribution certificate (.p12), base64 encoded
- `IOS_DISTRIBUTION_CERT_PASSWORD`
- `IOS_PROVISIONING_PROFILE_BASE64` App Store provisioning profile for `uk.co.veylorah.wallet`, base64 encoded
- `APPSTORE_API_KEY_ID`, `APPSTORE_API_ISSUER_ID`, `APPSTORE_API_KEY_P8_BASE64` only for the optional TestFlight upload

Encode a file with `base64 -w0 file` (Linux) or `base64 -i file` (macOS).

## Apple developer account

Apple requires apps that handle cryptocurrency wallets to be published from an Organization developer
account, not an Individual one. The conversion of the owner's account from Individual to Organization is in
progress; the iOS App Store submission, the App ID, the distribution certificate and the provisioning profile
must be created after the conversion completes (a D-U-N-S number and the organization's legal details are
needed). Android and the simulator/unsigned iOS builds are not affected.

## Steps for a release

1. Bump nothing in the repository: versions are workflow inputs (`version_name`, and an increasing `version_code` / `build_number`).
2. Run the release workflow from the Actions tab on the release branch.
3. Download the AAB or IPA artifact. Upload the AAB in Play Console (internal testing first) or let the iOS workflow upload to TestFlight.
4. Complete store metadata using `docs/store-listing.md`, the privacy policy URL and the data-safety / privacy questionnaires (the app collects no personal data; keys stay on the device).

## Node configuration

No node address is built into the app. On first run the user enters a remote node (`host:port`); the
default list in `app/src/config/network.json` is empty by design.
