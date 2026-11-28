# Trackium Maps A3 · Basemap comparison

## Decision

Recommend OpenFreeMap **Liberty** for Light and **Dark** for Dark in a separate, opt-in integration PR. Keep the same-origin Protomaps release as first fallback and Natural Earth as the final fallback. The public OpenFreeMap instance is a candidate for normal interactive use after the privacy, capacity and Android gates below. A service without an SLA should have a defined outage path.

The baseline gap is in the data as well as the style. The composite Protomaps release covers two corridors, begins at native z8, and stops at native z13. At z7 it shows the geographic overview, at z10 missing neighboring tiles leave visible gaps, and at z16 it overzooms the z13 data. Recoloring the roads cannot add places, buildings or missing tiles.

## Fixture and scope

All three layers are radio choices on the existing Leaflet map inside the real Fleet Map UI. The local harness uses the Gateway web and tiles handler, with an isolated browser fixture for authentication and a single shipment. It uses the [original Valhalla response](maps-a3/kyiv-zhytomyr-valhalla.json) for the public Kyiv–Zhytomyr test trip, 140.329 km and 5,567.591 s. This is the earlier Ukraine graph benchmark from [M1.1](TRACKIUM_MAPS_M1_1.md), built with Valhalla 3.6.3 and a 2026-11-24 Geofabrik OSM snapshot. No live routing request or GPS data is used. Planned stops and the B3 polyline are rendered by Trackium under all three choices.

The archive is `20261124-kyiv-zhytomyr-lviv-rzeszow-z13`, SHA-256 `18f9c35cedab5e0f9ffc7ebc4c135ae5acc67a47cfb09c1fcba27cecd8f56aeb`. OpenFreeMap uses the published TileJSON release `20261122_124456_pt` at native z0–14. Style, sprite and glyph resources came from the provider on 2026-11-28. The Standard raster uses the public OSM rendering served during the session, with rolling updates and no pinned snapshot. The route graph and imagery may show different vintages or different representations of OSM data.

The probe changes layers without remounting Leaflet, captures Kyiv at z7/10/13/16, fits the full route at z9, then shows Lviv and Odesa at z13. Both themes use a 1440 × 1000 browser and the same fullscreen map size. Odesa is outside the current local release. Logs include the actual center and zoom, including Leaflet pixel rounding. The dark raster is a CSS color transformation applied to the raster tiles alone. It serves as a comparison for rendering and legibility and does not establish a provider-maintained dark cartography product.

## Terms and operating costs

| Candidate | Commercial use and cost | Requests and caching | Attribution and outage |
|---|---|---|---|
| Local Protomaps XYZ | Local operation is compatible with commercial use subject to ODbL and included notices. No key or vendor charge. Railway CPU, egress and image costs are account-dependent. | No third-party quota at runtime. Existing Gateway handler sends `public, max-age=86400, immutable`. Coverage changes require a new immutable release. | OSM contributors, Protomaps, and local notices. Natural Earth remains available on missing data. |
| OpenFreeMap public instance | Commercial use expressly allowed. No API key and no advertised map-view or request limits for interactive use. $0 provider fee under current public terms. | Normal browser caching. Observed style `max-age=86400,public`; versioned PBF sample `max-age=315360000,public`. No automated collection. Optional offline downloads have explicit user initiation, size and concurrency limits. | OpenFreeMap, OpenMapTiles and OSM attribution. ODbL map data and separate open-source style/project licenses. As-is availability with no SLA. Local XYZ then Natural Earth on outage. |
| Leaflet raster · OSM Standard benchmark | OSMF policy contemplates commercial access within its usage rules. No key or usage fee, no capacity guarantee, and access can be withdrawn. Benchmark only. | Normal browser cache, follow server headers and send a valid Referer. No bulk download, prefetch or offline use. No published request allowance for a commercial launch. | OSM contributors with copyright link. Local XYZ then Natural Earth in the prototype. |
| Leaflet raster · CARTO deployment candidate | CARTO advertises a commercial free allowance of 1M tile requests per calendar month, then $500/mo or $5,000/yr up to 10M, plus tax. Requires a registered customer-owned key. No account was created and its tiles were not used in this comparison. | Monitor shared quota across keys and restrict allowed domains. Cache on client up to 30 days under terms; server-side caching and proxying are prohibited. | OSM contributors and CARTO. Rate limits, suspension or fetch errors would require a separate fallback. Test Voyager or Positron with Dark Matter using an approved key before any selection. |

Sources verified 2026-11-28. [OSMF tile policy](https://operations.osmfoundation.org/policies/tiles/) · [OSM attribution and ODbL](https://www.openstreetmap.org/copyright) · [OpenFreeMap FAQ and attribution](https://openfreemap.org/) · [OpenFreeMap terms](https://openfreemap.org/tos/) · [OpenFreeMap privacy](https://openfreemap.org/privacy/) · [OpenMapTiles licensing](https://github.com/openmaptiles/openmaptiles/blob/master/LICENSE.md) · [CARTO pricing](https://carto.com/basemaps) · [CARTO terms](https://carto.com/legal/basemap-terms/) · [CARTO attribution](https://carto.com/attribution/)

OpenFreeMap publishes separate license notices for the MIT project, OpenMapTiles code and design (BSD 3-Clause and CC BY 4.0), the OSM Liberty lineage (BSD 3-Clause and CC BY 4.0), Noto Sans (OFL 1.1) and Maki icons (CC0). The screenshots retain provider credits. The prototype does not redistribute the external tiles or style documents. [OpenFreeMap license inventory](https://github.com/hyperknot/openfreemap/blob/main/LICENSE.md)

## Reproduce locally

Use Chromium and the existing MiniDapp Playwright tooling. The test uses an isolated browser context that bypasses the *local fixture's* CSP. The shipped app and Gateway CSP stay in place. The public vector release is pinned in the runner. A page-context MapLibre protocol loads its PBFs because the comparison environment failed to load them from the cross-origin worker; this transport is part of the benchmark, not a proposed production workaround.

```sh
node tests/minidapp/basemap-comparison.local.cjs \
  /path/to/verified/maps \
  docs/maps-a3/kyiv-zhytomyr-valhalla.json \
  /tmp/trackium-a3
```

Set `TRACKIUM_A3_INTERACTIVE=1` for a headed Fleet Map with three switchable basemaps. Set `TRACKIUM_A3_THEME=dark` for the dark session. Exit by closing the Chromium tab. Use the normal platform TLS trust. For this run the managed interception certificates for the two tile hosts were identified via successful CA-validated HTTPS requests and their SPKIs were scoped to the isolated comparison browser. The runner contains no certificate exceptions.

## Integration proposal

1. Evaluate a production-specific implementation behind a reversible flag. Preserve the existing Leaflet instance and local style. Assess a standard MapLibre source in the production browser and replay a missing style, glyph failure, tile timeout, WebGL failure and a network recovery.
2. Review the provider terms, subprocessors and privacy impact before allowing external tile traffic. A tile request can reveal the viewed area, including a viewport fitted around a shipment. Keep route geometry, device data and credentials in Trackium. Use explicit allowed origins for styles, sprites, glyphs and tiles if approved. Do not ship the test context's CSP override.
3. Test System theme, hand switching, camera persistence, route and checkpoint contrast and attribution. Measure cold/warm and slow mobile loads on Lite Android WebView and a weak physical GPU. Check usage sustainability and test a traffic cap and rollback.
4. On unavailable external tiles, retain the camera and B3/plan/GPS layers while selecting the installed regional release. If the local coverage also fails or WebGL is unavailable, preserve the existing geographic fallback. Use a clear basemap availability state and retain a manual overview control.
5. Revert the flag to the current same-origin layer if privacy, availability or performance falls short. Trackium's routing and data services remain independent of basemap selection.

## Observations and measurements

| View | Local Protomaps | OpenFreeMap | OSM Standard |
|---|---|---|---|
| Kyiv z7 | Geographic overview, no local street layer | Connected regional roads, place labels and boundaries in both themes | Connected network and labels, straightforward regional overview |
| Kyiv z10 | Partial; roads and labels stop at the viewport's installed tile boundaries | Continuous city and approach roads with settlement labels. Liberty distinguishes highways from smaller roads more clearly than Dark. | Continuous hierarchy and place labels. Dense symbols and roads can compete with the route. |
| Kyiv z13 / z16 | Ready in central Kyiv. Street detail at z13; no new native data at z16. | Streets at z13 and building footprints at z16. Minor street names become more prominent when zooming in. | Dense street labels and buildings at close zoom. The transformed dark raster changes all map colors uniformly. |
| Kyiv → Zhytomyr, fit z9 | Partial viewport. The full B3 route remains available. | Both route endpoints and the full route fit. Roads and neighboring towns remain visible along the corridor. | Both endpoints and the full route fit. The busier palette leaves less visual separation around some junctions. |
| Lviv z13 / Odesa z13 | Lviv partial in this viewport. Odesa falls back to Natural Earth. | Roads render in both cities. | Roads render in both cities. |

The teal B3 line and gold planned line remain distinct. On OpenFreeMap Dark the route stands out, while some municipal labels and secondary road strokes are too dim for dispatcher use at z7–11. Validate a targeted contrast adjustment before adoption. The regional snapshots and city views establish observed coverage for the sample, with no claim about every Ukrainian road or exact road-segment agreement.

| Candidate | Median settle time | Range | Observed resource requests | Kyiv z7 Light |
|---|---:|---:|---:|---:|
| Local Protomaps | 451 ms | 77–846 ms | 82, including 28 missing/failed | 464 ms / 1 request / geographic overview |
| OpenFreeMap | 537 ms | 313–1,551 ms | 120 plus two upfront style JSON requests, zero failed | 1,551 ms / 31 requests, plus 97 ms for style JSON |
| OSM Standard raster | 355 ms | 262–921 ms | 290, zero failed | 411 ms / 18 requests |

Each row aggregates 14 views from one browser session per theme. The harness counts browser request events for the selected provider, including glyphs and sprites, independent of HTTP cache hits. It times from camera change to the first observed settled state, with a usable rendered feature required for OpenFreeMap and at least one loaded tile and no tile loading for raster. The local result measures the settled coverage state, including geographic overview or fallback. Initial app startup, TLS handshake calibration, Android, sustained load and transfer bytes are outside this measurement. [Per-view measurements and outage timings](maps-a3/measurements.json)

All 42 normal comparisons reached a settled state. In three controlled outage checks, browser interception blocked requests to the chosen provider. The local layer reported fallback after 514 ms. OpenFreeMap and OSM Standard returned to the local layer after 8.25 s and 8.49 s respectively, including the experiment's eight-second timeout. In all cases Leaflet and the B3 overlay stayed mounted. External style JSON was preloaded before the tile outage simulation.

### Chromium gallery

Each comparison stacks the same view in this order: local Protomaps, OpenFreeMap and OSM Standard. The full run yields 42 original comparison frames plus three outage screenshots.

- [Kyiv z7 · Light](maps-a3/kyiv-z7-light-comparison.webp)
- [Kyiv z10 · Light](maps-a3/kyiv-z10-light-comparison.webp)
- [Kyiv z16 · Dark](maps-a3/kyiv-z16-dark-comparison.webp)
- [Kyiv → Zhytomyr · full route](maps-a3/kyiv-zhytomyr-light-comparison.webp)
