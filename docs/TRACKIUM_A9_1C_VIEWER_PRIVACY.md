# A9.1c Viewer privacy and legacy evidence

Baseline: Trackium main `3d98034f728a9850cfe8ff165828e3f956f9f6d5` (includes A9.1a).

## Root cause and policy

Legacy Cargo and proof reads in `services/gateway/src/cargo/api.js` accepted the read scope and returned storage-oriented representations. A Cargo ledger entry can contain closure rationale, actor/account and membership references, operational evidence references and raw telemetry links inside its canonical payload. The workspace's Viewer presentation could hide those fields while the HTTP response still carried them.

The Gateway now projects restricted reads through explicit allowlists in `services/gateway/src/cargo/read-projections.js`. Viewer and read-only bearer/paired principals receive these projections. Existing eligible shipment managers and evidence publisher identities keep their prior access. Existing field-role route checks, tenant predicates, session validation, CSRF and demo feature restrictions still apply.

| Route | Restricted read | Existing authorized evidence access |
| --- | --- | --- |
| `GET /v1/shipments`, `GET /v1/shipments/:id` | Cargo status, planned route/checkpoints, conditions, alert flags, authorized device association and dates. Omits ledger head and telemetry record pointers. | Existing shipment read |
| `GET /v1/shipments/:id/events` | Record ID, Shipment, type, sequence, times and source. `payload` exposes only recognized Cargo state pairs for lifecycle events. No canonical payload, raw audit metadata or hashes. | Existing canonical event read |
| B3 list, active route, revision detail and compare | Explicit route projection described below | Existing B3 read |
| `GET /v1/shipments/:id/proofs`, `GET /v1/proofs/:id`, `GET /v1/integritas/proofs` | Explicit references, persisted lifecycle or test status, network and available confirmation metadata. Omits canonical evidence, commitments, raw receipts, publisher addresses, operation identifiers and internal errors. | Existing proof read |
| Minima and Integritas bundle/verify routes, Minima local-job export | 403 before record lookup, subject to existing feature/demo checks | Existing export, verification and signing-job rules |
| `GET /v1/proof-publisher` | Enabled and network readiness only, subject to existing demo restrictions | Existing publisher status |
| Cargo notifications | Event and Shipment references, type, time, status and delivery state | Existing notifications read |
| Evidence Timeline, completion and operations | Existing Timeline and completion Viewer projections. Operations remains manager-only. | Existing endpoint permissions |

Cursor and paging envelopes stay compatible. Restricted clients that parsed canonical event payloads must use the summary fields. Viewer Verify/Export controls are hidden in Lite. Established signed native publisher permissions and hardware telemetry routes retain their existing policies. The change does not authorize publication.

## Restricted B3 response fields

All surfaces expose `generation` and `active_revision_id`.

- List: `revisions[]` contains `id`, `version`, `state`, `profile`, `calculated_at`, `distance_m`, `estimated_duration_s` and `graph` (`id`, `engine_version`, `osm_snapshot`).
- Compare: `from` and `to` use the list fields plus `stops[]` (latitude and longitude) and `truck` (height, width, length, weight and axle load in their existing API units). `delta` contains `distance_m` and `estimated_duration_s`.
- Active and detail: `revision` (nullable for active) includes `id`, `version`, `state`, `stops`, `calculation`, and `audit[]` (state, generation and occurrence time). Calculation retains profile, calculated time, graph, optional truck parameters, recognized warnings and the unsupported alternatives indicator with an empty list. Its route contains geometry format, distance, duration and legs. Each leg retains encoded shape, distance, duration and maneuvers. Maneuvers retain type, instruction, distance, duration and begin/end shape indices.

Actual B3 audit rows carry an actor account ID on active and detail reads. List and compare omit audit rows in SQL, but both contain persisted graph JSON and compare also contains persisted stops and truck JSON. All four paths now project those substructures explicitly. Cargo route points and conditions also use field allowlists. Proof verification status fields and notification summaries accept only scalar values (or serialized dates). Raw receipts, verification payloads and notification delivery errors remain outside restricted responses.

## Integrity and rollout

No migration or data rewrite. Redaction is applied after the authorized tenant-scoped lookup. The ledger, canonical bytes, hash chain, commitments, Integritas and Minima verifier inputs and authorized bundles retain their original representation. No feature flags are required. Reverting the change restores earlier response shapes and reopens the Viewer privacy issue, so rollout for a restricted external audience must remain blocked if reverted.

The PostgreSQL HTTP regressions exercise a synthetic closure, paginated legacy reads, proof summaries, raw verify/export denial, a read-only bearer, an authorized canonical export, cross-tenant lookup and membership revocation. Closed demo regression covers a Viewer and a read-only Core paired session.
