# Trackium A5.2 Address search and geocoding

Status is **unconfigured**. A5.2 is stacked on A5.1 while PR #121 is open.

## Provider comparison

| Option | Forward/search, autocomplete and reverse | Free commercial usage and risk | Operations and Ukrainian coverage |
|---|---|---|---|
| Geoapify | Supports all three with a server API key. This integration uses explicit forward search and supports a reverse operation in Gateway. | Pricing lists 3,000 credits/day, up to 5 requests/s and no card required for Free. Terms allow some commercial production usage subject to limitations and reserve the right to apply overage charges. Confirm the project terms and enforceable zero-overage before enabling. Geoapify and source attribution are required. The API docs permit storing results. | No new server, documented Ukrainian language and country bias. Building-level coverage, transliteration and the four Kyiv cases still need real-key validation. No Free SLA assumed. |
| Photon public demo | Search/autocomplete and reverse, publicly accessible. | Operator enables reasonable use and can throttle or ban extensive use. No availability guarantee. Unsuitable for sustained commercial traffic. | OSM data and multilingual search depend on index coverage. No project-specific capacity or refresh controls. |
| Self-hosted regional Photon | Search/autocomplete and reverse with regional OSM data, open source. | Infrastructure and operations are the cost. Need ODbL/source attribution and a measured regional index before selecting hosting. | Java 21+ and embedded or external OpenSearch. The upstream planet index is around 95 GB with 64 GB RAM recommended. A Ukraine-only pilot needs separate build/import disk, index and JVM peak RAM, update overlap, concurrency/latency and disk measurements before proposing Oracle. |
| MapTiler Cloud | Key-based geocoding and autocomplete with reverse. | Free is described for testing, prototypes and non-commercial uses. Commercial deployment would need a qualifying plan. | Managed infrastructure. Ukrainian coverage and storage policy were not independently validated. |
| Public Nominatim | Forward and reverse. Public API policy prohibits client-side autocomplete. | Maximum one request per second for the whole application and other usage constraints. | Excluded from this integration. |

- [Geoapify pricing and attribution](https://www.geoapify.com/pricing/) · [Terms](https://www.geoapify.com/terms-and-conditions/) · [Geocoding API](https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/)
- [Photon demo and requirements](https://github.com/komoot/photon) · [MapTiler plans](https://www.maptiler.com/cloud/pricing/) · [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/)

## Workspace and data

Search is explicit via button or Enter. Duplicate submissions during a search are ignored. Editing the input, removing the stop, dismissing results or leaving the draft cancels pending searches. Results are keyboard accessible. Selecting a result confirms the point and centers the existing map. Changing coordinates invalidates the route preview and clears the selected geocoded label. Provider result type is shown as supplied and may describe a street or POI. It does not certify the existence of a building or verify the actual delivery entrance.

Cargo already persists checkpoint name and WGS84 coordinates in the shipment snapshot and checkpoint rows. A confirmed label uses the existing 80-character name field. Requests, provider IDs, confidence and precision stay transient. This avoids expanding the Cargo genesis payload or rewriting B3 stop schemas. Existing labels are preserved and carry no claim of geocoding. B2/B3 continue using coordinates and vehicle parameters only. Route revisions and graph provenance retain their existing contracts.

The B3 history API orders versions descending. Multiple pending revisions are legal. The primary action chooses the largest version among Proposed and Approved explicitly and ignores Active/Superseded, regardless of response ordering. The history disclosure keeps version-specific actions. Expected-generation concurrency remains authoritative.

## Privacy and limits

Gateway uses fixed Geoapify HTTPS paths, disables redirects, bounds JSON and response sizes, and imposes a 3.5-second upstream deadline. The browser sends a JSON body to its own Gateway. Only the address text or explicitly requested reverse coordinates and public search preferences plus the server-held API key go to Geoapify. Shipment, device and tenant IDs, auth cookies, proof data and GPS history are excluded. The upstream provider sees the supplied address and server network metadata. Address text may be sensitive. Production approval must include provider privacy/processing terms. Avoid logging upstream URLs in any egress instrumentation because the provider's protocol puts the key and query in its URL.

The adapter accepts authenticated customer planning sessions with Cargo scopes and uses the existing CSRF check. Limits are 10 requests/min/actor, 24/min/tenant, a PostgreSQL cap of 1,000 attempts per UTC day across Gateway instances, and one upstream start per 350 ms per process. A provider 429 suppresses new requests for one minute in that process. Rate-rejected requests can still consume a daily slot. Responses are not cached or retried automatically. Assuming four explicit searches per active user per day, 10, 50 and 100 users consume approximately 40, 200 and 400 attempts with a dedicated key. The cap is application-side and does not control external use of that key or future changes to the plan.

## Validation and visual evidence

Chromium uses the actual Workspace with injected unavailable, rate-limited, empty and unconfigured responses. It verifies Cyrillic submission and map picking at the tested sizes with zero horizontal overflow. The adapter suite exercises request isolation, quota handling, malformed/oversized payload and provider rejection. No live provider key is configured. Kyiv lookup quality, successful selection screenshots and a real provider-to-Valhalla full flow remain acceptance gates.

- [1440 Light, unavailable](maps-a5-2/address-1440-light.webp) · [1440 Dark, rate limited](maps-a5-2/address-1440-dark.webp)
- [390 Dark, empty](maps-a5-2/address-390-dark.webp) · [320 Light, unconfigured](maps-a5-2/address-320-light.webp)

## Activation and rollback

1. Obtain owner approval for an isolated, dedicated free Geoapify project and confirm the commercial, privacy and no-overage terms. Keep the key server-side.
2. On an authorized test environment, set `LITE_GEOCODING_ENABLED=true` with `LITE_GEOAPIFY_KEY`. Check the four Kyiv queries from the acceptance list against building, street, square and POI classifications. Select results in Trackium, calculate with Valhalla, then save a Draft and progress a B3 proposal. Record provider timestamp, result type and route, with no customer address data in public artifacts.
3. Only after that gate and separate production approval, configure the same variables in Production. Verify quota, attribution, dispatch permissions and failure behavior.
4. Roll back by setting `LITE_GEOCODING_ENABLED=false` and redeploying the authorized configuration. Revoke the dedicated key if it is no longer needed. New workspaces offer map and coordinate input. No new schema change or data deletion is needed.
