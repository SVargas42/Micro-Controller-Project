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

Enter the public HTTPS origin, such as `https://YOUR_DOMAIN`, and the controller key provided privately by the server administrator. Select Connect. Alternatively Scan QR, allow camera access, confirm the scanned server address, enter the key, then Connect. The QR fills the address only; it does not install the app, join Wi-Fi, or authenticate. You can always paste the URL instead.

The app stores the server/key in OS-backed secure storage. Forget key removes them. Editing the fields does not change the active server until Connect is selected. The app polls while foregrounded every two seconds and pauses when backgrounded. A failed request reports Disconnected; retained state is the last received state, not proof of a live device.

Features: status selection; custom status add/delete; message edit; timer start/pause/resume/stop; device connection indicator; QR scanning; Teams sync enable/disable/disconnect after Microsoft sign-in is completed in the website. Teams sign-in itself intentionally stays in the website. No Microsoft client secret is bundled in the app.

For local HTTP testing use a debug build (`flutter run`) and the laptop's LAN origin, not localhost. On a phone localhost means the phone. Laptop must bind HOST=0.0.0.0; school networks may isolate devices. Use the deployed HTTPS service for cross-network operation.
