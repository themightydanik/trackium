# Core company pairing v2

## Design and existing contracts

The CLI native challenge is approved using a tenant API key with admin, read and
publish. It authenticates subsequent calls with a derived HMAC key and deliberately
retains publishing for its existing consumers. Android NativeGateway currently
implements that flow. Core also has a P-256 signed envelope for activated trackers.
Company QR pairing reuses the envelope verifier with a separate audience and
reuses customer cookie, CSRF, tenant locking and current-owner verification.

An invitation belongs to the current owner workspace. Its 256-bit secret is
stored hashed and accepted only in request bodies. Inspection supplies company
metadata and a consent context. Registration signs that context and binds one
P-256 public key under a row lock. The owner confirms that key's fingerprint.
Claim locks the same row, consumes the invitation and issues a short session for
the single grant. Each session request proves possession with the same key.
Core uses the same company logistics routes and validators as the workspace.
Each grant is attributed to the approving company's verified owner and the
specific membership epoch. Loss or recreation of that membership requires a
new approval. The grant remains revocable independently of session expiration.

QR trust comes from an independently trusted canonical HTTPS origin and normal
certificate and hostname validation. The QR itself is untrusted input. Company
identity shown for consent comes from Gateway. Matching fingerprints over an
independent channel protects against an intercepted invitation being registered
by another device. No wallet or node data crosses the pairing boundary.

## Deploy and roll back

Migration 028 adds the invitation and audit ledger. Migration 029 records owner
attribution and retires the earlier summary-only invitations and grants with
an audit entry. Those installations require fresh approval. Gateway's checksum
migration runner applies both changes in a transaction. Enable
`CORE_COMPANY_PAIRING_ENABLED=true` on a customer workspace with
`ENABLE_WEB_WORKSPACE=true`, customer accounts configured, and the canonical
HTTPS `PUBLIC_ORIGIN`. The feature defaults off and excludes demo/pilot
accounts. Keep the public host at the TLS edge and configure reverse proxies
and observability tooling to omit pairing bodies and all
`X-Trackium-Core-*` credential headers. Gateway responds with `Cache-Control: no-store`.

Turn off the flag to disable issuance and all QR grant access immediately.
Preserve the tables and audit history during rollback. Re-enabling restores
unrevoked grants on the same origin. A public-origin change requires pairing
again and a controlled administrative review of old-origin grants before
restoring that origin.

## Existing physical pilot account (closed registration)

For the single manually provisioned `customer_demo` account, no public signup or
mail provider is required. Set `CUSTOMER_DEMO_ENABLED=true`,
`CUSTOMER_DEMO_PILOT_ENABLED=true` and `CORE_COMPANY_PAIRING_ENABLED=true`
on a workspace deployment using the existing verified pilot owner and company.
Do **not** set `CUSTOMER_ACCOUNTS_ENABLED=true` merely to enable pairing.
Keep public registration and recovery off.

The owner must have a live browser session, `customer_members.role='owner'`,
an enabled `customer_demo` entry, and an **active** `customer_demo_pilot`
entry for the same tenant. Every Core claim, renewal, and authenticated request
rechecks the owner membership epoch and live pilot state. A new pilot promotion
does not resurrect grants issued before its `changed_at` timestamp; generate
and approve a new QR after re-promotion. The Core grant retains demo restrictions,
including disabled proof-publisher endpoints. To revoke one device, use the
owner's connected-devices view; to disable all pilot grants, revoke pilot status
or turn off the feature flag.

Ordinary demo viewers cannot create or approve invitations. This is a temporary
pilot path, **not** production customer-account provisioning or an alternate
Mainnet publication authority. Do not deploy a mode change without checking
active pilot ownership, service readiness, TLS, and rollback on the intended
Gateway.

## Android integration contract

The scanner receives a UTF-8 JSON object. Require this exact type and version
and reject unknown versions. The example identifiers throughout this guide
are disposable placeholders.

```json
{"type":"trackium-core-company","version":2,"origin":"https://gateway.example.test","invitation":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}
```

Accept only a canonical HTTPS origin that matches an independently trusted
Gateway origin exactly, including its port. Ship a trusted production origin
or use an explicit trusted configuration established outside the QR flow.
Reject HTTP, credentials, paths, query strings, fragments, IP literals,
and aliases. Disable redirects on all pairing and company data calls.
Use platform hostname and TLS certificate validation. Avoid connections and
UI trust prompts for origins learned solely from an invitation. This also
prevents substitution with an attacker-controlled host that has a valid
certificate. For a substituted invitation on the legitimate host, show the
authoritative company and compare fingerprints with the owner.

The four pairing operations are JSON POSTs at `/v1/core-company/{operation}`.
Send `Content-Type: application/json`. Omit cookies, Origin and Authorization
headers. Gateway checks the request Host against its configured origin.
The URL and logs must never contain invitation references, signed envelopes,
or session credentials.

### Inspect and consent

POST `inspect` with:

```json
{"invitation":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}
```

Example response, HTTP 200:

```json
{"id":"00000000-0000-4000-8000-000000000001","tenant_id":"00000000-0000-4000-8000-000000000002","company_name":"Example Logistics","expires_at":"2026-12-03T12:05:00.000Z","origin":"https://gateway.example.test","audience":"trackium:core-company:v2:https://gateway.example.test","role":"owner","scopes":["read","shipments","admin","publish","simulate"]}
```

Validate returned origin, audience, scopes and expiration. Show the company,
the trusted host, and that the connection can manage company logistics. Require affirmative
local consent before registration. The owner generates the invitation in
Settings with a five-minute deadline measured by Gateway. An open invitation
can be inspected repeatedly until registration, revocation of the invitation,
or expiry. Gateway derives company and authorization from the invitation row.

### Register the installation

Use the installation's locally generated Android Keystore P-256 key.
Reuse the existing Core installation key where available. The signature
algorithm is `SHA256withECDSA` with the DER signature from the Android provider.

Registration, claim and renewal use this outer envelope:

| Field | Encoding |
| --- | --- |
| `public_key` | Base64url without padding of canonical DER SubjectPublicKeyInfo for P-256 |
| `nonce` | Fresh random UUIDv4 string per HTTP attempt |
| `timestamp` | JSON integer Unix epoch milliseconds within 90 seconds of Gateway time |
| `payload` | UTF-8 JSON object serialized once and carried as a JSON string |
| `signature` | Base64url without padding of the DER ECDSA signature |

Sign the UTF-8 bytes of the following six values joined with one LF and no
trailing LF. SHA-256 of the payload is lowercase hex over the exact UTF-8
payload string bytes.

```text
trackium-core-device-v1
trackium:core-company:v2:https://gateway.example.test
register
00000000-0000-4000-8000-000000000003
1796299200000
<lowercase SHA-256 hex of payload UTF-8>
```

POST `register` with an envelope whose decoded payload is:

```json
{"id":"00000000-0000-4000-8000-000000000001","tenant_id":"00000000-0000-4000-8000-000000000002","invitation":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","label":"Dispatch tablet"}
```

Gateway returns HTTP 201 with `id`, `state: "pending"`, `fingerprint` and
`scopes` for the owner logistics connection. The fingerprint is lowercase SHA-256 hex of the DER
public key. Core should display the full fingerprint computed locally. The
owner compares it with the fingerprint shown in Settings and approves that
exact key. Any owner with an active session for that company can decide.
Approval leaves a device pending claim until the original five-minute
deadline. The owner can reject a pending request or cancel an invitation
before claim, including after approval.

### Claim and renew

POST `claim` using the same key and signed payload with `id`, `tenant_id`
and `invitation` from registration. Replace the operation line in the
signature input with `claim`. A successful HTTP 201 looks like:

```json
{"id":"00000000-0000-4000-8000-000000000001","tenant_id":"00000000-0000-4000-8000-000000000002","session":"BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB","expires_at":"2026-12-03T12:17:00.000Z","role":"owner","scopes":["read","shipments","admin","publish","simulate"]}
```

The 15-minute session is bound to the installation key and company grant.
Store grant metadata and session in existing SecureStore and keep the signing
key non-exportable in Android Keystore. Namespace cached data by trusted
origin, tenant and grant ID. Keep the invitation secret only until claim or
expiry. Never back up or log credentials, pending envelopes or private keys.

POST `renew` with a signed payload containing just `id` and `tenant_id`.
It returns HTTP 200 with the claim response shape and rotates the single
session for that grant. Use one in-flight renewal per grant. Renew can recover
a lost claim response after the device has attempted claim. It also works after
session expiry. A request to another tenant, origin or with another key cannot
renew. Once revoked, the grant rejects reads, writes and renewals.

### Make a logistics request

Use existing Gateway paths, methods, query parameters, request bodies and
responses. Send the following headers on each request. Do not attach cookies,
`Origin` or `Authorization`. If the endpoint takes JSON, serialize the body
once and hash the exact bytes transmitted with `Content-Type: application/json`.
Hash the empty byte string when there is no body.

| Header | Value |
| --- | --- |
| `X-Trackium-Core-Id` | Grant UUID from claim |
| `X-Trackium-Core-Tenant` | Tenant UUID from claim |
| `X-Trackium-Core-Session` | Opaque session from claim or renewal |
| `X-Trackium-Core-Key` | Installation SPKI in unpadded base64url |
| `X-Trackium-Core-Nonce` | Fresh UUIDv4 for this HTTP attempt |
| `X-Trackium-Core-Time` | Unix epoch milliseconds as decimal digits |
| `X-Trackium-Core-Signature` | DER ECDSA signature in unpadded base64url |

To sign, first join the six lines below with LF and no trailing LF. Use
lowercase UUIDs and lowercase hex SHA-256 over the UTF-8 session string and
exact body bytes. Sign the raw origin-form target as sent over HTTP, including
the encoded path and query string in their original order.

```text
00000000-0000-4000-8000-000000000001
00000000-0000-4000-8000-000000000002
<sha256 hex of the session string>
GET
/v1/shipments?limit=20
e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
```

Use the UTF-8 result as the payload of the six-line signing format above,
with operation `request`, the v2 audience and the nonce and timestamp sent in
the headers. Send only the signature in its header. For the example above,
the normal Gateway response is HTTP 200 with
`{"shipments":[],"next_cursor":null}` when the company has no shipments.

| Workflow | Existing Gateway routes |
| --- | --- |
| Session and features | `GET /v1/session` |
| Shipment creation and editing | `POST /v1/shipments`, `PATCH /v1/shipments/{id}` |
| Lifecycle | `POST /v1/shipments/{id}/transitions`, `/workspace/{archive,restore,delete}` |
| Assignments, checkpoint reports and manual completion | `/v1/shipments/{id}/{assignments,operations,completion}` |
| Routing | `/v1/geocoding`, `/v1/routes/calculate`, `/v1/shipments/{id}/road-routes` and revision approval/activation |
| Devices and observations | `/v1/devices`, `/v1/devices/{id}/{location,diagnostics,radio-positions,lab-history,events,status}`, `GET /v1/aovx/devices` |
| Owner enrollment and management | `POST /v1/account/{device,rename-device,activate-device,aovx-enroll}` |
| History and evidence | `/v1/shipments/{id}/{events,evidence-timeline,proofs}`, `/v1/proofs/{id}` and evidence bundle/verification |
| Publication | `/v1/proof-publisher`, publisher policy/preflight/event approval, proof local job/checkpoint/result, configured Integritas workflow |
| Other configured logistics workflows | `/v1/notifications`, `/v1/simulated-devices`, `/v1/simulations` and shipment simulations |

Use the same validation rules and feature flags as other Gateway clients.
Owner workflows retain the approving account as the business audit actor.
Independent receipt confirmation still requires a different actor. AOVX
enrollment still checks company approval and hardware ownership, and GNSS
and radio observations keep their existing source and freshness fields.
Browser sign-in, membership administration, company switching, raw tracker
custody provisioning, fixture injection and operator/internal endpoints remain
outside the installation credential's authority.

Publication routes retain Gateway's configured mode, publisher policy,
approval budgets and evidence checks. Core authorizes wallet work locally
through the existing publication workflow. This credential gives Gateway
zero authority over seed material, wallet signing or embedded node lifecycle.

For an example write, use `POST /v1/shipments` with its standard JSON body:

```json
{"request_id":"00000000-0000-4000-8000-000000000004","name":"Example shipment","device_id":"00000000-0000-4000-8000-000000000005","route":[{"name":"Origin","latitude":50,"longitude":30},{"name":"Destination","latitude":51,"longitude":30}],"conditions":{"temperature_min_c":0,"temperature_max_c":8}}
```

The registered device must belong to the same tenant. Successful creation
returns HTTP 201 with the normal Cargo shipment record, including its ID,
draft status and event sequence. Preserve the same operation idempotency key
for a retry and sign each HTTP attempt with a fresh nonce. For operations
without idempotency keys, check the resulting state before retrying an
ambiguous write.

### Disconnect

Send a signed `DELETE /v1/session` with an empty body using the current
installation session. HTTP 200 with `{"revoked":true}` confirms that Gateway
revoked the company grant and cleared its session. The owner can see the
revocation in Settings. Clear the grant and tenant cache locally. Reconnection
requires a fresh invitation and approval. A repeated request with a revoked
session returns HTTP 401. After a lost response, a signed renewal can confirm
whether access still works. If renewal succeeds, retry logout with the new
session.

### Errors, retries and concurrency

Errors are JSON objects with an `error` string. Client logic should use status
codes and the operation context.

| Status | Core behavior |
| --- | --- |
| 400, 415 | Correct the request format before retrying. |
| 401 | Check key, trusted origin and clock during pairing. After connection, renew once. If reauthorization fails, remove access and invalidate cached company data. |
| 403 | The requested operation or resource is unavailable for this grant. |
| 404 | Feature or resource unavailable. Check session status independently before discarding company access. |
| 409 | Inspect means the invitation is unusable. Register means the request was already used or the invitation is unavailable. Claim may still be awaiting approval, may have expired, or may have been cancelled or used. |
| 429, 5xx, timeout | Back off with jitter and send a freshly signed envelope with a new nonce. For 429, wait the supplied Retry-After or at least one minute. |

Back off claim attempts while awaiting owner approval and end pairing at the
inspection deadline. After a lost registration response, keep the local
fingerprint visible and let the owner check for a pending request. After a
lost claim response, try signed renewal before prompting for a new invitation.
Any replacement key needs a new approval. A different installation cannot take
over an invitation even if it can scan the same QR.

Verified nonces are single-use for at least the signature freshness window,
including failed transitions. Registration and claim serialize on the invitation
row. Claim creates one durable grant and a PostgreSQL partial unique index
prevents duplicate active grants for an installation key within a company and Gateway origin.
Revocation serializes with claim and renewal and blocks new requests.
A request already admitted may still finish. Workflows that recheck the actor
inside their transaction use the grant and membership as their principal.
Owner pairing mutations recheck active company membership and the web session
inside the tenant transaction. The ledger records lifecycle changes and
owner actor IDs. Expiry derives from the stored deadline. Audits contain
invitation IDs and actions, with secrets and signatures excluded.

Offline company data cannot prove current authorization. Show it as offline,
subject to the session deadline and local consent. On revocation, denial,
company switch, expiry without reauthorization, or unpair, stop presenting
the affected cache as authorized and clear its access state. Keep Core's
local node and wallet usable during all of these conditions.

## PR 3 integration checklist

- Scan and validate the QR, enforce trusted HTTPS origins and show inspection metadata.
- Collect local consent, show the installation fingerprint, and handle pending approval.
- Sign registration, claim, renewal and standard Gateway logistics requests with the existing installation key.
- Store grants and sessions locally and handle revocation, reconnect and stale caches.
- Verify the flow on a physical Android device. Gateway integration and Chromium
  tests exercise the protocol using disposable P-256 keys and do not require Android.

## Company-side screenshots

Captured in Chromium against a disposable PostgreSQL Gateway. The QR codes
were generated for the local `gateway.example.test` fixture and retired during
the test.

- [360 px · Invitation and validity](core-pairing-screenshots/core-pairing-360.png)
- [390 px · Invitation and validity](core-pairing-screenshots/core-pairing-390.png)
- [1440 px · Pending installation review](core-pairing-screenshots/core-pairing-1440.png)
