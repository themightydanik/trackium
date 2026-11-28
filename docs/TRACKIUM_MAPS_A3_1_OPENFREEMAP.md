# Trackium Maps A3.1 · OpenFreeMap

**Default** `LITE_OPENFREEMAP_ENABLED=false` (unset behaves the same). When enabled, authenticated Lite Fleet Map offers and defaults to OpenFreeMap. The existing Leaflet instance owns controls, selection, overlays and camera. Overview continues to use its local basemap. Liberty is used for Light, Dark for Dark, and System follows the browser. The Dark palette raises the contrast of place labels and selected secondary road strokes while retaining road hierarchy and the existing B3 colors.

## Transport and privacy

MapLibre uses the pinned, same-origin CSP build and dedicated worker. Its normal TileJSON and vector loader handle provider resources. The Gateway issues distinct CSPs for `/app/` and the worker URL when enabled. The app allows `connect-src` and map images only from the OpenFreeMap tile origin, and `worker-src` only from self. The worker permits HTTPS connections to that origin and self for existing local maps. Core, other assets and the flag-off response keep their original policy. The static HTML keeps its same-origin CSP. The enabled Lite response replaces the meta policy with its scoped HTTP policy. No Gateway proxy or credentials are involved.

Requests are constrained to `https://tiles.openfreemap.org` and expected asset paths, including styles, TileJSON, sprites, glyphs, vector tiles and the style's small-scale raster tiles. The dedicated worker response and document both set `Referrer-Policy: no-referrer`. Browser requests were checked for absence of Authorization, Cookie, Referer and query parameters. Native Lite permits GETs for those paths as subresources. Its top-level navigation and JS message origin remain restricted to Trackium.

Shipment, device and tenant identifiers, route geometry and GPS payloads are kept in the first-party app. OpenFreeMap can infer the approximate viewport from tile XYZ, including a viewport fitted around a shipment or GPS position. The provider can also receive IP address, client metadata and the app Origin when CORS requires it. The external service is optional; an operator can switch it off for all users and users can select a local basemap. [OpenFreeMap terms](https://openfreemap.org/tos/) · [Privacy notice](https://openfreemap.org/privacy/) · [A3 comparison and licensing](TRACKIUM_MAPS_A3_COMPARISON.md)

On a renderer or asset failure, the same Leaflet map drops the external renderer and loads the installed Protomaps release over Natural Earth. Without local coverage the geographic layer is available. The interface reports the basemap switch. An online event can retry once while that basemap is selected; manual selection of another layer stops retries. An actual whole-device loss of Gateway connectivity still follows Trackium's existing offline session behavior.

## Operator activation and rollback

1. Obtain explicit owner authorization and approve viewport disclosure and the provider's no-SLA terms. Verify the current Railway deployment and keep its rollback reference. Check that the local release from [M1.2](TRACKIUM_MAPS_M1_2.md) is mounted and that its coverage and tile endpoints return 200. Leave the flag unset during normal rollout.
2. Install the new Lite build on a test phone and verify native resource policy, MapLibre worker, route and checkpoints, Light/Dark/System, fullscreen, slow-network fallback, resume from background, and local recovery. Existing Android installations can reject the external origin and fall back; plan APK upgrades before enabling the provider for users.
3. After separate approval, set `LITE_OPENFREEMAP_ENABLED=true` on the existing Gateway and deploy the reviewed revision. Verify `/readyz`, `/readyz/routing`, the scoped CSP headers, Login and Fleet Map. Use an approved test shipment and the Kyiv and Odesa views. Verify local fallback and distinguish a provider failure from a Gateway outage.
4. Roll back by unsetting the flag or setting it to `false`, redeploying the prior configuration, and reloading active clients so they receive the updated document and worker headers. Assert that the provider is absent from both policies and that no external requests are made. If the Gateway itself fails, restore the previous healthy deployment with the flag disabled. No PostgreSQL, Valhalla or Oracle changes are required.

## Reproduce and verify locally

```sh
node --test services/gateway/test/vector-delivery.test.js
node --test tests/minidapp/vector-basemap.test.cjs
TRACKIUM_OPENFREEMAP_TILES=/path/to/verified/maps \
TRACKIUM_OPENFREEMAP_SCREENSHOTS=/tmp/trackium-maps-a3-1 \
node --test tests/minidapp/openfreemap.integration.cjs
apps/android/gradlew -p apps/lite-android :app:testDebugUnitTest :app:assembleDebug
```

The Chromium test uses the actual Gateway web/tiles handler and CSP, browser session and shipment fixtures, the saved real Valhalla Kyiv–Zhytomyr polyline and the real provider. There are no fabricated GPS observations. The managed environment required a Chromium trust workaround scoped to the verified provider TLS certificate key, as in A3. The repository has no TLS bypass or `bypassCSP` in this integration.

Local Chromium checked Kyiv at z7/10/13/16, Kyiv–Zhytomyr, Lviv, Odesa, System theme changes, Fullscreen, camera restoration, layer switches, keyboard navigation, widths 320/390, 200% text, real resource headers, 503 and network loss, recovery, worker failure, missing sprites/glyphs, tile timeout and WebGL context loss. The test captures browser-view evidence only. Physical Android remains an acceptance gate, including WebGL memory on weak GPUs and app resume. Build and offline shell instrumentation do not prove a live provider loads inside WebView.

### Chromium evidence

- [Kyiv z10 · Liberty](maps-a3-1/light-kyiv-z10.webp)
- [Kyiv z10 · tuned Dark](maps-a3-1/dark-kyiv-z10.webp)
- [Kyiv–Zhytomyr · B3 and planned stops](maps-a3-1/dark-kyiv-zhytomyr.webp)
- [390 px · Kyiv](maps-a3-1/mobile-390.webp)
- [Provider outage · local fallback](maps-a3-1/provider-fallback.webp)

### Measured performance

| Run | Time to useful map or fallback | Provider responses | Response body bytes |
|---|---:|---:|---:|
| Cold navigation | 4,110 ms | 26 | 2,116,757 |
| Warm navigation | 1,376 ms | 14 | 1,034,487 |
| Fourteen matched desktop views | 513 ms median | 79 total | See raw results |
| Throttled tab, 180 ms latency / 100 KB/s down | 8,426 ms to fallback | 10 | 991,834 |

The useful state requires a loaded renderer, a viewport-sized canvas and rendered road features. Timings cover one Chromium run through the managed network. The CDP throttle was applied to the page target; dedicated worker traffic may not share those exact limits. Request totals count observed responses, and body sizes are browser-reported rather than a billable bandwidth estimate. The page JS heap peaked at 60,874,452 bytes in the sampled states. It excludes the WebGL budget, worker heaps and browser RSS.

A3 recorded a 537 ms median and 120 resources in its fourteen-view prototype. A3 measured a different startup sequence and used the test-only page-context transport. A3.1 uses native worker fetches, applies the real CSP and runs with a different cache and request schedule. The comparison does not establish a performance improvement. [Raw A3.1 measurements](maps-a3-1/measurements.json) · [A3 measurements](maps-a3/measurements.json)

Seven Android JVM tests passed locally. The debug app APK and Android test APK built successfully. Local instrumentation was blocked by the ADB runtime and missing KVM in the workspace. [Lite Android CI workflow](../.github/workflows/lite-android-debug.yml)
