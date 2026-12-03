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
