# Trackium A7.3.0 — Workspace information architecture and UX audit

## Recommendation

Keep **Fleet Map** as the geographic workspace and **Shipment Inspector** as the one place to act on a selected shipment. Keep **Overview** as a compact dispatch dashboard. Remove its map from the proposed layout and put actionable shipment queues first. Retain **Shipments**, **Events**, and **Proofs** because they serve distinct discovery, audit and technical evidence tasks. Consolidate the duplicate material in **Shipment Details** into the Inspector over time, while preserving existing access paths and links.

### Baseline and verification method

Verified Trackium `main` at `be7905ab7b7138e0667dbfafb57656b292e65dab` (#134). Audited the actual Lite entry, hash router, component renderers, authenticated snapshot client, selected-record controllers and Gateway permissions. Chromium used the current Lite application with scoped, explicitly synthetic HTTP fixtures. A separate interactive walkthrough exercised a shared operational fixture with Dispatcher and Owner browser sessions. Production flags, accounts, shipment data and physical devices were outside the audit. The [A7.2b rollout notes](TRACKIUM_A7_2B_SHIPMENT_TIMELINE_UX.md) describe the shipped timeline contract; the recommendations below remain proposals.

## Current implementation

| Surface | Verified behavior and references | Gap or friction |
|---|---|---|
| Workspace shell and company context | `index.html`, `assets/v2/cargo.js` (`pages`, `page`, `hashchange`, customer forms), `server-client.js`. Authenticated Lite lands on Fleet Map without a valid hash. Overview is also the brand/home link. Customer account session can select a tenant with `/v1/account/switch`. Gateway checks membership and replaces the previous session in `services/gateway/src/cargo/accounts.js`. UI clears scoped data on session or tenant change and obsolete requests are ignored or aborted. | Company identity appears around both page and workspace labels. Role and scope are less obvious beside decision controls. The intended working entry and brand destination differ. Several transitional empty states require knowing where to reconnect. |
| Overview | `assets/v2/workspace-ui.js` `dispatchOverview` renders KPI links, Operations map, lifecycle visualization, recent Cargo activity and a four-record dispatch board. Its map calls `map(d)`; Fleet Map has the dedicated controls and Inspector. | Same geographic question appears twice. KPI counts concern loaded rows, yet their labels imply fleet totals. The chart maps Draft to Planned and groups Delivered/Completed under Arrived. Cargo flags are labeled “issues” even though they are distinct from operational issue records. |
| Fleet Map and Explorer | `mapWorkspace`, `workspace-components.js`, `cargo.js` `selectFleetShipment`, `server-client.js` `watchRoadRoute`. Search/status filters use loaded shipment data. Separate controls select planned checkpoints, road geometry and reported GPS. Camera, fit controls, full screen and selecting the same shipment share one Leaflet context. | Search operating over the current page can resemble tenant-wide search. Mobile toggles and multiple vertically stacked sections make repeated actions expensive. Full screen addresses inspection of geography; decision controls live in the ordinary Inspector. |
| Shipment Inspector, Registry and Details | `workspace-ui.js` `registryCard`, `shipmentStatus`, `mapWorkspace`, `detail`. Registry opens the selected shipment in Fleet Map, including pinned records outside its original list page when the tenant permits access. Lite creation goes to Fleet Map. Inspector hosts operational tools, route and device context. Details dialog repeats status, linked device, checkpoints, events and proofs from the snapshot. | Overview opens Details, Registry opens Fleet Map, Events/Proofs open Timeline. The entry points have different landing depth. Details repeats much of Inspector and can display less recent evidence without an apparent scope change. |
| Operational Activity and completion | `shipment-operations.js`, `services/gateway/src/cargo/{operations,completion,authorization}.js`. Operational versioned reports and decisions, explicit standard/manual/exceptional closure and historical dispositions are implemented. "Operational Activity" and "Shipment completion" are adjacent sections with independent refresh controls. Each feature uses its own disabled-by-default Gateway flag. | Action discovery is spread between Cargo status dropdown, completion and activity. A report awaiting review, an issue, and an exception can all draw attention but have different next actions. Completion evidence is current until confirmation; the receipt remains an immutable closure snapshot. |
| Unified Timeline | `assets/v2/evidence-timeline.js`, `services/gateway/src/cargo/evidence-timeline.js`. On-demand read of authorized shipment evidence; source, disposition and proof freshness are distinct. Indexed cursor chains reject changes with 409. Loaded references can receive focus; other references remain text. | The timeline is a useful contextual audit surface. It cannot locate an arbitrary event across pages, resolve account display names, or distinguish a terminal disposition from all other generic reviews using a dedicated event subtype. |
| Route planning and approvals | `route-planner.js`, `route-lifecycle.js`, `routing/revisions.js`. Route editing occurs in the map workspace. Cargo workflow and B3 Proposed/Approved/Active are distinct. Dispatcher can propose; Owner/Admin approve and activate. Calculated road history and comparison survive changes to current routing capability. | Multiple occurrences of “Active” refer to different objects. Approval controls are below several unrelated sections. A proposal or map geometry does not represent dispatched Cargo, physical movement, or delivery. |
| Events | `workspace-ui.js` `page === 'events'`, `server-client.js` `readBatches`. The Cargo event register shows source labels, severity, timestamp, shipment and an explicit timeline action. It filters/sorts the loaded register. The client fetches at most 50 events per loaded shipment, usually from one shipment page of at most 25. | Intended organization-wide discovery exceeds the existing client snapshot. A search miss cannot establish absence across the organization. Events, Details and Timeline repeat event summaries with different scopes. |
| Proofs and Devices | `workspace-ui.js` `proofCards`, `proofJourney`, `deviceTable`. Minima state and last check date differ from fresh verification. Integritas TEST_ONLY has its own account/flag behavior. Proof cards can open the linked shipment timeline. Devices owns enrollment/ownership actions, status and diagnostics under existing grants. | Proof verification, publication, and telemetry trust need consistent language. Device snapshots/history can include observations unrelated to the selected shipment. Associated-device history alone is insufficient for a direct shipment evidence link. |
| Settings | `cargo.js` account controls, `workspace-ui.js` settings branch and `accounts.js` | Customer company/session and appearance controls exist. Membership management and device administration vary by role and policy. Keep selection/reconnect discoverable globally, with administration and appearance in Settings. |

### Current navigation

```mermaid
flowchart LR
  Account["Sign in / choose company"] --> Fleet["Fleet Map · default"]
  Account --> Settings["Settings / account"]
  Global["Workspace navigation"] --> Overview
  Global --> Fleet
  Global --> Registry["Shipments registry"]
  Global --> Events["Cargo event register"]
  Global --> Proofs
  Global --> Devices
  Global --> Settings
  Overview --> |Operations map / Explore map| Fleet
  Overview --> |Dispatch board| Details["Shipment Details dialog"]
  Overview --> |Recent activity| EventDetail["Event details"]
  Registry --> |Select or create| Fleet
  Fleet --> Explorer
  Explorer --> Inspector
  Inspector --> Details
  Inspector --> B3["Edit route / B3 history"]
  Inspector --> Ops["Operational Activity"]
  Inspector --> Close["Shipment completion"]
  Inspector --> Timeline["Unified Timeline"]
  Events --> EventDetail
  Events --> |Open shipment timeline| Timeline
  Proofs --> |Explicit shipment link| Timeline
```

## Proposed ownership and navigation

| Surface and decision | Users and question | Primary action and owned information | Shipment relationship and links | Viewer and empty state |
|---|---|---|---|---|
| **Overview**, retain and remove its map | Manager/Dispatcher. “What needs attention now?” | Open the highest-priority shipment. Scoped indicators, alerts, recent changes and next actions. | Queue rows open Inspector at the appropriate section. Link geography to Fleet Map, history to Events, evidence to Proofs. | Read-only summary for permitted rows and features. “No shipments in the loaded view” or “No matching action items in this snapshot.” A separate unavailable state for feature/data absence. |
| **Fleet Map + Explorer**, retain together | Dispatcher, Manager and authorized Viewer. “Where is this shipment and what road plan is shown?” | Select, search, filter or fit. Own basemap, selection, route/observation layers, new shipment entry and camera. | Inspector follows selection. Registry supplies deeper archive search. Devices owns hardware details. | No write controls. Empty state distinguishes no loaded records, no filter matches, and no geography for selected shipment. |
| **Inspector**, retain as the primary action surface | Manager/Dispatcher, then Viewer for read-only investigation. “What can I do next on this shipment?” | Give priority to the next permissible shipment task. Own Cargo state, B3 status, operation/closure actions and contextual evidence. | Stable shipment selection across sections. Link out for technical proof actions, broader event discovery and tracker diagnostics. | Show only authorized sections and read-only state. Without selection show “Select a shipment” and a path to the Explorer. |
| **Shipments registry**, retain | All permitted roles. “Which shipment record should I open?” | Search/filter/page through working or historical records, including archived. Primary row action opens Inspector. | Link to the selected record. Keep planner, lifecycle, evidence review and map layers in Fleet. | Same authorized read navigation. Empty state describes current filters and page scope; offer clear filters or browse history. |
| **Shipment Details dialog**, consolidate | Currently operators or viewers arriving from Fleet or Overview. “Where are the shipment facts?” | Move only distinct cargo conditions and IDs into Inspector’s technical details. Use existing modal during migration as a safe compatibility route. | Replace duplicate checkpoints/device/event/proof cards with links. Avoid a second editable area or independently stored selection. | Same scope. Explain when device or evidence is absent from the current snapshot. Remove repeated content only after direct paths are verified. |
| **Operational Activity / Completion**, retain as Inspector sections | Dispatcher, Owner/Admin. “What is pending or eligible for closure?” | Report, review, resolve or complete under existing server policy. Show why a completion option is unavailable. | Same authorized shipment. Keep current state distinct from stored decisions and closure receipt. | Read-only/redacted status where allowed. Feature unavailable, no reports, blocked prerequisites and no eligible decisions are separate states. |
| **Unified Timeline**, retain as Inspector evidence | Manager/Viewer. “What evidence exists for this shipment?” | Open history, inspect details and follow loaded explicit references. | Shipment-specific contextual record. Link to authorized Proofs or Events only when the destination is known. | Use server redaction. Empty, unavailable and stale cursor feedback are distinct. |
| **Events**, retain as discovery | Manager/Viewer. “Which Cargo events match this investigation?” | Search/filter first, then open the shipment context. A true organization-wide feed requires an API. | Every entry identifies its shipment. Contextual reconstruction belongs in Timeline, not another merged chronology. | Read scoped records only. “No matches in the loaded snapshot” with clear filters and scope. |
| **Proofs**, retain as a technical destination | Owners/Admin, technical evidence users, authorized read-only roles. “What happened to this commitment?” | Find authorized evidence; retain existing Verify and Export rules. Label scope, system/mode, publication/check states, freshness and failures. | Link only through explicit Cargo and shipment references. Contextual actions and human reports remain in Inspector. | Show existing endpoint-permitted records/actions. Empty state distinguishes provider disabled, not authorized, no loaded records and filter miss. |
| **Devices**, retain | Trackers’ permitted operators and Viewer where allowed. “What does this device report, and who can manage it?” | Inspect enrolled devices and observation freshness. Enrollment or revoke stays behind existing authorization. | Link from Inspector for device-wide history and diagnostics. Maintain explicit device/shipment association. | Read permitted device data, with separate states for no observations, stale and unverified. |
| **Settings / Company**, retain | Everyone for identity and appearance; management actions under existing roles. “Which company am I in, and what can I access?” | Show current company, account label and active role globally; switch company or reconnect through existing server operations. | Company switch invalidates prior shipment context and pending reads. Saved filters respect session/tenant scope. | Viewer sees identity, appearance and permitted memberships. Empty state prompts sign-in or company selection. |

Proposed global navigation order **Overview · Fleet Map · Shipments · Events · Proofs · Devices · Settings**. Keep the current Fleet Map landing until the new Overview has actionable content and explicit scope. Keep the signed-in company and role visible across pages. Use ordinary labels such as “Shipment history” and “Road route” while preserving technical terms in details. Administrative operations remain in their existing authorized areas.

```mermaid
flowchart LR
  Scope["Company / account / active role"] --> Work["Operational navigation"]
  Work --> Dashboard["Overview · work queue"]
  Work --> Fleet["Fleet Map · Explorer and geography"]
  Work --> Registry["Shipments · search and archive"]
  Work --> Events["Events · discovery"]
  Work --> Proofs["Proofs · technical evidence"]
  Work --> Admin["Devices / Settings"]
  Dashboard --> Inspector
  Registry --> Inspector
  Events --> Inspector
  Proofs --> Inspector
  Fleet --> Inspector["Selected Shipment Inspector"]
  Inspector --> Now["Next action / current state"]
  Inspector --> Activity["Checkpoints / issues / route"]
  Inspector --> History["Timeline / closure receipt"]
  Inspector --> Admin
```

## Overview design and metric feasibility

Use a question-led dashboard for the current company. At first rollout, display the authorized snapshot scope and refresh time. Headline actionable records should show shipment, state, reason for attention and direct Inspector action. Put exception/incident discovery ahead of technical proof counts. An empty result and unavailable authority must stay distinct.

| Candidate | Feasibility today | Proposed treatment |
|---|---|---|
| Active shipments | **Derivable, bounded.** `status === active` on loaded Cargo rows. | “Active in this snapshot”. Tenant total requires a new API. |
| Deliveries awaiting confirmation | **Derivable per selected record** from A7.1b report/decision histories where authorized; loaded Cargo Delivered is a different state. | Show per-shipment readiness in Inspector. An authoritative company-wide queue requires an API. |
| Pending operational reviews | **Available per shipment**, through flag-gated operational projection. Overview snapshot carries neither projection nor company totals. | Requires scoped queue/aggregate API for dashboard use. Avoid one extra request per shipment to synthesize totals. |
| Open incidents | **Available per shipment** as operational `open_issues`; Cargo route/temperature violations are already on loaded rows. | Label the existing Cargo flags as such. A tenant-wide incident queue requires a new API. |
| Shipments requiring attention | **Derivable, bounded** for explicit Cargo flags. Combining operational pending reviews, issues and exceptional state across the tenant **requires a new API**. | Start with specific, observed reasons from the loaded page. “No attention flags in this snapshot” conveys scope. |
| Exceptional closures | **Available per shipment** through `/completion` with receipt and redaction. **Requires a new API** for a tenant list or count. | Link from historical Inspector when already loaded. Keep off dashboard until an authorized browse mechanism exists. |
| Recent important activity | **Derivable, bounded** from loaded Cargo events and existing client ordering. | Define importance and label sample scope. Tenant-wide activity, operational events and proof signals require an API. |
| Direct links to shipments | **Available** for entries carrying explicit shipment IDs, with the current pinned read and permissions. | Reuse existing “open shipment” intent. No timing or position joins. |

## Preferred Inspector hierarchy

1. **Context.** Shipment name, Cargo status, separately labeled road revision, assigned device and data freshness.
2. **Next action.** Eligible activity or completion operation, with a compact explanation of blocked prerequisites. Fleet Map selection and camera remain independent.
3. **Route and checkpoints.** Operational progress, road geometry and planned stops. Use explicit labels for accepted progression, planned points and last received observation. Place B3 review/activate beside the route summary.
4. **Issues and closure.** Current pending issues/reviews and immutable receipt after completion. Place exception details and reasons inside confirmation and receipt.
5. **History and technical details.** Unified Timeline on demand; raw timestamps, IDs, conditions, and provenance under expandable sections. Link to Devices and Proofs for specialized actions.

Only one place should advertise a primary operation for a given policy and selected record. Keep archival actions under shipment management. Position review and resolve controls beside the respective report or issue, with a short summary above the fold. Confirmation captures shipment, action, evidence basis and resulting state. Do not replace Cargo/B3 or operational semantics.

## Workflow findings

The navigation in this table was exercised using the named Chromium paths or inspected at the concrete renderer/API boundary where the test fixture could not establish a live condition.

| Scenario | Current browser route | Friction and design implication |
|---|---|---|
| 1. Dispatcher finds active shipment | Fleet Map → Explorer → Working/Active filter → row. Registry can open the record, including pinned selection. | Selected page scope is implicit. Surface clear loaded-page/search boundaries. Dispatcher can use work queue links later. |
| 2. Reviews route and last observation | Selected map → road overlay and Calculated road route → Assigned device or Reported GPS. | GPS layer, device row and Details use distinct samples or provenance. Bring one freshness cue to the Inspector header and link device-specific history. |
| 3. Reports arrival | Inspector → Operational Activity → Report arrival → checkpoint/reason → Submit report. | The reported fact remains Pending review, separately from acceptance. Move this action above long history. |
| 4. Owner accepts | Inspector → Operational Activity → pending arrival → Accept report → confirmation. | Action is attached to a report. A cross-shipment Owner queue does not exist; long event histories may require loading more before review. |
| 5. Dispatcher identifies an incident | Map/Overview can show Cargo flags; Inspector → Report issue records a manual report. | A Cargo violation and a human issue are separate. Keep both labels and do not infer a one-to-one association. |
| 6. Manager resolves incident | Inspector → pending Issue → Resolve issue → confirm; current open count updates. | Returning from evidence details relies on current scroll. An issues subsection and direct action would improve scan time. |
| 7. Completes manually | Inspector → Shipment completion → accepted evidence → reason → review → Confirm manual completion. | Distinguish operational readiness from Cargo checkpoint visits. Standard/manual options and previous status shortcut may compete on non-managed records. |
| 8. Owner performs exceptional closure | Same section → Exceptional completion → applicable category/reason → evidence and gap review → acknowledgement → confirm. | Keep exception clearly secondary to normal completion and retain the immutable receipt prominently after success. |
| 9. Investigates a disputed event | Inspector → Unified Timeline → details → load more or loaded explicit reference. | Long traces and stale cursor refresh can lose position. References outside the loaded history remain non-actionable without a server lookup. |
| 10. Finds a Cargo event and checks proof | Events → Cargo event → open shipment timeline; expand the item's integrity metadata if loaded. Proofs uses authorized check/export and can return to the shipment. | Direct event-to-page resolution is absent. Missing external proof data should not be displayed as a negative integrity finding. |
| 11. Viewer examines historical shipment | Shipments history/archive or Fleet Explorer filter → Inspector / read-only completion and redacted timeline where enabled. | Unavailable feature and a truly empty history both need distinct stable messages. No manager details should persist on role change. |
| 12. Company switch or session loss | Company switch rotates session; expired requests clear workspace and show reconnect. Chromium exercises stale requests and role/tenant changes. | Keep active role visible, avoid flashes of prior information, explain that retry drafts belong to the old session. Do not carry receipt payloads across scopes. |

## Design system, mobile and screenshots

Use existing tokens, focus treatment, dialogs and rendering/reconciliation. Apply a single term dictionary for Cargo, Road route, Manual report, Authorized decision, Device observation and Integrity/Publication. Keep colors supplemental to text. Repeat the short role/policy reason beside disabled actions where known. Standardize status messages as loading, empty, unavailable, permission denied, stale and retryable failure. B3 proposals, operational review and Cargo closure retain separate confirmation wording.

At 1440 px, keep the Explorer and Inspector stable while the map updates. At 390 and 320 px, prefer one sheet section at a time, retain selected shipment name and status in its header, and make the primary action reachable without scrolling the entire history. Keep the reported observation layer distinct from road styling in both themes. Preserve horizontal overflow checks, keyboard activation, focus restoration, Escape, meaningful section headings and mobile fullscreen exit. Check 200% text scaling where narrow panels and confirmations interact. Contrast under actual display and physical Android WebView remain separate tests.

Current screenshots use the authenticated Lite UI and synthetic fixture data.

- [Current Overview, desktop Light](a7-3-0/current-overview-1440.webp). Callouts in reading order: **1.** Top KPI links use bounded counts. **2.** Operations map competes with the Fleet Map entry. **3.** Lifecycle labels combine unlike Cargo states. **4.** Dispatch board opens the Details dialog.
- [Current Overview, mobile Dark](a7-3-0/current-overview-390.webp). The map occupies much of the initial scroll before the activity feed and dispatch board.
- [Current Inspector with expanded timeline](a7-2b/timeline-1440-light.webp). Operational Activity, completion and evidence appear in one long audit column.
- [Current narrow Inspector](a7-2b/timeline-320-dark.webp), [Events register](a7-2b/events-1440-light.webp), and [Proofs](a7-2b/proofs-1440-light.webp). These show distinct scopes and the shared “Open shipment timeline” action.

## Prioritized implementation roadmap

| PR | Scope and benefit | Components, dependencies and API | Verification and rollback |
|---|---|---|---|
| **A7.3.1 — Navigation language and company scope** | Make company/role and destinations predictable. Keep route aliases and landing behavior during transition. | `index.html`, `cargo.js`, `workspace-ui.js`, existing design tokens. Existing session metadata only. | Chromium sign-in, role switch, expired session, keyboard navigation and 320/390/1440. Roll back the Lite bundle. Existing flags remain off. |
| **A7.3.2 — Inspector task hierarchy** | Present context and next action first, with evidence on demand. Consolidate duplicated Details content in small steps. | `workspace-ui.js`, `shipment-operations.js`, `route-lifecycle.js`, `fleet-map.css`. Depends on A7.3.1 navigation and existing A7.1 APIs. | Existing exact retry/conflict tests, history roles, B3 permissions, camera/selection, mobile/fullscreen and 200% text. Keep links and modal compatibility until verified. Roll back UI bundle; flags remain off in Production. |
| **A7.3.3 — Snapshot Overview** | Replace the duplicate map with a scoped dispatch queue and direct Inspector navigation. | `dispatchOverview`, `server-client.js` snapshot cues and shared presentation. Depends on approved metric definitions. No new API. | Tests for 25-row bound, no misleading totals, empty/filter behavior, navigation and responsive layout. Roll back Overview renderer. Current feature flags remain off. |
| **A7.3.4 — Events/Proofs navigation and evidence labels** | Make discovery and proof freshness explicit, shorten the path to selected shipment. | `workspace-ui.js`, `evidence-timeline.js`, scoped intent handling. Depends on A7.3.1 links. Existing permissions, APIs and loaded references only. | Check role redaction, scope labels, explicit relationships, disabled endpoint, proof verification/export regression, package/APK. Roll back asset bundle; timeline flag remains off in Production. |
| **Separate backend work after CTO approval** | Authoritative tenant queues, a complete Events feed or direct evidence lookup where necessary. | Tenant-scoped Gateway queries and role tests first. UI follows in separate PRs. Define redacted aggregates and stable pagination before adding any endpoint. | PostgreSQL scale/isolation, stale data, accessible navigation and compatibility. Additive rollout with endpoints gated and rollback preserving the original snapshot. |

## CTO decisions

1. Approve removing the Overview map when the dashboard still uses bounded counts? Decide whether Fleet Map remains the default permanently or only until an adequate queue exists.
2. Agree on the first three actionable dashboard categories and the explicit distinction between Cargo violations, pending reports, open operational issues and exceptional closures.
3. Choose which technical facts remain in Inspector and when the compatibility Details dialog can be removed.
4. Decide whether users need authorized event-level deep links before true organization-wide Events and dashboard queues.
5. Decide how far Viewer can inspect tenant-wide aggregates and proof metadata while honoring existing minimized evidence access.
6. Confirm the desired mobile sheet behavior during reporting, route comparison, completion confirmation and geographic fullscreen.

## Evidence boundaries

All 25 targeted Chromium tests passed. The run includes `unified-ux`, `fleet-map`, `shipment-operations`, `shipment-completion`, `evidence-timeline` and `route-lifecycle` suites. The extra walkthrough exercised Dispatcher arrival/issue submissions and Owner acceptance/resolution with scoped fixture responses. Screenshots show the current implemented UI. These checks establish browser behavior and contract consumption, without measuring Production performance or physical GPS/Android behavior. This PR is documentation and captures only. Functional implementation awaits CTO review.
