# Native Android app

This is a Flutter application, not a WebView wrapper. It calls the same server API as the website and ESP32. Flutter/Android SDK tools are required to compile it; they are not installed in the current authoring environment. A GitHub Actions workflow is included to analyze/build the APK after pushing.

## Build

Install current stable Flutter and Android tooling from https://docs.flutter.dev/get-started/install . Run `flutter doctor` and address Android SDK/license requirements yourself.

From the repository root:

```sh
node mobile/bootstrap.mjs
cd mobile
flutter analyze lib
flutter build apk --release
```

The bootstrap script generates the official Android platform scaffold, preserves this project's pubspec/main.dart, adds Internet/camera permissions, disables Android backups for saved secrets, uses minimum Android API 23, and enables plain HTTP only in debug builds. It is safe to rerun. Release builds require HTTPS.

APK: `mobile/build/app/outputs/flutter-apk/app-release.apk`. Install on the BLU G50 Plus or Pixel using your team's approved Android installation workflow (or `flutter run` over USB with developer debugging configured). A signed Play Store release is outside this build; Flutter's generated release template uses its development signing configuration. Verify the actual phone OS and app installation behavior.

## Connect

The app defaults to the deployed HTTPS server. Enter your team's shared username/password and select Sign in. The administrator creates this login once in the website, not in the app. Alternatively Scan QR, allow camera access, confirm the scanned server address, then sign in normally. The QR fills the address only; it does not install the app, join Wi-Fi, or authenticate.

The app stores the server/username and expiring session in OS-backed secure storage; it does not save the password. Sign out revokes the session. It requires a connection to complete sign-out, so retry if temporarily offline. Sessions expire after 30 days and then require another login. Editing connection fields takes effect when Sign in is selected. The app polls while foregrounded every two seconds and pauses when backgrounded. A failed request reports Disconnected; retained state is the last received state, not proof of a live device. Version 2.1 removes any previously saved project key on startup. If replacing a 2.0 APK fails due to development-signature mismatch, uninstall the old classroom build first.

Features: status selection; custom status add/delete; message edit; timer start/pause/resume/stop; device connection indicator; QR scanning; Teams sync enable/disable/disconnect after Microsoft sign-in is completed in the website. Teams sign-in itself intentionally stays in the website. No Microsoft client secret is bundled in the app.

For local HTTP testing use a debug build (`flutter run`) and the laptop's LAN origin, not localhost. On a phone localhost means the phone. Laptop must bind HOST=0.0.0.0; school networks may isolate devices. Use the deployed HTTPS service for cross-network operation.

## Device identities

The signed-in Desk Buddies list shows the last eight characters of each permanent device_uuid, connection/last-seen status, rename and Remove buddy. Removal revokes access but retains the identity record. The app obtains CSRF from login or the restored session and sends it for device management. This list requires the new pairing API; the deployed 2.2.3 site does not include it yet. No firmware device secrets or UUID provisioning are performed by the Android controller. Build/analyze the Android client with Flutter before distribution.

## Android 2.4 update

Includes named Focus/Pomodoro timers, multiple Outlook calendars and refresh options, active event details, protected message drafts, smooth RGB preview, password visibility, and clearer Desk Buddy navigation. Teams controls have been removed. The existing HTTPS login/session and device endpoints are retained; no ESP32 flash or credential replacement is required. Download the smart-desk-android artifact from a successful Project checks run and install the APK on the demo phone.

### Install the updated Android build

1. Open the successful Project checks run on GitHub. Under Artifacts, download smart-desk-android (GitHub sign-in may be required).
2. Extract app-release.apk, transfer it to the phone, and open it to install. Allow installation from the file/browser app if Android requests it.
3. Open Desk Buddy, use https://deskbuddies.duckdns.org, and sign in with the existing project login. Check a message, a named timer, and calendar controls with the website/display.

These are development builds. If Android refuses to update an older APK because its signing key differs, uninstall the older app first, then install the new APK and sign in again. This removes only the phone’s saved session/preferences; shared server state remains. Stable production signing is not configured by this update.
