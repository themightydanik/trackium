# Trackium Maps A3.2 · Activation preflight

**NO-GO for enabling OpenFreeMap in Railway Production** until live Android WebView verification, separate physical Android acceptance, viewport privacy approval and explicit owner authorization. The A3.2 changes are for review with the flag disabled.

## Production read-only evidence

On 2026-11-28, GitHub reported PR #118 merged at `a2d52fb16f44f1eafc4735d0489eb973f4b41a0a`, Railway deployment `8135884483` successful. Live `/app/` advertised the combined Protomaps regional release and omitted the OpenFreeMap enable marker. The app document and worker CSP did not allow the external origin. The live `openfreemap.js`, `workspace-components.js` and MapLibre worker matched the merge revision byte for byte. `/readyz` and `/readyz/routing` both returned HTTP 200 with `status=ok`. The latter executes the routing readiness hook. It is a probe of routing reachability and does not prove a live authorized B2 calculation. The gzip Kyiv z13 tile and coverage index returned HTTP 200 and matched the verified release bytes. The public checks covered asset and tile delivery. Signed-in Production Fleet Map was not exercised. [Deployment status API](https://api.github.com/repos/themightydanik/trackium/deployments/8135884483/statuses)

```sh
GATEWAY=https://trackium-gateway-production.up.railway.app
RELEASE=20261124-kyiv-zhytomyr-lviv-rzeszow-z13
curl -fsS "$GATEWAY/readyz"
curl -fsS "$GATEWAY/readyz/routing"
curl -fsS -D /tmp/trackium-app.headers "$GATEWAY/app/" -o /tmp/trackium-app.html
curl -fsS -D /tmp/trackium-worker.headers "$GATEWAY/app/assets/v2/maplibre-gl-csp-worker.js" -o /dev/null
curl -fsS "$GATEWAY/app/assets/vector-tiles/$RELEASE/coverage.json" -o /tmp/trackium-coverage.json
curl -fsS -H 'Accept-Encoding: gzip' "$GATEWAY/app/assets/vector-tiles/$RELEASE/13/4790/2762.pbf" -o /tmp/trackium-kyiv.pbf.gz
```

## Readiness and fallback

The layer compares the current native viewport tile IDs against the standard MapLibre 4.7.1 vector source's decoded tiles. An `idle` event, parent tiles, and raster shading alone do not imply readiness. Decoded full coverage with visible vector features is `ready`. Decoded full coverage without visible vector features is `empty`. Unresolved tiles remain pending. These checks use pinned MapLibre internals and need revalidation during renderer upgrades.

After 650 ms of unresolved loading, show the local Protomaps layer, backed by Natural Earth, and keep the original remote attempt pending. Leave the camera, shipment and overlays on the existing Leaflet map. The provisional layer is removed on remote success. A hard error selects the local fallback immediately. A stalled attempt ends after 20 seconds, with one retry on a subsequent online event while the external basemap remains selected. Manual local selection cancels remote work and preserves the choice. Whole-device disconnection continues to use the existing Gateway session/offline rules.

## Kyiv demonstration

The original [public-coordinate Valhalla response](maps-a3-2/kyiv-valhalla.json) came from the unmodified 3.6.3 binary in an isolated local Docker container with the read-only [B1 Ukraine graph](valhalla-b1/ukraine-release.json), graph ID `44850cd34dc802e77101349be1d44df3f0641c7f5856aed3eeb188d2aedc40f6` (OSM snapshot 2026-11-24). Request `costing=auto`, units kilometers, endpoints `50.4504,30.5236` and `50.4147,30.5246`. Result **4.918 km / 406.171 s / seven maneuvers**. In local Fleet Map, the fixture B3 shipment rendered the actual polyline and planned stops, **4.9 km / 7 min**, and no GPS marker. The production readiness endpoint was checked independently. No production demo shipment was created.

```sh
TRACKIUM_OPENFREEMAP_KYIV_DEMO=1 \
TRACKIUM_OPENFREEMAP_TILES=/path/to/verified/maps \
TRACKIUM_OPENFREEMAP_SCREENSHOTS=/tmp/trackium-a3-2 \
node --test tests/minidapp/openfreemap.integration.cjs
```

## Privacy

Chromium inspected actual OpenFreeMap browser requests for absence of Authorization, Cookie, Referer and query strings. The JavaScript constructs fixed provider asset URLs. It sends no shipment or organization ID, measured GPS point, route geometry or device identifiers. A tile request still reveals the approximate viewport and can correlate with a selected shipment or tracker. The provider may receive IP, client metadata and the requesting app Origin for CORS. Record owner acceptance of those disclosures before activation. A disabled Gateway document and worker disallow provider connections. Reload open clients after disabling the flag. [A3.1 security and terms](TRACKIUM_MAPS_A3_1_OPENFREEMAP.md)

## Android gates

- Local `testDebugUnitTest` and `assembleDebug` passed. Artifact `tech.trackium.lite` 0.1.0 (3), signature verified with `apksigner`. Debug SHA-256 `9e4afc9275e2f1944b256aa321c79033c43dae789243bfcd372b3f3b7441a5ab`. Debug certificate SHA-256 `9b1973242dd409201357b5175b374c3a6d76d674d73114b0eb38cb5d9431b38e`.
- The unchanged Android shell passed the [A3.1 offline emulator instrumentation](https://github.com/themightydanik/trackium/actions/runs/46187772765). **Live-network emulator WebView is unverified.** The local emulator acceleration check reported no KVM CPU support and ADB could not create its required directory in the workspace runtime.
- **Physical Android is unverified.** Before activation, use an approved build and a review-only HTTPS instance with the flag enabled, valid TLS and authorized test workspace. Verify Android WebView worker and resource HTTPS requests, no CSP/CORS/WebGL errors, Kyiv at z7/10/13/16, modes Light/Dark/System, route and stops, fullscreen, background resume and Wi-Fi/mobile switching. Block the tile origin only and verify local fallback without losing camera or route. Restore access and verify recovery. APK installation and offline instrumentation are distinct checks.

For the pre-activation gate, the standard APK's `TrustedOrigin.HOST` is pinned to the live Gateway, whose flag is off. Use a disposable review checkout of Lite with that constant set to the hostname of a local HTTPS Gateway fixture and set the fixture's `PUBLIC_ORIGIN` to the same HTTPS origin. Enable the flag only in the fixture, provide the verified local tile release and the approved test workspace, and use a certificate trusted by the review WebView. Keep the native navigation and resource checks active and discard the review APK after the test. Repeat the smoke checks with the standard APK against the actual Gateway during separately authorized activation.

## Authorized activation and rollback

1. Record owner authorization, privacy approval and WebView/physical evidence. Until then keep the variable unset or `false`.
2. In Railway, Production → existing `trackium-gateway`, verify the active reviewed deployment is successful with the flag off, health and tiles pass, and record the deployment ID as rollback anchor. The current preflight anchor is `8135884483`. Confirm it is the correct live revision at execution time.
3. After separate authorization to deploy A3.2 and enable it, set only `LITE_OPENFREEMAP_ENABLED=true`. Deploy the reviewed Gateway revision and rerun HTTP checks. Verify only the Lite document and worker have the scoped provider allowance.
4. Sign in with an authorized account. Check the map at Kyiv z7/10/13/16, choose an existing permitted B3 shipment, inspect route distance and ETA, change Light/Dark/System, use Fit shipment, and verify overlays and keyboard navigation. For the Kyiv demo use the local workflow above, or obtain explicit approval before creating a Production demo shipment.
5. In a disposable browser profile block the provider only. Verify local fallback and unchanged camera, route and markers. On the test Android APK repeat map, route and network transition checks. Record deployment revision, response statuses, asset check results, device/WebView version, screenshots and timings.
6. If any gate fails, set `LITE_OPENFREEMAP_ENABLED=false` or unset it, then deploy that configuration. If the Gateway itself is unhealthy, roll back to the recorded flag-off healthy deployment and confirm the effective variable because Railway variables can outlive a binary rollback. Reload active clients. Verify `/readyz`, `/readyz/routing`, regional map tile responses and same-origin-only app and worker CSP. Check DevTools Network for zero requests to the provider after reload. Preserve PostgreSQL and Valhalla as-is.

## Chromium screenshots

- [Kyiv demo, Light](maps-a3-2/light-kyiv-city-route.webp)
- [Kyiv demo, Dark](maps-a3-2/dark-kyiv-city-route.webp)
- [Kyiv at 390 px](maps-a3-2/mobile-390.webp)
- [External outage with local fallback](maps-a3-2/provider-fallback.webp)

## Browser results and measurements

The live Chromium run passed the Kyiv matrix, B3 overlays, Fit shipment, Overview camera round-trip, Light/Dark, fullscreen, widths 320/390, 200% text, and the privacy assertions. Separate live cases passed worker failure, missing sprite, missing glyph, stalled vector tile and WebGL context loss. Focused regression fixtures passed HTTP 503 with one retry, slow-but-successful tiles and decoded empty tiles.

| Scenario | Measured |
|---|---:|
| Cold navigation, first useful external map | 3.147 s |
| Repeat navigation in the same session | 2.876 s |
| 180 ms latency / 100 KB/s down, provisional geographic view visible | 0.867 s |
| Same throttled run, Protomaps still loading at the intermediate observation | 8.876 s |
| Same throttled run, original OpenFreeMap request sequence reached ready | 11.248 s |
| A3.1 throttled run, terminal fallback | 8.426 s |

This comparison shows earlier geographic feedback and eventual external success beyond the old terminal timeout. It does not show that detailed local roads load in 0.867 s. The tests use Chromium page-target throttling and intercepted fixture APIs. Dedicated worker traffic and browser cache conditions may differ from a field device. [Raw measurements](maps-a3-2/measurements.json)
