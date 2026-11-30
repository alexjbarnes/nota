---
category: environment
subject: android-build-environment
---

ANDROID_HOME=~/Android/Sdk, NDK 28.0.13004108. Export ANDROID_HOME and NDK_HOME in SEPARATE shell statements — `export A=x B=$A/y` expands $A to the old (empty) value and tauri fails with "NDK invalid". Host is x86_64 VM: /dev/kvm is root:backup, needs `sudo chmod a+rw /dev/kvm` after reboot for the emulator. Disk on / runs ~94% full; cleared npm/go-build/uv/pip caches Aug 2026 to free 19G. Global npm has omit=dev; repo .npmrc overrides with include=dev.
