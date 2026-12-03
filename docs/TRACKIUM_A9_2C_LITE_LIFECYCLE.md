# Trackium Lite A9.2c · Android lifecycle

Base: Trackium main `3cc91eddf4e3ecacdf958f61e2dc6600367fdc5a` (PR #148).

## Back and recovery

Android Back asks the first-party Workspace to act on its current screen. It cancels an open dialog, exits map fullscreen, dismisses the open workspace menu, or traverses same-scope Workspace history. Shipment Events opened from Inspector returns to that Inspector. Device details closes to its originating control. The existing planner discard guard still applies. With no internal action, Android finishes the activity.

Workspace history remains in the browser. The history marker is opaque and scoped to this document and the current authorized session. A new document can restore an allowlisted route and confirm its own session. Android does not persist browser history, shipment data or unsaved planner state. Restoring an existing shipment within the same document uses the existing authorized Workspace selection. Activity recreation or renderer replacement starts a new document and does not promise the previous camera or selected shipment. An older hosted workspace retains dialog, fullscreen and menu dismissal, and reloads on resume. Full Back behavior requires the matching hosted web revision.

The shell hides the WebView on pause. Resume clears stale device dialogs before revalidating with the Gateway. Failed validation leaves a safe reconnect state or reloads the trusted route. Renderer loss destroys the failed WebView and offers Retry with a fresh one. Android applies system, cutout and IME insets. In a short phone viewport the Fleet switcher moves out of the way while a text input is focused. Offline instrumentation exercises rotation, recreation, background/resume and WebView renderer replacement on the offline retry path.

## Review build

Use the PR head revision for both the APK and hosted Workspace assets. The CI artifact includes `BUILD_INFO.txt`, `APK_BADGING.txt`, `SHA256SUMS` and `SIGNATURE.txt`. Package `tech.trackium.lite`, version `0.1.0` (version code 3). Requires Android API 28 or newer. Build with JDK 21, Android SDK platform 36, build-tools 35.0.0 and the checked-in Gradle wrapper.

```sh
apps/android/gradlew -p apps/lite-android --no-daemon \
  :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest
apk=apps/lite-android/app/build/outputs/apk/debug/app-debug.apk
sha256sum "$apk"
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify --print-certs "$apk"
"$ANDROID_HOME/build-tools/35.0.0/aapt" dump badging "$apk"
```

Before installation compare the package, version, checksum and certificate to the review artifact manifest. CI uses a runner-specific debug key. Install on a spare handset with `adb install app-debug.apk` for a fresh install, or `adb install -r app-debug.apk` only for a compatible debug signer. A signing mismatch requires selecting a compatible artifact or spare handset. Preserve installed app data. To roll back, use an approved previous build with the same signer and a compatible version code, and restore the previous Workspace assets through the approved Gateway rollout process.

## Physical acceptance checklist

Use an authorized demo company and disposable records. Record handset model, Android and System WebView versions, gesture/three-button mode, APK SHA, certificate, hosted revision and screenshots of non-sensitive results.

| Scenario | Expected handset result |
| --- | --- |
| Fresh install and existing session | Launch lands on the verified HTTPS workspace. Login reaches Fleet Map and relaunch retains a valid session. |
| Dialog, fullscreen and Shipment Events | Each Back dismisses one layer, then returns from scoped Events to the original Inspector. Camera and selection remain on in-document navigation. Back at the route root exits without signing out. |
| Map, keyboard and rotation | Pinch/pan and OS edge gestures behave distinctly. Search remains usable with the IME shown. Dock and dialogs remain usable across gesture and three-button insets and rotation. |
| Background and access change | Foreground revalidates data. Expiry, logout, revoked access or tenant change clears prior private panels. |
| Network loss and renderer restart | Missing connectivity shows retry/offline feedback. Reconnect loads authorized data. Renderer retry starts a fresh workspace without reviving old DOM. |
| Device and proof exports | Authorized JSON opens the OS document picker and saves only the intended export. Viewer has no protected proof action. External URLs and unsupported downloads are blocked. |
| Device map | An authorized historical Cell/LBS estimate remains labelled Last known and shows uncertainty independently of GNSS. |

Chromium verifies Workspace behavior with fixtures and local Gateway integration. Offline emulator checks the installed shell, secure settings, lifecycle and recovery without making live account requests. Handset gesture arbitration, keyboard variants, WebView vendor behavior, OS document providers and live account workflows require separate physical acceptance.
