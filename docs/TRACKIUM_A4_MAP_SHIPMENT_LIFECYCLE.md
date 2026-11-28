# Trackium A4 · Map typography and shipment workspace

A4 starts at `f176c51` (Maps A3.2). The supplied task describes observations from Production. A Production screenshot attachment was unavailable in this workspace. The gallery uses matched Chromium captures of that base and A4 on the same public-coordinate test shipment and viewport. It uses provider tiles and archived Valhalla geometry. No GPS observations were generated.

## Map changes

| Layer | Light | Dark |
|---|---|---|
| Places | Stronger ink and a light halo, with larger city labels than suburbs. Prefer one local name to doubled transliteration. | Brighter settlement text and a dark halo on a slate base. Apply the same local-name hierarchy. |
| Street names | Noto Sans Bold for major roads, Regular for minor roads, restrained size scaling and repetition spacing. Major names can appear earlier when supplied by the current tiles and collision placement permits. | Prioritize major road names before minor labels. Use mixed case, the verified glyph stacks, and distinct halo and text colors. |
| Roads and land | Keep Liberty's road and land hues so the active route remains distinct. | Warm motorways, brighter primary roads and subdued local roads. Separate built-up areas, buildings, green space, water and boundaries. |
| POI | Delay secondary labels and preserve transit symbols where the provider supplies them. | Add restrained late-zoom labels for transit from the existing vector source. |
| Route overlays | Enlarge the calculated route's origin and destination rings. Existing planned, road, draft, preview and reported layers keep their geometry and semantics. | Same overlay rules. Calculated geometry remains visually distinct from dashed planned connections. |

Direct HTTPS checks retrieved existing Noto Sans Regular and Bold glyph ranges `0-255`, `256-511`, and `1024-1279`. Parsing the provider PBFs verified `AéŁżЄіїґ` in both stacks. OpenFreeMap remains the configured first choice. CSP, worker URLs, the provider allowlist and fallback are inherited from A3.2. Settlement and road data, label coverage and the amount of collision suppression vary with provider zoom and viewport.

## Workspace lifecycle

| Action | Who | Eligible records | Effect |
|---|---|---|---|
| Cancel | Existing shipment-write permission | Draft or active under the existing transition rules | Business transition to `cancelled`. Cargo records the usual status event. |
| Archive | Owner, Admin, Dispatcher with shipment-write scope | Completed or cancelled, currently unarchived | Set `archived_at` and keep business status and history. |
| Restore | Owner, Admin, Dispatcher with shipment-write scope | Archived shipment | Clear the archive marker. The terminal business status returns to History. |
| Delete | Owner or Admin with shipment-write scope | Draft with no recorded activity beyond creation/edits and no protected dependencies | Set `deleted_at` and hide the shipment from normal lists and direct shipment/B3 reads. Retain database records and immutable event history. |

A newly created draft already has a creation event and planned checkpoints. Physical deletion would break those retained links. Deletion therefore uses a tombstone and rejects drafts with checkpoint evidence, non-draft activity, route revisions, simulations, Cargo proofs or Integritas references. Historical cancellation is managed through archive. Existing proof records, checkpoints, events and device telemetry remain intact. The work-only view contains draft, active and delivered (awaiting completion). Fleet Explorer can switch to History or Archived. Shipments has working, draft, completed, cancelled, archived and all views. Owners can find archived records and restore them without altering status.

Migration 020 adds timestamps, a workspace version and an immutable audit table keyed by tenant and request UUID. Read access uses existing tenant scopes. New writes require a customer cookie session, CSRF and eligible role. `GET /v1/shipments?view=<view>` filters before cursor pagination. Older callers that omit the view get the current unarchived list. `POST /v1/shipments/:id/workspace/{archive,restore,delete}` accepts `request_id`, `expected_version` and decimal-string `expected_sequence`. A shipment row lock and both expected values reject conflicting writes. A matching successful request replays its receipt without additional audit records. The audit stores actor, shipment, outcome action and database timestamp independently of the Cargo proof outbox. Archived B3 history remains readable. New B3 writes are guarded at the shipment lock while archived or deleted. A background proof that was already in flight can still retain its evidence on a tombstoned draft. A4 does not move or erase that evidence.

## Deployment and rollback

Apply migration 020 through the normal Gateway migration path after review, with a verified database backup and recovery reference. Migration 020 briefly needs an exclusive lock on the shipment table. Validate fresh and existing tenant lists, user role restrictions, the archive view, B3 read access, dependency rejection and local basemap fallback before opening traffic. A4 does not require a change to the OpenFreeMap flag or provider configuration.

For a map-only regression revert the styling files while retaining workspace readers. After any archive or deletion has committed, retain migration 020, its audit and tombstone-aware Gateway reads. Rolling straight back to a pre-020 binary after operations can make suppressed rows visible again. Use a forward fix or a compatible rollback that preserves filtered reads and disables further management actions. Before any workspace actions have committed, the previous application can be restored with the additive columns/table left in place. Do not drop the columns or audit table as a rollback step.

## Checks

Local E2E uses disposable PostgreSQL schemas and Chromium, with registration, shipment creation, Fleet Explorer, draft deletion, cancellation, archive/restore and an imported Integritas-linked draft for retention validation. It checks missing CSRF, viewer denial, tenant separation, competing versions and idempotent replay. The local OpenFreeMap probes exercise real tile and glyph delivery and saved road geometry in both themes at Kyiv z7/10/13/16, Lviv z13, Odesa z13, the Kyiv urban route and Kyiv–Zhytomyr. Mobile Chromium is browser evidence. Physical Android is outside the executed checks. The disposable Gateway backup/restore drill passed with schema checksums through 020 and the workspace audit table in its restore snapshot.

## Matched visual evidence

- [Kyiv z13, Light before and after](maps-a4/light-kyiv-z13-comparison.webp)
- [Kyiv z16, Dark before and after](maps-a4/dark-kyiv-z16-comparison.webp)
- [Kyiv road route and planned checkpoints, Dark before and after](maps-a4/dark-kyiv-city-route-comparison.webp)
- [Mobile Chromium, 320 px](maps-a4/mobile-320.webp)
- [Mobile Chromium, 390 px](maps-a4/mobile-390.webp)
- [Local fallback](maps-a4/provider-fallback.webp)
- [Draft removal confirmation](maps-a4/a4-delete-dialog.webp)
- [Cancelled shipment found in Archived](maps-a4/a4-archived-list.webp)
