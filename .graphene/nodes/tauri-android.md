---
type: subsystem
summary: Tauri 2 Android app com.nota.app. Migration v1 creates items table in lib.rs. No custom Rust commands yet. Debug APK via `npm run tauri android build -- --debug`.
entry_points:
  - src-tauri/tauri.conf.json
  - src-tauri/src/lib.rs
  - src-tauri/capabilities/default.json
covers:
  - src-tauri/
---

- Widget ships: NotaWidgetProvider (RemoteViews, rows from the db with ring/tick, strike-through, star) + PickerActivity (dropdown of lists/notes) + QuickAddActivity (dialog with text field, Enter or ＋ adds and stays open). All native Kotlin under gen/android/app/src/main/java/com/nota/app/widget, no Tauri plugin or JS bridge needed: app-side freshness comes from a FileObserver on the db file registered in MainActivity, widget-side changes reach the webview via a visibilitychange refresh in main.ts. DB path on Android is dataDir/nota.db (NOT databases/ or files/) — confirmed on device. Gotchas hit: Paint.STRIKE_THRU_TEXT_FLAG not PAINT_*; PRAGMA via execSQL throws "Queries can be performed using query or rawQuery methods only" (use rawQuery); adb keyevent 66 does not fire OnEditorActionListener, so QuickAdd also has setOnKeyListener plus a ＋ button; APPWIDGET_UPDATE is a protected broadcast so testing from adb needs `adb root`. Emulator is x86_64: arm64 APKs fail INSTALL_FAILED_NO_MATCHING_ABIS, build --target x86_64 for emulator checks. <!-- id:2231 -->
- Migration v3 (ALTER TABLE items ADD COLUMN deleted_at INTEGER, default NULL) backs Trash; run once by the app. Anything reading the db directly must filter deleted_at IS NULL. <!-- id:b371 src:Trash migration -->
- Migration v4 adds item_history.kind so undo can restore the note/list shape after an in-place conversion. The widget still renders notes from their plain 'text' field, ignoring html. <!-- id:1dc6 src:History kind migration -->
- MainActivity sets android:windowSoftInputMode="adjustResize" so the fixed editor resizes with the keyboard and the formatting bar stays above it. <!-- id:06dd src:Keyboard resize for the format bar -->
- MainActivity registers a JS bridge in onWebViewCreate: addJavascriptInterface(NotaBridge(), "NotaNative") exposing share(text), which starts an ACTION_SEND chooser. proguard-rules.pro keeps @JavascriptInterface methods on MainActivity$NotaBridge because release minifies. <!-- id:2ecf src:Native share bridge -->
