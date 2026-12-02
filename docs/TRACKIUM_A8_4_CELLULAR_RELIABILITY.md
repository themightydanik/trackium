# A8.4 cellular reliability and physical acceptance

## Root cause and evidence

The operator's December 2 summary establishes that 18 of 19 received packets hit the existing transfer custody rejection. That guard rejects buffered reports, missing/invalid measurement time, measurement before cutover, measurement after receipt and known pre-transfer repeats. The shared error string and available aggregates do not identify the exact trigger for each of the 18. A future date in 2028 fails the upper bound, and a measurement from before cutover fails the lower bound. A structurally valid F0 record and a new TCP receipt do not change these decisions. The single accepted two-cell observation reached Unwired Labs and received an application-level no-match despite HTTP 200.

The [GAL workbook](AOVX_GAL_Series_Platform_Protocol_V3.0_exact_dump.md) and [parser contract](AOVX_TELEMETRY_CORE_CONTRACT.md) describe a BCD packet time, a 16-bit sequence, frame identity, status bit 31 for buffering, F0 base stations and F4 Wi-Fi. They do not supply an independent clock for the radio scan. Sequence numbers can wrap or reset. A non-buffered flag describes the report mode, and receipt is the Gateway's transport time. Neither authenticates when the scan occurred. Exact frame identity is used for repeat detection. No GNSS fix or position is needed for radio lookup.

The earlier operator-provided real six-cell lookup succeeded within the stated accuracy radius. The later two-cell subset did not match even though both cells were in the earlier set. A different six-cell set overlaps only partially and may reflect a different scan. It cannot be combined across packets or presented as current because it was historical. These observations do not establish a provider minimum or justify repeated paid subset probes. Each request sends up to six unique cells in original F0 order. Keep the approved provider. HERE Positioning is a candidate for a separate commercial evaluation of LTE database coverage at the Kyiv site, price/budget limits, radio-only and no-match behavior, request mapping and retention/display rights. Its Kyiv performance and terms for this use are unverified. [HERE Positioning](https://www.here.com/platform/positioning)

## Gateway rules

- The normal accepted/timely radio path is independent of GNSS coordinates and fix state. The existing transfer telemetry guard remains the authority for every accepted packet. Rejected packets are never queued and no old packet history is rewritten.
- Optional untimed Cell mode queues an accepted, non-buffered report with missing or implausibly future measurement time only on the original active binding with no earlier binding for its tracker identifier or device. The worker independently rechecks binding eligibility. It requires recent Gateway receipt as an outbound queue bound, never as scan time. API measurement time is null and resolution is never fresh. Reports with a plausible but stale measurement are not resolved. Gateway and provider times stay separate. The original reported bytes remain in the restricted journal.
- Transfer and rebinding records remain isolated by tenant and binding. In particular, the transferred tracker described in the December evidence cannot use untimed mode to overcome the existing custody guard. Use an eligible in-window accepted report, or obtain a manufacturer-verified scan freshness protocol before proposing any broader behavior. Do not reset or recreate a binding to evade custody history.
- The existing queue, provider request cap, cooldown, timeout, TLS and response limits remain. The worker suppresses the same outbound cell set per binding/provider for up to 24 hours after a non-success or uncertain attempt and five minutes after a success. This durable fingerprint canonicalizes set order only for deduplication. Outbound order stays unchanged. No response is substituted and no paid request is retried.
- Provider no-match, access denial, rate limit and timeout use stable reasons. Application errors do not create coordinates. Custody rejection is distinguishable in packet diagnostics, and accepted but unusable F0 can be classified as historical, ambiguous, invalid or unsupported. No provider text, token or raw radio identifiers appear in that result.
- Fleet Map prioritizes a timely estimate, otherwise retains the latest cellular estimate with its accuracy and Last known label. Unknown measurement time and lack of a recent processed report are explicitly labeled. A map pin does not establish the tracker is connected. Last-known results are scoped to the still-active authorized binding, separate from Wi-Fi, GNSS, Cargo and proof paths.

## Rollout and rollback

Migration 027 allows null measurement time and adds a request fingerprint and lookup index. It is additive for existing rows. Automatic startup migration requires rollout approval. Once untimed rows exist, leave schema 027 in place during binary rollback. Do not restore the NOT NULL constraint while those rows exist.

Keep the existing A8.3 approved variables and token. Only on a verified first-binding installation, CTO may authorize `AOVX_RADIO_ALLOW_UNTIMED_CELL=true` (default off). Disable this option to stop new untimed lookups. Existing resolved estimates stay visible as historical while radio resolution is enabled. Disable `AOVX_RADIO_RESOLUTION_ENABLED` to stop requests and hide radio projection. Do not manually replay journal rows.

## Physical acceptance

1. In an authorized window verify current firmware/profile and active binding history, record the deployed SHA, and independently record the test area. Use the existing approved token and hard budget.
2. Observe a new, unbuffered report with validated F0 and note its journal reference. Verify that buffered, old and transfer-ineligible reports remain excluded and do not create billable work.
3. For the transferred tracker, obtain a normally accepted timely report. Verify a unique request and its actual outcome. If no match, keep the result unavailable and wait for a genuinely different observation rather than resubmitting.
4. For an original-binding tracker with approved untimed mode, verify missing/invalid time yields only Last known and Measurement time unknown. Compare any location with the independent area and the provider radius. Verify receipt and resolution time are displayed separately.
5. Let a successful estimate age past five minutes. Confirm it remains on the same authorized Fleet Map as Last known, with accuracy radius. Toggle labels and check the popup still distinguishes source and uncertainty. Revoke on a controlled test binding or validate equivalent isolation with approved fixtures, and confirm data is hidden. Verify no shipment checkpoints, lifecycle events or proof publication were driven by either result.

No production changes, physical-device validation or provider calls were performed for this PR.

## CTO review follow-up for the existing transferred tracker

**Production acceptance remains blocked while this tracker's reports have unusable time.** The untimed path intentionally excludes the transferred binding. Its malformed, future or historical reports still encounter the existing custody guard before the resolver queue. The evidence does not support an exception for this unit.

| Mechanism | What the repository establishes | Consequence |
|---|---|---|
| `0x8104` read-only parameter query | Gateway requires a unique writable TCP session associated by checksum-valid `0x0200`. A pending query is keyed by device identifier and server sequence, matched on the original session, and discarded on timeout, identity change or disconnect. A `0x0001` ACK is insufficient. The matching `0x0104` returns parameter values. The current operator response exposes GNSS Enable information. | It reads configuration. It cannot request a new F0 scan, return the RTC source or verify the freshness of a later report. |
| `0x8103` configuration write | The implemented GNSS Enable command checks the matching `0x0001` outcome and separately queries the stored setting. | The ACK concerns a configuration operation. It does not date an F0 scan. No write is authorized for this review. |
| `0x0200` report and `0x8001` ACK | The workbook describes the report's own sequence and buffering status, with no documented echoed scan challenge or separate F0 measurement time. Gateway ACK correlates to the device report after the journal write and can precede custody processing. | A reconnect, new sequence, cleared buffer bit or ACK does not distinguish a newly measured scan from a resend or cached scan. The BCD and checksum support routing and integrity checks under the existing unverified trust model. |
| Independent network time | The workbook lists NTP address `0xF004`, port `0xF005` and timezone `0xF006`. The NTP entries are marked GA. No repository evidence confirms these parameters on the installed GL110-GL firmware, NITZ support, clock priority versus GNSS, or whether an ordinary report uses corrected UTC at F0 scan time. | This is the shortest candidate path. A correct RTC after reconnect or clock synchronization alone cannot validate queued radio observations. |

Sources: [workbook command and parameter tables](AOVX_GAL_Series_Platform_Protocol_V3.0_exact_dump.md) · [config query contract](AOVX_READ_ONLY_CONFIG_QUERY.md) · [Gateway command lifecycle](../services/gateway/src/gateway.js) · [custody contract](AOVX_CUSTODY_TRANSFER.md)

### Smallest manufacturer confirmation

Ask AOVX for the exact deployed GL110-GL firmware and supported, documented settings to populate the `0x0200` UTC timestamp **at F0 scan time** from cellular network time (NITZ or NTP) with GNSS unavailable. Ask whether the firmware prevents invalid GNSS from overwriting that clock and whether it preserves the original timestamp and buffered status on retransmission. Request the relevant settings, expected wire encoding and one redacted trace of a fresh scan followed by a backlog replay.

If independent clock operation is unsupported, ask for the exact command and response wire format for a forced **new** F0 measurement with GNSS off. It would need a one-use request correlation carried in the measurement response, a documented guarantee that the scan starts after that request and is not sourced from cached or buffered data, and verified replay behavior across reconnect, reset and sequence wrap. The implementation would also need to bind that pending challenge and response to the active post-cutover custody binding, revalidate it at response time and preserve unverified device trust. The existing config-ACK sequence does not supply these guarantees. No such scan path was implemented.

### Acceptance on the same transferred tracker

1. Keep the current tenant, binding and recorded cutover. Obtain the manufacturer's time-source confirmation and explicit operator approval for any device configuration. If supported, apply only the approved independent-clock configuration, with GNSS time excluded as documented. Otherwise stop at the protocol blocker.
2. With GNSS unavailable, capture a fresh ordinary `0x0200` containing valid F0 and non-buffered status. Verify the original reported UTC against an independent clock, that it is at or after the existing transfer cutover and no later than Gateway receipt, and that receipt lag is at most five minutes. Retain the packet reference in private evidence. A genuinely old report must stay excluded even after the clock is corrected.
3. Confirm the accepted radio job belongs to the existing destination binding. Under separate live-lookup approval, wait for a new cell set if the provider returns no match. Compare a successful estimate and its radius with the known test area and inspect the Cell/LBS marker.
4. Confirm the estimate stays visible as Last known after aging and after later unresolved reports. Confirm it remains unverified, and verify earlier tenant access, Cargo transitions, checkpoint completion and proof boundaries through authorized evidence.

The existing Fleet Map `/location` API sorts fresh estimates and resolved historical cellular estimates above unresolved rows before its ten-row limit. The PostgreSQL regression sends thirteen newer unresolved reports and verifies the older authorized estimate is still returned first. The transfer regression also proves that future F0 stays out of the queue even with untimed mode enabled, and that a timely post-transfer F0 report can queue with the GNSS fix off. Both checks use disposable fixtures and do not contact the provider.

## Software completion and operator workflow

The existing resolver projection is separate from Shipment evidence once a packet has passed binding and custody checks. Changing how the resolver ranks, labels or diagnoses results does not make a packet eligible for Cargo. Unresolved rows have no position. No historical import was added. A manual provider result cannot be written through the read APIs, and importing it for a demo would require separate provenance, ownership, review and provider-policy work.

In **Devices → Physical Device Lab → Read now**, packet recency shows whether the Gateway saw a recent report. It does not report a live TCP session. The latest packet processing row can show a custody rejection. Last accepted report and last accepted F0 are separate rows. Only a report linked to the authorized active binding can contribute the F0 count and opaque journal reference. If no such F0 exists, the UI does not expose the rejected scan's contents. Latest radio outcome reports unresolved and `provider_no_matches` distinctly. Last successful Cell/LBS is retrieved independently of the history page, so later failures cannot hide it in diagnostics. Freshness is current within one minute, recent up to five minutes, historical beyond that and unknown without a usable measurement time. All are unverified. A Last known marker carries no connectivity or motion claim.

Synthetic authorized Chromium fixtures show the map and popup with labels hidden. All three screenshots preserve the accuracy circle, estimate source and timestamps. They do not represent the physical tracker.

- [Timely Cell/LBS, synthetic](assets/a8-4-cell/timely_measurement.png)
- [Historical Last known, synthetic](assets/a8-4-cell/historical_observation.png)
- [Measurement time unknown, synthetic](assets/a8-4-cell/ambiguous_freshness.png)

### Provider comparison and interface

The current internal seam is `resolve(request, {signal})`, which returns either a coordinate estimate with positive finite accuracy, explicit radio source and disabled IP fallback, or a stable failure. It receives normalized radio input only. Binding checks, persistence, deduplication and the durable request budget stay Gateway-owned. An alternative can translate input and normalize output at this seam without changing custody or creating another queue.

| Provider | LTE fit in Ukraine | Protocol and precision | Price and retention |
|---|---|---|---|
| Unwired Labs | Operator's Kyiv test matched one six-cell set within its reported 998 m radius. Two cells from that set later produced no match. Coverage varies by individual scan. | LTE MCC/MNC, CID and area in a JSON POST. Uses the provider's estimated meter radius; rejects fallback and aged results. Never merges observations or retries identical failed sets. | Continue only on the approved account and spend cap. Public terms permit storing location for legitimate business use subject to their restrictions on lookup caches. Confirm the actual contract. |
| Google Geolocation API | Supports LTE inputs. No Kyivstar cell-level coverage or accuracy comparison was established by this review. | JSON `radioType: lte`, `cellTowers` and `considerIp: false`. The response reports an estimated radius, with no site-specific guarantee. | Pay-as-you-go Geolocation SKU. Standard terms prohibit use in conjunction with a non-Google map and limit coordinate caching to 30 days, incompatible with this Fleet Map and durable Last known. |

[Unwired request contract](https://docs.unwiredlabs.com/docs/geolocation/request) · [Unwired terms](https://unwiredlabs.com/tos) · [Google LTE requests](https://developers.google.com/maps/documentation/geolocation/requests-geolocation) · [Google pricing and quota](https://developers.google.com/maps/documentation/geolocation/usage-and-billing) · [Google service terms](https://cloud.google.com/maps-platform/terms/maps-service-terms#7-geolocation-api)

### Controlled read-only checks

Run only after an approved deployment. Compare the deployed Git SHA in the Railway deployment record and confirm the existing approved cell mode and budget there without changing variables. From an authorized workstation set `TRACKIUM_GATEWAY_ORIGIN` to that HTTPS origin, `TRACKIUM_DEVICE_ID` to the existing tracker UUID and obtain a short-lived read credential through the approved process. Run in Bash, with shell tracing disabled. Keep the output within the authorized tenant. These commands read existing data and do not dispatch tracker commands or provider lookups.

```bash
set +x
read -rs -p 'Authorized read token: ' trackium_read_token
printf '\n'
curl -fsS "$TRACKIUM_GATEWAY_ORIGIN/readyz"
trackium_read() {
  printf 'header = "Authorization: Bearer %s"\n' "$trackium_read_token" |
    curl -fsS --config - "$TRACKIUM_GATEWAY_ORIGIN/v1/devices/$TRACKIUM_DEVICE_ID/$1"
}
trackium_read diagnostics | jq '{
  packet_recency, custody: .packet.failure_stage,
  accepted_report: .observation.received_at, last_accepted_f0,
  latest_outcome: (.radio_positions[0] | {status,failure,freshness}),
  last_cell: (.last_cell_position | {status,freshness,measured_at,received_at,resolved_at,
    source: .position.source, accuracy_m: .position.accuracy_m})
}'
trackium_read location | jq '.radio_positions[]? |
  select(.position.source == "cell") |
  {packet_id,fresh,freshness,measured_at,received_at,resolved_at,accuracy_m: .position.accuracy_m}'
unset trackium_read_token
unset -f trackium_read
```

Record only new eligible packet references during the controlled window, then follow the same-transferred-tracker procedure above. Leave the worker to make the single budgeted lookup after approval. Repeat the read after five minutes to verify Last known. If the firmware gives no valid post-cutover scan time and the active binding has no prior successful estimate, there is no approved physical position to demonstrate. A previously persisted estimate is usable only while accessible under the current binding. **Software ready**, **production deployed**, and **physical acceptance passed** are separate milestones.
