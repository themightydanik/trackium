# A7.1c.1 — Fleet Inspector Operational Activity

## Workflow

Baseline verified at `e5f17f2ee3d9ac8f1e1cd85c9e52c3c758eace85` (#129). The accepted A7.0 architecture, [A7.1a](TRACKIUM_A7_1A_ASSIGNMENT_AUTHORIZATION.md), and [A7.1b](TRACKIUM_A7_1B_OPERATIONAL_COMMANDS.md) informed the UI.

1. In Fleet Explorer, choose a shipment or open the Registry record on Fleet Map. Under the existing road summary, Operational Activity labels Cargo and B3 separately. The checkpoint list comes from the operational projection. The history shows pending reports, attention flags, accepted/rejected/resolved decisions and manual provenance. Each record has expandable actor, timestamps, and reason details.
2. On an Active shipment, Owner, Admin and Dispatcher can report arrival, departure, handoff or an issue. Choose a checkpoint where required, the reason and optionally the reported occurrence time in local time. Submission stays pending until the server confirms it. A report awaiting a decision is labeled Pending review.
3. Owner and Admin can open a confirmation dialog for eligible decisions. Decisions are linked to the original report. Receipt confirmation requires a different account from the reporter and accepted arrival at the final checkpoint. When the history spans several pages, load the rest before reviewing. The API retains authority over eligibility and concurrency.
4. A transport failure keeps the original command in the open workspace session. Retry original command uses the same request ID, version and payload. Refresh is read-only and never resubmits. A 409 refreshes the latest projection and requires a deliberate new submission. Expiry, tenant or role change clears operational data and pending commands. A full page reload clears in-memory retry state. Check activity before submitting again.
5. Archived and terminal records show read-only operational history. The API gate defaults to off. The Inspector handles its ambiguous 404 as unavailable, preserving the distinction between disabled and inaccessible on the server.

## Compatibility and verification

The UI is limited to Lite Fleet Inspector and uses the existing operational endpoints. Registry and Details keep their links. Activity refresh uses the selected record, preserves the existing Leaflet instance/camera and does not poll the operational endpoint. The existing tenant/session polling remains in place. Cargo lifecycle, B3, checkpoint visit records, proof/telemetry contracts and Driver/Warehouse authorization require no changes. No migration is needed. To roll back the UI, restore the previous Lite asset bundle. Preserve migration 023 and the operational ledger.

Chromium tests use explicit API fixtures for the UI. They check manager controls, unauthorized role/disabled/archived views, accepted vs pending state, exact retry, conflict refresh, session expiry and tenant switch, the receipt and resolution payloads, and map camera stability. Gateway integration separately verifies the PostgreSQL command contract. The captures use test shipment names and manual event fixtures.

| Screen | Light | Dark |
|---|---|---|
| Desktop 1440 px | [Workspace](a7-1c-1/workspace-1440-light.webp) | [Workspace](a7-1c-1/workspace-1440-dark.webp) |
| Mobile | [Workspace at 390 px](a7-1c-1/workspace-390-light.webp) | [Workspace at 320 px](a7-1c-1/workspace-320-dark.webp) |

## Remaining A7.1c.2 decisions

- How to append corrections or supersede an accepted step without rewriting its audit history.
- Whether authorized managers may resolve outstanding reports on terminal shipments and how to represent that disposition.
- What operational acceptance may inform Cargo transitions, with device/visit prerequisites and explicit policy for exceptions or completion.
- How to scope later Driver/Warehouse commands and reads to current assignments, including verification of field role and revocation during submission.
- How to link independent telemetry observations or evidence without changing the provenance of a manual statement.
