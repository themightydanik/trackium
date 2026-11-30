# Trackium A7.3.1 — Navigation and company context

The implementation starts at `30ab1eae7c0b7d8db658b99576e019c0e6fbaa8c`, the merge of PR #135. It implements the navigation and company-scope recommendations from the [A7.3.0 audit](TRACKIUM_A7_3_0_WORKSPACE_INFORMATION_ARCHITECTURE.md). The Overview queue, Inspector task hierarchy, event-level lookup and broader evidence-policy decisions belong to later stages.

## What changed

| Surface | Before | After |
| --- | --- | --- |
| Global navigation | Fleet Map led the menu, the brand opened Overview and mobile had a separate set of four shortcuts. | One ordered menu serves desktop and mobile. Fleet Map remains the default authenticated destination and the Lite home link returns there. Existing hashes still work, including bookmarks through sign-in. |
| Company context | Company name appeared in some headings. Role and mode were less prominent. | A shared strip displays the authenticated company, role and customer or demo mode. Company settings links to existing account controls. |
| Overview dispatch board | A shipment opened a Details dialog. | **Open on Fleet Map** opens the selected Shipment in Inspector. |
| Registry and evidence | Registry opened Fleet Map, while Events and Proofs had links to the Timeline. Failed lookups could be silent. | All three use the same selected-Shipment navigation. Timeline links still expand and focus the Timeline. Unauthorized and missing targets share an explicit unavailable state. |
| Map vocabulary | The observations toggle was labeled “Reported GPS.” | “Device observations” describes the layer without implying a confirmed location. The road route retains its own status independent of Cargo. |

## Operator walkthrough

1. Sign in without a bookmark to open Fleet Map. The navigation marks the current destination and the company strip shows the active company and role. **Company settings** opens the existing Settings page. Use **Switch company** there when the account has another authorized company. Expired sessions return to the existing sign-in or reconnect state.
2. Open a shipment from Overview or Shipments. Inspector selects it on Fleet Map. The existing tenant-scoped detail read supports authorized records outside the loaded page. Use **Shipment details** in Inspector for the compatibility dialog.
3. From a linked record in Events or Proofs, choose **Open shipment timeline**. Inspector expands the existing Timeline and moves focus to its heading. Returning to Fleet Map in the same session preserves the selected Shipment and camera where applicable.
4. On mobile, the header always shows the current destination. Open the navigation with the menu button. Escape, the close button and choosing the current destination return focus to the trigger. Choosing a different destination moves focus to its main content.

## Context isolation and compatibility

The session scope includes account, tenant, role, session and scopes. A changed scope clears rendered records, company-member results, selected Shipment, navigation intent, dialogs and operational views. Obsolete Gateway responses are ignored. Transient connectivity loss can resume an exact retry in the same authorized context. A tab stores only one selection with its scope and discards it on scope mismatch. Old-format selections require one reselection after upgrading.

Gateway APIs and authorization remain authoritative. Existing hash routes, Detail dialogs, Cargo and B3 transitions, observation trust and proof contracts remain compatible. The three existing shipment operations, completion and evidence feature flags keep their defaults. Rollback consists of reverting this PR and restoring the prior web bundle through the normal release process. There is no database migration or data rollback.

## Chromium captures

The screenshots use the real Lite workspace with isolated fixture data. See the [A7.3.0 baseline captures](TRACKIUM_A7_3_0_WORKSPACE_INFORMATION_ARCHITECTURE.md#design-system-mobile-and-screenshots) for the prior shell.

- [Desktop Light, selected Shipment](a7-3-1/fleet-1440-light.webp)
- [Mobile 390 Dark, Fleet Map](a7-3-1/fleet-390-dark.webp)
- [Mobile 390 Dark, navigation menu](a7-3-1/menu-390-dark.webp)
- [Mobile 320 Light, Fleet Map](a7-3-1/fleet-320-light.webp)
- [Mobile 320 Light, navigation menu](a7-3-1/menu-320-light.webp)

## Verification and follow-up

The MiniDapp CI job includes `navigation-context.test.cjs` along with the existing map, route, operations, completion, evidence and Gateway-backed browser suites. The local Gateway/PostgreSQL browser test creates a second disposable company, switches back using the existing account selector, and verifies that a Settings bookmark survives sign-in. Android Lite serves the Gateway workspace in its allowlisted WebView. APK verification covers packaging and native unit tests. Physical Android WebView acceptance remains separate.

A7.3.2 still owns the Inspector task hierarchy and mobile sheet. Overview retains its existing map and bounded metrics until A7.3.3. Timeline links preserve Shipment context. Record-level lookup outside the loaded Timeline requires a separately authorized API.
