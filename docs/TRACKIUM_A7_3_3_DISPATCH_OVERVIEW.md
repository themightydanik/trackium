# Trackium A7.3.3 — Scoped Dispatch Overview

Baseline `a6da70acc47db4c92892532eeb7577ee69c5ce5d` after PR #137. Fleet Map remains the default authenticated workspace. This change implements the scoped Overview agreed in the [workspace audit](TRACKIUM_A7_3_0_WORKSPACE_INFORMATION_ARCHITECTURE.md#overview-design-and-metric-feasibility). Shipment links use the [A7.3.1 Inspector navigation](TRACKIUM_A7_3_1_NAVIGATION.md). Operational work stays in the [A7.3.2 Inspector](TRACKIUM_A7_3_2_INSPECTOR_WORKSPACE.md).

## Before and after

| Before | After |
| --- | --- |
| Overview mounted an Operations map and showed a lifecycle chart. | One snapshot summary, a Cargo attention list and a recent Cargo sample. Fleet Map owns geography. |
| Headlines could read as company totals. Draft appeared as Planned, while Delivered and Completed were grouped as Arrived. | Metrics identify their loaded scope. Rows show their actual Cargo status. Delivered counts only Delivered. |
| The dispatch board showed ordinary active shipments. | The attention list shows explicit Cargo temperature or route flags. The empty state describes only the loaded snapshot. |

## Metric and link sources

| Indicator | Source and scope |
| --- | --- |
| Loaded shipments | Authorized detail rows retained from the client’s current `/v1/shipments?limit=25` page. |
| Active / Delivered | Counts of exact `active` / `delivered` states, respectively, from those rows. |
| Cargo alerts | Loaded shipments where `temperature_violation` or `route_violation` is true. Each shipment counts once. |
| Cargo events | Number of authorized Cargo events held in the snapshot, up to 50 per loaded shipment. |
| Recent Cargo activity | At most five of those events, newest event time first with event ID breaking ties. An explicit `shipment_id` must match a loaded shipment before the UI displays its name or Inspector action. Events shows the existing broader authorized register. |

The attention list shows up to six flagged shipments. It sorts by number of current flags descending, newest matching loaded alert time next, and shipment ID ascending as the final tie-breaker. Ordinary active status alone confers no eligibility. Terminal or Draft rows can still carry a Cargo flag and retain their own status. The timestamp describes the latest matching Cargo ledger event in this snapshot, when loaded. Human operational incidents, reviews, and closure exceptions have separate meanings and are outside this list.

## Snapshot freshness, permissions and navigation

A next cursor means another page is available. Even without a next cursor, event reads remain bounded per loaded shipment and only successful authorized detail reads count. While switching from Fleet Map, Overview waits for its own snapshot so a map-only selected shipment cannot inflate its counters. The refresh timestamp is the client’s recorded time of a completed snapshot. The existing Gateway status marks a snapshot older than five minutes as stale. Missing time, empty data, empty attention, and connection loss have distinct states. Connection or authorization loss clears the displayed snapshot.

The viewer sees the same scoped presentation for Cargo records the Gateway already authorizes. Demo sessions carry demo labeling and retain actual event trust wording. Overview adds no requests for operations, completion, or the evidence timeline, and it exposes no new proof metadata. **Open on Fleet Map** uses the established tenant-scoped lookup and can resolve an authorized shipment outside the map’s current page. No role, API, feature flag, or migration changes are required.

## Screenshots and verification

[Before, A7.3.0 baseline](TRACKIUM_A7_3_0_WORKSPACE_INFORMATION_ARCHITECTURE.md#design-system-mobile-and-screenshots). After captures use isolated Chromium fixtures.

- [Desktop 1440 Light](a7-3-3/overview-1440-light.webp)
- [Mobile 390 Dark](a7-3-3/overview-390-dark.webp)
- [Mobile 320 Light](a7-3-3/overview-320-light.webp)

Chromium checks the full 25-row page, cursor and no-cursor states, ordering, status distinctions, explicit event associations, empty and unknown-refresh states, cross-company clearance, and off-page navigation. Responsive checks include keyboard focus and 200% text.

## Rollback and A7.3.4

Revert the UI bundle through the normal release process. There are no persisted changes to roll back. A7.3.4 can use the existing Shipment and Timeline intents for authorized links from Events and Proofs. Any global event totals, record-level timeline lookup, or proof-to-event navigation beyond explicitly stored references needs a separate API and authorization review. Physical Android WebView remains a separate pilot gate.
