# Trackium Maps M1.2 · regional activation

## Decision and production audit

Main 40a56f9 includes M1 and M1.1. The existing Gateway serves one optional same-origin vector release. The public Railway Gateway returned HTTP 200 on /readyz and /readyz/routing, while /app/ did not advertise a vector release. The checked-in Railway manifest uses the default Gateway Dockerfile, one replica and a /readyz health check. Actual plan, service identity, image digest, volumes, limits, environment and traffic were unavailable for read-only verification. Writable container storage is treated as ephemeral. [Repository config](../deployment/railway/gateway.json) · [Railway pricing](https://railway.com/pricing) · [Volumes](https://docs.railway.com/reference/volumes)

| Approach | Decision |
| --- | --- |
| Build-time XYZ | Selected. A derivative Gateway image adds a root-owned, read-only layer from verified regional artifacts. The same origin and existing static handler serve both regions. The default deployment recipe is unaffected. |
| Railway volume | Would require checking eligibility, recurring storage costs, backups and permissions. Adds an unnecessary persistence dependency for this pilot. |
| Separate static storage | Defer. An Oracle directory is not a Railway mount. Separate serving would need an approved reachable HTTPS/static origin and bounded delivery, independently of the Valhalla mTLS bridge. No public tile endpoint or paid service was created. |

Oracle is documented as 1 OCPU and 6 GB RAM with Valhalla 3.6.3 limited to 4 GB. Actual Oracle capacity was not inspected. It receives no new tile workload. M1.1 local mixed-load measurements saw routing p95 increase while serving tiles. [M1.1 capacity evidence](TRACKIUM_MAPS_M1_1.md#capacity-and-deployment)

| Resource | Current | Required | Additional cost |
| --- | --- | --- | --- |
| Gateway | Public service responds. Live settings not verified. | Same Gateway service and same-origin host. | No additional service. Actual billing not verified. |
| Storage | Volumes and registry retention not verified. | Local amd64 image grows from 173,644,821 to 208,265,271 bytes. Keep previous image. | No new volume. Registry storage and transfer not verified. |
| RAM | Effective live limits not verified. | Static reads capped at 24 × 512 KiB. Measure RSS and filesystem cache on target. | Plan-dependent, not verified. |
| CPU | Effective live limits not verified. | No runtime tile generation. Measure static read load on target. | Plan-dependent, not verified. |
| Network | Allowances and usage not verified. | 34.22 MB archive for build, bounded viewport requests and glyphs for browsers. | Plan-dependent, not verified. |
| Oracle | Documented routing host. Effective resources not verified. | Existing route workload only. | No new resource. Current costs not verified. |

The two pilot boxes occupy 33.53 MB of tile bodies. Illustrative z8–13 full-country sizing from measured pilot density (2.2–3.4 kB/km²) is Ukraine ~1.3–2.1 GB, Poland ~0.7–1.1 GB and Germany ~0.8–1.2 GB. These are extrapolations, not measured sizes or guaranteed costs. Urban mix and zoom materially change results. For Europe sample representative regions before selecting PMTiles with an approved storage and caching architecture.

## Composite release, license and integrity

Release **20261124-kyiv-zhytomyr-lviv-rzeszow-z13**. Archive **34,217,266 bytes**, SHA-256 **18f9c35cedab5e0f9ffc7ebc4c135ae5acc67a47cfb09c1fcba27cecd8f56aeb**. It contains 1941 XYZ tiles at z8–13 (1907 road-bearing), nine Noto glyphs, an offline manifest, a public coverage index and notices. The two continuous regional boxes retain their individual provenance and leave a gap outside their boundaries. There were zero overlapping XYZ keys. The composer accepts only byte-identical duplicates and confirms a common pinned Protomaps source, ETag and zoom range. [Receipt](maps-m1-2/receipt.json) · [Source region pins](maps-m1-1/evidence.json)

The composer checks each archive SHA-256 before extraction, accepts bounded regular entries, runs the M1.1 checksum/decoded MVT verifier, compares glyph and notice bytes, and verifies every output archive member. Docker verifies the combined archive again in an intermediate stage. It copies only the extracted public tree to the final layer. No world archive or tile service is contacted in the derivative build. The previous single-release configuration is unmodified.

The artifact contains the complete derivative tile database used by this release and attribution/OFL notices. Preserve linked OSM and Protomaps attribution and make the derived database and ODbL terms available when distributing it publicly. The Gateway allowlist exposes only the versioned tiles, glyphs and coverage index, never the offline manifest or arbitrary paths. The source is public cartography and includes no tenant data, tokens or Oracle endpoints. [OSM attribution](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines) · [Protomaps terms](https://docs.protomaps.com/basemaps/attribution)

## Local integration

A full Gateway runtime with disposable PostgreSQL processed real user signup/sign-in and served actual assets to Chromium with no API interception. Four recorded Valhalla 3.6.3 responses from pinned B1 graphs were normalized by the existing B2 contract and saved through B3. This test exercises live persisted Gateway delivery and rendering. The B2 provider call itself is covered separately by private routing CI. No synthetic GPS position was shown. The outside-coverage control is a planned shipment only.

Verified MVT/gzip, glyphs, index, cache, missing tile, invalid release, invalid XYZ, and encoded traversal over HTTP. The targeted Gateway test passed oversize, symlink containment and 24-read saturation (503 and Retry-After) checks. The derivative Docker image returned a byte-identical tile before and after restart with disposable PostgreSQL. The container's normal network npm install failed locally. The measured base image was built in a temporary context from cached, lockfile-verified packages using npm ci offline. Neither this workaround nor the optional map recipe changes the default Dockerfile.

Chromium exercised Light/Dark, both regions on the same canvas, active route and planned stops, fullscreen, 390 and 320 px, fallback, WebGL context loss and recovery, real vector streets in Overview and re-entry to Fleet Map. Representative first tile fetches took 27–31 ms on loopback. This is a functional acceptance run, without cold renderer, WAN, long-session or phone-GPU measurements. Natural Earth works outside the two boxes. APK shell CI is separate from physical WebView rendering.

### Chromium gallery from local Gateway

- [Kyiv Light](maps-m1-2/kyiv-light.webp)
- [Kyiv Dark](maps-m1-2/kyiv-dark.webp)
- [Lviv Light](maps-m1-2/lviv-light.webp)
- [Kyiv → Zhytomyr, fullscreen](maps-m1-2/kyiv-zhytomyr-fullscreen.webp)
- [Lviv → Rzeszów, fullscreen](maps-m1-2/lviv-rzeszow-fullscreen.webp)
- [Selected shipment](maps-m1-2/selected-shipment.webp)
- [390 px](maps-m1-2/mobile-390.webp)
- [Outside coverage](maps-m1-2/outside-coverage.webp)
- [Natural Earth fallback](maps-m1-2/geographic-fallback.webp)
- [Overview](maps-m1-2/overview.webp)

## Build and verify

Use Python 3.12+, Node, Docker and the exact two M1.1 input tarballs. If missing, use the M1.1 extraction and deterministic packaging procedure. A reconstructed input with different bytes requires a reviewed pin. The composer writes only to a new external output directory.

    npm install --prefix /tmp/trackium-map-tools pmtiles@4.5.0 @mapbox/vector-tile@2.0.5 pbf@4.0.2
    export NODE_PATH=/tmp/trackium-map-tools/node_modules
    python3 scripts/package-regional-maps.py /absolute/m11-archives /tmp/trackium-m12
    (cd /tmp/trackium-m12 && sha256sum -c SHA256SUMS)
    docker build -f services/gateway/Dockerfile -t trackium-gateway:reviewed .
    release=$(jq -r .release /tmp/trackium-m12/receipt.json)
    sha=$(jq -r .sha256 /tmp/trackium-m12/receipt.json)
    docker build --network=none -f services/gateway/Dockerfile.maps \
      --build-arg GATEWAY_BASE=trackium-gateway:reviewed \
      --build-arg MAP_RELEASE="$release" --build-arg MAP_ARCHIVE_SHA256="$sha" \
      -t trackium-gateway:m12-review /tmp/trackium-m12

The optional image sets LITE_VECTOR_TILES_DIR and LITE_VECTOR_TILES_RELEASE. Local host development can set these to the unpacked maps directory and receipt release. ENABLE_WEB_WORKSPACE must be true. The opt-in test at tests/minidapp/maps-release.integration.cjs uses TEST_DATABASE_URL for disposable loopback PostgreSQL, TRACKIUM_MAP_RELEASE_DIR for maps/, TRACKIUM_MAP_ROUTES_DIR for actual Valhalla JSON and optional TRACKIUM_MAP_RELEASE_SCREENSHOTS. The four filenames are kyiv.json, lviv.json, kyiv-zhytomyr.json and lviv-rzeszow.json. City queries use auto from (50.4504,30.5236) to (50.4402,30.5164) and (49.8411,24.0315) to (49.8503,24.0263). [Route reproduction and B1 graph provenance](TRACKIUM_MAPS_M1_1.md#regional-releases-and-route-evidence)

## Owner rollout and rollback

1. Confirm the approved existing Railway service, current source/automatic deployment policy, revision and architecture, CPU/RAM, plan, volume/ephemeral storage and network allowance. Record previous deploy ID and digest. Verify an approved registry can deliver an image by digest at acceptable cost without creating a paid resource. If registry support or plan is uncertain, hold activation.
2. Build the reviewed image for the confirmed architecture. Confirm the archive checksum, disposable startup, browser evidence and runtime UID. Publish only to the approved registry after authorization. Pin the OCI digest. Keep the previous source/image and config ready.
3. After explicit permission, deploy the reviewed digest on the existing Gateway with all other settings preserved. Image defaults supply both vector settings unless existing provider variables override them. No volume, DB migration, routing host, tracker or proof changes are needed.
4. Run the HTTP checks below. In an authorized Lite session verify Kyiv and Lviv labels, both route overlays, Light/Dark, mobile and fallback outside the boxes. Inspect existing TCP and routing health, plus CPU/RAM, tile 404/503, cache, egress and route p95.

    origin=https://trackium-gateway-production.up.railway.app
    base="$origin/app/assets/vector-tiles/$release"
    curl -fsS "$origin/readyz" >/dev/null
    curl -fsS "$origin/readyz/routing" >/dev/null
    curl -fsS "$base/coverage.json" | jq '{release,minZoom,maxZoom,roadTiles:(.roads|length)}'
    tile=$(jq -r 'first(.tiles|keys[]|select(startswith("13/")))' /tmp/trackium-m12/maps/manifest.json)
    curl -fsS -D - "$base/$tile.pbf" -o /tmp/trackium-map-smoke.pbf
    curl -fsS -D - "$base/glyphs/NotoSansRegular/0-255.pbf" -o /tmp/trackium-glyph-smoke.pbf

If readiness, routing, costs or map behavior fail, restore the previous Gateway deployment/digest and its source/automatic-deploy settings. Restore the prior vector pair, or remove both overrides on the original image for default fallback. Confirm prior UI, both readiness endpoints, road history and raster/Natural Earth. Rollback preserves PostgreSQL, shipments, raw journal, proofs and routing graph. Do not overwrite an existing immutable release ID.

Remaining gates are owner authorization, actual account billing and registry/host limits, measured WAN request volume and a physical Android WebView soak. The next map milestone should measure the controlled regional pilot before expanding geography. This PR performs no rollout.
