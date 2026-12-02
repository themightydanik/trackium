# A9.1a native Cell/LBS location contract

## Root cause and scope

The installation observations API returns the most recent 50 radio outcomes in packet order. Newer failed lookups can push a previous success out of that history. The native session location API already prioritizes useful map results, but its list remains a mixed projection. Each authorized native API now returns a dedicated bounded `last_cell_position` from the existing resolver table. The query selects one resolved cellular result for the requested tenant, device and active enabled binding. Unresolved rows and Wi-Fi do not take its slot.

The normal resolver and snapshots continue to use the A8.4 custody, age and unverified trust rules. No changes to ingress, proofs, account privileges, exports, existing history formats or Android. No migration. Binary rollback removes the additive field without changing stored results.

## Contract

- Installation path is the existing signed `POST /v1/core-devices/observations`. The installation ID is inside the signed payload. Existing key, audience, nonce, replay and installation grant checks apply before accessing the device.
- Native session path is the existing HMAC proof-of-possession `GET /v1/devices/:id/location`. Existing session lifecycle, revocation, tenant and read-scope checks apply. Ordinary browser and API bearer results on this endpoint keep their existing shape.
- The radio gate off preserves previous responses. With radio enabled the new field is null when no authorized resolved cellular estimate is available. `location` remains the existing GNSS projection. Existing `history` and `radio_positions` are kept.

Illustrative response fragment with synthetic data:

```json
{
  "location": null,
  "last_cell_position": {
    "packet_id": "42",
    "status": "resolved",
    "failure": null,
    "provider": "unwired-labs",
    "measured_at": null,
    "received_at": "2026-12-02T11:44:00.000Z",
    "resolved_at": "2026-12-02T11:44:02.000Z",
    "fresh": false,
    "freshness": "unknown",
    "time_basis": "ambiguous_freshness",
    "position": {
      "source": "cell",
      "trust": "unverified",
      "latitude": 49,
      "longitude": 18,
      "accuracy_m": 900
    }
  }
}
```

No raw cell identifiers, request credentials or provider response bodies. The opaque packet reference retains existing lineage. A future Android consumer must age a previously fresh result locally and distinguish receipt, resolution and measurement. Unknown time and historical data remain Last known, with uncertainty and provenance.

## CTO review checklist

- Verify the historical estimate survives more than 50 newer unresolved reports.
- Confirm both native paths authenticate independently. Reject unsigned session reads, replayed installation requests, cross-device and cross-tenant access, and revoked credentials.
- Confirm GNSS and existing histories retain their contracts. Confirm no schema or provider activation is required.
- Review A9.1b separately for native rendering, offline/reconnect, handset acceptance and embedded-node regression.

## Independent Viewer dependency

The A9.0 audit points to legacy Shipment Events and proof/export surfaces carrying original Cargo rows. Viewer can receive exceptional closure rationale, actor and membership metadata excluded from minimized Completion/Timeline responses. These serializers are independent of the native radio estimate paths. Keep A9.1c as a separate blocking security review before external pilot. It needs direct Viewer HTTP regressions across event representations, nested proof exports and cross-tenant access, while preserving stored canonical bytes and commitments. This PR does not resolve that exposure.
