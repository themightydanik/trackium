# Trackium Lite mobile product specification

Baseline inspected: `6922d632876a140df1b4db8889735cea7d75fa12`. This PR covers the hosted Lite UI and its existing Android shell. Desktop and Core retain their current entry points. QR pairing, Core redesign and release acceptance are later PRs.

## Verified inventory and acceptance targets

| Feature | Desktop and current phone behavior | Authorization and provenance | Phone target and acceptance |
| --- | --- | --- | --- |
| Overview | A scoped dispatch snapshot already replaced the map. Counts and scope dominate the phone before attention. | Current authorized page, up to 25 shipments and 50 events per shipment. No tenant-wide operations queue. | Put attention and recent changes first. Keep total limitations and selected shipment shortcuts. Test scoped counts and off-page entry. |
| Fleet Map / Explorer / Inspector | Desktop uses panels alongside Leaflet. At ≤480 px a phone switcher selects one section and the same map survives. Header bands consume height. | Session-scoped selection and authorized explicit lookup. | Compact shared shell, exposed map, task-focused Inspector with quick links. Verify camera, selected shipment, fullscreen, and Back. |
| Shipments / details | Registry has filters, pages, archival views and a legacy-compatible detail dialog. Fleet contains the editor. Long rows and technical IDs compete with useful data on phones. | Cargo reads and status transitions are tenant-scoped. Editor and actions follow session role, scopes and server state. | Compact route/device context, visible open action, preserve create/edit and history. Test filters, pages, viewer and dispatcher. |
| Checkpoints | Planned route, Cargo visits and accepted human reports are separately rendered. Useful subsections can be far below the Inspector header. | Human acceptance is neither telemetry nor a proof. Viewer is minimized. | Bring route/checkpoint and operational actions within reach while retaining labelled source. Test telemetry-unavailable states and manual reports. |
| Operational Activity and completion | Existing forms and receipts render in Inspector when flags and roles permit. Long scroll competes with route/history. | Existing managerial roles, current projection, separate Cargo and operational versions, exact retry. Owner/Admin exceptional closure. | Quick section access with existing forms, confirmations, reasons and immutable history. Test conflict/retry and role restrictions. |
| B3 | Separate road state, history, approval, activation and route planner. Context is spread vertically on phones. | Gateway owns generations and approve/activate rules. B3 is separate from Cargo. | Reach road decisions alongside route/checkpoints. Test pending/active geometry, approval and draft preservation. |
| Events and timeline | Cargo events include shipment and source. A9.2b already adds scoped register and return link. Contextual cross-source timeline is lazy and separately gated. | Explicit links only. A9.1c strips private canonical evidence from Viewer responses. | Visually distinct alerts and source classes, prominent shipment identification, scope and filter controls. Test two shipments and Viewer. |
| Proofs | Integritas and Minima records already use different states. Full evidence actions and technical details can dominate cards. | TEST_ONLY and publication separate from reader verification. A9.1c denies restricted export/verify at Gateway. | Keep status and shipment first, compact technical details, authorized actions intact. Test Viewer and verified/published distinctions. |
| Devices | Registry and detail/Lab expose authorized hardware, status, report and radio history. Diagnostics are long on phones. | Tenant/binding-scoped observations. GNSS and approximate unverified Cell/LBS distinct. No receipt-only live connectivity claim. | Phone-friendly registry and Lab disclosures. Preserve source, radius, sampling/receipt/resolution and enrollment permissions. Test no fix, stale, and revoked access. |
| Settings | Existing company/account UI, appearance and diagnostics. Desktop and phone share content. | Use existing session, company and role gates. | Organize company/session, appearance and diagnostics by task. Keep advanced controls reachable. Test company switch and theme. |
| Session, reconnect, Android Back | A9.2c shell calls Workspace Back and revalidates after pause. Browser uses hash routes and authorized history. | Existing trusted HTTPS, export bridge, CSRF and scope clearing. | One router and drawer. Restore focus, clear stale state, keep keyboard/viewport and Back behavior. Test reconnect, expiry and Android shell. |

## Phone screen and navigation map

```text
Company + workspace menu (existing router)
  Overview → attention or recent Cargo → selected Fleet Inspector
  Shipments → registry/detail → selected Fleet Inspector
  Fleet Map ↔ Explorer ↔ Inspector (same selection and camera)
    Inspector → Route/checkpoints · Operations · History
    Inspector → Shipment Events → same Inspector
    Inspector → Assigned device details → close to Inspector
  Events / Proofs → selected Inspector or authorized timeline → return to investigation
  Devices → authorized detail / Physical Device Lab
  Settings → company, appearance, account and diagnostic controls
```

Keep the existing route and drawer as global navigation. Fleet’s three controls are local to one route. Use compact surfaces, visible focus and 44 px interactive targets on phones; preserve system insets and avoid horizontal overflow at 320–430 px and phone landscape. Existing desktop ordering and technical fields remain accessible. Scope changes clear private selection and investigation state. For phone layout comparisons use real Chromium at 360 × 800, 390 × 844 and 1440 px, with light and dark examples. Android emulator evidence may establish shell behavior only; physical acceptance is separate.

Implementation references: [A7.3 information architecture](TRACKIUM_A7_3_0_WORKSPACE_INFORMATION_ARCHITECTURE.md), [Inspector](TRACKIUM_A7_3_2_INSPECTOR_WORKSPACE.md), [Overview](TRACKIUM_A7_3_3_DISPATCH_OVERVIEW.md), [Investigation](TRACKIUM_A7_3_4_INVESTIGATION.md), [A9.2 phone workflows](TRACKIUM_A9_2B_MOBILE_OPERATIONS.md), [Android lifecycle](TRACKIUM_A9_2C_LITE_LIFECYCLE.md), [operations](TRACKIUM_A7_1B_OPERATIONAL_COMMANDS.md) and [completion](TRACKIUM_A7_1C_2A_COMPLETION.md).

## Implementation and review evidence

- On phones, the current navigation opens as a bottom sheet with the active destination, company context and a keyboard-accessible close control. Fleet retains its existing Explorer, Map and Inspector dock, hash routes and Android Back handling.
- Inspector shortcuts focus the existing Route, Operations and History headings. The recommendation and route controls still use their existing authorization and confirmation flows. Shipment-to-Events navigation and Device dialogs use the same selection.
- Overview places the Cargo attention list and recent activity before metrics on phones. Recently changed shipments use up to three valid `updated_at` values from the already loaded shipment page, ordered by timestamp and then shipment ID. Pending decisions and exception review stay in the selected Inspector, since the snapshot provides no company-wide operational queue.
- The registry emphasizes Open on Fleet Map, with assigned-device availability shown in plain language. Events distinguish observation and decision rows as well as alerts and preserve explicit Shipment links. Proof verification and export keep their existing permissions and workflows. Device diagnostics retain separate radio and GNSS facts, accuracy and timestamps. Settings shortcuts focus the existing company, applications, appearance and available notification sections.
- Picking a route point on the map clears the obsolete address field even after an unsuccessful search. The Chromium suite checks the new coordinates and the cleared address at desktop and phone widths.
- These changes use the existing hosted WebView. Android shell behavior, Gateway contracts, B3 and Cargo transitions, telemetry, proof policy and feature defaults are inherited from the baseline. Deploying the web revision is a separate release action.

### Chromium gallery

Each before/after pair uses the same synthetic Chromium fixture and the bundled fallback basemap. The seven primary phone screens use an Owner with a second company available. Inspector and the desktop comparisons use the Dispatcher fixture.

| View | 360 × 800 light | 390 × 844 dark | 1440 px light |
| --- | --- | --- | --- |
| Fleet Map | [Before](screenshots/mobile-product/before/360-light-map.png) · [After](screenshots/mobile-product/after/360-light-map.png) | [Before](screenshots/mobile-product/before/390-dark-map.png) · [After](screenshots/mobile-product/after/390-dark-map.png) | [Before](screenshots/mobile-product/before/1440-light-map.png) · [After](screenshots/mobile-product/after/1440-light-map.png) |
| Inspector | [Before](screenshots/mobile-product/before/360-light-inspector.png) · [After](screenshots/mobile-product/after/360-light-inspector.png) | [Before](screenshots/mobile-product/before/390-dark-inspector.png) · [After](screenshots/mobile-product/after/390-dark-inspector.png) | [Before](screenshots/mobile-product/before/1440-light-inspector.png) · [After](screenshots/mobile-product/after/1440-light-inspector.png) |
| Overview | [Before](screenshots/mobile-product/before/360-light-overview.png) · [After](screenshots/mobile-product/after/360-light-overview.png) | [Before](screenshots/mobile-product/before/390-dark-overview.png) · [After](screenshots/mobile-product/after/390-dark-overview.png) | [Before](screenshots/mobile-product/before/1440-light-overview.png) · [After](screenshots/mobile-product/after/1440-light-overview.png) |
| Shipments | [Before](screenshots/mobile-product/before/360-light-shipments.png) · [After](screenshots/mobile-product/after/360-light-shipments.png) | [Before](screenshots/mobile-product/before/390-dark-shipments.png) · [After](screenshots/mobile-product/after/390-dark-shipments.png) | — |
| Events | [Before](screenshots/mobile-product/before/360-light-events.png) · [After](screenshots/mobile-product/after/360-light-events.png) | [Before](screenshots/mobile-product/before/390-dark-events.png) · [After](screenshots/mobile-product/after/390-dark-events.png) | — |
| Proofs | [Before](screenshots/mobile-product/before/360-light-proofs.png) · [After](screenshots/mobile-product/after/360-light-proofs.png) | [Before](screenshots/mobile-product/before/390-dark-proofs.png) · [After](screenshots/mobile-product/after/390-dark-proofs.png) | — |
| Devices | [Before](screenshots/mobile-product/before/360-light-devices.png) · [After](screenshots/mobile-product/after/360-light-devices.png) | [Before](screenshots/mobile-product/before/390-dark-devices.png) · [After](screenshots/mobile-product/after/390-dark-devices.png) | — |
| Settings | [Before](screenshots/mobile-product/before/360-light-settings.png) · [After](screenshots/mobile-product/after/360-light-settings.png) | [Before](screenshots/mobile-product/before/390-dark-settings.png) · [After](screenshots/mobile-product/after/390-dark-settings.png) | — |

### Reproduce the checks

Run the MiniDapp UI regression workflow for the full Chromium matrix, including the PostgreSQL-backed Workspace tests. Run `python3 tools/check-design-system.py` and `python3 scripts/package-minidapp.py /tmp/trackium-lite.minidapp.zip` for design and web package validation.

The Lite shell build requires JDK 21, Android SDK platform 36 and build tools 35.0.0. At the PR head, run:

```sh
apps/android/gradlew -p apps/lite-android --no-daemon \
  :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest
```

The debug APK loads the configured hosted origin. For handset acceptance, record the hosted source revision separately. On a controlled company in the hosted revision under test, repeat Explorer → Inspector → Shipment Events → Back, Company switch, fullscreen → Back, keyboard and landscape navigation, reconnect, and manager versus Viewer proof export. Record handset/WebView versions and test gesture and three-button navigation. Handset acceptance remains a release gate.

### CTO acceptance matrix

| Destination or flow | Disposition | Working behavior and verification |
| --- | --- | --- |
| Overview | Implemented and tested | Cargo attention leads the phone layout. The empty work queue offers a shipment shortcut. Recent changes and counts describe loaded data. Dispatch tests exercise ordering, an empty snapshot, freshness and authorized off-page Inspector navigation. |
| Fleet Map and Inspector | Implemented and tested | The Explorer/Map/Inspector dock retains selection and viewport. Inspector shortcuts focus Route, Operations and History. Planner review focuses the existing route actions. Chromium checks keyboard focus, route picking, creation, draft editing, retained geometry and navigation back to the selected shipment. |
| Shipments | Implemented and tested | Shipment view and permitted creation lead the phone registry, followed by search and optional filters. An empty view and a filter with no matches have distinct messages. Tests open the matching Inspector and exercise creation, search and pagination. |
| Events | Implemented and tested | Shipment names, event categories, timestamps and scope are visible. Category filtering distinguishes warnings, device observations, operational decisions and shipment records. An Integritas association requires a matching event and shipment ID. Chromium checks multiple shipments, focus and filter restoration after visiting Inspector, and filter-empty feedback. |
| Proofs | Implemented and tested | Compact search and disclosures preserve page limits and proof-status explanation. Publication and independent integrity checks have separate labels. Mobile fixtures exercise verify results, publication states, and Viewer restrictions. |
| Devices | Implemented and tested | Inventory and search precede enrollment. Authorized enrollment remains reachable by a shortcut. Position summaries show radio accuracy. Device dialogs provide focused access to observation history and Physical Device Lab. Tests exercise GNSS absence, Cell/LBS last known, diagnostics, and dialog focus return. |
| Settings and company switch | Implemented and tested | Company, access, applications and appearance shortcuts target existing sections. The PostgreSQL-backed customer workflow switches company at 390 px; session tests cover revocation and clearing old Inspector context. |
| Manual completion, route approval, checkpoint provenance | Inherited and verified | Existing authorized actions and validation remain in Operations and Route. Chromium exercises permitted reporting and manual completion, rejection, retry, and Viewer restrictions. |
| Loading, unavailable Gateway and session expiry | Inherited and verified | Shared Gateway status, reconnect and fail-closed session state are used across the workspace. Chromium exercises offline/expired state, data clearing and reload. |
| Android Back, trusted origins, export bridge and shell recovery | Inherited and verified | Browser scenarios and existing Android unit and offline shell instrumentation cover the applicable contracts. |
| Tenant-wide operation queues, QR pairing, Core and blockchain changes | Intentionally excluded | The mobile workspace uses authorized loaded pages and the existing Inspector workflow. |
| Live services and physical Android | Blocked | No physical handset or authorized hosted test rollout was available. Fixture and offline-emulator results leave real WebView keyboard/insets, gesture and three-button Back, rotation, hosted sign-in and company switching, reconnect, and authorized download/share unverified on handset. |
