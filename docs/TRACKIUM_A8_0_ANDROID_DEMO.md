# A8.0 Android demonstration

## Baselines and compatibility

| Component | Baseline | Review build |
|---|---|---|
| Trackium Gateway and hosted web | `c6d5dff7ef36c3dbe1d44a27c48c0bcc38c0e417`, including merged #139 and #140 | This PR includes the Physical Device Lab clarification. Gateway API contracts are unchanged. Use the Gateway and web bundle from the same reviewed revision. |
| Lite Android | Same Trackium baseline | `tech.trackium.lite`, 0.1.1 (4). Android Back cancels an open B3 confirmation before acting on web navigation. |
| Core Android | `dd8c938ea62402d3546e8d5b707568d9ca82e6ec` | Canonical native block debug build, base version 0.3.1 (6). Tracker Field Map identifies the selected device, separates measurement/receipt times and explains absent positions. |

Lite loads the first-party hosted workspace. Installing the APK leaves the hosted web revision unchanged. The baseline already includes A7.3. A demo using this PR's web copy requires separate CTO approval to serve that revision through the existing authorized deployment path. Verify the actual web build with the operator before rehearsal. Neither APK needs a new Gateway route. Existing feature gates and scopes still apply.

## Alignment by product

| Workflow | Lite | Core |
|---|---|---|
| Company/session and navigation | Hosted A7.3 company/role, Fleet Map landing, registry and investigation returns. Native Back fix for B3 confirmation. Existing background session revalidation and document picker. | Existing native pairing/device grant and workspace navigation. Independent from Lite web sessions. |
| Daily dispatch | A7.3 scoped Overview, Explorer/Map/Inspector, task hierarchy and checkpoint display from hosted bundle. A7.1 reports/completion and A7.2 Timeline depend on existing Gateway gates. | Existing native Cargo/events, local route plans, Gateway/independent routing and offline basemap. Lite's operational hierarchy and Timeline were outside this targeted native change. |
| Tracker data | Physical Device Lab diagnostics, history and existing eligible Fleet Map projection. New wording separates packet receipt from location availability. | Existing native Field Map, authorized tracker observation history and route overlays. Updated position status and timestamp presentation. |
| Evidence | Integritas TEST_ONLY in the existing authorized footprint. Read-only proof metadata can be available under existing policies. | Integrated Minima node and native proof controls; existing signing, publication and recovery policies. |

## AOVX evidence and blocker

The archived private CSV available in the workspace contained six structurally parsed `0x0200` records. Running the unchanged parser and telemetry adapter offline produced six set candidate fix bits, zero eligible GPS outputs and zero parsed Wi-Fi or cell-list envelopes in that sample. No IDs, raw data or coordinates are reproduced here. A flag bit alone does not establish the firmware's reported positioning method or a physical fix.

Earlier GL110-GL documentation records a separate 50-packet study that observed five raw Wi-Fi records per packet under F4. The vendor workbook describes MAC/RSSI scans and base-station measurements. These are radio observations (case B); they do not resolve coordinates. The six-record sample does not establish that this tracker/firmware provides a usable radio scan in the current demo environment. Its coordinate-looking fields and positioning type remain unidentified for LBS/Wi-Fi (case C). No evidence established case A. Current firmware, latest binding and live ingress were unavailable for independent confirmation.

The existing pipeline retains packet lineage and unverified trust. The existing position adapter is GNSS-specific and was left intact. To proceed with a marker, capture a fresh approved no-GNSS run with model/firmware, read-only config, packet references and known-site/time evidence. Confirm whether it transmits a mode-tagged resolved coordinate or radio observations only. Radio-only resolution needs an approved service and privacy policy for cell/BSSID inputs. Keep accuracy unknown unless supported, preserve measurement and receipt time, and define eligibility separately from GNSS. Location alone must not advance Cargo or establish authenticated delivery.

[Vendor workbook](AOVX_GAL_Series_Platform_Protocol_V3.0_exact_dump.md) · [Observed variable extensions](AOVX_0200_OBSERVED_VARIABLE_EXTENSIONS.md) · [GL110 acceptance](AOVX_GL110_FIELD_ACCEPTANCE.md) · [Current adapter](../services/gateway/src/aovx/telemetry-adapter.js)

## Five-minute demonstration

1. **0:00–0:45:** Show the already configured GL110-GL on its mobile network. Note the test device alias and UTC time.
2. **0:45–1:30:** Show authorized Gateway receipt and processing, with sensitive details collapsed. If no fresh packet arrives, explicitly identify any record shown as historical.
3. **1:30–2:30:** In Lite, open Devices → Physical Device Lab and the demonstration Shipment. Show source, timestamps and Cargo independently. Use the existing map only for eligible positions. With the currently available evidence, demonstrate the no-position state.
4. **2:30–3:15:** Show an authorized Integritas TEST_ONLY record with its actual source and scope. Use the isolated fixture if needed and identify it.
5. **3:15–4:30:** In Core, open the same authorized tracker, history and native Field Map; show saved/offline road context. Open the native Minima workflow and show its actual allowed state without publishing.
6. **4:30–5:00:** Compare shared observations and the two proof engines. Explain what the proof attests and why radio or ledger evidence does not establish physical delivery.

The no-GPS **position** segment is blocked. The isolated **packet and provenance** segment is conditional on real tracker receipt, test-company access and physical rehearsal. The P1 Viewer exposure remains open. Use isolated manager accounts and disposable records. External customer access remains outside the demo.

## Physical acceptance and safe upgrade

- Record APK digest, signing fingerprint, package/version, OS and WebView version. Compare installed signer and version first. Prefer a spare handset for debug builds. Preserve Core wallet and node data if Android rejects an upgrade. Keep the existing installation and use a correctly signed compatible build or a spare device.
- Check cold launch, Lite sign-in/company selection, Core pairing/grants, disabled gates, session expiry and revocation. Exercise Android Back in route confirmation, document picker export/cancel, long IDs and large text.
- Verify both map renderers, tracker selection, routes and offline/fallback behavior. Keep the phone's location switched off. Confirm no permission was needed and an unavailable tracker position has no marker.
- Switch network and background/resume during reads. Record current and buffered history, measurement and receipt timestamps, raw-only/no-position display, and permission-denied recovery.
- Exercise approved evidence views only. Capture sanitized video and timestamp correlation; no credentials, tracker identifiers, location hints or wallet data in shared evidence.
- For rollback retain prior known-good APK and compatible hosted revision. A lower-version replacement may be rejected by Android. Use a higher-version corrective build with the same signer, or switch to a spare device. Web rollback requires owner-controlled deployment; no migrations are included.

Physical Android, fresh tracker capture, live LBS/Wi-Fi positioning and live proof publication have no acceptance result for this review.
