# Trackium A7.4.0 Pilot Acceptance and Security Audit

## Decision

| Milestone | Recommendation | Gate |
|---|---|---|
| Controlled Minima demonstration | **CONDITIONAL GO** | Isolated disposable demo identities and fixtures, synthetic and test-only records clearly identified, external publishing disabled, no real private data, no claim of live GNSS or physical Android acceptance. Rehearse the complete demo with the exact artifact and endpoints. |
| Internal operational pilot | **NO-GO** | Close the legacy Viewer exposure and exercise independent browser-to-Gateway, recovery and infrastructure gates with approved test identities. |
| External customer pilot | **NO-GO** | Internal pilot gates plus approved Viewer/export policies, physical-device acceptance, operational recovery ownership and evidence privacy review. |
| Production rollout | **NO-GO** | Pilot exit criteria, production-equivalent restore and uptime checks, rollout/rollback validation, and approval of any live proof capability. |

Audited Trackium `origin/main` was `80236af99d93378518547de17438b56a7dde250c` (PR #139). Canonical Core Android `origin/main` was `dd8c938ea62402d3546e8d5b707568d9ca82e6ec`. Evidence is from 30 November 2026, Kyiv time. Local user journeys use disposable fixtures. Source inspection, simulated browser journeys, real loopback Gateway/PostgreSQL traffic, CI service containers and physical/external checks are reported separately. PASS covers only the stated procedure. External dependency acceptance remains NOT TESTED when represented by a fixture or mock.

## Pilot blocker and security policy decisions

**P1, confirmed, pilot blocker.** A normal authenticated Viewer request to the legacy Shipment Events API returned the exceptional closure's human-declared rationale, actor account identifier, membership epoch and role inside `payload.completion` and `canonical_payload`. The same Viewer's dedicated Completion and Evidence Timeline HTTP responses omitted the rationale and actor, consistent with their minimized projections. This is same-tenant exposure of data explicitly excluded from the newer Viewer representations. The legacy surface has a broad read gate and whole-row serialization. Hiding technical details in Lite cannot redact the response. No values from the probe are reproduced here.

Remediate by defining the server-side role-specific event representation, testing both structured and canonical fields, and separately auditing exports that can carry the same material. Preserve stored canonical bytes, event hashes, existing commitments and authorized audit access. If raw ledger export is a distinct permission, define it explicitly before exposing it. Do not mutate stored history as a redaction mechanism. [Cargo event reader](../services/gateway/src/cargo/shipments.js#L377) · [Completion event inputs](../services/gateway/src/cargo/completion.js#L106) · [Timeline Viewer projection](../services/gateway/src/cargo/evidence-timeline.js#L117)

Technical identifiers, signed envelopes, export chains and device diagnostic fields may be necessary for investigators. Who needs them in the Viewer role is a separate CTO policy decision. This audit confirmed no cross-tenant object disclosure in its tested routes. Inventory responses from the other tenant were scoped to its own organization.

## Field exposure and authorization

The 112-read disposable probe used the repository's Evidence Timeline integration fixture through exceptional closure and terminal disposition, with Gateway listening on loopback and migrated PostgreSQL. It created same-company owner, admin, dispatcher, viewer, driver and warehouse session fixtures plus a second-company owner and an anonymous caller. HTTP responses were inspected for field names and known fixture markers, including JSON encoded in canonical strings. No body values, tokens or device identifiers appear below. The field assignment gate stayed off. Existing field-assignment tests cover the enabled path separately. A Minima submission row was persisted as a fixture; no chain transaction was sent.

In the status column, manager means Owner/Admin/Dispatcher unless specified. Field means Driver/Warehouse. Foreign means the second-company owner requesting the first company's known object. The own-company list exception is shown explicitly.

| Endpoint and fields inspected | Actual HTTP result | Intended access and disposition |
|---|---|---|
| `GET /v1/shipments/:id` · planned coordinates, device ID, event sequence, head hash and checkpoint telemetry reference field | Manager and Viewer 200 with same field categories, field/foreign 404, anonymous 401 | Tenant-bound Cargo context is an explicit read capability. Retention of integrity and telemetry references in basic Viewer detail is an open minimization decision, P2. |
| `GET /v1/shipments/:id/events` · raw and canonical body, closure actor/epoch/role/reason, device metadata, ledger keys and hashes | Manager and Viewer 200 with same field categories. Both closure markers present for Viewer. Raw operational report note absent. Field/foreign 404, anonymous 401 | Explicit Viewer minimization on newer APIs does not carry over to this legacy endpoint. P1 for closure private fields. P2 policy decision for other raw fields. |
| `GET /v1/shipments/:id/operations` · report notes, reason, actor account ID, role and membership epoch | Manager 200, Viewer/field/foreign 404, anonymous 401 | Manager history only, explicit. No defect observed. |
| `GET /v1/shipments/:id/completion` · closure actor, reason and evidence references | Manager 200 with closure details, Viewer 200 minimized, field/foreign 404, anonymous 401 | Explicit role projection. No defect observed on this endpoint. |
| `GET /v1/shipments/:id/evidence-timeline` · notes, actors, proof metadata and observation references | Manager 200 with authorized detail, Viewer 200 minimized, field/foreign 404, anonymous 401 | Explicit role projection. No defect observed on this endpoint. |
| `GET /v1/devices`, `GET /v1/devices/:id/events` · device inventory and telemetry payload/canonical event, BCD identifier, raw time and coordinate fields | Manager and Viewer 200. Other owner got own inventory 200 and first company's device events 404. Field 404, anonymous 401. No credential field observed | Tenant-scoped read. CTO decision on Viewer raw transport diagnostics and retention, P2. Credential exclusion must be exercised on enrollment/revocation responses separately. |
| `GET /v1/shipments/:id/proofs`, `GET /v1/proofs/:id` · commitment, wire, event linkage and receipt fields | Manager and Viewer 200 with same field categories, field/foreign 404, anonymous 401 | Legacy Minima read scope is explicit. Viewer entitlement to each technical field is undocumented, P2 policy decision. Demo Minima routes are separately disabled. |
| `GET /v1/proofs/:id/bundle` · event canonical payload, linked chain material, commitment and wire | Manager and Viewer 200, field/foreign 404, anonymous 401. Fixture anchors a status event and did not contain either private text marker | Authorized export exists. Content depends on qualifying anchor and bundle composition. Do not claim that closure or private report payloads were reproduced through this path. Approve Viewer export policy and run representative anchor/content tests, P2. |
| `GET /v1/integritas/proofs`, `GET /v1/integritas/proofs/:id/bundle` | With test mode, Manager and Viewer 200 for verification metadata and linked Cargo event in bundle. Field 404, anonymous 401, other owner own list 200 and first company bundle 404. Both read paths absent with test mode off | Test-only proof retrieval uses tenant read scope and an additional demo gate. CTO decision on authorized Viewer payload/export detail, P2. |
| `GET /v1/account/session`, `GET /v1/account/members` · own account identity, email, role, company options and member list | Signed-in roles received own session 200. Members Owner/Admin 200, Dispatcher/Viewer 403, field 404 and anonymous 401. Second-company owner had access to own membership list | Explicit account and management scope. No second-tenant member values were used in the report. |

[Gateway route and scope dispatch](../services/gateway/src/cargo/api.js#L230) · [Legacy proof read/export](../services/gateway/src/cargo/api.js#L450) · [Accounts](../services/gateway/src/cargo/accounts.js#L169) · [Device API](../services/gateway/src/telemetry/api.js#L92) · [Disposable probe starting fixture](../services/gateway/test/evidence-timeline.integration.js#L22) · [Assignment coverage](TRACKIUM_A7_1A_ASSIGNMENT_AUTHORIZATION.md)

## Shipment acceptance matrix

| Scenario and procedure | Environment | Result | Evidence | Risk / severity and next action |
|---|---|---|---|---|
| Authenticate, verify identity, select/switch company, revoke and recover credentials | Disposable Gateway/PostgreSQL, local mail | PASS | [Accounts integration](../services/gateway/test/accounts.integration.js) | Security P1 in pilot if isolation regresses. Repeat with actual pilot mail delivery and invite policy. |
| Create Draft with conditions, ordered checkpoints and eligible device | Disposable Gateway/PostgreSQL | PASS | [Cargo integration suite](../services/gateway/test/cargo.integration.js) and [device/transition checks](../services/gateway/src/cargo/shipments.js#L156) | Operational P2. Rehearse with enrolled test tracker. |
| Calculate B3 route, save proposal, approve, activate | Gateway PostgreSQL and Chromium fixture segments | PASS for independently tested persistence, transitions and UI controls | [B3 route lifecycle coverage](../tests/minidapp/route-lifecycle.test.cjs) · [Gateway routing checks](../.github/workflows/gateway-routing.yml) | Operational P1. Browser → real Gateway → Valhalla passed against a synthetic CI road graph. End-to-end against the pilot's pinned regional Valhalla is NOT TESTED. |
| Report checkpoint arrivals/departures, handoff, receipt, issue and review or resolve | Disposable Gateway/PostgreSQL | PASS | [Operations integration](../services/gateway/test/operations.integration.js) · [Completion integration](../services/gateway/test/completion.integration.js) | Integrity P2. Repeat from one Lite browser with same tenant/roles and test case. Reporting and acceptance are separate. |
| Standard, no-GPS manual and exceptional method, closure receipt, correction and terminal disposition | Disposable Gateway/PostgreSQL plus browser fixture segments | PASS for local policy and persistence | [Completion integration](../services/gateway/test/completion.integration.js) · [Browser completion](../tests/minidapp/shipment-completion.test.cjs) | Integrity P1. Validate a complete no-GPS rehearsal from login through receipt under actual intended pilot settings. |
| Timeline pagination, explicit links, current disposition, closure and minimized Viewer history | Disposable Gateway/PostgreSQL plus browser fixture segments | PASS for the endpoint and view | [Timeline integration](../services/gateway/test/evidence-timeline.integration.js) · [Browser timeline](../tests/minidapp/evidence-timeline.test.cjs) | Security P1 from alternate legacy endpoint above. |
| Persisted Integritas/Minima evidence, verify and export | Disposable Gateway/PostgreSQL and Chromium fixtures | PASS for persisted fixtures and local TEST_ONLY boundaries. NOT TESTED for independent live node verification or customer publication | [Integritas tests](../services/gateway/test/integritas.integration.js) · [Publisher tests](../services/gateway/test/local-publisher.integration.js) · [Investigation presentation](../tests/minidapp/investigation.test.cjs) | Integrity P1. Stage an explicitly authorized read-only node check before claiming it. |
| Find and return to Shipment from Overview, Fleet Map, Events and Proofs | Chromium with HTTP fixtures | PASS for simulated browser navigation only | [Dispatch overview](../tests/minidapp/dispatch-overview.test.cjs) · [Investigation](../tests/minidapp/investigation.test.cjs) | UX P2. End-to-end navigation against pilot gateway remains NOT TESTED. |
| One uninterrupted auth-to-export journey across real Android, hosted Gateway, external routing, physical tracking and external proof node | No combined environment used | NOT TESTED | Separate segments above | Operational P1. Rehearse within an approved isolated tenant before accepting the demonstrated milestone. |

### No-GPS eligibility

Draft creation and Cargo activation follow the existing device/tenant eligibility rules. An enabled tenant-bound device is required to activate under the legacy Cargo contract. This establishes eligibility and does not establish a fix or current connectivity. B3 release, approval and activation use their own state and version.

Standard Cargo delivery requires recorded checkpoint visits. Standard closure uses the existing completion prerequisites, with prior delivery handled according to the completion policy. A marked visit carries the provenance of its underlying observation, which can be synthetic in dedicated contexts. The manual path instead requires currently effective accepted required checkpoint steps and final receipt, with no unresolved report/issue. Pending, invalidated and review-required steps provide no accepted evidence. No-GPS manual closure requires an authorized manager, both versions and a reason. Exceptional closure requires authorized Owner/Admin, an applicable classification and a human explanation. It preserves unmet conditions; missing visits alone do not establish loss of device service. Closing does not fill `visited_at`, create telemetry, activate a route, accept pending evidence or publish a proof. Terminal historical dispositions remain separate. Overview summarizes loaded Cargo rows and events; it is not a tenant-wide no-GPS, review or incident queue. [Transitions and checkpoint writes](../services/gateway/src/cargo/shipments.js#L156) · [Completion policy](TRACKIUM_A7_1C_2A_COMPLETION.md) · [Dashboard snapshot](TRACKIUM_A7_3_3_DISPATCH_OVERVIEW.md)

## Failure and recovery matrix

“Continue” below means a safe action in the tested scope. Real service-failure and timing behavior needs validation where only a simulation or source observation exists.

| Scenario | Expected behavior | Actual evidence, environment and result | Integrity impact, recovery and continuation |
|---|---|---|---|
| Gateway connection interruption | Fail closed on unknown write, present reconnect | Browser fixture transport errors exercise uncertain operations and completion. Physical link interruption NOT TESTED | P1. Do not replace the request ID or payload. Reconnect, retry exactly or refresh and reconcile. |
| PostgreSQL unavailable or failed transaction | No partial commits, readiness fails | Local transactional fault and restore drill PASS. Hosted database downtime NOT TESTED | P1. No partial writes in exercised paths. Wait for readiness, restore if necessary, reconcile before resuming. |
| Valhalla unavailable | Bounded failure, preserve route editor and stored B3 history | Container outage/recovery PASS, with Gateway alive and routing readiness returning 503 during outage. Oracle outage NOT TESTED | P1. Do not substitute a straight line for a calculated route. Use saved geometry, continue non-routing actions. |
| Minima node unavailable | No false publication or confirmation claim | Persisted/mock node tests. Real node outage NOT TESTED | P1. Hold publishing and live verification. Preserve last observation and expose its age. |
| Integritas unavailable | No fallback to live evidence | Disabled-mode routing observed on local Gateway. External Integritas outage NOT TESTED. Current integration is test mode | P2. Continue operations and keep evidence action unavailable. |
| Missing or disabled endpoints | No fake available action; fail closed | Gateway integration and browser fixture scenarios PASS | P2. Keep intentional flag state, refresh or use authorized legacy workflows. |
| Session expiry during command | Deny expired actor and receipt replay | PostgreSQL authorization tests and browser mocked expiry PASS | P1. Reauthenticate and reconcile read state, do not carry the old context's retry data across sessions. |
| Tenant switch with outstanding read | Ignore obsolete response | Browser fixture contexts PASS, PostgreSQL tenant switching exercised separately | P1. Use newly scoped selection only. |
| Role change while workflow is open | Remove stale controls and reject stale credentials/replay | Gateway membership tests and browser role fixtures PASS | P1. Refresh current authority and projections. |
| Duplicate submission | One append and outcome under equivalent request key | PostgreSQL receipt/idempotency checks PASS | P1. Retain original receipt; continue after confirmation. |
| Timeout after commit and exact replay | Return immutable authorized result, no extra events | PostgreSQL commit-then-replay PASS and browser lost-response simulation PASS. Real transport timeout at hosted Gateway NOT TESTED | P1. Exact retry under same authorized context. Revoked actors cannot recover stored receipts. |
| Optimistic conflict and concurrent decisions | One winner for each expected state, no overwrite | PostgreSQL concurrency and browser HTTP 409 handling PASS | P1. Refresh both Cargo and operational bases, then explicitly resubmit. |
| Stale completion projection | Reject stale versions, re-evaluate eligible method | PostgreSQL and browser conflict coverage PASS | P1. Refresh; check whether the same method still applies. |
| Timeline revision conflict | Require a deliberate restart at page one | PostgreSQL revision and browser pagination tests PASS | P2. Preserve Shipment and camera, refresh timeline. |
| Return navigation after data refresh | Restore safe same-context filters and selection | Chromium investigation fixtures cover return state. Real refresh with hosted race NOT TESTED | P2. Reapply filters when needed. Never restore prior-tenant results. |
| Browser reload during unfinished workflow | Published state recoverable from server; uncommitted input may need recreation | Source/fixture evidence for session and saved selection. Reload at each uncertain workflow phase NOT TESTED | P2. Inspect current server version/history before any fresh command. Treat unsaved inputs as potentially lost. |

[Operations integration](../services/gateway/test/operations.integration.js) · [Completion integration](../services/gateway/test/completion.integration.js) · [Timeline integration](../services/gateway/test/evidence-timeline.integration.js) · [UI retries](../tests/minidapp/shipment-operations.test.cjs) · [Navigation context](../tests/minidapp/navigation-context.test.cjs) · [Restore drill](../services/gateway/scripts/backup-restore-drill.mjs)

## Evidence and provenance truth table

| Record or state | Supported claim | Limit and explicit relationship |
|---|---|---|
| Manual report, pending/reported | A user made a statement with separately recorded occurrence and server receipt times | No verified physical movement. Decisions link by explicit report ID. |
| Accepted decision or confirmed receipt | An authorized human accepted an operational record | No independent GPS or integrity claim. Later invalidation changes effective disposition without rewriting the decision. |
| Cargo ledger transition or closure | Cargo recorded a transition or closure with method and evidence snapshot | Explicit related Cargo IDs and effective evidence at closure. Historical dispositions do not overwrite closure. |
| Synthetic device observation | Test source supplied observation used in a synthetic context | No physical device corroboration. Preserve synthetic trust even if a test checkpoint visit exists. |
| Unverified physical-device observation | A device-origin record was ingested under the observed trust classification | No coordinate fix where decoding is unconfirmed. Raw GL110 measurements must remain raw without inferred positions. |
| Integritas TEST_ONLY | Test evidence for its explicit Cargo anchor under the test policy | No Minima mainnet evidence or independent physical delivery. |
| Minima commitment created | A persisted commitment binds its defined payload | Publication is separate, and no relationship to a manual report follows from similar time/place. |
| Pending/submitted publication | Publication is queued or submitted, respectively | Inclusion and confirmation are distinct and may be unavailable. |
| Included/update in confirmation depth | An observed inclusion with the reported depth | Use the recorded check time and depth; chain state may change. |
| Confirmed at last check | Persisted verification status was observed at a stated time | No fresh node check just because the UI refreshed. |
| Fresh integrity check | A Verify request performed the configured test or node-backed checks and returned its exact outcome | Claims extend only to the checked commitment and its relevant chain state. |
| Physical corroboration | Independent physical observation supports a particular claim only where explicit defensible linkage exists | Timestamp/geographic proximity, a valid hash, publication and managerial acceptance do not establish physical delivery. |

Local Timeline tests checked invalidation, terminal history, synthetic versus unverified observations, TEST_ONLY records and persisted Minima state changes. Browser fixtures exercised publication and fresh verification labels. External chain state and physical GNSS remain unverified. The GL110 coordinate decoder remains an open evidence gate. [Timeline mapping](../services/gateway/src/cargo/evidence-timeline.js#L117) · [UI investigation terminology](TRACKIUM_A7_3_4_INVESTIGATION.md) · [Field pilot](GL110_FIELD_PILOT.md)

## Feature gates and controlled rollout

All deployed flag values are **unobserved** in this audit. Defaults below are code defaults. Fixture flags applied only inside isolated test processes. No deployment, cloud configuration or live flag was changed.

| Gate | Default and enforcement | Dependencies, UI and rollback |
|---|---|---|
| `LITE_FIELD_ASSIGNMENTS_ENABLED` | Off, field role authorization requires dedicated paths and assignment checks | Keep off for manager demo. Enabling needs membership and scope review, including archived/revoked assignments. Disable to deny new scoped field access and preserve assignment history. |
| `LITE_SHIPMENT_OPERATIONS_ENABLED` | Off, session/tenant and managerial role gates apply when enabled | Inspector handles unavailable endpoint. Corrections and terminal dispositions depend on completion policy. Disable stops command/read exposure through this endpoint and preserves ledger. |
| `LITE_SHIPMENT_COMPLETION_ENABLED` | Off, role and dual version enforcement | Independent summary/submit switch, interaction with legacy transition guard and operations projections. Already accepted evidence can persist with operations off. Disable preserves receipts and changes which closure entry points are available; reconcile in-flight work first. |
| `LITE_SHIPMENT_EVIDENCE_ENABLED` | Off, tenant/read eligibility and Viewer projection | Shipments may have older Cargo or proof history independent of operations. Disabled Timeline must show unavailable. Disable leaves immutable evidence intact. |
| `CUSTOMER_DEMO_ENABLED`, `CUSTOMER_DEMO_PILOT_ENABLED` | Off, profile/config constraints and role gates | Physical pilot needs demo mode. Demo is separated from normal accounts and live publishing. Keep separate from operational acceptance. |
| `INTEGRITAS_MODE`, `PROOF_MODE`, `PROOF_ALLOW_LIVE`, `PROOF_ALLOW_MAINNET` | Disabled modes and live/mainnet denied by default | TEST_ONLY pilot must preserve disabled Minima publishing and scope restrictions. Persisted publication history must keep its original source/status. |
| Native clients, Core device access, local notifications and fixture/simulator switches | Off unless explicitly configured | Approve native pairing, simulator and fixture use per isolated context. Never use simulation output as physical evidence. |

Proposed sequence after CTO review: fix the legacy data boundary, confirm the approved read/export policies, pin the Gateway and artifact builds, restore the baseline into an isolated environment and keep publisher gates disabled. Confirm ordinary Cargo/B3 behavior with flags off. Then enable operations, completion and evidence in that environment in that order, testing each role and the legacy transition/response boundaries. For rollback, stop new commands, reconcile authorized receipts and turn off UI-facing gates in reverse order. Preserve records and backups. Recheck legacy Cargo closure behavior before permitting operators to resume. [Actual defaults and profile checks](../services/gateway/src/config.js#L42) · [Feature routing](../services/gateway/src/cargo/api.js#L230) · [Completion flags](TRACKIUM_A7_1C_2A_COMPLETION.md)

## Android acceptance

The Lite build packages the web assets. Its WebView owns cookie persistence, blocks third-party cookies, checks navigation origin, denies permission requests and uses the platform document picker for controlled JSON export. Core is a separate canonical application with native Gateway integration and Minima host. Its owner-approved native pairing and request signing use a different credential path from Lite account cookies. Local builds and unit tests exercise artifacts, origin handling, UI/transport boundaries and regression logic within their test environments. Neither establishes physical WebView, Android browser/provider behavior, OS process recovery or real tracker operation. [Lite host](../apps/lite-android/app/src/main/java/tech/trackium/lite/MainActivity.kt#L102) · [Lite origin policy](../apps/lite-android/app/src/main/java/tech/trackium/lite/TrustedOrigin.kt) · [Core native client at audited SHA](https://github.com/themightydanik/trackium-core-android/blob/dd8c938ea62402d3546e8d5b707568d9ca82e6ec/integrated/trackium/src/main/java/tech/trackium/cargo/NativeGateway.kt) · [Native Gateway integration coverage](../services/gateway/test/native.integration.js)

| Physical test, both apps unless stated | Expected result | Capture |
|---|---|---|
| Install exact signed build on supported OS versions, cold start and upgrade | Displayed version and cert/digest match release, intended web payload/native build loads | APK SHA-256, signing fingerprint, package version, OS and WebView version, screen recording |
| Lite HTTPS sign-in, role/tenant switch, kill/relaunch, sign-out, session expiry | Correct company and role, cookie/session handling works, no cached private records after expiry or switch | Sanitized screen video and status-only Gateway logs |
| Core pairing/approval, persistence, revoke, reconnect | Approved principal and device only, revoked requests denied, no reused pairing, reconnection explicit | Pair/revoke receipts without tokens, matched build/version and sanitized logs |
| Internal hash bookmarks, back navigation and untrusted external links | Controlled navigation stays in approved workspace. Unauthorized origins cannot access credentials or the bridge | Screen video and accepted/blocked URL categories without secrets |
| Evidence download/export and chooser cancellation | Authorized evidence saved only to chosen destination, canceled exports harmless, Viewer behavior matches approved policy | Artifact digest, sanitized document flow, denied-role response status |
| Permission prompts, storage and logging | Minimum permissions, secrets kept in designated storage and absent from logs/downloads, safe state after clear-data | Permission list and redacted device diagnostics |
| Airplane mode, Wi-Fi/mobile handoff, background/resume during read/write | Read errors understandable, stale data identified, exact retry only in same authorized context, camera and selection recover safely | Screen capture, sanitized request/receipt correlation and network conditions |
| Map worker/tile/fallback and display at narrow widths, flags off/on in isolated environment | Map works within policy and falls back predictably, unavailable feature has no false controls | Device/browser logs without URLs containing secrets, light/dark screenshots |
| Enrolled physical tracker and no-GPS manual scenario | Physical raw data retains trust, no marker for unconfirmed GL110 coordinates, manual acceptance shown separately | Approved redacted ingest receipt, timeline evidence and absence of inferred positions |

Physical results for every row are **NOT TESTED**.

## Infrastructure readiness

| Area | Verified scope | Classification and next gate |
|---|---|---|
| Railway Gateway and PostgreSQL | Source profile requirements, loopback health/transactions and isolated restore. Deployed revision, health, backups, secrets and uptime unobserved | Operational pilot blocker until isolated hosted smoke and restore ownership verified. Minimize size of request/deny logs and never log payloads or credentials. |
| Oracle Valhalla | Documented private bridge, configured graph provenance and disposable CI topology. Current disk/RAM, graph checksum, private tunnel reachability and failover unobserved | Demonstration blocker for a live regional routing claim. Operational pilot gate for pinned graph, available capacity, connectivity and rollback. |
| Minima dependency | Source and persisted/test fixtures show separation of policy, publication and verification. Live external status unobserved | Accepted demo limitation for TEST_ONLY. Production hardening for independent node monitoring, publication alerts and approval gates. |
| AOVX ingress | Local fixtures and raw lineage exercised, physical parser accuracy for GL110 positions unverified | Operational blocker for live GNSS acceptance, accepted demo limitation when explained and no coordinates invented. |
| HTTPS, secrets and artifact distribution | Source trust and deployment instructions reviewed. Production config, rotation, signing provenance and ingress policies unobserved | Production hardening plus pre-pilot release pin/secret owner check. Record exact Gateway and Android builds together. |
| Data recovery and observability | Local restore, lineage checks, readiness and known failure handling provide fixture evidence | Pilot needs timed restore at expected data size, RTO/RPO, accountable owner, alert routing and rollback rehearsal. Local timings do not predict hosted recovery. |

[Railway deployment](RAILWAY_DEPLOYMENT.md) · [Private routing bridge](ORACLE_RAILWAY_ROUTING_BRIDGE.md) · [AOVX deployment](RAILWAY_AOVX_PILOT.md) · [Physical Minima pilot](MINIMA_PHYSICAL_PILOT.md)

## Ranked remediation and CTO review boundaries

| Priority | Proposed PR or work item | Exit criterion |
|---|---|---|
| P1 | Legacy Cargo event read minimization and authorization regression | Viewer responses omit private completion actor/reason from structured, canonical and equivalent linked representations. Managed audit retains authorized access and valid hashes. Confirm alternate routes and export coverage with real HTTP comparisons. |
| P2, escalate if clearly unauthorized content confirmed | Separate Viewer export and diagnostics policy PR | CTO approves field-level entitlement for canonical event, proof bundle, shipment details and raw device diagnostics. Test each role and tenant, explicitly distinguish raw exports from summary reads. |
| P1 | Reproducible isolated browser-to-Gateway pilot rehearsal | Same identity/Shipment across create, B3, no-GPS operation, completion, Timeline and evidence. Capture role switching, lost-response replay and deliberate refresh against real PostgreSQL. |
| P1 | Physical-device acceptance and tracking evidence, separate from UI changes | Both apps pass device checklist, team agrees GL110 evidence gate or an explicitly no-GPS pilot scope. Use a verified real payload only under hardware authorization. |
| P1 | Hosted staging and recovery drill | Confirm cloud boundaries and exact artifact/graph versions, HTTPS, private routing, node read-only reachability, restore objectives, logs and failure alerts. |
| P3 | Documentation and rehearsal improvements | Operator guides state loaded snapshots, trust classifications, recoverable retry paths and current evidence limitations. |

Severity uses P0 for systemic isolation/irreversible integrity compromise, P1 for pilot-blocking end-to-end or sensitive-data findings, P2 for material policy or workflow gaps, and P3 for lower-risk clarity and follow-up. No P0 was established in the tested scope.

## Verification record

| Suite | Invocation and environment | Result |
|---|---|---|
| Gateway | `npm --prefix services/gateway test`, local runtime | PASS, 197 passed, 0 failed, 0 skipped |
| PostgreSQL | `npm --prefix services/gateway run test:integration`, local disposable PostgreSQL with `TEST_DATABASE_URL` | PASS, 67 passed, 0 failed, 0 skipped. Includes assignment revocation, native authorization, route revisions, completion, operational ledger and evidence timeline. |
| Exposure probe | Loopback Gateway with normal authenticated requests against the disposable fixture described above | Ran 14 endpoints × 8 principals with TEST_ONLY Integritas available. Also checked its disabled route profile. The Viewer closure failure is documented above. |
| Backup/restore | `node services/gateway/scripts/backup-restore-drill.mjs`, disposable database | PASS. Migrations 001–025 and historical lineage verified, malformed/incomplete backups rejected, B3 → B2 → B3 tested, plus outbox and legacy data recovery. Local dump 953 ms, verified recovery 4196 ms at quiescent cut, zero fixture writes lost. |
| MiniDapp / Chromium | Workflow's full Node test file list, local Chromium and fixture HTTP/DB, concurrency 3 | 85 passed, 1 failed, 0 skipped. Route Planner's draft identity test timed out on Refresh after an intercepted click and rerender. Isolated same-test rerun passed (1/1). Full-run failure remains evidence of timing sensitivity and does not establish a deterministic defect. |
| Private routing | GitHub Actions workflow dispatch against exact Trackium baseline, disposable Docker PostgreSQL/Valhalla and Chromium | PASS. Runtime private topology, browser planner, graph attestation, loss of upstream and recovery exercised on the real service with synthetic road graph. [Run 46465183579](https://github.com/themightydanik/trackium/actions/runs/46465183579) |
| Android Lite | `apps/android/gradlew -p apps/lite-android --no-daemon :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest` | PASS, app and instrumentation APK packaging succeeded. Unit report 7 passed. Forced unit-task rerun also passed (7/7). Instrumentation execution and physical Android NOT TESTED. |
| Android Core | Canonical repo `bash scripts/ci-debug.sh` at audited SHA | PASS for debug build, recorded 361 JVM tests with 0 failures/errors/skips across seven modules, 39 Python checks, lint and signed artifact evidence. Lint reported 7046 warnings. Build evidence marks release blocked. Debug APK SHA-256 `0de078cfe5f9e31bf3cba57a55db7d2cd3e276581acf024e1977639d622f0cf9`. Physical acceptance NOT TESTED. |

The documentation-only change is outside the automatic source-path filters for the listed suites. The linked routing run tests the exact main baseline. Hosted Gateway production state, physical Android, live GNSS and live blockchain operations were outside the executed evidence.

[Gateway workflow](../.github/workflows/gateway.yml) · [Full browser file list](../.github/workflows/design-foundation.yml) · [Route Planner test](../tests/minidapp/route-planner.test.cjs#L146) · [Lite packaging workflow](../.github/workflows/lite-android-debug.yml) · [Core build and evidence script](https://github.com/themightydanik/trackium-core-android/blob/dd8c938ea62402d3546e8d5b707568d9ca82e6ec/scripts/ci-debug.sh)
