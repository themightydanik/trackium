# A8.2 physical tracker radio positioning

## Evidence and provider choice

The owner supplied November 30 production journal aggregates for 97 physical GL110-GL `0x0200` packets. All 97 had structurally valid F4 Wi-Fi, 39 had structurally valid F0 cellular, 92 were buffered custody rejections and five were processed. Four processed rows were eligible under the legacy live-position projection; their origin and physical accuracy remain unverified. These aggregates were supplied by the owner. No fresh private raw capture or credential was available in this workspace.

Google's standard Maps service-specific terms §7.2 prohibit use of Geolocation API content in conjunction with a non-Google map. §7.3 limits caching coordinates to 30 days. This conflicts with Trackium's maps and durable history. [Google terms](https://cloud.google.com/maps-platform/terms/maps-service-terms#7-geolocation-api)

Unwired Labs is the proposed provider. Its public terms allow storing returned location data for legitimate business purposes and prohibit a lookup cache that avoids querying the service. The Gateway stores an observation result with its lineage for operational history and never reuses it to answer another observation's lookup. Obtain CTO approval of the specific account agreement, external customer display, audit retention and future cryptographic commitments, as well as the DPA and radio identifier processing. This PR keeps location estimates out of proof inputs. Use a plan that works without transmitting device identifiers. [Unwired terms](https://unwiredlabs.com/tos) · [DPA](https://unwiredlabs.com/dpa) · [Requests](https://docs.unwiredlabs.com/docs/geolocation/request) · [Responses](https://docs.unwiredlabs.com/docs/geolocation/response)

## Processing and contract

- Migration 026 adds a separate result/queue linked to the existing packet-event lineage and exact active binding. No historical backfill. Gateway startup applies migrations, so even a flag-off production deployment needs explicit migration approval. Roll back by disabling the gate, then rolling back binaries if required. Preserve migration 026 and durable rows. Disabling stops projection and provider traffic on the updated process.
- Queueing happens only for the configured tracker after successful normal ingestion, within the existing custody guard, with a non-buffered device time no later than receipt and within five minutes of both receipt and processing. Duplicate normalized events do not queue. Neither the raw journal nor the Cargo/telemetry projection is rewritten. The worker rechecks active binding and eligibility before reserving a lookup, and the read path enforces the active authorized binding. An already reserved request may finish after a concurrent revocation. Its result is not readable through the revoked binding.
- The isolated worker makes a bounded Wi-Fi-only request after the ingestion transaction commits. It uses a fixed HTTPS endpoint with redirects disabled, a 3.5-second timeout and an 8 KiB response cap. It sends the approved token, up to 16 valid unique public BSSIDs and fallback/response settings. At least two BSSIDs are required. It omits RSSI (encoding unconfirmed), cell IDs, IP, handset coordinates, account/device/Shipment identifiers and addresses. Returned fallback/aged responses and invalid coordinates are unavailable, never substituted.
- The 13-byte F0 record boundary is documented. GL110 byte order, radio type and interpretation of cell ID plus LAC/TAC remain unverified for outbound use. The provider expressly uses different field interpretation by radio type. Keep F0 raw until verified. This implementation emits only `wifi`; `cell`, `hybrid` and unknown mode have no eligible output. No legacy GNSS fields are treated as evidence of radio positioning.
- Spend is bounded by a durable global maximum of 10 attempts per UTC day and one per binding per minute. Every uncertain outcome consumes its attempt. No retries, historical replay, lookup cache, or multiple-device activation in this implementation. At steady state one enabled device can generate at most ten requests in one day (up to 310 in a 31-day month). Confirm contractual unit costs, quotas, automatic top-ups, and account-side hard spend caps before enabling. A provider-wide outage can consume all ten attempts.
- Authorized `/v1/devices/:id/radio-positions?limit=20` returns a bounded result/status history (max 50). Existing location/diagnostics and Core installation observation responses can add `radio_positions` for the configured device. Each row carries packet reference, measurement/receipt/resolution times, status, reason and provider. Resolved rows add coordinate, approximate accuracy, Wi-Fi source and unverified trust. The API accepts no radio inputs or arbitrary URL. The client map consumes this field independently of legacy `location.gps`.
- Lite Fleet Map uses a separate approximate marker within the existing observation layer. The pilot restriction on legacy unverified GPS markers remains in force. The new estimate is independently controlled by the opt-in tracker and Gateway gate. The optional positioning-label toggle hides inline labels only. Device diagnostics history retains source, status, times, provider and uncertainty. Native Core needs its companion client update for the Field Map and positioning history. Existing APKs ignore the additive field. These rows do not automatically confirm checkpoints, custody, proof or delivery. The existing raw/GNSS exports keep their current contract, and any consumer of the new API retains its explicit source metadata.

## Configuration and live approval

| Variable | Value for approved activation |
|---|---|
| `AOVX_RADIO_RESOLUTION_ENABLED` | `true` only after approval. Default off. |
| `AOVX_RADIO_PROVIDER` | `unwired-labs` |
| `AOVX_RADIO_DEVICE_ID` | Gateway UUID of the approved, enabled, actively bound tracker. This is never sent to the provider. |
| `AOVX_UNWIRED_LABS_TOKEN` | Approved Railway secret. |

CTO must authorize production migration and deploy, the provider contract and terms, secret provisioning and plan/billing, and release/install of the companion Core build on a compatible device. Keep the flag off on first deploy. Approve a single tracker, then enable for a supervised window. Wait for fresh measurements. Validate the actual firmware radio identifiers under authorized private access and confirm a non-fallback result within the provider's uncertainty of an independently observed test area. Investigate a mismatch without modifying the estimate. Check both maps, device history, visibility after disable/revoke, and unchanged Cargo/proof activity. No successful real resolution has been verified. The P1 Viewer exposure remains an independent restriction on access to private Cargo records.

## Five-minute Minima demo after acceptance

1. Show the configured physical tracker and fresh Gateway receipt using a safe alias. Keep radio identifiers private.
2. Show the Wi-Fi result, timestamps and estimated uncertainty in Lite, compared with the independently known area.
3. Toggle labels in Fleet Map and open diagnostics to show that the source remains available.
4. Select the same tracker in Core. Show its separate native Wi-Fi marker and authorized history.
5. Explain the attribution limits. If a record is unavailable, show its status. Keep Integritas test evidence and native Minima proof state separate from the location estimate and leave publication disabled.
