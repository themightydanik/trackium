# Trackium A7.1a — Authorization and assignment foundation

## Baseline and activation

Trackium main remained at `0909c32` from the accepted A7.0 audit when this branch was created. The canonical Core Android main was `dd8c938`. The A6.2 Cargo/B3 workspace and existing membership/session contracts remain in use.

`LITE_FIELD_ASSIGNMENTS_ENABLED` defaults to false. It is an additional gate on the new APIs. Field roles are fail-closed in existing APIs even with the flag off. Existing account authentication and non-demo customer browser sessions are required. This stage adds no field invitation path or workspace UI. Only provision field memberships in an isolated, explicitly authorized environment using the reviewed operator process. Existing owner/admin membership management can remove or reclassify a field member to an existing role. That is an actual permission change.

## Endpoint coverage

| Surface | Driver | Warehouse | Other principals |
|---|---|---|---|
| `GET /v1/field/assignments[/:id]` | Active driver assignment, shipment ID/name/status | Active warehouse assignment, shipment ID/name/status, exact assigned checkpoint ID/name and task | 404 for Owner/Admin/Dispatcher/Viewer, demo, pairing, native and API bearer |
| `GET /v1/shipments/:id/assignments` | 404 | 404 | Non-demo customer Owner/Admin only, same tenant; paginated history includes revoked records |
| `POST /v1/shipments/:id/assignments` | 404 | 404 | Same management gate + browser CSRF. Target member and category must match, shipment must be visible and any warehouse checkpoint must belong to it |
| `DELETE /v1/shipments/:id/assignments/:grantId` | 404 | 404 | Same management gate + browser CSRF. Tenant, shipment and grant are checked; repeated revocation returns the original timestamp/actor |
| Cargo list, details, checkpoints, lifecycle, archive, counts | 404, including direct ID | 404, including direct ID | Existing rules |
| B3 previews, nested revisions/detail/compare/active/propose/approve/activate; geocoding | 404 | 404 | Existing rules |
| Cargo events/operations, telemetry/diagnostics, proofs and bundles (including Integritas), notifications and API exports | 404 | 404 | Existing rules and device/proof gates |
| Browser session and self-service account | Session read/logout, login/reset, switch to an actual membership, accept an authorized invite | Same | Existing rules. No user, device or tenant admin actions are granted to field roles |
| Core device link and native/API/pairing credentials | Field sessions gain no separate credential or tracker authority | Same | Existing separately authenticated Core/hardware/operator paths remain independent |

Driver scope in this PR provides a minimal manifest and direct lookup **by assignment ID**. Full shipment details, checkpoint coordinates, B3 reads, events, proofs and exports require separate scoped contracts. The field manifest has no total count. Server predicates restrict rows before LIMIT and cursor calculation. IDs from a different tenant, another assignee, missing/revoked grants or replaced checkpoints return the same 404 at direct lookup. Cursors are ordering positions, not credentials. Shipment archive/delete suppresses field results. A successful archive also revokes every still-unrevoked grant for that tenant and shipment, including scheduled and expired grants. Restore closes any remaining grants from older Gateway builds. Restoring a shipment requires an explicit new assignment to grant field access. The Cargo archive and restore endpoints retain the same permissions, statuses and receipt behavior.

## Storage and concurrent access

Migration 022 extends the membership role constraint and adds a UUID epoch that rotates on role changes. Removing/recreating membership generates a new epoch. Grants tied to an earlier epoch remain historical and cannot authorize access, even if the old role is granted again. The new table records the tenant and shipment composite foreign key, account and epoch, category, validity window, optional checkpoint/task pair, creation actor/time and explicit revocation actor/time. Driver grants are shipment-wide. Warehouse grants are limited to one existing checkpoint and one of pickup/receiving. Multiple operators can be assigned independently. The tracker association is unaffected.

Creation checks membership and any checkpoint in the shipment transaction. A warehouse grant uses a live composite checkpoint join when read. This preserves legacy Draft checkpoint replacement without a restrictive foreign key or cascading deletion of assignment history. Membership/actor references are retained in the audit row even when membership is withdrawn. The tenant advisory lock serializes assignment reads, creation and revocation with other Cargo tenant transactions. Session, account and role are revalidated under row locks inside that boundary. A read ordered before revocation can finish with its authorized snapshot; subsequent reads cease to authorize the grant. The authorization layer grants only `read, shipments` for known pre-existing planning roles, `read` for Viewer and no legacy scopes for field roles. Customer Admin gains no system `admin`.

Archive and restore close grants in the same tenant-locked transaction as the workspace update and its audit receipt, even when the feature flag is off. Grant rows retain their original assignment and creation metadata. Previously revoked grants keep their original revocation timestamp and actor. The operator who archives (or restores a legacy archive) is recorded as the revocation actor. Replaying an old workspace request returns its receipt without touching assignments created later.

## Rollout and rollback

1. Apply migration with the updated Gateway and leave the flag disabled. The migration adds schema and validates the existing membership constraint without changing Cargo, B3, telemetry, checkpoints, historical hashes or commitments. Consider the lock and column initialization on `customer_members` when scheduling.
2. Use an isolated tenant and purpose-made accounts for review. Gate activation on the Gateway/PostgreSQL test matrix. Existing routes should retain their role responses.
3. First rollback option is to disable the feature on this Gateway. It preserves stored audit rows and continues to deny the broad APIs to field roles.
4. For a rollback to an earlier A7.1a build that lacks archive invalidation, keep field access disabled. Before re-enabling, reconcile grants on shipments archived or restored during the rollback against the workspace audit. Reauthorize operators explicitly. Existing revocations survive rollback.
5. **Before reverting to a pre-A7.1a binary**, freeze field membership provisioning and remove all `driver`/`warehouse` memberships and invalidate their sessions across replicas. Confirm that no field role remains. Old binaries map non-Viewer membership roles to broad scopes. Keep the additive schema and assignment history, or roll back only to a build that also rejects unknown/field roles. Do not drop the assignment table or edit migration checksums as a routine rollback.

## Verification and A7.1b prerequisites

`services/gateway/test/assignments.integration.js` exercises actual HTTP, migrations and PostgreSQL with separate tenants and sessions. It checks role compatibility, missing and inactive grants, exact task projection, pagination after scoping, direct endpoint denials, CSRF, credential separation, concurrent revocation, epoch rotation and tenant switching. It also checks archive and restore for multiple operators, legacy archives, rejection of stale requests, durable revocation and explicit reassignment. The broader Gateway suite covers legacy Cargo, B3, device, demo and proofs contracts.

Before manual operations, agree on assigned checkpoint visibility and stability, then design command-level permissions, actor/provenance and evidence, expected version and receipt behavior and conflict handling. Complete scoped route, event, telemetry, proof and export contracts separately before enabling those actions for field users. No changes to checkpoint commands, lifecycle, GPS, proofs, workspaces or role preview are included.
