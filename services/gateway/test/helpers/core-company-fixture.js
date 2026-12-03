import { randomBytes, randomUUID, generateKeyPairSync, sign } from 'node:crypto';
import { request } from 'node:http';
import pg from 'pg';
import { readConfig } from '../../src/config.js';
import { createRuntime } from '../../src/cargo/runtime.js';
import { csrf } from '../../src/cargo/pairing.js';
import { hash } from '../../src/cargo/shared.js';

export const keyPair = () => generateKeyPairSync('ec',{namedCurve:'prime256v1'});

export async function coreCompanyFixture(t, origin, routingEnv = {}) {
  const database = process.env.TEST_DATABASE_URL;
  if (!database) throw new Error('TEST_DATABASE_URL required');
  const schema = 'core_company_' + randomUUID().replaceAll('-','');
  const admin = new pg.Pool({connectionString:database});
  await admin.query('CREATE SCHEMA ' + schema);
  const pool = new pg.Pool({connectionString:database, options:'-c search_path=' + schema});
  const config = readConfig({
    DATABASE_URL:database, PUBLIC_ORIGIN:origin, ENABLE_WEB_WORKSPACE:'true',
    ENABLE_TCP_RECEIVER:'false', CORE_COMPANY_PAIRING_ENABLED:'true',
    CUSTOMER_ACCOUNTS_ENABLED:'true', CUSTOMER_MAIL_PROVIDER:'resend',
    RESEND_API_KEY:'re_fixture_only', CUSTOMER_MAIL_FROM:'accounts@example.test',
    CUSTOMER_MAIL_TOKEN_KEY:'ab'.repeat(32),
    LITE_SHIPMENT_OPERATIONS_ENABLED:'true', LITE_SHIPMENT_COMPLETION_ENABLED:'true',
    LITE_SHIPMENT_EVIDENCE_ENABLED:'true', ...routingEnv
  });
  const {gateway,shipments,telemetry} = createRuntime(pool,{...config,host:'127.0.0.1',httpPort:0},
    {worker:false,logger:{info(){},error(){}}});
  t.after(async () => {
    await gateway.shutdown();
    await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
    await admin.end();
  });
  await gateway.start();
  const port = gateway.api.address().port;
  const audience = 'trackium:core-company:v2:' + origin;

  async function company(name) {
    const tenant = randomUUID();
    await pool.query('INSERT INTO telemetry_tenants(id,name) VALUES($1,$2)',[tenant,name]);
    return tenant;
  }

  async function customer(tenant,role,account = randomUUID()) {
    const raw = randomBytes(32).toString('base64url');
    await pool.query(`INSERT INTO customer_accounts(id,email,password_digest,verified_at)
      VALUES($1,$2,'test-only',now()) ON CONFLICT DO NOTHING`,[account,account+'@example.test']);
    await pool.query('INSERT INTO customer_members(account_id,tenant_id,role) VALUES($1,$2,$3)',
      [account,tenant,role]);
    await pool.query('INSERT INTO customer_sessions(id,account_id,tenant_id,token_hash) VALUES($1,$2,$3,$4)',
      [randomUUID(),account,tenant,hash(raw)]);
    return {account,raw,tenant,csrf:csrf(raw)};
  }

  function call(path,input,headers = {},method = 'POST') {
    const raw = input === undefined ? undefined : JSON.stringify(input);
    return new Promise((resolve,reject) => {
      const req = request({port,host:'127.0.0.1',path,method,
        headers:{host:new URL(origin).host,...(raw === undefined ? {} : {'content-type':'application/json','content-length':Buffer.byteLength(raw)}),...headers}},res => {
        const chunks = [];
        res.on('data',data => chunks.push(data));
        res.on('error',reject);
        res.on('end',() => {
          try { resolve({status:res.statusCode,...JSON.parse(Buffer.concat(chunks)),httpStatus:res.statusCode}); }
          catch (error) { reject(error); }
        });
      });
      req.on('error',reject);
      req.end(raw);
    });
  }

  function owner(session,operation,input = {},headers = {}) {
    return call('/v1/account/core-company-' + operation,{tenant_id:session.tenant,...input},{
      origin,'sec-fetch-site':'same-origin','x-trackium-client':'cargo-v2',
      cookie:'trk_account=' + session.raw,'x-csrf-token':session.csrf,...headers
    });
  }

  function signed(operation,data,keys,signingAudience = audience) {
    return signPayload(operation, JSON.stringify(data), keys, signingAudience);
  }

  function signPayload(operation,payload,keys,signingAudience = audience) {
    const timestamp = Date.now(), nonce = randomUUID();
    return {
      public_key:keys.publicKey.export({type:'spki',format:'der'}).toString('base64url'),
      nonce,timestamp,payload,signature:sign('sha256',Buffer.from(
        ['trackium-core-device-v1',signingAudience,operation,nonce,timestamp,hash(payload)].join('\n')),
        keys.privateKey).toString('base64url')
    };
  }

  const core = (operation,input,headers) => call('/v1/core-company/' + operation,input,headers);
  function requestHeaders(connection,keys,method,path,input) {
    const {id,tenant_id,session} = connection;
    const payload = [id,tenant_id,hash(session),method,path,
      hash(input === undefined ? '' : JSON.stringify(input))].join('\n');
    const proof = signPayload('request',payload,keys);
    return {
      'x-trackium-core-id':id,'x-trackium-core-tenant':tenant_id,'x-trackium-core-session':session,
      'x-trackium-core-key':proof.public_key,'x-trackium-core-nonce':proof.nonce,
      'x-trackium-core-time':proof.timestamp,'x-trackium-core-signature':proof.signature
    };
  }
  function logistics(connection,keys,method,path,input,extra = {}) {
    return call(path,input,{...requestHeaders(connection,keys,method,path,input),...extra},method);
  }
  return {pool,port,shipments,telemetry,company,customer,owner,signed,core,post:call,logistics,requestHeaders};
}
