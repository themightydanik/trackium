# A7.1c.2b — Completion in Fleet Inspector

Baseline verified at `aa74bb06a2a04f106db010e577d96630191671b7` (#131). This UI uses the accepted A7.0 provenance model and the [A7.1b operations](TRACKIUM_A7_1B_OPERATIONAL_COMMANDS.md), [A7.1c.1 Inspector](TRACKIUM_A7_1C_1_FLEET_INSPECTOR.md), and [A7.1c.2a completion](TRACKIUM_A7_1C_2A_COMPLETION.md) contracts.

## Walkthrough

Choose a shipment in Fleet Explorer or open a Registry record on Fleet Map. Shipment completion shows separate Cargo and B3 states. Expand **Current operational evidence** to inspect accepted human reports, missing steps, pending reports and open issues. Cargo checkpoint visits and telemetry corroboration have separate labels. Evidence and eligibility come from the completion API.

| Method | Steps |
|---|---|
| Standard | Owner, Admin or Dispatcher chooses **Standard completion** when Cargo visits are complete, reviews evidence and the resulting Cargo state, then explicitly confirms. A reason is optional. |
| Manual | Owner, Admin or Dispatcher chooses **Manual completion** once the server summary has no unmet conditions. Enter a reason, review accepted arrivals/departures and the accepted final handoff, then explicitly confirm. |
| Exceptional | Owner or Admin chooses **Exceptional completion**, selects a category applicable to the current gaps and enters a mandatory reason. Review the full gaps, acknowledge that closure does not independently verify physical delivery, then confirm. Incomplete Cargo visits are described as unconfirmed visits. |

The confirmation captures Cargo sequence and operational version. A lost or uncertain response offers **Retry original completion**, preserving request ID and the exact payload in memory. A 409 refreshes completion and activity, and the operator must deliberately submit again. Reloading the tab or switching session/tenant discards in-memory command state. Inspect the receipt before issuing another command after a reload.

After confirmation, the immutable closure receipt shows method, actor, time, reason, exception class, accepted evidence, unmet conditions at closure and optional Cargo event references. The completion panel distinguishes the receipt from current operational state. A Cargo audit reference carries no independent proof-verification claim.

## Corrections and historical dispositions

- On an Active, unarchived shipment, Owner/Admin selects **Invalidate accepted decision** beside a currently effective decision in Operational Activity, reviews its checkpoint and dependent steps, and supplies the correction note. The existing operations endpoint receives both versions and the decision reference. Progress and history distinguish current valid acceptance, invalidation and dependent steps requiring review.
- For Delivered, Completed or Cancelled shipments, including archived records, Owner/Admin may reject pending reports or resolve open issues. Both versions are included. The record is shown as a historical disposition, independently of the closure receipt. Terminal acceptance, reopening and invalidation remain unavailable.

## Compatibility

The existing Fleet Inspector, Leaflet map, selection, route planner and Registry/Details navigation are retained. For the selected shipment, once the summary confirms an operational ledger, the legacy Deliver/Complete shortcuts are suppressed in favor of this panel. Viewer sees the redacted completion summary. Driver/Warehouse and demo sessions receive no completion controls. Both existing server flags remain off by default. A disabled or missing endpoint shows an unavailable state and adds no mutation controls. Either endpoint can be used independently where allowed by the server. Operations requiring both versions are shown only when the loaded versions agree. The backend remains authoritative.

No migration, Gateway contract change, Android source change, proof eligibility change, GPS observation, or checkpoint visit write is included. Roll back by restoring the previous Lite asset bundle while preserving the server ledger and receipts. The completion code uses the already packaged shipment operations asset.

## Chromium evidence

Screenshots use API fixtures in the actual Fleet Inspector and confirmation dialog. No live shipment, proof or telemetry claim is made.

| View | Capture |
|---|---|
| Desktop 1440, light | [Exceptional confirmation](a7-1c-2b/completion-1440-light.webp) |
| Desktop 1440, dark | [Exceptional confirmation](a7-1c-2b/completion-1440-dark.webp) |
| Mobile 390, dark | [Exceptional confirmation](a7-1c-2b/completion-390-dark.webp) |
| Mobile 320, light | [Standard confirmation](a7-1c-2b/completion-320-light.webp) |
| Fleet Inspector after confirmation | [Manual receipt](a7-1c-2b/manual-receipt-1440-light.webp) |

Targeted Chromium scenarios cover readiness and blockers, roles, confirmation, exact retry, conflict refresh, historical receipt, correction, terminal disposition, independent disabled endpoints, camera preservation, keyboard focus, narrow viewports, tenant switch and session expiry. Existing Gateway unit and PostgreSQL integration tests verify the unchanged backend. Android Lite CI builds the APK; physical WebView acceptance is outside this stage.

## A7.2 handoff

An evidence journey still needs server-authorized links between operational records, Cargo events, observations and proof bundles, with separately presented actor/source, corroboration and integrity states. The current API exposes actor account IDs and Cargo event references, without a display-name or cross-record proof-link contract. The UI keeps these within receipt/history details and does not infer a proof relation. Corrections require a replacement report and decision under the existing policy.
