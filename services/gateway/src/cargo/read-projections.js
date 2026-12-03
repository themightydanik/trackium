// Only presentation fields cross the restricted read boundary. Canonical records
// are left untouched for callers authorized to inspect and verify them.
export function restrictedCargoRead(identity) {
  return identity.role === 'viewer' ||
    !identity.scopes.some(scope => ['admin','shipments','publish'].includes(scope));
}

function pick(row, keys) {
  return Object.fromEntries(keys.filter(key => Object.hasOwn(row,key)).map(key => [key,row[key]]));
}

export function shipmentSummary(row) {
  const result = pick(row,['id','name','status','device_id','source_trust','route','conditions',
    'temperature_violation','route_violation','created_at','updated_at','archived_at']);
  if (row.checkpoints) result.checkpoints = row.checkpoints.map(checkpoint =>
    pick(checkpoint,['id','ordinal','name','latitude','longitude','radius_m','source_trust','visited_at']));
  return result;
}

const states = new Set(['draft','active','delivered','completed','cancelled']);
export function eventSummary(row) {
  const event = pick(row,['id','shipment_id','sequence','event_type','event_time','recorded_at','source_trust']);
  event.payload = {};
  if (['status_changed','operational_status_changed'].includes(row.event_type)) {
    const {from,to} = JSON.parse(row.canonical_payload).data ?? {};
    if (states.has(from) && states.has(to)) event.payload = {from,to};
  }
  return event;
}

export function proofSummary(row) {
  return pick(row,['id','shipment_id','event_id','event_type','source_trust','sequence','mode','state','status',
    'created_at','updated_at','last_checked_at','confirmations','required_depth','provider','network',
    'verification','on_chain_verified']);
}

export function routeSummary(result) {
  if (!result.revision) return result;
  const {revision} = result;
  return {...result,revision:{...revision,audit:revision.audit?.map(row =>
    pick(row,['state','generation','occurred_at'])) ?? null}};
}

export function notificationSummary(result) {
  return {preferences:pick(result.preferences,['enabled','include_synthetic']),
    notifications:result.notifications.map(row => pick(row,['event_id','shipment_id','event_type',
      'source_trust','recorded_at','shipment_status','state','delivered_at']))};
}
