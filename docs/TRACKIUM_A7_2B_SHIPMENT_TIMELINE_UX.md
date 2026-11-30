# A7.2b — Unified Shipment Timeline UX

Verified baseline `925196a6d811017931bed373e6e51361a279ec5a` (#133). The design follows the A7.0 evidence axes, the [operational command contract](TRACKIUM_A7_1B_OPERATIONAL_COMMANDS.md), the [completion workflow](TRACKIUM_A7_1C_2B_FLEET_COMPLETION.md), and the [A7.2a API](TRACKIUM_A7_2A_EVIDENCE_TIMELINE.md).

## Fleet Inspector walkthrough

1. Select a shipment and choose **Open timeline** in Fleet Inspector. The first request fetches 20 records, newest first in the Gateway's receipt ordering. No evidence requests are made until the timeline is opened.
2. Read the event type, occurrence time, source, operational disposition and checkpoint in the default view. Expand **Evidence details** for recorded time, actor, device, original outcome, reason, relationships and persisted proof metadata. Cargo state, accepted human decisions, observation trust, integrity checks and publication are separate labels.
3. In the details, select a relationship when its target is already loaded. Keyboard focus moves to the referenced event. Embedded observations can be reached through their loaded Cargo item. An unresolved reference is text. The current Gateway has no authorized lookup by timeline record ID, so the UI uses the existing paging controls.
4. **Load more evidence** follows the opaque server cursor and deduplicates by stable timeline ID. A changed revision or HTTP 409 stops pagination and offers **Refresh from page one**. The first page is replaced only after a successful refresh. Requests are aborted and loaded data discarded on shipment, role, tenant, session or workspace change. There is no timeline polling. Evidence refresh retains Fleet Map selection and camera.
5. A disabled endpoint shows an unavailable state. Viewer sees only the Gateway's redacted view. Driver, Warehouse and demo identities receive no timeline controls or requests.

## Events and Proofs walkthrough

Events retains the existing Cargo event search and snapshot. A row shows its shipment and whether it is a Cargo ledger event, device observation or managerial closure. **Open shipment timeline** follows the existing selected-shipment path and opens Fleet Inspector. Its request uses the explicit shipment ID.

Proofs preserves the existing list, verification and export actions. It distinguishes Minima commitment creation, publication progression, last-check confirmation and unsuccessful or unavailable checks. Integritas remains marked TEST_ONLY. A persisted proof's explicit shipment relationship opens the shipment timeline; the timeline binds proof metadata to Cargo events only through Gateway references. Publication and commitment integrity make no independent claim about physical delivery.

## Verification and compatibility

Chromium tests use API fixtures in the real Lite workspace. They cover mixed records, loaded and unresolved relationships, append/deduplication, stale revisions, role changes, disabled endpoints, pending selection changes, expiry, tenant isolation in the browser, navigation, keyboard focus, camera stability and narrow viewport overflow. PostgreSQL Gateway tests separately exercise the unchanged endpoint and read policy. MiniDapp packaging includes the new script. Android Lite continues to load the existing Gateway Web experience. The build is checked separately from physical WebView acceptance.

| View | Chromium capture |
|---|---|
| Desktop 1440 Light | [Fleet Inspector](a7-2b/timeline-1440-light.webp) |
| Desktop 1440 Dark | [Fleet Inspector](a7-2b/timeline-1440-dark.webp) |
| Mobile 390 Light | [Fleet Inspector](a7-2b/timeline-390-light.webp) |
| Mobile 320 Dark | [Fleet Inspector](a7-2b/timeline-320-dark.webp) |
| Desktop Events | [Cargo event register](a7-2b/events-1440-light.webp) |
| Desktop Proofs | [Persisted evidence](a7-2b/proofs-1440-light.webp) |

The API flag still defaults to off. The UI discovers availability on explicit open. Roll back by restoring the previous Lite bundle; Gateway contracts, migration 025, shipment and proof records stay in place. There is no Gateway migration or server behavior change in this PR.

## A7.3 handoff

Events and Proofs still draw from their existing authorized snapshots. Keep those scope and freshness cues when unifying navigation. A direct event deep link, friendly actor names, and a terminal-disposition subtype distinct from generic managerial review would require explicitly reviewed API data. A shipment link returns to the correct Inspector; it does not promise that a deep event is on the first page. Production-scale performance and physical WebView acceptance remain rollout gates.
