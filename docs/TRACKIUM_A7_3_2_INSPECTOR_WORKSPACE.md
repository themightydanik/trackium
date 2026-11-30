# Trackium A7.3.2 — Inspector tasks and mobile workspace

Baseline `bd8ab9e360743f47d3f3ba331e949d334a6e33b0` after PR #136. This is a Lite presentation change based on the [workspace audit](TRACKIUM_A7_3_0_WORKSPACE_INFORMATION_ARCHITECTURE.md), [session and navigation contract](TRACKIUM_A7_3_1_NAVIGATION.md), [operational commands](TRACKIUM_A7_1B_OPERATIONAL_COMMANDS.md), [completion API](TRACKIUM_A7_1C_2A_COMPLETION.md), and [evidence timeline](TRACKIUM_A7_2A_EVIDENCE_TIMELINE.md).

## Inspector before and after

| Before | After |
| --- | --- |
| Name, status and a row of actions led into route and several similarly weighted panels. | Context brings Cargo, B3 road route, assigned device and eligible observation freshness/trust together. Archive and terminal status remain visible. |
| Pending work and previous reports appeared in the same long chronological list. | One suggested task precedes the route. Outstanding reports, issues, decisions requiring review, completion blockers and closure receipts occupy the work sections. |
| Operational progress and planned route were spaced apart. | Planned checkpoints and accepted human progress sit alongside road revisions. An approved road route, Cargo status and a physical observation retain separate labels and meaning. |
| Operational history, technical values and compatibility Details duplicated some Inspector content. | Past activity and technical values sit in disclosures. The Unified Timeline remains lazy. The existing Details dialog still provides compatibility access to related Cargo facts and evidence. |

The Inspector includes shipment reference and source timestamps in Technical details, with a link to the existing Device details dialog when the device is loaded. Shipment Details still contains Cargo conditions, observations and proof navigation with its existing permissions. A later change can consolidate the duplicated summary and device/checkpoint facts after each unique path has an equivalent authorized home and active callers have been checked.

## Recommendation policy

Orders are presentation choices. The recommendation moves focus to the existing control. Operators review or submit through the same forms, command handling and confirmations.

| Priority | Conditions and link target |
| --- | --- |
| 1. Pending review or open issue | An existing review control is available for the first eligible item in Gateway event order. Links to accept, confirm receipt, resolve, or reject as applicable. Historical closure permissions still govern terminal decisions. |
| 2. Arrival, departure or final handoff | The ready operational projection identifies the first incomplete step. Handoff follows an effective destination arrival and accepted preceding steps. Reports requiring review, open issues and incomplete history suppress this suggestion. The existing report form owns point selection and validation. |
| 3. Proposed B3 revision | The existing approval control is eligible for the most recent pending revision and that revision is Proposed. Route activation and other revision actions stay in route context and history. |
| 4. Normal completion | Existing completion eligibility allows standard or manual completion. Standard takes priority when both methods are available. |
| Secondary only | Exceptional completion remains in Issues and completion, with its existing reason, exception category and acknowledgement. |

Roles and capability checks come from the existing controllers and Gateway responses. Viewer can read permitted summaries and evidence. Driver/Warehouse receive no expanded access. Demo excludes customer operational reporting and completion. The existing B3 pilot permissions are preserved. Disabled or unavailable endpoints render the existing feedback. A missing activity projection produces no reporting or review recommendation. If completion and activity versions disagree, Inspector prompts for a refresh before suggesting a task. No new feature flag, API, migration or server policy is introduced.

## Mobile walkthrough

At 480 px and below, use **Explorer** to select a Shipment, **Map** to view geography and its current overlays, and **Inspector** for actions. Selecting a Shipment opens Inspector. The Map or Explorer retains a visible selected-Shipment caption. Map and Inspector keep a single Leaflet host and the same selection. **Fit shipment**, **Fit preview**, and **Fit comparison** show Map. **Pick on map** returns to the correct editor control after choosing a point. Escape cancels an in-progress map pick back to Inspector, closes a modal through its native behavior, or returns a workspace pane to Map. Global browser Back still follows the existing hash history. At wider layouts the existing panel toggles remain available.

## Verification and rollout

Chromium captures use isolated fixture responses. The [A7.3.0 captures](TRACKIUM_A7_3_0_WORKSPACE_INFORMATION_ARCHITECTURE.md#design-system-mobile-and-screenshots) show the previous information order.

- [Desktop review recommendation](a7-3-2/review-1440-light.webp)
- [Dark Inspector at 390 px](a7-3-2/inspector-390-dark.webp)
- [Light Inspector at 320 px](a7-3-2/inspector-320-light.webp)
- [Explorer at 390 px](a7-3-2/explorer-390-dark.webp)
- [Map at 390 px](a7-3-2/map-390-dark.webp)
- [Map at 320 px](a7-3-2/map-320-light.webp)

Existing tests cover exact operational/B3 retry, version conflict, terminal closure, denied and disabled operations, and authorization changes. New navigation tests cover action priority, keyboard focus, lazy timeline reads, 320/390 px mobile sections, and map identity/camera preservation. Physical Android WebView remains a separate pilot gate.

Rollback is a web bundle revert through the normal release process. Existing feature defaults and persisted records require no data rollback. The A7.3.3 Overview should use bounded authorized snapshot data and the existing Fleet Inspector link. Organization-wide operational totals and report-level links still require separate API contracts.
