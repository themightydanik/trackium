import { randomBytes, randomUUID } from 'node:crypto';
import qrcode from 'qrcode-generator';
import { ApiError, object, text, uuid } from '../telemetry/schema.js';
import { body, query, reply } from '../telemetry/api.js';
import { denied, readCoreEnvelope, verifyCoreEnvelope } from './core-envelope.js';
import { takeCustomerRate } from './customer-rate.js';
import { requireCurrentOwner } from './device-activation.js';
import { coreCompanyScopes as scopes, currentCoreCompanyPrincipal } from './authorization.js';
import { hash, transaction } from './shared.js';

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

async function revokeGrant(db, origin, tenant, id, actor = null) {
  const {rows:[row]} = await db.query(`UPDATE core_company_invitations
    SET state='revoked',revoked_at=clock_timestamp(),session_hash=NULL,session_expires_at=NULL
    WHERE tenant_id=$1 AND origin=$2 AND id=$3 AND state='claimed'
    RETURNING ${ownerFields}`, [tenant,origin,id]);
  if (!row) throw unavailable();
  await audit(db,id,'revoked',actor);
  return row;
}

export async function manageCoreCompany(pool, origin, identity, operation, input) {
  if (identity?.role !== 'owner' || (identity.demo && !identity.pilot) || !identity.tenant_id)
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
      const qr_payload = {type:'trackium-core-company',version:2,origin,invitation};
      qr.addData(JSON.stringify(qr_payload));
      qr.make();
      return {...row, scopes, qr_payload, qr_image:qr.createDataURL(5,20)};
    }
    const id = uuid(input.id);
    if (operation === 'revoke')
      return {...await revokeGrant(db,origin,tenant,id,identity.account_id),scopes};
    const transition = {
      cancel: ["state IN ('open','pending','approved')", 'cancelled'],
      reject: ["state='pending' AND key_sha256=$5", 'rejected'],
      approve: ["state='pending' AND key_sha256=$5", 'approved']
    }[operation];
    const [condition,state] = transition;
    const args = [tenant,origin,id,state];
    if (keys.includes('fingerprint')) {
      if (typeof input.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(input.fingerprint))
        throw new ApiError(400,'Installation fingerprint required');
      args.push(input.fingerprint);
      if (operation === 'approve') args.push(identity.account_id);
    }
    const {rows:[row]} = await db.query(`UPDATE core_company_invitations
      SET state=$4,session_hash=NULL,session_expires_at=NULL
        ${operation === 'approve' ? ',approved_account_id=$6, approval_membership_epoch=(SELECT assignment_epoch FROM customer_members WHERE account_id=$6 AND tenant_id=$1)' : ''}
      WHERE tenant_id=$1 AND origin=$2 AND id=$3 AND ${condition}
        AND expires_at>clock_timestamp()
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
    WHERE id=$1 AND state=$3 AND ($3<>'approved' OR expires_at>clock_timestamp())
    RETURNING session_expires_at AS expires_at`, [row.id,hash(session),state]);
  if (!result) throw unavailable();
  return {id:row.id,tenant_id:row.tenant_id,session,expires_at:result.expires_at,role:'owner',scopes};
}

export function createCoreCompanyPairing(pool, config) {
  if (!config.webEnabled || (config.demoEnabled ? !config.pilotEnabled : !config.customerMail))
    throw new Error('Company QR pairing requires the web workspace and customer accounts');
  const origin = coreCompanyOrigin(config.publicOrigin);
  const audience = 'trackium:core-company:v2:' + origin;
  const checkTransport = req => {
    if (req.headers.origin || req.headers.cookie || req.headers.authorization ||
        req.headers.host !== new URL(origin).host ||
        (req.headersDistinct?.host?.length ?? 1) !== 1) throw denied();
  };
  async function useNonce(keyHash, nonce) {
    const used = await pool.query(`INSERT INTO core_device_request_nonces(key_sha256,nonce,expires_at)
      VALUES ($1,$2,now()+interval '4 minutes') ON CONFLICT DO NOTHING`,
    [hash(audience + ':' + keyHash),nonce]);
    if (!used.rowCount) throw new ApiError(409,'Core request already used');
  }
  async function budget(channel, limit) {
    if (await takeCustomerRate(pool,'core-company:' + channel,limit) === 1) {
      await pool.query("DELETE FROM customer_rate_buckets WHERE window_at<now()-interval '5 minutes'");
      await pool.query('DELETE FROM core_device_request_nonces WHERE expires_at<=now()');
    }
  }
  async function route(req,res,url) {
    const operation = url.pathname.slice('/v1/core-company/'.length);
    if (req.method !== 'POST' || !['inspect','register','claim','renew'].includes(operation))
      throw new ApiError(404,'Core operation unavailable');
    query(url,[]);
    checkTransport(req);
    await budget('pairing',240);
    const {input:envelope} = await body(req,8192);
    if (operation === 'inspect') {
      object(envelope,['invitation']);
      if (!validSecret(envelope.invitation)) throw unavailable();
      const {rows:[row]} = await pool.query(`SELECT i.id,i.tenant_id,t.name AS company_name,i.expires_at
        FROM core_company_invitations i JOIN telemetry_tenants t ON t.id=i.tenant_id
        WHERE i.secret_hash=$1 AND i.origin=$2 AND i.state='open' AND i.expires_at>clock_timestamp()`,
      [hash(envelope.invitation),origin]);
      if (!row) throw unavailable();
      return reply(res,200,{...row,origin,audience,role:'owner',scopes});
    }
    const {keyHash,nonce,input} = readCoreEnvelope(envelope,operation,audience);
    await takeCustomerRate(pool,'core-company:key:' + keyHash,60);
    const keys = {register:['invitation','label'],claim:['invitation'],renew:[]};
    object(input,['id','tenant_id',...keys[operation]]);
    const id = uuid(input.id), tenant = uuid(input.tenant_id);
    const enrolling = operation === 'register' || operation === 'claim';
    if (enrolling && !validSecret(input.invitation)) throw unavailable();
    if (operation === 'register') text(input.label,80);
    await useNonce(keyHash,nonce);
    let result;
    try {
      result = await transaction(pool, ['claim','renew'].includes(operation) ? tenant : null, async db => {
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
        if (operation === 'claim' && row.state !== 'approved') throw unavailable();
        const principal = await currentCoreCompanyPrincipal(db,id,tenant,true);
        if (!principal || Boolean(principal.demo) !== Boolean(config.demoEnabled) ||
            (config.demoEnabled && !principal.pilot)) throw denied();
        if (operation === 'claim') {
          const {rows:[previous]} = await db.query(`SELECT id FROM core_company_invitations
            WHERE tenant_id=$1 AND origin=$2 AND key_sha256=$3 AND state='claimed' FOR UPDATE`,
          [tenant,origin,keyHash]);
          if (previous) {
            if (await currentCoreCompanyPrincipal(db,previous.id,tenant,true))
              throw new ApiError(409,'Installation is already connected');
            await revokeGrant(db,origin,tenant,previous.id);
          }
          const issued = await issue(db,row,'approved');
          await audit(db,id,'claimed');
          return issued;
        }
        if (row.state !== 'claimed') throw denied();
        return issue(db,row,'claimed');
      });
    } catch (error) {
      if (error.constraint === 'core_company_active_grant') throw new ApiError(409,'Installation is already connected');
      throw error;
    }
    return reply(res, ['register','claim'].includes(operation) ? 201 : 200, result);
  }

  async function authenticate(req) {
    if (req.coreCompanyIdentity) return req.coreCompanyIdentity;
    checkTransport(req);
    const session = req.headers['x-trackium-core-session'];
    if (!validSecret(session)) throw denied();
    const id = uuid(req.headers['x-trackium-core-id']);
    const tenant = uuid(req.headers['x-trackium-core-tenant']);
    await budget('requests',1200);
    let raw = Buffer.alloc(0);
    if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0)) {
      if (['GET','HEAD'].includes(req.method)) throw denied();
      const parsed = await body(req,262144);
      raw = parsed.raw;
      req.trackiumNativeBody = parsed;
    }
    const payload = [id,tenant,hash(session),req.method,req.url,hash(raw)].join('\n');
    const {keyHash,nonce} = verifyCoreEnvelope({
      public_key:req.headers['x-trackium-core-key'],
      nonce:req.headers['x-trackium-core-nonce'],
      timestamp:Number(req.headers['x-trackium-core-time']),
      signature:req.headers['x-trackium-core-signature'],payload
    },'request',audience);
    const row = await currentCoreCompanyPrincipal(pool,id,tenant);
    if (!row || Boolean(row.demo) !== Boolean(config.demoEnabled) ||
        (config.demoEnabled && !row.pilot)) throw denied();
    if (row?.state !== 'claimed' || row.origin !== origin || row.key_sha256 !== keyHash ||
        row.session_hash !== hash(session) || !row.session_live)
      throw denied();
    await useNonce(keyHash,nonce);
    return req.coreCompanyIdentity = {
      kind:'core-company',customer:true,role:'owner',id,tenant_id:tenant,
      account_id:row.approved_account_id,expires_at:row.session_expires_at,scopes,
      demo:Boolean(row.demo),pilot:Boolean(row.pilot),
      can_enroll_aovx:row.can_enroll_aovx,
      device_activation:config.deviceActivationEnabled === true
    };
  }
  async function disconnect(identity) {
    await transaction(pool,identity.tenant_id,db =>
      revokeGrant(db,origin,identity.tenant_id,identity.id));
    return {revoked:true};
  }

  return {route,authenticate,disconnect};
}
