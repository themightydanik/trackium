// Only presentation fields cross the restricted read boundary. Canonical records
// are left untouched for callers authorized to inspect and verify them.
export function restrictedCargoRead(identity) {
  return identity.role === 'viewer' ||
    !identity.scopes.some(scope => ['admin','shipments','publish'].includes(scope));
}

function pick(row, keys) {
  return Object.fromEntries(keys.filter(key => Object.hasOwn(row,key) && (row[key] === null ||
    row[key] instanceof Date || ['string','number','boolean'].includes(typeof row[key]))).map(key => [key,row[key]]));
}

export function shipmentSummary(row) {
  const result = pick(row,['id','name','status','device_id','source_trust',
    'temperature_violation','route_violation','created_at','updated_at','archived_at']);
  result.route = row.route.map(stop => pick(stop,['name','latitude','longitude','radius_m']));
  result.conditions = pick(row.conditions,['temperature_min_c','temperature_max_c','tolerance_c','max_deviation_m']);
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

const distanceFields = ['distance_m','estimated_duration_s'];
const graphSummary = graph => graph && pick(graph,['id','engine_version','osm_snapshot']);
const truckSummary = truck => truck && pick(truck,['height_m','width_m','length_m','weight_t','axle_load_t']);
const stopsSummary = stops => stops.map(stop => pick(stop,['latitude','longitude']));

function routeRevisionSummary(row) {
  const result = pick(row,['id','version','state','profile','calculated_at',...distanceFields]);
  if (Object.hasOwn(row,'graph')) result.graph = graphSummary(row.graph);
  if (Object.hasOwn(row,'truck')) result.truck = truckSummary(row.truck);
  if (row.stops) result.stops = stopsSummary(row.stops);
  if (row.calculation) {
    const {calculation} = row;
    const {route} = calculation;
    result.calculation = {
      ...pick(calculation,['profile','calculated_at']),
      graph:graphSummary(calculation.graph),
      ...(calculation.truck && {truck:truckSummary(calculation.truck)}),
      route:{
        ...pick(route,['geometry_format',...distanceFields]),
        legs:route.legs.map(leg => ({
          ...pick(leg,['shape',...distanceFields]),
          maneuvers:leg.maneuvers.map(step =>
            pick(step,['type','instruction',...distanceFields,'begin_shape_index','end_shape_index']))
        }))
      },
      alternatives:{status:calculation.alternatives?.status === 'unsupported' ? 'unsupported' : undefined,routes:[]},
      warnings:calculation.warnings?.filter(warning =>
        ['STATIC_OSM_SNAPSHOT','COVERAGE_MAY_BE_INCOMPLETE','HGV_RESTRICTIONS_MAY_BE_INCOMPLETE'].includes(warning))
    };
    result.audit = row.audit?.map(entry => pick(entry,['state','generation','occurred_at'])) ?? null;
  }
  return result;
}

export function routeSummary(result) {
  const head = pick(result,['generation','active_revision_id']);
  if (result.revisions) return {...head,revisions:result.revisions.map(routeRevisionSummary)};
  if (result.from) return {...head,from:routeRevisionSummary(result.from),to:routeRevisionSummary(result.to),
    delta:pick(result.delta,distanceFields)};
  return {...head,revision:result.revision ? routeRevisionSummary(result.revision) : null};
}

export function notificationSummary(result) {
  return {preferences:pick(result.preferences,['enabled','include_synthetic']),
    notifications:result.notifications.map(row => pick(row,['event_id','shipment_id','event_type',
      'source_trust','recorded_at','shipment_status','state','delivered_at']))};
}
