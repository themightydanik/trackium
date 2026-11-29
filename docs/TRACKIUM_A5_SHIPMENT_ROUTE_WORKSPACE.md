# Trackium A5.1 Shipment and route workspace

## Architecture audit

Fleet Explorer and Shipment Inspector already share one Leaflet instance, selection, polling and overlay state. The legacy Shipments form writes Cargo checkpoints, B2 calculates a transient Valhalla preview, and B3 persists and audits route revisions. Cargo's Working and History views, archive and delete restrictions, and existing device requirements remain the source of truth.

A5.1 puts the create and route editors in the Inspector. Select or drag A, B and intermediate stops on the map. The same stops can be reordered or removed in the panel. Map selection works from the keyboard by focusing the map and pressing Enter at the center. Advanced coordinate entry remains available. Moving any stop withdraws the previous preview until the user recalculates.

Save shipment creates a Draft with the planned checkpoints. Save route proposal is a separate action using B3. Approval and activation remain separate operations governed by the existing permissions and generation checks. Editing an active version opens an independent draft, with the active route available for comparison until a new version activates. Route history contains previous versions and version-specific actions.

If a create response is lost, retry reuses the original request identifier and payload. Gateway serializes concurrent requests for the same tenant and identifier, rejects different input paired with that identifier, and commits the shipment and genesis event together. A successful shipment save stays visible even if the separate B3 proposal fails. The browser keeps unsaved workspace state in memory during the session. After a forced reload, check the Working list before creating the shipment again.

## Address search

A5.2 remains open. Public Nominatim prohibits autocomplete and has a service-wide limit of one request per second. The Photon public demo provides no availability guarantee and may throttle or ban extensive use. The editor can label a location confirmed on the map or entered in Advanced, and states that address search is unavailable. No external geocoder receives the input. A5.2 requires an approved provider, a bounded Gateway adapter, and a versioned contract for address provenance.

- [OSMF Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/)
- [Photon public demo policy](https://github.com/komoot/photon#demo-server)

## Evidence

Chromium captures use an isolated shipment fixture and the recorded Kyiv B1 Valhalla result. The route runs from Maidan Nezalezhnosti to the area of Lybidska. No observed GPS markers were created. A fresh local Valhalla 3.6.3 run on the B1 Ukraine graph also returned 4.918 km and 406.171 seconds. The targeted Chromium suite passed nine tests. The PostgreSQL backup and restore drill verified migrations 001–021. The browser test covers map point selection, drag invalidation, the independent save and proposal actions, an unknown save outcome and a same-key retry. The PostgreSQL test covers simultaneous requests, exact replay, changed input and tenant isolation.

| Workspace | Chromium |
|---|---|
| Desktop Light | [1440 px](maps-a5/a5-create-1440-light.webp) |
| Desktop Dark | [1440 px](maps-a5/a5-create-1440-dark.webp) |
| Mobile Light | [320 px](maps-a5/a5-create-320-light.webp) |
| Mobile Dark | [390 px](maps-a5/a5-create-390-dark.webp) |
| Draft saved before proposal | [Desktop](maps-a5/a5-created-draft.webp) |
| Editing while v2 is active | [Desktop, isolated Valhalla stack](maps-a5/a5-edit-active.webp) |

## Rollout and rollback

1. Confirm Gateway and browser CI, take the standard database backup and record the previous successful deployment.
2. Apply migration 021 with the normal Gateway migration procedure before exposing the A5 assets. Allow for the Cargo shipment index build in the maintenance window and verify the migration completes.
3. Release Gateway and its matching Lite assets together. Check readiness and routing, then use an authorized isolated test tenant to exercise Draft creation, proposal, approval, activation and edit without creating GPS observations. Verify an archived shipment and a Viewer cannot enter route editing.
4. To withdraw the UI, restore the previous Lite assets while retaining migration 021 and the Gateway receipt handler for outstanding retries. If Gateway itself must be rolled back, withdraw A5 assets first and account for any in-flight clients before restoring the prior image. Leave receipt columns and the index in place. Legacy shipment creation without a request identifier remains supported.
