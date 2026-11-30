import { ApiError, canonicalize, invalid, object, text, uuid } from '../telemetry/schema.js';
import { authorizeOperationalDecision, lockCustomerPrincipal } from './authorization.js';
import { operationalHead } from './operations.js';
import { expectedCargoSequence, hash, transaction } from './shared.js';
import { closeShipment, shipment } from './shipments.js';

const methods = ['standard','manual','exceptional'];
const exceptions = ['checkpoint_visits_unconfirmed','checkpoint_unconfirmed','handoff_unconfirmed','unresolved_incident'];
const conflict = message => new ApiError(409,message);

export function parseCompletion(input) {
  object(input,['request_id','expected_cargo_sequence','expected_operational_version','method','reason','exception_category']);
  const {method,expected_operational_version:version} = input;
  if (!methods.includes(method)) invalid('invalid completion method');
  if (method === 'exceptional' ? !exceptions.includes(input.exception_category) : input.exception_category !== undefined)
    invalid('invalid exception category');
  if (!Number.isInteger(version) || version < 0 || version > 2147483647) invalid('invalid operational version');
  return {request_id:uuid(input.request_id),expected_cargo_sequence:expectedCargoSequence(input.expected_cargo_sequence),
    expected_operational_version:version,method,reason:input.reason === undefined && method === 'standard' ?
      null : text(input.reason,1000).trim(),exception_category:input.exception_category ?? null};
}

async function evidence(db, keys, head, row) {
  const {rows:points} = await db.query(
    'SELECT id,ordinal,visited_at FROM cargo_checkpoints WHERE tenant_id=$1 AND shipment_id=$2 ORDER BY ordinal',
    keys);
  const accepted = [], unmet = [];
  if (!points.length) unmet.push({code:'missing_checkpoints'});
  for (const [i,point] of points.entries()) {
    const required = ['arrival',i === points.length-1 ? 'handoff' : 'departure'];
    for (const step of required) {
      const record = head.projection.checkpoints[point.id]?.[step];
      if (record) accepted.push({checkpoint_id:point.id,step,...record});
      else unmet.push({code:'missing_accepted_step',checkpoint_id:point.id,step});
    }
  }
  if (head.projection.pending_reports) unmet.push({code:'pending_reports',count:head.projection.pending_reports});
  if (head.projection.open_issues) unmet.push({code:'open_issues',count:head.projection.open_issues});
  const visitsComplete = points.length > 0 && points.every(point => point.visited_at);
  return {accepted_evidence:accepted,unmet_conditions:unmet,standard_prerequisites_met:visitsComplete,
    checkpoint_visit_basis:visitsComplete ? row.source_trust : 'incomplete',
    telemetry_corroborated:false};
}

export function createShipmentCompletion(pool) {
  const scoped = (identity,id,work) => transaction(pool,identity.tenant_id,async db => {
    const member = await lockCustomerPrincipal(db,identity);
    const row = await shipment(db,identity.tenant_id,id,true);
    return work(db, [identity.tenant_id,id],row,member);
  });
  return {
    read(identity,id) {
      return scoped(identity,id,async (db,keys,row) => {
        const head = await operationalHead(db,keys);
        const {rows:[receipt]} = await db.query(
          'SELECT summary FROM cargo_shipment_completions WHERE tenant_id=$1 AND shipment_id=$2',keys);
        if (identity.role === 'viewer') {
          const closure = receipt?.summary;
          return {cargo_status:row.status,archived:Boolean(row.archived_at),
            closure:closure ? {method:closure.method,completed_at:closure.completed_at,
              exception_category:closure.exception_category,telemetry_corroborated:closure.telemetry_corroborated} : null};
        }
        return {cargo_status:row.status,cargo_sequence:String(row.event_sequence),operational_version:head.version,
          archived:Boolean(row.archived_at),closure:receipt?.summary ?? null,
          pending_reports_classification: ['delivered','completed','cancelled'].includes(row.status) ?
            'terminal_history' : 'pending_review',
          ...(await evidence(db,keys,head,row))};
      });
    },
    submit(identity,id,command) {
      return scoped(identity,id,async (db,keys,row,member) => {
        if (command.method === 'exceptional') authorizeOperationalDecision(identity);
        const digest = hash(canonicalize(command));
        const {rows:[receipt]} = await db.query(
          'SELECT * FROM cargo_shipment_completions WHERE tenant_id=$1 AND request_id=$2',[keys[0],command.request_id]);
        if (receipt) {
          if (receipt.shipment_id !== id || receipt.actor_account_id !== identity.account_id ||
              receipt.actor_membership_epoch !== member.assignment_epoch || receipt.actor_role !== identity.role ||
              receipt.request_digest !== digest) throw conflict('Completion request ID was already used');
          return {closure:receipt.summary,replayed:true};
        }
        if (row.archived_at || !['active','delivered'].includes(row.status))
          throw conflict('Shipment cannot be closed');
        const head = await operationalHead(db,keys);
        if (String(row.event_sequence) !== command.expected_cargo_sequence ||
            head.version !== command.expected_operational_version)
          throw conflict('Shipment or operational version changed. Refresh before retrying');

        const facts = await evidence(db,keys,head,row);
        if (command.method === 'standard' && !facts.standard_prerequisites_met)
          throw conflict('Cargo checkpoints are incomplete');
        if (command.method === 'manual' && facts.unmet_conditions.length)
          throw conflict('Manual completion prerequisites are not satisfied');
        if (command.method === 'exceptional') {
          const missingSteps = facts.unmet_conditions.filter(item => item.code === 'missing_accepted_step');
          const applicable = {
            checkpoint_visits_unconfirmed:!facts.standard_prerequisites_met,
            checkpoint_unconfirmed:missingSteps.some(item => item.step !== 'handoff'),
            handoff_unconfirmed:missingSteps.some(item => item.step === 'handoff'),
            unresolved_incident:facts.unmet_conditions.some(item => ['pending_reports','open_issues'].includes(item.code))
          };
          if (!facts.unmet_conditions.length || !applicable[command.exception_category])
            throw conflict('Exception category does not match an unmet completion condition');
        }
        const {rows:[{now}]} = await db.query('SELECT clock_timestamp() AS now');
        const closure = {...command,...facts,tenant_id:keys[0],shipment_id:id,actor_account_id:identity.account_id,
          actor_role:identity.role,actor_membership_epoch:member.assignment_epoch,
          completed_at:now.toISOString(),source:'MANUAL_USER',cargo_status:'completed'};
        const cargoEventIds = await closeShipment(db,row,closure,closure.completed_at);
        const summary = {...closure,cargo_sequence:String(row.event_sequence),cargo_event_ids:cargoEventIds};
        await db.query(
          `INSERT INTO cargo_shipment_completions (tenant_id,shipment_id,request_id,request_digest,actor_account_id,
              actor_membership_epoch,actor_role,completed_at,expected_cargo_sequence,expected_operational_version,summary)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [...keys,command.request_id,digest,identity.account_id,member.assignment_epoch,identity.role,
            now,command.expected_cargo_sequence,head.version,summary]);
        return {closure:summary,replayed:false};
      });
    }
  };
}
