import { randomUUID } from 'node:crypto';
import { ApiError, canonicalize, invalid, object, text, timestamp, uuid } from '../telemetry/schema.js';
import { authorizeOperationalDecision, lockCustomerPrincipal } from './authorization.js';
import { expectedCargoSequence, hash, transaction } from './shared.js';

const reportKinds = ['arrival','departure','handoff','issue'];
const decisionKinds = ['review','confirm_receipt','invalidate'];
const reasons = ['checkpoint_activity','handoff','delay','damage','access','discrepancy','correction','other'];
const eventFields = `id,shipment_id,version,expected_version,request_id,actor_account_id,
  actor_membership_epoch,actor_role,source,kind,outcome,occurred_at,received_at,
  checkpoint,report_id,reason,note,review_flags,expected_cargo_sequence`;
const missing = () => new ApiError(404, 'not found');
const conflict = message => new ApiError(409, message);

export function parseOperationalCommand(input) {
  object(input, ['kind','request_id','expected_version','occurred_at','checkpoint_id','report_id',
    'reason','note','decision','expected_cargo_sequence']);
  const { kind, expected_version: version, reason } = input;
  const decision = decisionKinds.includes(kind);
  if (!decision && !reportKinds.includes(kind)) invalid('invalid operational command');
  if (!Number.isSafeInteger(version) || version < 0 || version >= 2147483647)
    invalid('invalid operational version');
  if (!reasons.includes(reason)) invalid('invalid operational reason');
  if (decision ? input.checkpoint_id !== undefined :
      input.report_id !== undefined || input.decision !== undefined)
    invalid('invalid operational target');
  if (kind === 'review' ? !['accept','reject','resolve'].includes(input.decision) :
      input.decision !== undefined) invalid('invalid review decision');
  const note = input.note === undefined ? null : text(input.note,1000).trim();
  if (['other','correction'].includes(reason) && !note) invalid('reason requires a note');
  if (kind === 'invalidate' && (reason !== 'correction' || input.expected_cargo_sequence === undefined))
    invalid('invalidation requires a correction reason and expected Cargo sequence');
  if (input.expected_cargo_sequence !== undefined && !['invalidate','review'].includes(kind))
    invalid('unexpected Cargo sequence');
  return {
    ...(input.expected_cargo_sequence !== undefined && {
      cargoSequence:expectedCargoSequence(input.expected_cargo_sequence)
    }),
    kind, version, reason, note, decision: input.decision ?? null,
    requestId: uuid(input.request_id), occurredAt: timestamp(input.occurred_at),
    reportId: decision ? uuid(input.report_id) : null,
    checkpointId: decision || (kind === 'issue' && input.checkpoint_id === undefined) ?
      null : uuid(input.checkpoint_id)
  };
}

function prerequisites(kind, checkpoint, points, projection, occurredAt) {
  if (kind === 'issue') return [];
  const here = projection.checkpoints[checkpoint.id] ?? {};
  const prior = points[checkpoint.ordinal - 1];
  const final = checkpoint.ordinal === points.length - 1;
  const flags = [];
  if ((kind === 'handoff' && !final) || (kind === 'departure' && final))
    flags.push('wrong_checkpoint_kind');
  if (here[kind]) flags.push('already_accepted');
  const previous = kind === 'arrival' ?
    (prior && projection.checkpoints[prior.id]?.departure) : here.arrival;
  if (!previous && (kind !== 'arrival' || prior)) flags.push('missing_prerequisite');
  if (previous && occurredAt < previous.occurred_at) flags.push('occurrence_precedes_prerequisite');
  return flags;
}

export async function operationalHead(db,keys) {
  const {rows:[head]} = await db.query(
    `SELECT version,projection FROM cargo_operational_events WHERE tenant_id=$1 AND shipment_id=$2
     ORDER BY version DESC LIMIT 1`,keys);
  return head ?? {version:0,projection:{checkpoints:{},pending_reports:0,open_issues:0}};
}

function invalidateAccepted(projection, points, decisionId, invalidationId) {
  const steps = points.flatMap((point,i) => ['arrival',i === points.length-1 ? 'handoff' : 'departure']
    .map(step => ({point,step,record:projection.checkpoints[point.id]?.[step]})));
  const first = steps.findIndex(({record}) => record?.decision_id === decisionId);
  if (first < 0) throw conflict('Decision is no longer current');
  projection.requires_review ??= {};
  for (const {point,step,record} of steps.slice(first)) {
    if (!record) continue;
    projection.requires_review[point.id] ??= {};
    projection.requires_review[point.id][step] = {...record,invalidation_id:invalidationId};
    delete projection.checkpoints[point.id][step];
  }
  return steps[first].point;
}

export function createShipmentOperations(pool) {
  const scoped = (identity, shipmentId, work) => transaction(pool,identity.tenant_id,async db => {
    const member = await lockCustomerPrincipal(db,identity);
    const keys = [identity.tenant_id, shipmentId];
    const { rows: [shipment] } = await db.query(
      'SELECT status,archived_at,event_sequence FROM cargo_shipments WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL FOR SHARE',
      keys);
    if (!shipment) throw missing();
    return work(db, keys, member, shipment, await operationalHead(db,keys));
  });

  return {
    read(identity, shipmentId, after, limit) {
      return scoped(identity,shipmentId,async (db,keys,_member,_shipment,head) => {
        const { rows } = await db.query(
          `SELECT ${eventFields} FROM cargo_operational_events
           WHERE tenant_id=$1 AND shipment_id=$2 AND version>$3 ORDER BY version LIMIT $4`,
          [...keys,after,limit+1]);
        return { ...head, events: rows.slice(0,limit), next_after: rows.length > limit ? rows[limit-1].version : null };
      });
    },

    submit(identity, shipmentId, command, completionPolicy = false) {
      return scoped(identity,shipmentId,async (db,keys,member,shipment,head) => {
        if (decisionKinds.includes(command.kind)) authorizeOperationalDecision(identity);
        if ((command.kind === 'invalidate' || command.cargoSequence !== undefined) && !completionPolicy)
          throw missing();
        const digest = hash(canonicalize(command));
        const { rows: [receipt] } = await db.query(
          `SELECT ${eventFields},request_digest,projection FROM cargo_operational_events WHERE tenant_id=$1 AND request_id=$2`,
          [identity.tenant_id,command.requestId]);
        if (receipt) {
          const {request_digest,projection,...event} = receipt;
          if (event.shipment_id !== shipmentId || event.actor_account_id !== identity.account_id ||
              event.actor_membership_epoch !== member.assignment_epoch || event.actor_role !== identity.role ||
              request_digest !== digest)
            throw conflict('Operational request ID was already used');
          return { event, version:event.version, outcome:event.outcome, projection, replayed:true };
        }
        const historicalDisposition = completionPolicy && ['delivered','completed','cancelled'].includes(shipment.status) &&
          command.kind === 'review' && ['reject','resolve'].includes(command.decision) && command.cargoSequence !== undefined;
        if (!historicalDisposition && (shipment.status !== 'active' || shipment.archived_at))
          throw conflict('Operational commands require an active shipment');
        if (command.cargoSequence !== undefined && command.cargoSequence !== String(shipment.event_sequence))
          throw conflict('Cargo sequence changed. Refresh before retrying');
        if (command.version !== head.version) throw conflict('Operational version changed. Refresh before retrying');

        const { rows: [{received}] } = await db.query('SELECT clock_timestamp() AS received');
        const reportedTime = Date.parse(command.occurredAt);
        if (reportedTime > received.getTime() + 300000) invalid('occurrence time is too far in the future');
        const { rows: points } = await db.query(
          'SELECT id,ordinal,name FROM cargo_checkpoints WHERE tenant_id=$1 AND shipment_id=$2 ORDER BY ordinal', keys);
        let checkpoint = command.checkpointId ? points.find(point => point.id === command.checkpointId) : null;
        if (command.checkpointId && !checkpoint) throw missing();
        const projection = head.projection;
        const id = randomUUID();
        let outcome = 'pending_review', flags = [];

        if (!command.reportId) {
          flags = prerequisites(command.kind,checkpoint,points,projection,command.occurredAt);
          if (received.getTime() - reportedTime > 86400000) flags.push('late_report');
          projection.pending_reports++;
          if (command.kind === 'issue') projection.open_issues++;
        } else if (command.kind === 'invalidate') {
          const {rows:[target]} = await db.query(
            `SELECT checkpoint,occurred_at FROM cargo_operational_events WHERE tenant_id=$1 AND shipment_id=$2
             AND id=$3 AND outcome='accepted'`,[...keys,command.reportId]);
          if (!target) throw missing();
          if (reportedTime < target.occurred_at.getTime()) throw conflict('Correction precedes the decision');
          invalidateAccepted(projection,points,command.reportId,id);
          checkpoint = target.checkpoint;
          outcome = 'invalidated';
        } else {
          const { rows: [report] } = await db.query(
            `SELECT id,kind,checkpoint,occurred_at,actor_account_id FROM cargo_operational_events
             WHERE tenant_id=$1 AND shipment_id=$2 AND id=$3 AND outcome='pending_review'`,
            [...keys,command.reportId]);
          if (!report) throw missing();
          const prior = await db.query(
            'SELECT 1 FROM cargo_operational_events WHERE tenant_id=$1 AND shipment_id=$2 AND report_id=$3',
            [...keys,report.id]);
          if (prior.rowCount) throw conflict('Operational report already has a decision');
          if (reportedTime < report.occurred_at.getTime()) throw conflict('Decision precedes the report');
          checkpoint = report.checkpoint;

          if (command.kind === 'confirm_receipt') {
            if (report.kind !== 'handoff' || report.actor_account_id === identity.account_id)
              throw conflict('Receipt requires a handoff reported by another account');
            outcome = 'accepted';
          } else if (command.decision === 'reject') {
            outcome = 'rejected';
          } else if (command.decision === 'resolve' && report.kind === 'issue') {
            outcome = 'resolved';
          } else if (command.decision === 'accept' && ['arrival','departure'].includes(report.kind)) {
            outcome = 'accepted';
          } else {
            throw conflict('Decision is incompatible with the report');
          }

          if (outcome === 'accepted') {
            const live = points.find(point => point.id === checkpoint?.id);
            if (!live || prerequisites(report.kind,live,points,projection,report.occurred_at.toISOString()).length)
              throw conflict('Operational prerequisites are not satisfied');
            projection.checkpoints[live.id] ??= {};
            const review = projection.requires_review?.[live.id];
            if (review) {
              delete review[report.kind];
              if (!Object.keys(review).length) delete projection.requires_review[live.id];
            }
            projection.checkpoints[live.id][report.kind] = {
              report_id:report.id, decision_id:id, occurred_at:report.occurred_at.toISOString()
            };
          }
          projection.pending_reports--;
          if (report.kind === 'issue') projection.open_issues--;
        }

        const { rows: [event] } = await db.query(
          `INSERT INTO cargo_operational_events (id,tenant_id,shipment_id,version,expected_version,request_id,
             request_digest,actor_account_id,actor_membership_epoch,actor_role,source,kind,outcome,
             occurred_at,received_at,checkpoint,report_id,reason,note,review_flags,projection,expected_cargo_sequence)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'MANUAL_USER',$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
           RETURNING ${eventFields}`,
          [id,...keys,head.version+1,command.version,command.requestId,digest,identity.account_id,
            member.assignment_epoch,identity.role,command.kind,outcome,command.occurredAt,received,
            checkpoint,command.reportId,command.reason,command.note,flags,projection,command.cargoSequence ?? null]);
        return { event, version:event.version, outcome, projection, replayed:false };
      });
    }
  };
}
