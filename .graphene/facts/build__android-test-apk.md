---
category: build
subject: android-test-apk
---

The phone test APK is an arm64 release build signed with the Android debug keystore. Build: `ANDROID_HOME=$HOME/Android/Sdk NDK_HOME=$HOME/Android/Sdk/ndk/28.0.13004108 npm run tauri android build -- --target aarch64 --apk` (tauri runs `npm run build` first). Output: `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk` (~15 MB). Sign: `apksigner sign --ks ~/.android/debug.keystore --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey --out nota-0.1.0-arm64-test.apk <unsigned>`. Release R8-minifies, so widget classes appear obfuscated (e.g. NotaStore as s1.a) in dexdump.
