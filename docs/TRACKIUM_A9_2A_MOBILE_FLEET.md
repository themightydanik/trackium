# Trackium Lite A9.2a · Mobile Fleet

Baseline: `61a623404389fbcea971f4fda23af2bb7788cbf8`, the merge of PR #146.

## Phone workflow

Open Fleet Map, switch to Explorer, then select a shipment to open Inspector. Use the bottom bar to return to Map or Explorer from anywhere in the panel. Map retains its camera and selected shipment. Switching panes returns the page to the top and keeps keyboard focus on the selected pane control. Fullscreen Map hides the bottom bar until exit. Company context and workspace navigation remain in the existing header and menu.

At widths up to 480 CSS pixels, the bottom bar reserves space below the panels and respects safe-area insets when the browser supplies them. Explorer uses page scrolling on phones. The existing Leaflet canvas, gestures and positioning layers serve all panes. The native shell continues to apply system-bar, display-cutout and keyboard insets where supported. Browser Escape behavior is covered here. Android system Back and WebView lifecycle acceptance belong to A9.2c.

## Before and after

Headless Chromium with touch enabled, synthetic Viewer session, bundled fallback map and a 1000 CSS-pixel viewport height. These are browser captures.

| Viewport | Theme | Before | After |
| --- | --- | --- | --- |
| 360 px | Light | [Before](screenshots/a9-2a/before/360-light.png) | [After](screenshots/a9-2a/after/360-light.png) |
| 360 px | Dark | [Before](screenshots/a9-2a/before/360-dark.png) | [After](screenshots/a9-2a/after/360-dark.png) |
| 390 px | Light | [Before](screenshots/a9-2a/before/390-light.png) | [After](screenshots/a9-2a/after/390-light.png) |
| 390 px | Dark | [Before](screenshots/a9-2a/before/390-dark.png) | [After](screenshots/a9-2a/after/390-dark.png) |

## Build and verification

With JDK 21, Android platform 36 and build-tools 35.0.0 installed, run the existing Lite review build from the repository root.

```sh
apps/android/gradlew -p apps/lite-android --no-daemon \
  :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest
```

The debug APK is `apps/lite-android/app/build/outputs/apk/debug/app-debug.apk`. Verify the debug signature with `apksigner verify --print-certs` and record the checkout SHA and APK SHA-256. Debug keys can differ between builders. Installation over an existing copy requires a compatible certificate. The shell loads the trusted first-party HTTPS workspace, so testing this UI on a handset also requires an approved Gateway serving this web revision.

Chromium coverage exercises the bottom bar at 360 and 390 px with touch, keyboard, 200% text, scroll and fullscreen. Existing coverage checks camera and shipment retention, role-sensitive workflow and radio positioning. A9.2b covers broader Shipment, Events and Device usability. For A9.2c, record handset model, Android and WebView versions, app and server revisions, and observed behavior for fresh install, session reuse, logout/login, authorized company switch, map gestures, Cell/LBS last known and accuracy, background/resume, network loss/reconnect and permitted export.

This PR is confined to hosted Lite UX. No Gateway migration is needed. Roll back by reverting the client changes and serving the previous web assets.
