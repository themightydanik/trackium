# A7.2a — Shipment evidence timeline

Verified baseline `199dbb5b89f9a675baf1af434c592ded2c0fb4c4` (#132). This is a read-only Gateway foundation. It leaves Cargo, B3, operational commands, telemetry trust, proof eligibility and publisher behavior intact.

## Source and relationship inventory

| Source | Timeline representation and explicit links |
|---|---|
| `cargo_events`, migration 002 | One item per historic ledger entry. `recorded_at` orders the item; `event_time` is its recorded occurrence. The bound device and source trust describe association. Cargo closure events link by their stored completion request ID. The endpoint does not recompute chain validity. |
| `cargo_operational_events`, migrations 023–024 | One event per report, decision, invalidation or terminal disposition. Direct links use the stored event IDs, and current validity uses the latest effective projection and its explicit invalidation references. Reported outcome is immutable. A previous accepted decision may be invalidated, require review or be historically accepted. Replacement links are not inferred merely from a new acceptance at the same checkpoint. |
| `cargo_shipment_completions`, migration 024 | One receipt item keyed by its request ID, linked to accepted reports and decisions at closure and to the Cargo event IDs persisted in the receipt. Reason, unmet conditions and corroboration are the closure snapshot. Later dispositions appear as separate records. |
| `telemetry_events` and `cargo_checkpoints` | A telemetry observation is embedded once in its Cargo `telemetry_recorded` item. The explicit telemetry ID, tenant, bound device and canonical hash must match. Checkpoint relationships use stored references only. A separate `checkpoint_reached` item references the observation without duplicating its payload. Raw packets, coordinates, device secrets and unrelated device history are outside this endpoint. A missing join leaves observation evidence unavailable. |
| `cargo_integritas_requests/states`, migration 010 | Attach persisted TEST_ONLY metadata by the request's tenant/event link. A state called `verified` remains a test status and provides no independent on-chain claim. |
| `cargo_proofs`, migration 003 | Attach Minima records by tenant, shipment and event. Live `publication_state` is the persisted monitor state. `confirmed_at_last_check` requires the stored confirmed state, confirmed monitor result and check timestamp. Test mode is `test_only`. No live verification, payload export, transaction IDs or publisher material is accessed. |

The existing Cargo Events endpoint exposes its own ledger pagination and payload. Shipment Proofs and Integritas list/verify/bundle surfaces retain their permissions and behavior. The timeline returns a sanitized projection of persisted evidence, independent of provider reachability. It never infers a telemetry-to-human-report or proof-to-operational decision link by time, position, actor, checkpoint or assigned device. It never treats accepted human evidence, integrity attestation, or publication as physical corroboration.

## API

`GET /v1/shipments/:id/evidence-timeline?limit=50&cursor=...`

Returns `{revision,items,next_cursor}`. Each item has a stable `id` (`source:source_id`), `source`, `source_id`, `category`, `occurred_at`, `received_at`, `provenance`, and source-specific `data`. Manager items may include `actor`, `associated_device_id`, `associated_device_trust`, `trust`, `recorded_outcome`, `operational_disposition`, `observation`, `related` or `integrity`. An observation's own source, trust and timestamp basis appear inside its normalized object. A missing relationship does not imply that the external evidence does not exist. An empty Cargo integrity array means no matching persisted proof record.

`related` entries contain `source`, `id` and `relation`. Example report links include `decision` and `requires_review_due_to`. A confirmed Minima commitment has `integrity_status:"confirmed_at_last_check"` and `checked_at`. `updated_at` records metadata freshness, distinct from current chain verification. The timeline returns no generic verified boolean. Closure's `telemetry_corroborated` is the separately recorded closure fact.

| Role/identity | Access |
|---|---|
| Non-demo Owner, Admin, Dispatcher | Tenant-scoped normalized timeline for one shipment, including historical shipments. |
| Non-demo Viewer | Cargo legacy state transitions and restricted closure items only. No operational history, actor/device metadata, private reasons, proof metadata, or hidden relationships. |
| Driver, Warehouse, demo, bearer, paired/native | No access. |

Authentication reuses the existing customer authorization and rechecks session, account and membership in the page snapshot. Expired or revoked principals cannot obtain subsequent pages. Deleted or cross-tenant shipments and disabled endpoints return 404. Malformed cursors or limits outside 1–100 return 400. Writes are unsupported. The feature flag `LITE_SHIPMENT_EVIDENCE_ENABLED` defaults to off.

## Paging, consistency and performance

Default page size is 50, maximum 100. Sort newest first by server receipt/record time, source rank (closure, operational, Cargo), and UUID, with full PostgreSQL microsecond precision inside the cursor. Read each page with a short PostgreSQL repeatable-read, read-only transaction. There is no advisory, membership or shipment row lock and no transaction held between HTTP requests. Inserts, concurrent dispositions and proof-state metadata changes are detected between pages by a shipment- and principal-scoped revision. A changed revision returns 409. The client then discards the cursor chain and intentionally reloads page one. Viewer revisions exclude hidden activity and proof state so their changes cannot be inferred from cursor invalidation. Revision tokens are consistency markers and confer no access.

The query takes at most page-size-plus-one candidates per ledger, merges the candidates, then hydrates only the bounded page. Proofs and observation relationships are fetched in batches. Migration 025 adds shipment/time indexes for both ledgers and a filtered-by-shipment Minima lookup index. Existing unique and foreign reference keys support receipt, decision and proof joins. Index creation should be scheduled using measured table sizes and migration lock policy. There are no changes to rows, commitments, or sources. Rollback disables the endpoint and retains the additive indexes and registered checksum.

Proof freshness checking costs a metadata pass over the selected shipment's proof rows; it never loads proof artifacts or device history. The PostgreSQL integration test pages 216 records with equal-timestamp batches and verifies no gaps or duplicates, along with revision invalidation on operational, Cargo and proof changes. This fixture does not establish production latency or throughput. Record EXPLAIN and concurrency measurements at representative proof volumes before rollout, particularly if a frequent chain monitor refresh causes cursor conflicts.

The backup/restore drill compares the same timeline and revision before and after restoration of persisted history. Gateway integration also exercises physical unverified ingest, synthetic checkpoint association, exceptional closure and terminal disposition, current invalidation, committed proof states and Viewer minimization.

## A7.2b handoff

Use the opaque cursor only within its revision and display a refresh action on 409. Render separate labels for source, observation trust, operational disposition, proof mode, publication and check freshness. Resolve optional links through authorized views and keep missing links understated. An actor ID is available to managers; friendly actor names and deep links to permitted proof bundles need a reviewed contract. The page does not provide a trace export, a device-history feed, newly stampable evidence, or a unified Events/Proofs UI.
