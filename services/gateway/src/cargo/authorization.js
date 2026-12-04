import { ApiError } from '../telemetry/schema.js';

const fieldRoles = ['driver', 'warehouse'];

export const isFieldRole = role => fieldRoles.includes(role);
export const customerScopes = role =>
  ['owner', 'admin', 'dispatcher'].includes(role) ? ['read', 'shipments'] :
    role === 'viewer' ? ['read'] : [];

export const isCustomerSession = identity =>
  identity.customer === true && ['session','core-company'].includes(identity.kind);

export const coreCompanyScopes = Object.freeze([...customerScopes('owner'),'admin','publish','simulate']);

// Shared by admission, renewal and operations that recheck the actor in a
// transaction. The approving owner must still be verified and hold that role.
export async function currentCoreCompanyPrincipal(db, id, tenant, lock = false) {
  const {rows:[principal]} = await db.query(
    `SELECT i.*,m.assignment_epoch,i.session_expires_at>clock_timestamp() AS session_live,
       (d.account_id IS NOT NULL) AS demo,
       (d.enabled AND COALESCE(p.active,false) AND p.tenant_id=i.tenant_id) AS pilot,
       EXISTS (SELECT 1 FROM customer_aovx_approvals x WHERE x.tenant_id=i.tenant_id) AS can_enroll_aovx
     FROM core_company_invitations i
     JOIN customer_members m ON m.tenant_id=i.tenant_id AND m.account_id=i.approved_account_id
     JOIN customer_accounts a ON a.id=m.account_id
     LEFT JOIN customer_demo d ON d.account_id=a.id
     LEFT JOIN customer_demo_pilot p ON p.account_id=d.account_id
     WHERE i.id=$1 AND i.tenant_id=$2 AND m.role='owner' AND a.verified_at IS NOT NULL
       AND i.approval_membership_epoch=m.assignment_epoch
       AND (d.account_id IS NULL OR
            (d.enabled AND p.active AND p.tenant_id=i.tenant_id
             AND i.created_at>=p.changed_at))
     ${lock ? 'FOR SHARE OF i,m,a' : ''}`, [id,tenant]);
  return principal;
}

export function authorizeAssignmentOperation(identity, operation, enabled, hasBearer) {
  const manager = ['owner', 'admin'].includes(identity.role);
  const permitted = operation === 'manage' ? manager : operation === 'read' && isFieldRole(identity.role);
  if (!enabled || hasBearer || identity.demo || !isCustomerSession(identity) || !identity.tenant_id || !identity.account_id || !permitted)
    throw new ApiError(404, 'not found');
}

// Protect existing endpoints with an allowlist. Field roles have no legacy scopes.
export function confineFieldSession(identity, path, method) {
  if (!identity.customer || !isFieldRole(identity.role)) return;
  if (path === '/v1/session' && ['GET', 'DELETE'].includes(method)) return;
  if (method === 'GET' && /^\/v1\/field\/assignments(?:\/[^/]+)?$/.test(path)) return;
  throw new ApiError(404, 'not found');
}

export async function lockCustomerPrincipal(db, identity) {
  return currentCustomerPrincipal(db,identity,true);
}

export async function currentCustomerPrincipal(db,identity,lock = false) {
  if (identity.kind === 'core-company') {
    const principal = await currentCoreCompanyPrincipal(db,identity.id,identity.tenant_id,lock);
    if (principal?.state !== 'claimed' || principal.approved_account_id !== identity.account_id ||
        !principal.session_live)
      throw new ApiError(401,'Core installation authorization failed');
    return principal;
  }
  const { rows: [membership] } = await db.query(
    `SELECT m.assignment_epoch FROM customer_sessions s JOIN customer_members m
       ON m.account_id=s.account_id AND m.tenant_id=s.tenant_id
       JOIN customer_accounts a ON a.id=s.account_id
       WHERE s.id=$1 AND s.tenant_id=$2 AND s.account_id=$3 AND m.role=$4
         AND s.expires_at>clock_timestamp() AND a.verified_at IS NOT NULL
       ${lock ? 'FOR SHARE OF s,m,a' : ''}`,
    [identity.id, identity.tenant_id, identity.account_id, identity.role]);
  if (!membership) throw new ApiError(404, 'not found');
  return membership;
}

export function authorizeShipmentOperations(identity, method, enabled, hasBearer, { viewerRead = false } = {}) {
  if (!enabled || hasBearer || identity.demo || !isCustomerSession(identity) || !identity.tenant_id || !identity.account_id ||
      !['owner','admin','dispatcher',...(viewerRead && method === 'GET' ? ['viewer'] : [])].includes(identity.role))
    throw new ApiError(404, 'not found');
  if (!['GET','POST'].includes(method)) throw new ApiError(405, 'method not allowed');
}

export function authorizeOperationalDecision(identity) {
  if (!['owner','admin'].includes(identity.role))
    throw new ApiError(403, 'Operational review permission required');
}
