# Trackium A7.3.4 — Events and Proofs investigations

Baseline `ecff2e33335c1bbd130f05b6ced5a136282d6bdd` after PR #138. The update follows the [workspace audit](TRACKIUM_A7_3_0_WORKSPACE_INFORMATION_ARCHITECTURE.md), [scoped navigation](TRACKIUM_A7_3_1_NAVIGATION.md), [Inspector hierarchy](TRACKIUM_A7_3_2_INSPECTOR_WORKSPACE.md), [Dispatch Overview](TRACKIUM_A7_3_3_DISPATCH_OVERVIEW.md), and [evidence timeline contract and UI](TRACKIUM_A7_2B_SHIPMENT_TIMELINE_UX.md).

## Investigation walkthrough

1. Open **Events** to search Cargo records returned for the loaded shipments, or **Proofs** to search persisted Integritas and Minima records. Filters and ordering apply to the returned records. Shipment name matching uses an explicit Shipment ID.
2. Use **Open on Fleet Map** for the linked Shipment. **Open shipment timeline** is available to roles already allowed to request the Timeline. The Inspector displays the existing unavailable state for a missing or inaccessible Shipment. When the Timeline endpoint is disabled, it reports evidence unavailable after the authorized request.
3. **Return to Events** or **Return to Proofs** reopens the register with its search, filter, and sort state. Focus and the previous scroll position are restored when the initiating row is still present in the authorized snapshot. Browser Back uses the same navigation path.
4. Use **Verify** for a configured-node check, or **Recheck test evidence** for Integritas. Export downloads the existing authorized bundle. The current screen shows the stored publication state separately from the result and time of a fresh Minima integrity check.

The browser preserves view settings within a security context. Returned records may change on refresh. Company, session, or role changes discard the previous context. The Viewer details dialog shows the existing summary fields without the raw record disclosure. Driver and Warehouse gain no Gateway evidence access.

## Scope and terminology

| Label | Source and scope |
| --- | --- |
| Cargo event register | Up to 50 authorized Cargo events per loaded Shipment. Cargo alerts reflect actual recorded Cargo conditions. |
| Manual report and authorized decision | Timeline and Inspector use their existing operational contracts. These are human records or decisions, distinct from Cargo alerts and device observations. |
| Synthetic and unverified observation | Source trust is shown independently of publication. An event uses an explicit device ID when present. |
| Integritas TEST_ONLY | Up to 50 authorized persisted test records when enabled. “Test evidence checked” describes the test result. |
| Minima commitment and publication status | Up to 50 persisted proof records per loaded Shipment. The existing status dictionary distinguishes created, pending, submitted, included, confirmed at last check, failed, and unavailable. |
| Fresh integrity result | Existing authorized Verify response against the configured node, with a session-local fetch time. Stored publication status and physical delivery are separate claims. |

A returned shipment cursor means more shipments exist. Without a cursor, the per-source limits still apply. Snapshot time is the client's last completed fetch. Publication check time comes from persisted evidence. An unavailable or unauthorized session uses the existing connection states and clears private records. Search fields exclude raw payloads, actor IDs, and operational notes. The Viewer summary does not render the raw Cargo or proof JSON. The legacy authorized API and export payloads are unchanged. Network-level redaction of legacy records needs a separate Gateway contract review.

## Comparison and verification

- Before. [Events desktop](a7-2b/events-1440-light.webp) and [Proofs desktop](a7-2b/proofs-1440-light.webp).
- After. [Events desktop](a7-3-4/events-1440-light.webp), [Events mobile](a7-3-4/events-390-dark.webp), [Proofs desktop](a7-3-4/proofs-1440-light.webp), [Proofs mobile 390 px](a7-3-4/proofs-390-dark.webp), and [Proofs mobile 320 px](a7-3-4/proofs-320-light.webp).

Chromium fixtures cover association, round trips, Viewer minimization, feature unavailability, publication states and verification/export. Existing Timeline tests cover loaded relationships and tenant, role, and session changes. Physical Android WebView validation remains a separate pilot gate.

## Rollback and API limits

Revert the Lite bundle through the normal release process. The Gateway, migrations, proof semantics, and feature defaults require no changes. Organization-wide event discovery beyond the loaded shipment page, direct lookup of a Timeline record outside loaded history, and additional legacy API redaction require explicitly authorized backend contracts. The current UI links to Shipments and its Timeline through explicit associations. It leaves unloaded Timeline references in their existing informational state.
