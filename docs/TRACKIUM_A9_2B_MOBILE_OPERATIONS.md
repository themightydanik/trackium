# Trackium Lite A9.2b · Mobile shipment investigation

Baseline: `58ff4ebc71cd1fb0e7d1d4ba481eda19c34cf763`, the merge of PR #147.

## Workflow and data boundaries

- Select a shipment in Fleet Explorer. Its Inspector shows the Cargo state, B3 road-route state, checkpoint plan, separate operational progress and assigned device. A missing eligible location is explained independently of checkpoint actions.
- **Shipment events** opens the Cargo register scoped to that shipment. **Back to shipment** uses the existing authorized Fleet entry. The selected shipment can be included outside the normal page through the same detail lookup as Fleet Map. The register still reads a bounded snapshot of up to 50 Cargo events per shipment. **Show all events** restores the ordinary register and its shipment-page controls.
- Event cards identify the shipment, actual event type, source trust, event time and record time where returned. Manual reports and evidence references remain in the shipment timeline. A checkpoint shortcut is available only when an authorized response contains an explicit checkpoint reference and that checkpoint exists on the loaded shipment. A9.1c Viewer responses omit the reference, so Viewer can return to the shipment but gets no shortcut derived from private evidence.
- **Assigned device details** opens the existing dialog. Closing it restores the Inspector and its control focus. Device details show the authorized radio estimate alongside the independent GNSS state, including measurement, receipt and resolution times. The same eligibility selector as Fleet Map guards the estimate. The Lab groups packet receipt and connectivity indicators, radio resolution including accepted F0 and provider outcomes, and GNSS timing. Packet receipt alone cannot establish live connectivity. A failed resolution has no coordinates.
- The existing session-scope key governs shipment restoration. Event scope is in memory and clears on an identity or tenant change. Refreshing Events resets the event filter. Returning to Fleet restores the selected shipment only within the authorized session. No new persistent identifier, API permission, checkpoint completion authority or proof behavior is introduced.

## Browser evidence

Chromium, touch-enabled 880 CSS-pixel height, Viewer fixture with historical Cell/LBS and no GNSS fix. Before uses the existing global Events and Devices entry points. After uses the new shipment-scoped workflow.

| Viewport / theme | Before | After |
| --- | --- | --- |
| 360 px / light | [Shipment](screenshots/a9-2b/before/360-light-shipment.png) · [Events](screenshots/a9-2b/before/360-light-events.png) · [Device](screenshots/a9-2b/before/360-light-device.png) | [Shipment](screenshots/a9-2b/after/360-light-shipment.png) · [Events](screenshots/a9-2b/after/360-light-events.png) · [Device](screenshots/a9-2b/after/360-light-device.png) |
| 360 px / dark | [Shipment](screenshots/a9-2b/before/360-dark-shipment.png) · [Events](screenshots/a9-2b/before/360-dark-events.png) · [Device](screenshots/a9-2b/before/360-dark-device.png) | [Shipment](screenshots/a9-2b/after/360-dark-shipment.png) · [Events](screenshots/a9-2b/after/360-dark-events.png) · [Device](screenshots/a9-2b/after/360-dark-device.png) |
| 390 px / light | [Shipment](screenshots/a9-2b/before/390-light-shipment.png) · [Events](screenshots/a9-2b/before/390-light-events.png) · [Device](screenshots/a9-2b/before/390-light-device.png) | [Shipment](screenshots/a9-2b/after/390-light-shipment.png) · [Events](screenshots/a9-2b/after/390-light-events.png) · [Device](screenshots/a9-2b/after/390-light-device.png) |
| 390 px / dark | [Shipment](screenshots/a9-2b/before/390-dark-shipment.png) · [Events](screenshots/a9-2b/before/390-dark-events.png) · [Device](screenshots/a9-2b/before/390-dark-device.png) | [Shipment](screenshots/a9-2b/after/390-dark-shipment.png) · [Events](screenshots/a9-2b/after/390-dark-events.png) · [Device](screenshots/a9-2b/after/390-dark-device.png) |

## Compatibility and build

The same first-party hosted Workspace serves Lite Android. This change requires the web assets from this revision to be served by an approved Gateway. The existing Android shell, application permissions, Core integration and Gateway response contracts are unchanged. Rollback is a revert of the web/client changes. No database migration is needed.

Run the Lite review build with JDK 21, Android platform 36 and build-tools 35.0.0.

```sh
apps/android/gradlew -p apps/lite-android --no-daemon \
  :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest
```

Chromium exercises the workflow as Viewer, Dispatcher and Owner, including touch and keyboard, GNSS unavailable with a valid historical radio estimate, unresolved lookup, custody status, return/focus, refresh, and tenant switch. The Lite APK workflow verifies packaging and runs offline emulator shell instrumentation. Physical handset validation requires a device and approved hosted revision and remains separate in A9.2c.
