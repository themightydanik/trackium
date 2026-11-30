# A7.1c.2a — Completion and exception policy

Baseline verified at `e3bb462b70b0333c84959d423b068445027cca6e` (#130). This builds on the accepted A7.0 design, [A7.1a assignments](TRACKIUM_A7_1A_ASSIGNMENT_AUTHORIZATION.md), [A7.1b operational commands](TRACKIUM_A7_1B_OPERATIONAL_COMMANDS.md) and [Fleet Inspector](TRACKIUM_A7_1C_1_FLEET_INSPECTOR.md).

## Cargo compatibility

- Draft → Active still requires the assigned usable device, and database constraints still govern active device use. Cargo does not automatically activate B3. Device eligibility at activation is untouched.
- Legacy Active → Delivered still requires all checkpoint `visited_at` values. Delivered → Completed still moves the Cargo status and closes any running simulation. Active → Cancelled remains an independent normal transition, including its existing simulation cleanup.
- Currently only synthetic observations can drive checkpoint visits and automatic delivery. Physical AOVX observations remain unverified and do not advance Cargo. The explicit completion receipt always conveys `telemetry_corroborated:false` under the current trust contract. Complete legacy visits separately report whether their shipment source is synthetic or unverified. An observation origin is not evidence of verified physical delivery.
- Enablement changes legacy *requested* Deliver/Complete only for shipments with an operational ledger. For those requests, the version-locked completion API replaces the legacy dispatch path. This guard lives inside the Cargo transaction and also covers legacy credentials. Unrelated shipments continue to use their existing transitions. Synthetic automatic delivery still uses its existing checks and can precede the explicit completion command.
- Explicit closure from Active applies Delivered then Completed atomically. From Delivered it applies Completed. Both steps share the Cargo transition writer. Standard uses the established checkpoint prerequisite. Manual and exceptional use the separately validated conditions below. No operation writes `visited_at`, creates observation IDs or changes B3. Cargo vocabulary stays unchanged.
- New closure events use `operational_status_changed`, with explicit manual actor, command, expected versions, policy and evidence in the canonical data. The existing envelope, sequence, previous hash, outbox and device binding remain compatible. The envelope source trust still describes the shipment's device association. The closure data identifies its own source as `MANUAL_USER`. The new event is outside both proof-eligibility allowlists and does not automatically produce a proof or legacy status notification. Existing Cargo commitments and historical events are untouched.

## Permission and policy matrix

| Operation | Owner/Admin | Dispatcher | Viewer | Driver/Warehouse, demo, paired/native/API bearer |
|---|---|---|---|---|
| Inspect completion summary | Full, in tenant | Full, in tenant | Redacted read-only status, method, completion time, exception class and corroboration | Denied |
| Standard | Existing Cargo checkpoint visits complete | Same | — | — |
| Manual | Accepted arrival at every checkpoint, departure at every non-final point, and accepted final handoff plus zero pending reports and zero open issues | Same | — | — |
| Exceptional | Mandatory nonempty reason, explicit category and matching unmet condition | — | — | — |
| Invalidate an accepted operational decision or enter a historical disposition | Owner/Admin with current browser membership | — | — | — |

A report awaiting review contributes no accepted evidence. For manual completion, every unresolved report and issue is blocking in this phase. Standard uses established checkpoint visits and records remaining manual gaps without deciding reports. Exceptional categories are `checkpoint_visits_unconfirmed` for incomplete legacy visits, `checkpoint_unconfirmed` for missing accepted arrival/departure, `handoff_unconfirmed` for missing receipt, and `unresolved_incident` for pending reports or open issues. The complete set of unmet conditions is stored at closure with the operational version, so pending records are reconstructible from the ledger at that version. Exceptional closure does not dispose of them. Incomplete Cargo checkpoint visits establish only that visits have not all been recorded. The required reason is a manager’s declaration under `MANUAL_USER`. It carries no independent finding about device health or telemetry availability.

## API

`GET /v1/shipments/:id/completion` returns current Cargo status/sequence, operational version, archive state, accepted evidence, unmet manual conditions, whether standard prerequisites are met, the checkpoint visit basis and independent corroboration, plus the immutable `closure` receipt when available. Pre-existing legacy completions have no explicit closure receipt. Viewer sees only the restricted summary in the matrix. Closed or archived shipments remain readable by authorized principals, subject to tenant isolation and deletion checks.

`POST /v1/shipments/:id/completion` uses the same-origin authenticated customer browser session and CSRF. Example:

```json
{
  "request_id": "b227a63a-f3ca-48e9-a90b-9bfdedc77343",
  "expected_cargo_sequence": "5",
  "expected_operational_version": 12,
  "method": "exceptional",
  "reason": "Receiving dock remained inaccessible after escalation.",
  "exception_category": "unresolved_incident"
}
```

Use `standard`, `manual` or `exceptional`. Manual and exceptional require a reason. Only exceptional accepts `exception_category`. The receipt returns completion method, actor, timestamp, reason, immutable evidence and gap snapshot, new Cargo sequence and Cargo event IDs. A new result returns 201 with `{closure,replayed:false}`. Exact authorized replay returns the original immutable receipt with `replayed:true`, including after archival. Altered payloads, reused request IDs, stale versions or incompatible conditions return 409. Session, membership epoch, role and exceptional authority are checked before disclosure. New closure requires Active or Delivered and unarchived. Deleted or cross-tenant shipments remain hidden. The two endpoint flags default to off independently. Completion can use already accepted evidence even when the operational API is disabled.

## Corrections and terminal reports

With both feature flags enabled, submit `kind:"invalidate"` to the existing operations endpoint. Supply the accepted **decision** event ID as `report_id`, both expected versions (`expected_version` and `expected_cargo_sequence`), `reason:"correction"`, and the required note. Only Active unarchived shipments accept invalidations. The accepted step and all dependent current steps are removed from the accepted projection and moved to `projection.requires_review` with their original evidence IDs and the new invalidation ID. Historic reports and decisions are immutable. Replacement requires a new report and decision. The replacement clears that step's current review marker once all its prerequisites are met.

After Delivered, Completed or Cancelled, pending items remain `terminal_history`. Owner/Admin may reject a pending report or resolve an issue by appending a review with both expected versions, including on an archived shipment. They cannot accept new operational evidence, invalidate past decisions, reopen Cargo, or edit a closure receipt. Reading the current projection and reading the closure receipt answer different questions after a disposition.

## Storage, concurrency and rollout

Migration 024 adds an immutable completion receipt table and extends the existing append-only operational schema. It retains all existing event hashes and records. The transaction takes the tenant advisory lock, then customer principal locks, then the Cargo shipment row lock. Operational commands take the same tenant/principal order and a shipment share lock. The closure checks both versions under lock, stamps both Cargo events and writes the receipt atomically. Legacy transitions also serialize through the tenant lock. The closure does not advance the independent operational version. Any later operational disposition advances it normally.

Leave `LITE_SHIPMENT_COMPLETION_ENABLED` off until reviewed. Disable it to close the explicit API and restore legacy endpoint behavior. Keep migration 024 and all audit data on rollback. Earlier binaries retain Cargo status and hash-chain reads, but cannot serve closure details or administer the new policy. During a rollback, hold manual closure for shipments with operational histories if policy enforcement is required. Only re-enable after verifying the operational ledger and immutable receipts. The backup/restore drill checks the migration, its checksum and table restoration alongside the existing evidence fixtures.

## Fleet Inspector prerequisites

Use the completion summary and separate Cargo and operational versions when presenting actions. Confirm the method, list evidence gaps, and require the exception classification and reason before exceptional submission. Preserve the exact payload for uncertain requests. Expose invalidation and terminal disposition explicitly and distinguish historical acceptance from current validity. Render synthetic visits, unverified observations and manual closure separately. This PR contains no UI or Android changes.
