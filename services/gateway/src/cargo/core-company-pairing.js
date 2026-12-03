import { randomBytes, randomUUID } from 'node:crypto';
import qrcode from 'qrcode-generator';
import { ApiError, object, text, uuid } from '../telemetry/schema.js';
import { body, query, reply } from '../telemetry/api.js';
import { denied, readCoreEnvelope } from './core-envelope.js';
import { takeCustomerRate } from './customer-rate.js';
import { requireCurrentOwner } from './device-activation.js';
import { eventSummary, shipmentSummary } from './read-projections.js';
import { hash, transaction } from './shared.js';

const scopes = Object.freeze(['read']);
const secret = () => randomBytes(32).toString('base64url');
const validSecret = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const unavailable = () => new ApiError(409, 'Core invitation unavailable');
const ownerFields = `id,label,key_sha256 AS fingerprint,created_at,expires_at,
  CASE WHEN state IN ('open','pending','approved') AND expires_at<=clock_timestamp()
       THEN 'expired' ELSE state END AS state`;

export function coreCompanyOrigin(value) {
  const origin = new URL(value);
  if (origin.protocol !== 'https:' || origin.origin !== value ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(origin.hostname) ||
      !/[a-z]/.test(origin.hostname.split('.').at(-1)))
    throw new Error('Company QR pairing requires a canonical HTTPS Gateway origin');
  return origin.origin;
}

async function audit(db, id, action, actor = null) {
  await db.query('INSERT INTO core_company_pairing_audit(invitation_id,action,account_id) VALUES($1,$2,$3)',
    [id, action, actor]);
}

export async function manageCoreCompany(pool, origin, identity, operation, input) {
  if (identity?.role !== 'owner' || identity.demo || !identity.tenant_id)
    throw new ApiError(403, 'Company owner required');
  const keys = ['tenant_id'];
  if (!['create','list'].includes(operation)) keys.push('id');
  if (operation === 'approve' || operation === 'reject') keys.push('fingerprint');
  object(input, keys);
  const tenant = uuid(input.tenant_id);
  if (tenant !== identity.tenant_id) throw new ApiError(409, 'Company changed. Refresh and try again.');
  return transaction(pool, tenant, async db => {
    await requireCurrentOwner(db, identity);
    if (operation === 'list') {
      const {rows} = await db.query(`SELECT ${ownerFields} FROM core_company_invitations
        WHERE tenant_id=$1 AND origin=$2 AND
          (state='claimed' OR (state IN ('open','pending','approved') AND expires_at>clock_timestamp())
           OR (state='revoked' AND revoked_at>now()-interval '30 days'))
        ORDER BY (state='revoked'),created_at DESC LIMIT 120`, [tenant,origin]);
      return {installations:rows.map(row => ({...row, scopes}))};
    }
    if (operation === 'create') {
      const {rows:[count]} = await db.query(`SELECT count(*)::int AS n FROM core_company_invitations
        WHERE tenant_id=$1 AND origin=$2 AND (state='claimed' OR
          (state IN ('open','pending','approved') AND expires_at>clock_timestamp()))`, [tenant,origin]);
      if (count.n >= 100) throw new ApiError(409, 'Company connection limit reached');
      const id = randomUUID(), invitation = secret();
      const {rows:[row]} = await db.query(`INSERT INTO core_company_invitations(id,tenant_id,secret_hash,origin,state)
        VALUES($1,$2,$3,$4,'open') RETURNING ${ownerFields}`, [id,tenant,hash(invitation),origin]);
      await audit(db,id,'created',identity.account_id);
      const qr = qrcode(0,'M');
      const qr_payload = {type:'trackium-core-company',version:1,origin,invitation};
      qr.addData(JSON.stringify(qr_payload));
      qr.make();
      return {...row, scopes, qr_payload, qr_image:qr.createDataURL(5,20)};
    }
    const id = uuid(input.id);
    const transition = {
      cancel: ["state IN ('open','pending','approved')", 'cancelled'],
      reject: ["state='pending' AND key_sha256=$5", 'rejected'],
      approve: ["state='pending' AND key_sha256=$5", 'approved'],
      revoke: ["state='claimed'", 'revoked']
    }[operation];
    const [condition,state] = transition;
    const args = [tenant,origin,id,state];
    if (keys.includes('fingerprint')) {
      if (typeof input.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(input.fingerprint))
        throw new ApiError(400,'Installation fingerprint required');
      args.push(input.fingerprint);
    }
    const {rows:[row]} = await db.query(`UPDATE core_company_invitations
      SET state=$4,session_hash=NULL,session_expires_at=NULL,
        revoked_at=CASE WHEN $4='revoked' THEN clock_timestamp() END
      WHERE tenant_id=$1 AND origin=$2 AND id=$3 AND ${condition}
        AND ($4='revoked' OR expires_at>clock_timestamp())
      RETURNING ${ownerFields}`, args);
    if (!row) throw unavailable();
    await audit(db,id,state,identity.account_id);
    return {...row,scopes};
  });
}

async function issue(db,row,state) {
  const session = secret();
  const {rows:[result]} = await db.query(`UPDATE core_company_invitations SET state='claimed',
    session_hash=$2,session_expires_at=clock_timestamp()+interval '15 minutes'
    WHERE id=$1 AND state=$3 RETURNING session_expires_at AS expires_at`, [row.id,hash(session),state]);
  return {id:row.id,tenant_id:row.tenant_id,session,expires_at:result.expires_at,scopes};
}

export function createCoreCompanyPairing(pool, config, shipments) {
  if (!config.webEnabled || !config.customerMail || config.demoEnabled)
    throw new Error('Company QR pairing requires the web workspace and customer accounts');
  const origin = coreCompanyOrigin(config.publicOrigin);
  const audience = 'trackium:core-company:v1:' + origin;
  return async (req,res,url) => {
    const operation = url.pathname.slice('/v1/core-company/'.length);
    if (req.method !== 'POST' || !['inspect','register','claim','renew','read'].includes(operation))
      throw new ApiError(404,'Core operation unavailable');
    query(url,[]);
    if (req.headers.origin || req.headers.cookie || req.headers.authorization ||
        req.headers.host !== new URL(origin).host ||
        (req.headersDistinct?.host?.length ?? 1) !== 1) throw denied();
    if (await takeCustomerRate(pool,'core-company:global',240) === 1) {
      await pool.query("DELETE FROM customer_rate_buckets WHERE window_at<now()-interval '5 minutes'");
      await pool.query('DELETE FROM core_device_request_nonces WHERE expires_at<=now()');
    }
    const {input:envelope} = await body(req,8192);
    if (operation === 'inspect') {
      object(envelope,['invitation']);
      if (!validSecret(envelope.invitation)) throw unavailable();
      const {rows:[row]} = await pool.query(`SELECT i.id,i.tenant_id,t.name AS company_name,i.expires_at
        FROM core_company_invitations i JOIN telemetry_tenants t ON t.id=i.tenant_id
        WHERE i.secret_hash=$1 AND i.origin=$2 AND i.state='open' AND i.expires_at>clock_timestamp()`,
      [hash(envelope.invitation),origin]);
      if (!row) throw unavailable();
      return reply(res,200,{...row,origin,audience,scopes});
    }
    const {keyHash,nonce,input} = readCoreEnvelope(envelope,operation,audience);
    await takeCustomerRate(pool,'core-company:key:' + keyHash,60);
    const keys = {register:['invitation','label'],claim:['invitation'],renew:[],read:['session','resource','shipment_id','limit','cursor','after']};
    object(input,['id','tenant_id',...keys[operation]]);
    const id = uuid(input.id), tenant = uuid(input.tenant_id);
    const enrolling = operation === 'register' || operation === 'claim';
    if (enrolling && !validSecret(input.invitation)) throw unavailable();
    if (operation === 'register') text(input.label,80);
    if (operation === 'read' && !validSecret(input.session)) throw denied();
    // Consume verified envelope nonces even if the requested state transition
    // is premature. Namespace separately from the activated tracker API.
    const used = await pool.query(`INSERT INTO core_device_request_nonces(key_sha256,nonce,expires_at)
      VALUES ($1,$2,now()+interval '4 minutes') ON CONFLICT DO NOTHING`,
    [hash(audience + ':' + keyHash),nonce]);
    if (!used.rowCount) throw new ApiError(409,'Core request already used');
    let result;
    try {
      result = await transaction(pool, operation === 'claim' ? tenant : null, async db => {
        const {rows:[row]} = await db.query(`SELECT * FROM core_company_invitations
          WHERE tenant_id=$1 AND id=$2 AND origin=$3 FOR UPDATE`, [tenant,id,origin]);
        const {rows:[clock]} = await db.query('SELECT clock_timestamp() AS at');
        if (enrolling && (!row || row.expires_at <= clock.at || row.secret_hash !== hash(input.invitation)))
          throw unavailable();
        if (operation === 'register') {
          if (row.state !== 'open') throw unavailable();
          await db.query("UPDATE core_company_invitations SET state='pending',key_sha256=$2,label=$3 WHERE id=$1",
            [id,keyHash,input.label.trim()]);
          await audit(db,id,'registered');
          return {id,fingerprint:keyHash,state:'pending',scopes};
        }
        if (row?.key_sha256 !== keyHash) throw denied();
        if (operation === 'claim') {
          if (row.state !== 'approved') throw unavailable();
          const issued = await issue(db,row,'approved');
          await audit(db,id,'claimed');
          return issued;
        }
        if (row.state !== 'claimed') throw denied();
        if (operation === 'renew') return issue(db,row,'claimed');
        if (!row.session_expires_at || row.session_expires_at <= clock.at || row.session_hash !== hash(input.session)) throw denied();
        return readShipments(shipments,tenant,input,db);
      });
    } catch (error) {
      if (error.constraint === 'core_company_active_grant') throw new ApiError(409,'Installation is already connected');
      throw error;
    }
    return reply(res, ['register','claim'].includes(operation) ? 201 : 200, result);
  };
}

async function readShipments(shipments, tenant, input, db) {
  const {resource, shipment_id, limit = 50, cursor, after = 0} = input;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 ||
      !Number.isSafeInteger(after) || after < 0 ||
      (cursor !== undefined && (typeof cursor !== 'string' || cursor.length > 256)))
    throw new ApiError(400,'Invalid shipment page');
  if (resource === 'shipments') {
    const page = await shipments.list(tenant,limit,cursor,'current',db);
    return {...page,shipments:page.shipments.map(shipmentSummary)};
  }
  if (resource === 'shipment') return shipmentSummary(await shipments.detail(tenant,uuid(shipment_id),db));
  if (resource === 'events') {
    const page = await shipments.events(tenant,uuid(shipment_id),after,limit,db);
    return {...page,events:page.events.map(eventSummary)};
  }
  throw new ApiError(403,'Company logistics read permission required');
}
