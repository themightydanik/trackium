# Trackium A6 shipment workspace

## Workflow audit

| Reference | Pattern adapted for Trackium |
|---|---|
| Onfleet last-mile delivery | Dispatch stays centered on the map, with the task list and status controls beside it. A6 reduces the header and moves secondary map controls below the canvas. |
| OptimoRoute route planning | Stops, vehicle constraints, calculation and review are distinguishable steps. A6 groups shipment setup behind a disclosure and puts Calculate and Save in reach while editing stops. |
| Routific route planning help | A dispatcher can adjust ordered stops and inspect a route without leaving the planning surface. A6 keeps existing map picking and waypoint editing, and uses disclosures for checkpoint coordinates and provenance. |

[Onfleet](https://onfleet.com/last-mile-delivery) · [OptimoRoute](https://optimoroute.com/route-planning-basics/) · [Routific](https://help.routific.com/en/)

## Workspace changes

The Fleet Map starts with smaller headings, then a taller canvas. Map objects and the three independent layer switches sit below the canvas. The initial covered-area view and map gestures still work. The dedicated Kyiv shortcut was removed.

The Shipment Inspector keeps the main actions and calculated route status up front. Planned checkpoints use a numbered list, with device details, recent events and route history available in disclosures. The detail dialog separates operational summary, cargo conditions, checkpoint coordinates, events and proofs. The route editor keeps shipment setup separable from the stop fields. Advanced coordinates, geocoding, ordered waypoints and fitting the preview remain available. Calculation and saving use a sticky action bar inside the scrolling panel. Saving a Shipment and proposing a B3 revision are still separate operations.

The workspace reuses the existing theme tokens and the Lucide 0.468.0 icons for navigation and map controls. The subtle header texture is rendered in CSS and stays off the map. No new image, font or external asset was added. [Existing Lucide ISC and Feather MIT notices](../assets/v2/map-icons.js)

## Reload behavior

The browser stores only the selected shipment UUID in per-tab session storage scoped by Gateway tenant and authenticated session. On reload, the existing tenant-scoped detail endpoint can recover a selected shipment outside the current page. An unavailable or archived selection falls away. Route geometry is always fetched from the authenticated B3 API. Active has priority. With no Active revision, the workspace fetches the highest numbered Proposed or Approved revision and shows it as a dashed calculated route alongside planned checkpoints. The additional detail read must agree with the list's generation and state. Lifecycle actions still use the original Active-only context and B3 generation checks. Unsaved calculation previews remain in memory.

## Evidence

Screenshots and tests use isolated UI fixtures. The local tests cover workspace layout, route layers, opening details, create/edit workflows and session-scoped reload. Live Geoapify, Production, and physical Android are outside this UI acceptance run. There is no migration. Rolling back the application assets restores the previous workspace and leaves Cargo and B3 records available.

| Scenario | Chromium screenshots |
|---|---|
| Existing shipment and road restored after reload | [Desktop 1440 Light](maps-a6/restored-1440-light.webp) · [Laptop 1280 Dark](maps-a6/restored-1280-dark.webp) · [1024 Light](maps-a6/restored-1024-light.webp) · [390 Dark](maps-a6/restored-390-dark.webp) · [320 Light](maps-a6/restored-320-light.webp) |
| Create shipment and calculate | [1440 Light](maps-a6/create-1440-light.webp) · [1440 Dark](maps-a6/create-1440-dark.webp) · [390 Dark](maps-a6/create-390-dark.webp) · [320 Light](maps-a6/create-320-light.webp) · [Saved Draft](maps-a6/saved-draft.webp) |
| Inspect or edit | [Shipment details](maps-a6/shipment-details.webp) · [Desktop edit](maps-a6/edit-route-dark.webp) · [Mobile edit](maps-a6/edit-route-mobile.webp) |
| Empty and failure modes | [Empty Fleet Explorer](maps-a6/empty-fleet.webp) · [Basemap fallback](maps-a6/basemap-fallback.webp) · [Road API failure](maps-a6/route-error.webp) |

The browser reload test exercises Active, Approved and Proposed geometry at five widths, an authorized selection outside the loaded manifest, and a different session. It checks that the road retains both geometry legs, controls follow the map, a usable section of the canvas is visible and text at 200% does not overflow. Direct OpenFreeMap acceptance timed out in the renderer readiness check on both A6 and an unmodified `main` checkout. Local-vector and provider-failure tests exercise fallback separately.
