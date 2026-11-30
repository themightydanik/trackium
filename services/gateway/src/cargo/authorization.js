import { ApiError } from '../telemetry/schema.js';

const fieldRoles = ['driver', 'warehouse'];

export const isFieldRole = role => fieldRoles.includes(role);
export const customerScopes = role =>
  ['owner', 'admin', 'dispatcher'].includes(role) ? ['read', 'shipments'] :
    role === 'viewer' ? ['read'] : [];

export function authorizeAssignmentOperation(identity, operation, enabled, hasBearer) {
  const manager = ['owner', 'admin'].includes(identity.role);
  const permitted = operation === 'manage' ? manager : operation === 'read' && isFieldRole(identity.role);
  if (!enabled || hasBearer || identity.demo || identity.kind !== 'session' ||
      !identity.customer || !identity.tenant_id || !identity.account_id || !permitted)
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
  if (!enabled || hasBearer || identity.demo || identity.kind !== 'session' ||
      !identity.customer || !identity.tenant_id || !identity.account_id ||
      !['owner','admin','dispatcher',...(viewerRead && method === 'GET' ? ['viewer'] : [])].includes(identity.role))
    throw new ApiError(404, 'not found');
  if (!['GET','POST'].includes(method)) throw new ApiError(405, 'method not allowed');
}

export function authorizeOperationalDecision(identity) {
  if (!['owner','admin'].includes(identity.role))
    throw new ApiError(403, 'Operational review permission required');
}
