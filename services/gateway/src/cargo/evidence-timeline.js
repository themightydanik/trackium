import { ApiError, invalid, uuid } from '../telemetry/schema.js';
import { currentCustomerPrincipal } from './authorization.js';
import { operationalHead } from './operations.js';
import { hash, transaction } from './shared.js';
import { shipment } from './shipments.js';

const uuidFormat = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
const isoMicros = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/;
const ref = (source,id,relation) => ({source,id,relation});

export function parseEvidenceCursor(raw) {
  if (raw === null) return null;
  if (!raw || raw.length > 256 || !/^[\w-]+$/.test(raw)) invalid('invalid evidence cursor');
  let marker;
  try { marker = JSON.parse(Buffer.from(raw,'base64url').toString('utf8')); }
  catch { invalid('invalid evidence cursor'); }
  if (!Array.isArray(marker) || marker.length !== 4 || typeof marker[0] !== 'string' || !/^[a-f0-9]{64}$/.test(marker[0]) ||
      typeof marker[1] !== 'string' || !isoMicros.test(marker[1]) || !Number.isFinite(Date.parse(marker[1])) ||
      ![1,2,3].includes(marker[2])) invalid('invalid evidence cursor');
  return {revision:marker[0],stamp:marker[1],rank:marker[2],id:uuid(marker[3])};
}

const pageQuery = `
  WITH candidates AS (
    (SELECT id,recorded_at AS stamp,1 AS rank FROM cargo_events
     WHERE tenant_id=$1 AND shipment_id=$2 AND (NOT $3 OR event_type='status_changed')
       AND ($4::timestamptz IS NULL OR (recorded_at <= $4 AND (recorded_at,1,id)<($4,$5,$6)))
     ORDER BY recorded_at DESC,id DESC LIMIT $7)
    UNION ALL
    (SELECT id,received_at,2 FROM cargo_operational_events
     WHERE tenant_id=$1 AND shipment_id=$2 AND NOT $3
       AND ($4::timestamptz IS NULL OR (received_at <= $4 AND (received_at,2,id)<($4,$5,$6)))
     ORDER BY received_at DESC,id DESC LIMIT $7)
    UNION ALL
    SELECT request_id,completed_at,3 FROM cargo_shipment_completions
     WHERE tenant_id=$1 AND shipment_id=$2
       AND ($4::timestamptz IS NULL OR (completed_at,3,request_id)<($4,$5,$6))
  ), page AS (
    SELECT * FROM candidates ORDER BY stamp DESC,rank DESC,id DESC LIMIT $7
  )
  SELECT p.id,p.rank,p.stamp,
    to_char(p.stamp AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_stamp,
    c.event_type,c.event_time,c.device_id,c.source_trust,c.canonical_payload,
    o.kind,o.outcome,o.source,o.occurred_at,o.actor_account_id,o.actor_role,o.checkpoint,o.reason,o.note,
    o.report_id,o.review_flags,d.id AS decision_id,d.kind AS decision_kind,d.outcome AS decision_outcome,
    x.summary AS closure
  FROM page p
  LEFT JOIN cargo_events c ON p.rank=1 AND c.tenant_id=$1 AND c.shipment_id=$2 AND c.id=p.id
  LEFT JOIN cargo_operational_events o ON p.rank=2 AND o.tenant_id=$1 AND o.shipment_id=$2 AND o.id=p.id
  LEFT JOIN cargo_operational_events d ON d.tenant_id=$1 AND d.shipment_id=$2 AND d.report_id=o.id
  LEFT JOIN cargo_shipment_completions x ON p.rank=3 AND x.tenant_id=$1 AND x.shipment_id=$2 AND x.request_id=p.id
  ORDER BY p.stamp DESC,p.rank DESC,p.id DESC`;

// Fingerprint only the exposed proof metadata. It is an optimistic snapshot
// validator, never a proof commitment or an authorization token.
const proofRevision = `
  SELECT
    (SELECT md5(string_agg(jsonb_build_array(id,state,mode,last_checked_at,updated_at,
       verification->>'status')::text,',' ORDER BY id))
     FROM cargo_proofs WHERE tenant_id=$1 AND shipment_id=$2) AS minima,
    (SELECT md5(string_agg(jsonb_build_array(r.id,s.status,s.updated_at)::text,',' ORDER BY r.id))
     FROM cargo_integritas_requests r JOIN cargo_integritas_states s ON s.request_id=r.id
     JOIN cargo_events c ON c.tenant_id=r.tenant_id AND c.id=r.event_id
     WHERE c.tenant_id=$1 AND c.shipment_id=$2) AS integritas`;

async function proofsFor(db, keys, ids) {
  const {rows} = await db.query(`
    SELECT id,event_id,'minima' AS system,mode,state,updated_at,last_checked_at,verification->>'status' AS check_status
      FROM cargo_proofs WHERE tenant_id=$1 AND shipment_id=$2 AND event_id=ANY($3::uuid[])
    UNION ALL
    SELECT r.id,r.event_id,'integritas','test',s.status,s.updated_at,NULL,NULL
      FROM cargo_integritas_requests r JOIN cargo_integritas_states s ON s.request_id=r.id
      JOIN cargo_events c ON c.tenant_id=r.tenant_id AND c.id=r.event_id
      WHERE c.tenant_id=$1 AND c.shipment_id=$2 AND r.event_id=ANY($3::uuid[])
    ORDER BY system,mode,id`, [...keys,ids]);
  const byEvent = new Map();
  for (const proof of rows) {
    const live = proof.system === 'minima' && proof.mode === 'live';
    const confirmed = live && proof.state === 'confirmed' && proof.check_status === 'confirmed' && proof.last_checked_at;
    const result = {id:proof.id,system:proof.system,mode:proof.mode,
      scope:'cargo_event_commitment',state:proof.state,
      publication_state:live ? proof.state : 'not_applicable',
      integrity_status:confirmed ? 'confirmed_at_last_check' :
        proof.mode === 'test' ? 'test_only' : 'not_confirmed',
      checked_at:proof.last_checked_at,updated_at:proof.updated_at};
    if (!byEvent.has(proof.event_id)) byEvent.set(proof.event_id,[]);
    byEvent.get(proof.event_id).push(result);
  }
  return byEvent;
}

async function observationsFor(db,keys, cargoIds) {
  const {rows} = await db.query(`
    SELECT c.id AS cargo_id,t.id,t.device_id,t.occurred_at,t.received_at,t.source,t.trust,
      t.event_time_basis,
      jsonb_typeof(t.payload->'gps')='object' AS position_recorded,
      CASE WHEN jsonb_typeof(t.payload->'temperature_c')='number' THEN t.payload->'temperature_c' END AS temperature_c,
      cp.id AS checkpoint_id
    FROM cargo_events c
    JOIN telemetry_events t ON t.tenant_id=c.tenant_id AND t.device_id=c.device_id AND t.id=
      CASE WHEN (c.canonical_payload::jsonb->'data'->>'telemetry_event_id') ~ $4
        THEN (c.canonical_payload::jsonb->'data'->>'telemetry_event_id')::uuid END
    LEFT JOIN cargo_checkpoints cp ON cp.tenant_id=c.tenant_id AND cp.shipment_id=c.shipment_id
      AND cp.telemetry_event_id=t.id
    WHERE c.tenant_id=$1 AND c.shipment_id=$2 AND c.id=ANY($3::uuid[])
      AND c.event_type IN ('telemetry_recorded','checkpoint_reached')
      AND (c.event_type<>'telemetry_recorded' OR c.canonical_payload::jsonb->'data'->>'canonical_sha256'=t.canonical_sha256)
    ORDER BY c.id,cp.ordinal`,[...keys,cargoIds,uuidFormat]);
  const observations = new Map();
  for (const {cargo_id,checkpoint_id,...observation} of rows) {
    if (!observations.has(cargo_id)) observations.set(cargo_id,{...observation,checkpoints:[]});
    if (checkpoint_id) observations.get(cargo_id).checkpoints.push(checkpoint_id);
  }
  return observations;
}

function cargoItem(row,viewer,proofs,observation) {
  const data = JSON.parse(row.canonical_payload).data;
  const status = ['status_changed','operational_status_changed'].includes(row.event_type);
  const item = {occurred_at:row.event_time,received_at:row.stamp,
    provenance:row.event_type === 'operational_status_changed' ? 'manual_user' :
      observation ? 'device_observation' : 'cargo_ledger',
    category:row.event_type,data:status ? {from:data.from,to:data.to} : {}};
  if (viewer) return item;
  const related = [];
  if (observation) {
    related.push(ref('telemetry',observation.id,'references_observation'));
    const {checkpoints,...visible} = observation;
    if (row.event_type === 'telemetry_recorded') {
      item.observation = visible;
      related.push(...checkpoints.map(id=>ref('checkpoint',id,'recorded_at_checkpoint')));
    } else if (checkpoints.includes(data.checkpoint_id)) {
      related.push(ref('checkpoint',data.checkpoint_id,'checkpoint_reached'));
    }
  }
  if (row.event_type === 'operational_status_changed' && data.completion?.request_id) {
    related.push(ref('closure',data.completion.request_id,'completion_command'));
    item.actor = {account_id:data.completion.actor_account_id,role:data.completion.actor_role};
  }
  related.push(...proofs.map(proof=>ref(proof.system,proof.id,'integrity_record')));
  return {...item,associated_device_id:row.device_id,associated_device_trust:row.source_trust,
    trust:observation?.trust ?? (row.event_type==='operational_status_changed' ? 'human_decision' : null),
    related,integrity:proofs};
}

function operationsItem(row,review,effective) {
  const linked = row.decision_kind === 'invalidate' ? 'invalidated' : row.decision_outcome ?? row.outcome;
  const disposition = linked !== 'accepted' ? linked :
    review.has(row.id) ? 'requires_review' :
      effective.has(row.id) ? 'accepted' : 'historically_accepted';
  const related = [];
  if (row.report_id) related.push(ref('operational',row.report_id,row.kind === 'invalidate' ? 'invalidates' : 'decides'));
  if (row.decision_id) related.push(ref('operational',row.decision_id,row.decision_kind === 'invalidate' ? 'invalidated_by' : 'decision'));
  if (review.has(row.id)) related.push(ref('operational',review.get(row.id),'requires_review_due_to'));
  if (row.checkpoint?.id) related.push(ref('checkpoint',row.checkpoint.id,'checkpoint_snapshot'));
  return {category:row.kind,occurred_at:row.occurred_at,received_at:row.stamp,
    provenance:'manual_user',trust:row.report_id ? 'human_decision' : 'human_report',actor:{account_id:row.actor_account_id,role:row.actor_role},
    recorded_outcome:row.outcome,operational_disposition:disposition,related,
    data:{checkpoint:row.checkpoint,reason:row.reason,note:row.note,review_flags:row.review_flags}};
}

function closureItem(row,viewer) {
  const s = row.closure;
  const item = {category:'shipment_closed',occurred_at:s.completed_at,received_at:row.stamp,
    provenance:'manual_user',data:{method:s.method,exception_category:s.exception_category,
      telemetry_corroborated:s.telemetry_corroborated}};
  if (viewer) return item;
  const related = [
    ...(s.accepted_evidence ?? []).flatMap(e=>[ref('operational',e.report_id,'accepted_report_at_closure'),
      ref('operational',e.decision_id,'accepted_decision_at_closure')]),
    ...(s.cargo_event_ids ?? []).map(id=>ref('cargo',id,'closure_transition'))
  ];
  return {...item,trust:'human_decision',actor:{account_id:s.actor_account_id,role:s.actor_role},
    related,data:{...item.data,reason:s.reason,unmet_conditions:s.unmet_conditions,
      checkpoint_visit_basis:s.checkpoint_visit_basis}};
}

export function createEvidenceTimeline(pool) {
  return (identity,id,cursor,limit) => transaction(pool,null,async db => {
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const member = await currentCustomerPrincipal(db,identity);
    const ship = await shipment(db,identity.tenant_id,id);
    const keys = [identity.tenant_id,id];
    const viewer = identity.role === 'viewer';
    const head = viewer ? null : await operationalHead(db,keys);
    const {rows:[visible]} = viewer ? await db.query(`
      SELECT (SELECT max(sequence) FROM cargo_events WHERE tenant_id=$1 AND shipment_id=$2
        AND event_type='status_changed') AS cargo,
        (SELECT request_id FROM cargo_shipment_completions WHERE tenant_id=$1 AND shipment_id=$2) AS closure`,keys) :
      await db.query(proofRevision,keys);
    const revision = hash(JSON.stringify([keys,identity.id,identity.account_id,identity.role,member.assignment_epoch,
      viewer ? visible : [String(ship.event_sequence),head.version,visible]]));
    if (cursor && cursor.revision !== revision)
      throw new ApiError(409,'Shipment evidence changed. Refresh the timeline.');
    const {rows} = await db.query(pageQuery,[...keys,viewer,cursor?.stamp ?? null,cursor?.rank ?? null,
      cursor?.id ?? null,limit+1]);
    const page = rows.slice(0,limit);
    const cargoIds = page.filter(row=>row.rank===1).map(row=>row.id);
    const proofs = !viewer && cargoIds.length ? await proofsFor(db,keys,cargoIds) : new Map();
    const observations = !viewer && cargoIds.length ? await observationsFor(db,keys,cargoIds) : new Map();
    const review = new Map(), effective = new Set();
    if (head) {
      for (const step of Object.values(head.projection.requires_review ?? {}).flatMap(Object.values)) {
        review.set(step.report_id,step.invalidation_id);
        review.set(step.decision_id,step.invalidation_id);
      }
      for (const step of Object.values(head.projection.checkpoints).flatMap(Object.values)) {
        effective.add(step.report_id);
        effective.add(step.decision_id);
      }
    }
    const items = page.map(row => {
      const source = ['cargo','operational','closure'][row.rank-1];
      const body = row.rank===1 ? cargoItem(row,viewer,proofs.get(row.id) ?? [],observations.get(row.id)) :
        row.rank===2 ? operationsItem(row,review,effective) : closureItem(row,viewer);
      return {id:source+':'+row.id,source,source_id:row.id,...body};
    });
    const last = page.at(-1);
    return {revision,items,next_cursor:rows.length > limit ?
      Buffer.from(JSON.stringify([revision,last.cursor_stamp,last.rank,last.id])).toString('base64url') : null};
  });
}
