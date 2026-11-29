# A7.1b — Operational commands, audit and provenance

## Scope and baseline

Trackium main was verified at `8cd3a0d9f391e6cf924b69df912ccd4ca23b1c6c` (#128). This implementation follows the accepted A7.0 architecture and [A7.1a assignment policies](TRACKIUM_A7_1A_ASSIGNMENT_AUTHORIZATION.md). The new API is separately gated by `LITE_SHIPMENT_OPERATIONS_ENABLED=true`, off by default. Existing Cargo and B3 state machines, clients and authorization paths retain their behavior.

## Authorization and state matrix

| Principal | Read | Report arrival, departure, handoff or issue | Review or confirm receipt |
|---|---|---|---|
| Non-demo customer browser Owner/Admin | Own tenant | Active, unarchived shipment | Active, unarchived shipment |
| Non-demo customer browser Dispatcher | Own tenant | Active, unarchived shipment | Denied |
| Viewer, Driver, Warehouse, demo, bearer, paired or native clients | Denied | Denied | Denied |

Browser session authentication, origin checking and CSRF on writes are unchanged. The service revalidates session, verified account and matching live membership/role under locks before looking up a shipment or any receipt. An applicable existing customer role is required on every request. Customer Admin gains no system scope. Read permits Draft, terminal and archived shipments, including their history. Deleted or inaccessible shipments return 404. New commands require Active, unarchived Cargo status. Exact replay is available after cancellation, delivery, completion or archival under the same historical visibility and current command permissions. Deleted or inaccessible shipments, expired sessions and revoked memberships cannot disclose receipts. A former decision-maker who loses review permission receives 403. A role change or membership recreation rotates the epoch, so a now-authorized account with a different epoch receives a request-ID conflict rather than the original receipt. A disabled feature flag also blocks replay. Pending items on terminal shipments remain visible as historical reports. No field assignment grants operations in this PR.

## HTTP contract

`GET /v1/shipments/:shipmentId/operations?after=0&limit=50` returns `{ version, projection, events, next_after }`. The version and projection represent the current head. The ledger is ordered by increasing version; `after` excludes that version. Limit is 1–200 and defaults to 100. Details include the submitted occurrence time, server receipt time, actor account and membership epoch, role, source, optional checkpoint snapshot, reason, note, review flags and original report ID.

`POST /v1/shipments/:shipmentId/operations` accepts JSON up to 4 KiB. For example, an arrival submission contains:

```json
{
  "kind": "arrival",
  "request_id": "8d1df04c-1c60-478d-bd30-3697f28acc5b",
  "expected_version": 0,
  "checkpoint_id": "84da34fb-d608-4ff2-9b30-3c70d0bf7fa2",
  "occurred_at": "2026-11-29T10:00:00.000Z",
  "reason": "checkpoint_activity"
}
```

The successful response includes `{ event, version, outcome, projection, replayed }`; `event.id` is the stable event identifier and `event.request_id` identifies the command. A new event returns 201. Exact replay by the same still-authorized membership returns 200 with the original receipt and projection at that version. Fetch GET for the current projection after replay. Request IDs are unique within the tenant. The canonical digest covers normalized commands including expected version. Reusing an ID for a different actor/membership, shipment or payload returns 409. A client retry preserves all fields. A deliberate replacement or correction uses a new ID and current expected version after review.

400 covers invalid fields, UUIDs and timestamps more than five minutes in the future. 401 covers failed session authentication, 403 covers CSRF or lack of review authority, and 404 covers a disabled/unavailable surface or missing shipment/checkpoint/report. Stale versions, incompatible decisions and non-Active shipments return 409. Cargo state is checked for new commands after authorized receipt lookup. A replay never creates an event or advances the projection.

## Rules and provenance

| Command | Input beyond the envelope | Outcome and projection |
|---|---|---|
| `arrival` | Checkpoint ID | Pending review. To accept, require prior ordinal's accepted departure except at the first checkpoint. |
| `departure` | Checkpoint ID | Pending review. To accept, require accepted arrival at that checkpoint. The final checkpoint uses handoff. |
| `handoff` | Checkpoint ID | Pending review. Only the final checkpoint, following accepted arrival, may be accepted. |
| `issue` | Optional checkpoint ID | Pending review. Increments open issues. The issue has no automatic lifecycle effect. |
| `review` | Original `report_id`, `decision` | `accept` for eligible arrival/departure, `reject` for any pending report, or `resolve` for an issue. |
| `confirm_receipt` | Original handoff `report_id` | Accepts an eligible handoff. Requires a different Owner/Admin account from the reporter. |

Each event includes a structured reason from `checkpoint_activity`, `handoff`, `delay`, `damage`, `access`, `discrepancy`, `correction`, `other`. Optional note is capped at 1,000 characters, and mandatory for correction/other. All reports enter review. Late reports (over 24 hours old), duplicate accepted steps, wrong checkpoint types, missing prerequisites and occurrence order conflicts carry review flags. A decision cannot predate its report. Acceptance revalidates prerequisites and chronology. A manager may accept a late report if it still satisfies those conditions. Contradictory inputs remain separate immutable reports and can be rejected or tracked as issues. A terminal decision cannot be reversed through this API. An incorrect pending report can be rejected, then a corrected report submitted under a new command. Correction of already accepted steps is deferred.

The projection stores accepted steps by checkpoint ID with report and decision IDs, plus counts of pending reports and open issues. A handoff report alone creates no accepted handoff. The receipt records an authorized human decision and leaves Cargo status and checkpoint `visited_at` unchanged. Every current event has source `MANUAL_USER`, including managerial decisions. No device identity, GPS position, telemetry ID, system-derived observation or verified physical claim is created. Later telemetry remains independent and does not change this projection. Cross-source reconciliation is deferred.

## Schema, locking and recovery

Migration 023 creates the append-only `cargo_operational_events` ledger. A composite FK binds decisions to events on the same tenant and shipment. Uniqueness covers shipment/version, tenant/request ID and one terminal decision per report. The latest event carries the bounded operational projection; the stored event and post-command projection form the immutable receipt. The existing immutable-row trigger rejects UPDATE and DELETE. The underlying Cargo checkpoints are regenerated with fresh IDs on Draft route replacement or reordering. Commands are Active-only and resolve a checkpoint within the exact shipment. Each event snapshots its checkpoint ID, name and ordinal and does not hold a blocking FK to that mutable table. A proposed acceptance requires that the original ID still exists. Snapshots never follow another checkpoint by ordinal.

Lock order is Cargo tenant advisory transaction lock, live customer session/account/membership share locks, then Cargo shipment row share lock. Commands and assignment writes serialize on the tenant lock. Cargo mutations use the same lock or acquire the shipment row lock. The projection, audit and receipt commit as one insert in the same transaction. No consumer or publication type is configured for these events, so no legacy or operational outbox record is required. If a future outbox is introduced, write it in the same transaction. Reads share the lock order and return a consistent head and ledger page.

For future evidence linkage, an independently authorized mapping can reference tenant, shipment, operational event ID and any separate qualifying Cargo event ID and commitment. This phase does not create such Cargo events or alter historic event chains, proof inputs, Integritas TEST_ONLY, Minima ownership or publisher gates. Integrity verification would still attest to the committed data, not independently verify a manual observation.

Roll out via additive migration with the flag off and review only in an isolated tenant. Disable the flag first for rollback. Preserve the table and migration checksum. Older binaries ignore the ledger and retain Cargo/B3 behavior, but cannot serve the operational history. Return to a compatible build before re-enabling. Never convert old operational records into Cargo status, observations or proofs during recovery. The backup/restore drill compares the operational event and receipt projection by ID, alongside the existing historical fixtures. Existing A7.1a rollback safeguards for field memberships still apply if also reverting past #128.

## A7.1c prerequisites

Define a reviewed correction policy for accepted steps and resolve handling for pending reports on terminal shipments. Build manager UI from the versioned projection and immutable event/decision links. Preserve command IDs on retries and refresh on 409. Before enabling Driver or Warehouse operations, add assignment-aware operation checks, minimized response projections and tests for assignment revocation under the same transactional lock. Delivery completion, exceptions that affect Cargo transitions, telemetry reconciliation and evidence linking each require separate policy approval. No manual completion, lifecycle bypass, UI or field write capability is introduced here.
