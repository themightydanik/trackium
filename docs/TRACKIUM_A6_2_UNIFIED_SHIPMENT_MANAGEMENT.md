# Trackium A6.2 Unified Shipment Management

## Baseline and architecture

The work starts at main `251d246`, which includes A6 (#124), page scrolling for the Inspector (#125) and basemap cleanup (#126). Open work on pilot preflight and Core-first access is independent. Cargo already provides scoped creation, Draft updates and state transitions. Shipment creation receipts are tenant-scoped. B3 independently stores calculated geometry, graph provenance and revision audit. A5.2 geocoding and A6 selected-shipment restoration remain in place.

Lite Shipments is a read-only registry with search, pagination, status and archive filters, endpoints and timestamps. The primary row operation opens the record on Fleet Map, including history or records outside the current map manifest. The registry Create shipment button opens the map editor. The legacy form remains for Core or standalone compatibility. Fleet Map owns Draft edits, calculation, revisions, transitions, archive, restore and delete. Editing Draft metadata and planned stops does not overwrite a saved B3 revision. The editor uses page scrolling.

## Cargo transitions

| Cargo state | Fleet Map menu |
|---|---|
| Draft | Activate with an enabled tenant device, Cancel shipment |
| Active | Mark delivered only when all checkpoints are recorded as visited, Cancel shipment |
| Delivered | Complete shipment |
| Completed / Cancelled / Archived | No status mutations |

The same native status control is used beside the Explorer row and in the Inspector. Viewer receives a static badge. Owner, Admin and Dispatcher use their existing shipment scope. The menu does not remove Gateway's checks. Cancellation requires confirmation. An in-flight guard prevents double submission within the tab. The server's row lock and existing audit still apply. Draft edits send the record's event sequence as an optional precondition. An older sequence returns 409 and leaves the record and event chain intact.

## One save with two transactions

1. Calculate a preview using Valhalla. Save shipment freezes Cargo payload and request UUID and sends the existing create request.
2. Once Cargo returns the Draft's ID, keep it selected and submit the initial proposal on the existing B3 endpoint using generation zero. B3 verifies its head and performs the authoritative calculation and persistence. Geometry, distance, duration and graph provenance after a successful save come from that revision.
3. Report success only after B3 confirms. The revision remains Proposed. Approval and activation are separate, existing actions.

| Outcome | Recovery |
|---|---|
| Cargo response lost | Retry the exact frozen Cargo payload and request UUID. |
| Cargo confirmed, B3 request failed or response lost | Keep the saved Draft selected. Explicit Retry saving route resends the exact B3 request and expected generation. The existing B3 receipt returns the original revision if it committed. |
| Competing B3 revision changes the head | Refresh history and require deliberate editing. The initial save attempt never advances its expected generation. |
| Connection lost in the same tab | Hold the in-flight inputs in memory during temporary disconnect and resume only after the same authenticated session returns. No background replay. |
| Forced reload during partial save | If Cargo committed, reopen the selected Draft or locate it in the registry, then check stored route history before creating another record or proposal. In-memory retry inputs do not survive a forced reload. |

Tenant and session selection storage records a shipment ID only. Reload fetches stored B3 geometry, prioritizing Active and then the latest available Approved or Proposed revision. The pending line is visibly distinct from the yellow planned checkpoints. A shipment with no saved revision reports No saved road route. Historical reads do not invoke the routing engine.

## Rollout and rollback

Review the actual Gateway and Chromium checks, then release matching Lite assets and Gateway together through the approved process. Inspect a disposable Draft and route proposal across reload and check a Viewer session. B4 graph, telemetry, proofs and geocoding credentials are outside this change. There is no migration. Rollback restores the previous application and Gateway pair without deleting shipments, route revisions, events or receipts. Keep a list of any Drafts that reached Cargo but failed initial route persistence during rollout.

## Chromium evidence

The UI captures use an isolated fixture with a recorded Valhalla response. The disposable private Gateway test separately creates a real Cargo Draft, calls Valhalla and stores the initial B3 revision in PostgreSQL. It reloads that shipment, asserts the same revision and graph, and exercises Cargo activation and cancellation. The loss-of-response test covers replay of both frozen request bodies. The PostgreSQL test covers concurrent receipt use, stale Draft edit, cross-tenant updates, disabled devices and incomplete deliveries.

- [Create 1440 Light](maps-a6-2/create-1440-light.webp) · [Create 1440 Dark](maps-a6-2/create-1440-dark.webp)
- [Create 390 Dark](maps-a6-2/create-390-dark.webp) · [Create 320 Light](maps-a6-2/create-320-light.webp)
- [Stored Proposed route after reload](maps-a6-2/restored-proposed.webp)
- [Shipment registry](maps-a6-2/registry.webp) · [Fleet Inspector and shipment status](maps-a6-2/fleet-status.webp) · [Archived registry](maps-a6-2/registry-archive.webp)
