# A8.3 Cell-ID positioning

A8.3 extends the deployed [A8.2 resolver](TRACKIUM_A8_2_RADIO_RESOLUTION.md) in place. Migration 026 already stores packet and binding lineage, timestamps, provider, status, failure and a JSON position with source, accuracy and trust. No migration or backfill is required.

## Evidence and eligibility

The November 30 operator observations describe five processed GL110-GL packets with 22 F0 records, all reporting MCC/MNC 255/03, and eight distinct cell/area combinations. The operator's six-cell LTE request returned a non-fallback, non-aged estimate with a 998 m radius. The independently known approximate area was around 500 m from the estimate. The same token reports that Wi-Fi access is unavailable. This is evidence supplied by the operator. No real provider request is part of implementation or testing.

The [vendor workbook](AOVX_GAL_Series_Platform_Protocol_V3.0_exact_dump.md) lists the 13-byte MCC/MNC/CI/LAC/RSSI structure. The existing parser preserves those fields as raw bytes. The operator's observations support big-endian LTE CID and area interpretation for the observed profile. F0 has no established radio discriminator. Cell mode therefore requires explicit `gl110-ua-kyivstar` profile selection. Apply this global interpretation only after confirming that eligible Kyivstar F0 traffic in the configured deployment uses that profile. An operator code alone cannot establish the hardware model or radio technology.

The resolver accepts only matching MCC/MNC and well-formed big-endian fields. CID must exceed the short-ID range and fit 28 bits. The area must be a nonzero 16-bit value below the reserved all-ones value. A mixed record set or conflicting area for the same CID makes the entire cellular observation ineligible. Exact duplicates are collapsed without reordering. The first six unique cells are sent in device order. RSSI remains raw. No device allowlist is introduced.

## Activation and rollback

| Variable | Cell-only | Wi-Fi later |
|---|---|---|
| `AOVX_RADIO_RESOLUTION_ENABLED` | `true` | `true` |
| `AOVX_RADIO_PROVIDER` | `unwired-labs` | `unwired-labs` |
| `AOVX_RADIO_METHOD` | `cell` | `wifi` (also the backward-compatible default when unset) |
| `AOVX_RADIO_LTE_PROFILE` | `gl110-ua-kyivstar` | Unused |
| `AOVX_UNWIRED_LABS_TOKEN` | Keep existing secret | Keep existing secret and confirm Wi-Fi access on the account |

The configured method is exclusive. A cellular attempt does not first try Wi-Fi, and there is no method fallback, automatic retry or IP resolution. The existing request timeout, response cap, ten-attempt UTC budget and one-attempt-per-binding-per-minute cooldown apply across modes and processes. A fresh, unattempted queue entry is reassessed against current mode; a completed or reserved attempt is never replayed. Pending records that fail the selected input profile are marked unresolved without a provider call.

The existing tenant and binding checks, custody exclusions, packet deduplication and five-minute freshness window remain in force. A successful estimate carries `position.source=cell` or `wifi`, positive finite `accuracy_m` and `trust=unverified`. Failed attempts carry a failure without a position. Fleet Map shows a separate estimate and accuracy circle. The label toggle hides the inline label only. Device position history keeps source, accuracy and times. Radio estimates do not drive Cargo transitions, checkpoints or proofs.

After approval, select cell mode with the validated profile and observe a fresh authorized tracker packet. Verify the result and accuracy circle against an independent test location and verify tenant isolation before expanding use. Roll back by disabling the feature or restoring Wi-Fi mode if its capability is available. No data deletion or schema rollback is required. Current Core builds are outside this PR and may omit cellular estimates from native rendering.
