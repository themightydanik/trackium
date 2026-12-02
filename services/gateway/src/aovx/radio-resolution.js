import { decodeAovxFrame } from './frame.js';
import { parseAovxMessage } from './messages.js';
import { transaction } from '../cargo/shared.js';

const minWifi = 2;
const dailyBudget = 10;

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

const active = `JOIN telemetry_aovx_device_bindings b ON b.id=r.binding_id AND b.state='active'
  JOIN telemetry_aovx_packet_events e ON e.packet_id=r.packet_id AND e.tenant_id=b.tenant_id AND e.device_id=b.device_id
  JOIN telemetry_devices d ON d.id=b.device_id AND d.tenant_id=b.tenant_id
    AND d.enabled AND d.mode='real' AND d.identity_kind='physical'`;

export function createRadioResolution(pool, provider, logger = console, method = 'wifi', profile) {
  let timer, running;
  async function poll() {
    // One reservation per observation, even after a lost response or process restart.
    const job = await transaction(pool,null,async db => {
      await db.query('SELECT pg_advisory_xact_lock(731824902)');
      await db.query(`UPDATE telemetry_aovx_radio_resolution
        SET status='unresolved', failure=CASE WHEN status='attempted' THEN 'outcome_unknown' ELSE 'expired' END,
            finished_at=clock_timestamp()
        WHERE (status='pending' AND measured_at < now()-interval '5 minutes')
           OR (status='attempted' AND attempted_at < now()-interval '1 minute')`);
      const {rows:[{count}]} = await db.query(`SELECT count(*)::int FROM telemetry_aovx_radio_resolution
        WHERE attempted_at >= date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`);
      if (count >= dailyBudget) return null;
      const {rows:[row]} = await db.query(`SELECT r.packet_id,p.raw_payload
        FROM telemetry_aovx_radio_resolution r ${active}
        JOIN gateway_packets p ON p.id=r.packet_id AND p.aovx_processing_state='processed'
        WHERE r.status='pending' AND r.measured_at >= now()-interval '5 minutes'
          AND NOT EXISTS (SELECT 1 FROM telemetry_aovx_radio_resolution recent
            WHERE recent.binding_id=r.binding_id AND recent.attempted_at >= now()-interval '1 minute')
        ORDER BY r.packet_id DESC LIMIT 1 FOR UPDATE OF r,b,d SKIP LOCKED`);
      if (!row) return null;
      let request;
      try {
        const frame = decodeAovxFrame(row.raw_payload);
        if (frame.messageId === 512 && frame.checksumMatchesXor)
          request = radioRequest(parseAovxMessage(frame).data.observedExtensions,method,profile);
      } catch { /* Invalid queued frame never reaches the provider. */ }
      if (!request) {
        await db.query(`UPDATE telemetry_aovx_radio_resolution SET status='unresolved',
          failure='invalid_radio_data',finished_at=clock_timestamp() WHERE packet_id=$1`,[row.packet_id]);
        return null;
      }
      await db.query(`UPDATE telemetry_aovx_radio_resolution SET status='attempted',
        attempted_at=clock_timestamp(),provider=$2 WHERE packet_id=$1`,[row.packet_id,provider.id]);
      return {packet_id:row.packet_id,request};
    });
    if (!job) return;
    let position;
    let failure = 'provider_unavailable';
    const signal = AbortSignal.timeout(3500);
    try {
      const result = await provider.resolve(job.request,{signal});
      if (result?.source === method && !signal.aborted) position = validateResolution(result);
      failure = 'unresolved_or_unverified_source';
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

export async function radioPositionHistory(db, tenant, device, limit, currentFirst = false) {
  const {rows} = await db.query(`SELECT r.packet_id::text,r.measured_at,r.received_at,r.finished_at AS resolved_at,
      r.provider,r.status,r.failure,r.position,
      (r.status='resolved' AND r.measured_at >= now()-interval '5 minutes') AS fresh
    FROM telemetry_aovx_radio_resolution r ${active}
    WHERE b.tenant_id=$1 AND b.device_id=$2
    ORDER BY ($4::boolean AND r.status='resolved' AND r.measured_at >= now()-interval '5 minutes') DESC,
      r.packet_id DESC LIMIT $3`,[tenant,device,limit,currentFirst]);
  return {device_id:device, positions:rows};
}
