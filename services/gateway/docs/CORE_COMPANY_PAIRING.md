# Core company pairing v1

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
Reads use an explicit shipment allowlist with existing Viewer projections.
The grant remains revocable independently of session expiration.

QR trust comes from an independently trusted canonical HTTPS origin and normal
certificate and hostname validation. The QR itself is untrusted input. Company
identity shown for consent comes from Gateway. Matching fingerprints over an
independent channel protects against an intercepted invitation being registered
by another device. No wallet or node data crosses the pairing boundary.

## Deploy and roll back

Migration 028 adds the invitation/grant ledger and its audit table. Gateway's
existing checksum migration runner applies it in a transaction. Enable
`CORE_COMPANY_PAIRING_ENABLED=true` on a customer workspace with
`ENABLE_WEB_WORKSPACE=true`, customer accounts configured, and the canonical
HTTPS `PUBLIC_ORIGIN`. The feature defaults off and excludes demo/pilot
accounts. Keep the public host at the TLS edge and configure reverse proxies
and observability tooling to omit request and response bodies for the pairing
endpoints. Gateway responds with `Cache-Control: no-store`.

Turn off the flag to disable issuance and all QR grant access immediately.
Preserve the tables and audit history during rollback. Re-enabling restores
unrevoked grants on the same origin. A public-origin change requires pairing
again and a controlled administrative review of old-origin grants before
restoring that origin.

## Android integration contract

The scanner receives a UTF-8 JSON object. Require this exact type and version
and reject unknown versions. The example identifiers throughout this guide
are disposable placeholders.

```json
{"type":"trackium-core-company","version":1,"origin":"https://gateway.example.test","invitation":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}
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

All Core operations are JSON POSTs at `/v1/core-company/{operation}`.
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
{"id":"00000000-0000-4000-8000-000000000001","tenant_id":"00000000-0000-4000-8000-000000000002","company_name":"Example Logistics","expires_at":"2026-12-03T12:05:00.000Z","origin":"https://gateway.example.test","audience":"trackium:core-company:v1:https://gateway.example.test","scopes":["read"]}
```

Validate returned origin, audience, scopes and expiration. Show the company,
the trusted host, and access to shipment and event summaries. Require affirmative
local consent before registration. The owner generates the invitation in
Settings with a five-minute deadline measured by Gateway. An open invitation
can be inspected repeatedly until registration, revocation of the invitation,
or expiry. Gateway derives company and authorization from the invitation row.

### Register the installation

Use the installation's locally generated Android Keystore P-256 key.
Reuse the existing Core installation key where available. The signature
algorithm is `SHA256withECDSA` with the DER signature from the Android provider.

All operations below this point include this outer envelope:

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
trackium:core-company:v1:https://gateway.example.test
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
`scopes: ["read"]`. The fingerprint is lowercase SHA-256 hex of the DER
public key. Core should display the full fingerprint computed locally. The
owner compares it with the fingerprint shown in Settings and approves that
exact key. Any owner with an active session for that company can decide.
Approval leaves a device pending claim until the original five-minute
deadline. The owner can reject a pending request or cancel an invitation
before claim, including after approval.

### Claim, read and renew

POST `claim` using the same key and signed payload with `id`, `tenant_id`
and `invitation` from registration. Replace the operation line in the
signature input with `claim`. A successful HTTP 201 looks like:

```json
{"id":"00000000-0000-4000-8000-000000000001","tenant_id":"00000000-0000-4000-8000-000000000002","session":"BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB","expires_at":"2026-12-03T12:17:00.000Z","scopes":["read"]}
```

Use the signed `read` operation with a payload such as:

```json
{"id":"00000000-0000-4000-8000-000000000001","tenant_id":"00000000-0000-4000-8000-000000000002","session":"BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB","resource":"shipments","limit":20}
```

| Resource | Additional fields | HTTP 200 response |
| --- | --- | --- |
| `shipments` | Optional `limit` and UUID `cursor` | `{ "shipments": [], "next_cursor": null }` with Viewer shipment summaries |
| `shipment` | `shipment_id` UUID | Viewer shipment summary, including Viewer checkpoints |
| `events` | `shipment_id` UUID, optional nonnegative integer `after` and `limit` | `{ "events": [], "next_after": 0 }` with Viewer event summaries |

The default limit is 50 and the accepted range is 1–100. The scope is restricted
to those reads. It excludes raw observations, device locations, shipment
changes, proofs publishing, company administration and finances. The Gateway
grant has no authority over installation identity, wallet signing, seed
material, transactions, or the embedded node lifecycle.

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
renew. Once revoked, the grant rejects both reads and renewals.

### Errors, retries and concurrency

Errors are JSON objects with an `error` string. Client logic should use status
codes and the operation context.

| Status | Core behavior |
| --- | --- |
| 400, 415 | Correct the request format before retrying. |
| 401 | Check key, trusted origin and clock during pairing. After connection, renew once. If reauthorization fails, remove access and invalidate cached company data. |
| 403 | The requested operation or resource is unavailable for this grant. |
| 404 | Feature or resource unavailable. Lost access to a feature invalidates current company access. |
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
Reads hold the same row lock during data access. Revocation serializes with
claim, renew and read, so only reads authorized before revocation can already
be in flight. Owner mutations recheck active company membership and the
session in the tenant transaction. The ledger records lifecycle changes and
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
- Sign registration, claim, renewal and read requests with the existing installation key.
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
