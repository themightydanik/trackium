import { decodeAovxFrame } from './frame.js';
import { parseAovxMessage } from './messages.js';
import { transaction } from '../cargo/shared.js';

const minWifi = 2;
const dailyBudget = 10;

// F0 remains opaque to outbound requests until GL110 byte order and radio type are verified.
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
    ? { wifi: [...addresses].sort().slice(0,16), allowIpFallback:false }
    : null;
}

// An adapter must establish radio-only resolution from its provider contract.
export function validateResolution(result) {
  const {latitude,longitude,accuracy,source,ipFallback} = result ?? {};
  if (source !== 'wifi' || ipFallback !== false ||
      !Number.isFinite(latitude) || Math.abs(latitude)>90 ||
      !Number.isFinite(longitude) || Math.abs(longitude)>180 ||
      (latitude===0 && longitude===0) ||
      (accuracy != null && (!Number.isFinite(accuracy) || accuracy<=0))) return null;
  return {latitude,longitude,accuracy_m:accuracy ?? null,source,trust:'unverified'};
}

const active = `JOIN telemetry_aovx_device_bindings b ON b.id=r.binding_id AND b.state='active'
  JOIN telemetry_aovx_packet_events e ON e.packet_id=r.packet_id AND e.tenant_id=b.tenant_id AND e.device_id=b.device_id
  JOIN telemetry_devices d ON d.id=b.device_id AND d.tenant_id=b.tenant_id
    AND d.enabled AND d.mode='real' AND d.identity_kind='physical'`;

export function createRadioResolution(pool, provider, device, logger = console) {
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
        WHERE b.device_id=$1 AND r.status='pending' AND r.measured_at >= now()-interval '5 minutes'
          AND NOT EXISTS (SELECT 1 FROM telemetry_aovx_radio_resolution recent
            WHERE recent.binding_id=r.binding_id AND recent.attempted_at >= now()-interval '1 minute')
        ORDER BY r.packet_id DESC LIMIT 1 FOR UPDATE OF r,b,d SKIP LOCKED`,[device]);
      if (!row) return null;
      await db.query(`UPDATE telemetry_aovx_radio_resolution SET status='attempted',
        attempted_at=clock_timestamp(),provider=$2 WHERE packet_id=$1`,[row.packet_id,provider.id]);
      return row;
    });
    if (!job) return;
    let position;
    let failure = 'invalid_radio_data';
    const signal = AbortSignal.timeout(3500);
    try {
      const frame = decodeAovxFrame(job.raw_payload);
      const request = frame.messageId===512 && frame.checksumMatchesXor &&
        wifiRequest(parseAovxMessage(frame).data.observedExtensions.wifiList);
      if (request) {
        failure = 'provider_unavailable';
        const result = await provider.resolve(request,{signal});
        position = validateResolution(result);
        failure = 'unresolved_or_unverified_source';
      }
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

export async function radioPositionHistory(db, tenant, device, limit, currentOnly = false) {
  const {rows} = await db.query(`SELECT r.packet_id::text,r.measured_at,r.received_at,r.finished_at AS resolved_at,
      r.provider,r.status,r.failure,r.position,
      (r.status='resolved' AND r.measured_at >= now()-interval '5 minutes') AS fresh
    FROM telemetry_aovx_radio_resolution r ${active}
    WHERE b.tenant_id=$1 AND b.device_id=$2
      AND (NOT $4::boolean OR (r.status='resolved' AND r.measured_at >= now()-interval '5 minutes'))
    ORDER BY r.packet_id DESC LIMIT $3`,[tenant,device,limit,currentOnly]);
  return {device_id:device, positions:rows};
}
