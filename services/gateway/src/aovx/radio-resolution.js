import { createHash } from 'node:crypto';
import { decodeAovxFrame } from './frame.js';
import { parseAovxMessage } from './messages.js';
import { transaction } from '../cargo/shared.js';

const minWifi = 2;
const dailyBudget = 10;
const providerFailures = new Set(['provider_access_denied','provider_no_matches','provider_rate_limited','provider_unavailable']);

export const validatedLteProfile = "gl110-ua-kyivstar";
export function wifiRequest(list) {
  if (list?.matchesObservedEnvelope !== true || !Array.isArray(list.records)) return null;
  const addresses = new Set();
  for (const record of list.records) {
    const macHex = record?.macHex;
    if (typeof macHex !== 'string' || !/^[\da-f]{12}$/i.test(macHex)) continue;
    const mac = macHex.toLowerCase();
    if ((parseInt(mac.slice(0,2),16) & 3) || mac.startsWith('00005e') || mac === '000000000000') continue;
    addresses.add(mac.match(/../g).join(':'));
  }
  return addresses.size >= minWifi
    ? { wifi: [...addresses].sort().slice(0,15), allowIpFallback:false }
    : null;
}

// F0 has no radio discriminator. Require the operator-selected, validated GL110 profile.
export function cellRequest(list, profile) {
  if (profile !== validatedLteProfile || list?.matchesObservedEnvelope !== true ||
      list.recordLength !== 13 || !Array.isArray(list.records) ||
      list.recordCount !== list.records.length || list.records.length > 19) return null;
  const cells = new Map();
  for (const record of list.records) {
    if (record?.mccHex !== '00ff' || record.mncHex !== '0003' ||
        !/^[0-9a-f]{8}$/.test(record.cellIdHex ?? '') || !/^[0-9a-f]{8}$/.test(record.lacHex ?? '')) return null;
    const cid = Number.parseInt(record.cellIdHex,16);
    const lac = Number.parseInt(record.lacHex,16);
    if (cid <= 0xffff || cid > 0xfffffff || lac <= 0 || lac >= 0xffff ||
        (cells.has(cid) && cells.get(cid) !== lac)) return null;
    cells.set(cid,lac);
  }
  return cells.size ? {radio:'lte',mcc:255,mnc:3,
    cells:[...cells].slice(0,6).map(([cid,lac]) => ({cid,lac})),allowIpFallback:false} : null;
}

export function radioRequest(extensions, method = 'wifi', profile) {
  return method === 'cell' ? cellRequest(extensions?.baseStationInformation,profile)
    : wifiRequest(extensions?.wifiList);
}

export function radioInputFailure(extensions, profile) {
  const list = extensions?.baseStationInformation;
  return profile !== validatedLteProfile || (list?.records?.length &&
    list.records.every(record => record.mccHex !== '00ff' || record.mncHex !== '0003'))
    ? 'unsupported_radio_profile' : 'invalid_cell_data';
}

// An adapter must establish radio-only resolution from its provider contract.
export function validateResolution(result) {
  const {latitude,longitude,accuracy,source,ipFallback} = result ?? {};
  if (!['wifi','cell'].includes(source) || ipFallback !== false ||
      !Number.isFinite(latitude) || Math.abs(latitude)>90 ||
      !Number.isFinite(longitude) || Math.abs(longitude)>180 ||
      (latitude===0 && longitude===0) ||
      !Number.isFinite(accuracy) || accuracy<=0) return null;
  return {latitude,longitude,accuracy_m:accuracy,source,trust:'unverified'};
}

// Without independent radio time, only a first binding can establish tenant ownership.
export const firstBinding = `NOT EXISTS (SELECT 1 FROM telemetry_aovx_device_bindings prior
  WHERE prior.id<>b.id AND (prior.device_id_bcd=b.device_id_bcd OR prior.device_id=b.device_id))`;

export function cellSignature(cells) {
  const set = cells.map(({cid,lac}) => cid + ':' + lac).sort();
  return createHash('sha256').update(set.join(',')).digest('hex');
}

const active = `JOIN telemetry_aovx_device_bindings b ON b.id=r.binding_id AND b.state='active'
  JOIN telemetry_aovx_packet_events e ON e.packet_id=r.packet_id AND e.tenant_id=b.tenant_id AND e.device_id=b.device_id
  JOIN telemetry_devices d ON d.id=b.device_id AND d.tenant_id=b.tenant_id
    AND d.enabled AND d.mode='real' AND d.identity_kind='physical'`;

export function createRadioResolution(pool, provider, logger = console, method = 'wifi', profile, allowUntimedCell = false) {
  let timer, running;
  async function poll() {
    // One reservation per observation, even after a lost response or process restart.
    const job = await transaction(pool,null,async db => {
      await db.query('SELECT pg_advisory_xact_lock(731824902)');
      await db.query(`UPDATE telemetry_aovx_radio_resolution
        SET status='unresolved', failure=CASE WHEN status='attempted' THEN 'outcome_unknown' ELSE 'expired' END,
            finished_at=clock_timestamp()
        WHERE (status='pending' AND COALESCE(measured_at,received_at) < now()-interval '5 minutes')
           OR (status='attempted' AND attempted_at < now()-interval '1 minute')`);
      const {rows:[{count}]} = await db.query(`SELECT count(*)::int FROM telemetry_aovx_radio_resolution
        WHERE attempted_at >= date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`);
      if (count >= dailyBudget) return null;
      const {rows:[row]} = await db.query(`SELECT r.packet_id,r.binding_id,r.measured_at,p.raw_payload,
          (CASE WHEN r.measured_at IS NULL THEN ${firstBinding} ELSE true END) AS eligible
        FROM telemetry_aovx_radio_resolution r ${active}
        JOIN gateway_packets p ON p.id=r.packet_id AND p.aovx_processing_state='processed'
        WHERE r.status='pending' AND COALESCE(r.measured_at,r.received_at) >= now()-interval '5 minutes'
          AND NOT EXISTS (SELECT 1 FROM telemetry_aovx_radio_resolution recent
            WHERE recent.binding_id=r.binding_id AND recent.attempted_at >= now()-interval '1 minute')
        ORDER BY r.packet_id DESC LIMIT 1 FOR UPDATE OF r,b,d SKIP LOCKED`);
      if (!row) return null;
      let request, extensions;
      try {
        const frame = decodeAovxFrame(row.raw_payload);
        if (frame.messageId === 512 && frame.checksumMatchesXor) {
          extensions = parseAovxMessage(frame).data.observedExtensions;
          request = radioRequest(extensions,method,profile);
        }
      } catch { /* Invalid queued frame never reaches the provider. */ }
      let failure = !row.eligible ? 'custody_ineligible'
        : !row.measured_at && (method !== 'cell' || !allowUntimedCell) ? 'ambiguous_freshness'
          : !request ? (method === 'cell' ? radioInputFailure(extensions,profile) : 'invalid_radio_data') : null;
      const signature = request?.cells ? cellSignature(request.cells) : null;
      if (!failure && signature) {
        const {rowCount} = await db.query(`SELECT 1 FROM telemetry_aovx_radio_resolution
          WHERE binding_id=$1 AND provider=$2 AND cell_signature=$3 AND
            attempted_at >= now()-CASE WHEN status='resolved' THEN interval '5 minutes'
              ELSE interval '1 day' END LIMIT 1`,[row.binding_id,provider.id,signature]);
        if (rowCount) failure = 'duplicate_cell_set';
      }
      if (failure) {
        await db.query(`UPDATE telemetry_aovx_radio_resolution SET status='unresolved',
          failure=$2,finished_at=clock_timestamp() WHERE packet_id=$1`,[row.packet_id,failure]);
        return null;
      }
      await db.query(`UPDATE telemetry_aovx_radio_resolution SET status='attempted',
        attempted_at=clock_timestamp(),provider=$2,cell_signature=$3 WHERE packet_id=$1`,
        [row.packet_id,provider.id,signature]);
      return {packet_id:row.packet_id,request};
    });
    if (!job) return;
    let position;
    let failure = 'provider_unavailable';
    const signal = AbortSignal.timeout(3500);
    try {
      const result = await provider.resolve(job.request,{signal});
      if (result?.source === method && !signal.aborted) position = validateResolution(result);
      failure = signal.aborted ? 'provider_timeout' : (providerFailures.has(result?.failure) ? result.failure : 'unresolved_or_unverified_source');
    } catch {
      if (signal.aborted) failure = 'provider_timeout';
    }
    await pool.query(`UPDATE telemetry_aovx_radio_resolution r
      SET status=$2,position=$3,failure=$4,finished_at=clock_timestamp()
      WHERE packet_id=$1 AND status='attempted'`,
      [job.packet_id,position ? 'resolved' : 'unresolved',position ?? null,position ? null : failure]);
  }
  return {
    start() {
      if (timer) return;
      timer = setInterval(() => {
        if (!running) running = poll().catch(() => logger.error?.('AOVX radio resolution worker failed'))
          .finally(() => { running = null; });
      }, 2000);
      timer.unref();
    },
    async stop() {
      clearInterval(timer);
      timer = null;
      await running;
    }
  };
}

export async function radioPositionHistory(db, tenant, device, limit, currentFirst = false, cellOnly = false) {
  const {rows} = await db.query(`SELECT r.packet_id::text,r.measured_at,r.received_at,r.finished_at AS resolved_at,
      r.provider,r.status,r.failure,r.position,
      COALESCE(r.status='resolved' AND r.measured_at >= now()-interval '5 minutes',false) AS fresh,
      CASE WHEN r.measured_at IS NULL THEN 'unknown'
        WHEN r.measured_at >= now()-interval '1 minute' THEN 'current'
        WHEN r.measured_at >= now()-interval '5 minutes' THEN 'recent'
        ELSE 'historical' END AS freshness,
      CASE WHEN r.measured_at IS NULL THEN 'ambiguous_freshness'
        WHEN r.measured_at < now()-interval '5 minutes' THEN 'historical_observation'
        ELSE 'timely_measurement' END AS time_basis
    FROM telemetry_aovx_radio_resolution r ${active}
    WHERE b.tenant_id=$1 AND b.device_id=$2
      AND (r.measured_at IS NOT NULL OR ${firstBinding})
      AND (NOT $5::boolean OR (r.status='resolved' AND r.position->>'source'='cell'))
    ORDER BY CASE WHEN $4::boolean AND r.status='resolved' THEN
      CASE WHEN r.measured_at >= now()-interval '5 minutes' THEN 2
           WHEN r.position->>'source'='cell' THEN 1 ELSE 0 END ELSE 0 END DESC,
      r.packet_id DESC LIMIT $3`,[tenant,device,limit,currentFirst,cellOnly]);
  return {device_id:device, positions:rows};
}
