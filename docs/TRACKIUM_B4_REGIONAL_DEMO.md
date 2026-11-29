# Trackium B4 Kyiv and Zhytomyr regional demo

## Architecture and access

B4 builds on A5.1 and A5.2. Fleet Map still uses its existing Road Route overlay, route revisions retain the original graph provenance and Valhalla stays independent of Geoapify and physical observations.

| Action | Owner | Admin | Dispatcher | Viewer |
|---|---|---|---|---|
| Read tenant devices, observations and Integritas test evidence | Yes | Yes | Yes | Yes |
| Geocode and assign a device through Cargo planning | Yes | Yes | Yes | No |
| Enroll an allowlisted physical AOVX tracker | Yes | Yes | No | No |
| Revoke a physical AOVX binding in the closed pilot | Yes | Yes | No | No |
| Prepare eligible Integritas evidence as an authorized pilot manager | Yes | Yes | No | No |
| Change native publisher policy, approve native publication or submit local publication results | No demo access in any role | No | No | No |

The existing demo provisioning issues either an archived Viewer session or an explicitly promoted pilot Owner session. The guards recognize the specified roles where the session already grants them. B4 creates no demo Admin or Dispatcher and issues no shared staff credential. Core installation grants and their revocations remain separate from tracker admission.

Geoapify now accepts demo planning sessions with a selected company and required scopes. The existing same-origin and CSRF checks, secret storage and daily allocation still apply. The integration test checks capability with a clearly isolated dummy configuration and never calls the provider. Live address lookup, marker selection and the full address-to-B3 flow require an approved environment with the dedicated existing key.

The existing enrollment procedure verifies company authorization and reserves approved tracker identifiers. The new browser revocation uses the tenant's registry UUID and reuses the binding state transition. Status and revocation responses exclude the BCD and tokens. Events, binding lineage and the raw journal remain readable under their existing permissions. Revocation stops binding-backed admission. It does not revoke independently issued Core installation grants. A revoked binding cannot be re-enrolled in the customer flow.

## Physical observation boundary

Fleet Map, Device Lab and the position-history graphic in the restricted physical pilot suppress unverified and synthetic positions. Existing diagnostics and chronology retain provenance. The map reports that there are no verified physical GPS observations. Neither a fix bit nor successful decoding establishes geographic validity. No decoder, acknowledgment, custody or ingest change is needed for this gate.

The operator's six private frames were checked against their exported SHA-256 values and replayed with the current decoder. Six hashes matched and all six frames decoded as 0x0200. The protocol PDF documents the DWORD fields, 10^6 scale and hemisphere bits. The manufacturer already reproduced the anomalous values using its decoder and reported a possible Galileo-related issue under investigation with Quectel. There is no verified firmware correction in the materials received. A field acceptance requires a matching firmware-specific official decode, a UTC-labeled independent location reference and new retained raw measurements for stationary, moving and delayed-report cases. Keep all source frames and exact field locations in the private operator record. [Protocol review](AOVX_SERVER_ACK.md) · [Physical acceptance procedure](AOVX_GL110_FIELD_ACCEPTANCE.md)

## Test evidence

Closed-demo Integritas uses its existing TEST_ONLY service. B4 adds explicit checks for customer session, tenant, role, read permission and safe proof configuration. Preparation additionally requires the approved physical pilot, a management role and shipment permission. Verification and bundle reads remain tenant-scoped. Native publisher and Minima publication workflows stay unavailable to demo sessions. There is no change to either cryptographic engine.

Gateway/PostgreSQL pilot acceptance verifies promotion and session invalidation, duplicate enrollment rejection, foreign device rejection, assignment, shipment transition, test proof preparation, recheck and export, CSRF denial, native policy denial, binding revocation and evidence preservation after pilot rollback. Browser acceptance uses a clearly isolated fixture, with no physical GPS marker.

## Regional graph design and reproduction

The pinned Geofabrik snapshot is 2026-11-24. Extract the union of OSM Kyiv city r421866, Kyiv Oblast r71248 and Zhytomyr Oblast r71245. Apply a 5 km buffer in UTM 36N, then run a smart osmium extract keeping complete intersecting ways and local turn and connectivity relations. Do not use whole road-route relation expansion. The initial trial retained the M-06 relationship through to Lviv and the outside-coverage test caught it. Filter for the existing B1 road, ferry and turn restrictions before compiling. Public test endpoints are planning locations.

```sh
python -m venv /tmp/trackium-b4-gis
/tmp/trackium-b4-gis/bin/pip install shapely==2.2.0 pyproj==3.8.0
/tmp/trackium-b4-gis/bin/python routing/valhalla/prepare-b4.py "$UKRAINE_PBF" "$B4_INPUT"
python routing/valhalla/build-graph.py "$B4_INPUT/region.json" "$B4_GRAPH"
routing/valhalla/package-release.sh "$B4_GRAPH" trackium-b4:local
docker run --rm -p 127.0.0.1:55476:8002 trackium-b4:local
python routing/valhalla/probe-b4.py http://127.0.0.1:55476 "$B4_GRAPH/release.json"
```

Run the container and the probe in separate terminals. Build outside Oracle using the pinned 3.6.3 image. Preserve the manifest and tile digest, config and exact graph ID. Keep the graph off Git. Routing uses static OSM speeds and mapped restrictions. ETA has no live traffic data.

## Measured release and acceptance

| Metric | Local observation |
|---|---|
| Pinned Ukraine input / processed regional input | 885,655,410 / 30,199,102 bytes |
| Extraction | 83.25 s wall, 202.62 s user CPU, 28.20 s system CPU |
| Temporary working data | Cropped PBF observed at 102 MiB. Graph working directory observed at 566 MiB during build. End-to-end peak disk was not sampled. |
| Valhalla compile | 33.86 s wall, 62.55 s user CPU, 18.42 s system CPU, 1,633,324 KiB peak builder RSS |
| Final graph | 200 tiles, 152,817,776 tile bytes |
| Runtime sample after probe | Engine high-water RSS 464,324 KiB and attestor 22,384 KiB. Local one-CPU sequential test, not sustained ARM64 load. |
| Gzip artifact | 56,497,105 bytes, SHA-256 `8805fda528ed1ac46a8920db9f0cd17e101ddf0315451683dc58159c9c5ef71c` |

Release `999ccffd5fb2a2728cefe2e21ec2a5934b0b9f2b88ed02dc53990e727ac3a892` passed the local attestation and 12 route requests over six pairs using auto and truck. The Korostyshiv–Brusyliv corridor probe starts in UA-18 and ends in UA-32, verified against the input polygons. Kyiv–Lviv failed with Valhalla 171. The Bila Tserkva city-center truck probe failed with 442. Both profiles succeeded on the E95 access point. The cause of the center rejection was not independently established and the demo should use the reviewed access point.

- [Immutable release manifest](maps-b4/release.json) · [Route distances, durations and coverage checks](maps-b4/routing-results.json)
- [Desktop Light regional route](maps-b4/regional-route-1440-light.webp) · [Desktop Dark regional route](maps-b4/regional-route-1440-dark.webp) · [Mobile 390 route](maps-b4/regional-route-390-dark.webp) · [Mobile 320 route](maps-b4/regional-route-320-light.webp)
- [Device management Desktop Light](maps-b4/devices-1440-light.webp) · [Desktop Dark](maps-b4/devices-1440-dark.webp) · [Mobile 390](maps-b4/devices-390-dark.webp) · [Mobile 320](maps-b4/devices-320-light.webp)
- [TEST_ONLY verification Desktop Light](maps-b4/proof-1440-light.webp) · [Desktop Dark](maps-b4/proof-1440-dark.webp) · [Mobile 390](maps-b4/proof-390-dark.webp) · [Mobile 320](maps-b4/proof-320-light.webp)

The Chromium route overlay uses the real attested local geometry in an isolated Workspace fixture. Device and proof screens use test state. The route source is © OpenStreetMap contributors under ODbL, distributed by Geofabrik. Retain attribution and the published input recipe with the graph. [OSM attribution and license](https://www.openstreetmap.org/copyright)

## Production preflight, cutover and rollback

No production changes are part of this PR. Public Production checks on 29 November returned HTTP 200 for `/readyz`, `/readyz/routing` and `/app/`. Actual Oracle free disk, available memory, secret settings and Railway deploy SHA were not verified. Privately confirm the production deploy SHA, flag names and approved dedicated Geoapify terms without printing values. Check the verified Oracle container, mounts and host pressure with `docker inspect --format '{{json .Mounts}}' CONTAINER`, `df -h`, `free -h`, and `docker stats --no-stream`. Keep the current graph directory and verify its digest and a known route before opening a cutover window. Reserve enough disk for both immutable graph copies and the staged archive. Verify one target ARM64 rehearsal, including routing latency and memory headroom under the 1 OCPU / 6 GB host limit.

1. Stage the new graph in a sibling path on the existing Oracle host only after approval. Install the existing `attested-service.py` and `image.env` under its `ops/` directory and use its read-only manifest validation. Compare release ID and tile digest with the reviewed artifact before deployment.
2. In the existing Oracle bridge directory and Compose project, point `ORACLE_GRAPH_DIR` at the staged graph and retain the current PKI directory and bind address. Run `docker compose config --quiet` with the reviewed environment. After approval, run `docker compose -p trackium-oracle-routing up -d --no-deps --force-recreate valhalla`. Do not run two route engines on the VM.
3. Coordinate the new `ROUTING_GRAPH_RELEASE_ID` and reviewed Gateway image with the owner. Expect routing fail-closed while the two releases differ. Confirm `/readyz`, `/readyz/routing`, a Kyiv–Zhytomyr route and historical B3 reads. Confirm Geoapify with a pilot session, tracker permissions and TEST_ONLY display. No B4 migration is required beyond migrations from the merged baseline.
4. On rollback, restore the previous `ORACLE_GRAPH_DIR` through the same Compose command and restore the previous Gateway image and graph ID as a coordinated pair. Verify both readiness endpoints and historical B3/Integritas reads. Retain PostgreSQL, raw frames, route revisions and bindings. If necessary, disable Geoapify via the existing flag with separate authorization. Avoid replaying enrollment or publication operations during rollback.

[Existing Oracle/Railway bridge runbook](ORACLE_RAILWAY_ROUTING_BRIDGE.md)
