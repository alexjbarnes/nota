---
category: environment
subject: android-toolchain-wipe
---

On 12 Oct 2026 the sandbox lost ~/.android/debug.keystore, ~/.android/avd (all AVDs), and the SDK's emulator + system-images packages. Recovery: the debug keystore was restored by copying /home/dev/repos/feed-me/app/debug.keystore (same key, verified by matching the APK signer SHA-256 89ed…a3e7; every repo's debug.keystore is a copy of the same machine key, so any sibling repo's copy works). Emulator package reinstalls via `sdkmanager "emulator"`; the system image needs `sdkmanager "system-images;android-33;google_apis;x86_64"` and the AVD recreating with avdmanager. Release APKs are signed with that debug keystore, so losing it breaks updating the user's installed app without an uninstall.
