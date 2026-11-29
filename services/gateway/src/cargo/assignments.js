import { randomUUID } from 'node:crypto';
import { ApiError, invalid, object, timestamp, uuid } from '../telemetry/schema.js';
import { lockAssignmentPrincipal } from './authorization.js';
import { transaction } from './shared.js';

const missing = () => new ApiError(404, 'not found');
const fields = 'id,shipment_id,account_id,category,checkpoint_id,task,valid_from,valid_until,created_at,created_by,revoked_at,revoked_by';
const visibleShipment = 's.archived_at IS NULL AND s.deleted_at IS NULL';

export function createAssignments(pool) {
  const scoped = (identity, work) => transaction(pool, identity.tenant_id, async db =>
    work(db, await lockAssignmentPrincipal(db, identity)));

  return {
    read(identity, { id = null, cursor = null, limit = 50 } = {}) {
      return scoped(identity, async (db, membership) => {
        // The join removes grants to replaced checkpoints. Scope before LIMIT.
        const { rows } = await db.query(
          `SELECT g.id,g.shipment_id,s.name AS shipment_name,s.status AS shipment_status,
                  g.category,g.checkpoint_id,c.name AS checkpoint_name,g.task
           FROM cargo_shipment_assignments g
           JOIN cargo_shipments s ON s.tenant_id=g.tenant_id AND s.id=g.shipment_id
           LEFT JOIN cargo_checkpoints c ON c.tenant_id=g.tenant_id
             AND c.shipment_id=g.shipment_id AND c.id=g.checkpoint_id
           WHERE g.tenant_id=$1 AND g.account_id=$2 AND g.assignment_epoch=$3 AND g.category=$4
             AND g.revoked_at IS NULL AND g.valid_from<=statement_timestamp()
             AND (g.valid_until IS NULL OR g.valid_until>statement_timestamp())
             AND ${visibleShipment} AND (g.checkpoint_id IS NULL OR c.id IS NOT NULL)
             AND ($5::uuid IS NULL OR g.id=$5) AND ($6::uuid IS NULL OR g.id>$6)
           ORDER BY g.id LIMIT $7`,
          [identity.tenant_id, identity.account_id, membership.assignment_epoch, identity.role,
            id, cursor, limit + 1]);
        if (id) {
          if (!rows.length) throw missing();
          return rows[0];
        }
        const assignments = rows.slice(0, limit);
        return { assignments, next_cursor: rows.length > limit ? assignments.at(-1).id : null };
      });
    },

    list(identity, shipmentId, { cursor, limit }) {
      return scoped(identity, async db => {
        const keys = [identity.tenant_id, shipmentId];
        const result = await db.query(
          'SELECT 1 FROM cargo_shipments WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL', keys);
        if (!result.rowCount) throw missing();
        const { rows } = await db.query(
          `SELECT ${fields} FROM cargo_shipment_assignments
           WHERE tenant_id=$1 AND shipment_id=$2 AND ($3::uuid IS NULL OR id>$3)
           ORDER BY id LIMIT $4`, [...keys,cursor,limit + 1]);
        const assignments = rows.slice(0, limit);
        return { assignments, next_cursor: rows.length > limit ? assignments.at(-1).id : null };
      });
    },

    create(identity, shipmentId, input) {
      object(input, ['account_id','category','checkpoint_id','task','valid_from','valid_until']);
      const account = uuid(input.account_id);
      const { category } = input;
      if (!['driver','warehouse'].includes(category)) invalid('invalid assignment category');
      const checkpoint = category === 'warehouse' ? uuid(input.checkpoint_id) : null;
      const task = input.task ?? null;
      if (category === 'warehouse' ? !['pickup','receiving'].includes(task) : input.checkpoint_id != null || task !== null)
        invalid('invalid assignment task');
      const start = input.valid_from === undefined ? null : timestamp(input.valid_from);
      const end = input.valid_until === undefined ? null : timestamp(input.valid_until);
      return scoped(identity, async db => {
        const { rows: [target] } = await db.query(
          `SELECT m.assignment_epoch FROM customer_members m
           JOIN cargo_shipments s ON s.tenant_id=m.tenant_id AND s.id=$2
           WHERE m.tenant_id=$1 AND m.account_id=$3 AND m.role=$4 AND ${visibleShipment}
             AND ($5::uuid IS NULL OR EXISTS (SELECT 1 FROM cargo_checkpoints c
               WHERE c.tenant_id=s.tenant_id AND c.shipment_id=s.id AND c.id=$5))
           FOR SHARE OF m,s`, [identity.tenant_id, shipmentId, account, category, checkpoint]);
        if (!target) throw missing();
        const { rows: [assignment] } = await db.query(
          `INSERT INTO cargo_shipment_assignments
             (id,tenant_id,shipment_id,account_id,assignment_epoch,category,checkpoint_id,task,valid_from,valid_until,created_at,created_by)
           SELECT $1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9::timestamptz,statement_timestamp()),$10::timestamptz,statement_timestamp(),$11
           WHERE $10::timestamptz IS NULL OR $10::timestamptz>GREATEST(statement_timestamp(),$9::timestamptz)
           RETURNING ${fields}`,
          [randomUUID(),identity.tenant_id,shipmentId,account,target.assignment_epoch,category,checkpoint,task,start,end,identity.account_id]);
        if (!assignment) invalid('invalid assignment validity');
        return assignment;
      });
    },

    revoke(identity, shipmentId, id) {
      return scoped(identity, async db => {
        const { rows: [record] } = await db.query(
          `UPDATE cargo_shipment_assignments SET revoked_at=COALESCE(revoked_at,statement_timestamp()),
             revoked_by=COALESCE(revoked_by,$4)
           WHERE tenant_id=$1 AND shipment_id=$2 AND id=$3 RETURNING ${fields}`,
          [identity.tenant_id,shipmentId,id,identity.account_id]);
        if (!record) throw missing();
        return record;
      });
    }
  };
}
