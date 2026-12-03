import { randomBytes, randomUUID, generateKeyPairSync, sign } from 'node:crypto';
import { request } from 'node:http';
import pg from 'pg';
import { readConfig } from '../../src/config.js';
import { createRuntime } from '../../src/cargo/runtime.js';
import { csrf } from '../../src/cargo/pairing.js';
import { hash } from '../../src/cargo/shared.js';

export const keyPair = () => generateKeyPairSync('ec',{namedCurve:'prime256v1'});

export async function coreCompanyFixture(t, origin) {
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
    CUSTOMER_MAIL_TOKEN_KEY:'ab'.repeat(32)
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
  const audience = 'trackium:core-company:v1:' + origin;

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

  function post(path,input,headers = {}) {
    return new Promise((resolve,reject) => {
      const req = request({port,host:'127.0.0.1',path,method:'POST',
        headers:{host:new URL(origin).host,'content-type':'application/json',...headers}},res => {
        const chunks = [];
        res.on('data',data => chunks.push(data));
        res.on('error',reject);
        res.on('end',() => {
          try { resolve({status:res.statusCode,...JSON.parse(Buffer.concat(chunks))}); }
          catch (error) { reject(error); }
        });
      });
      req.on('error',reject);
      req.end(JSON.stringify(input));
    });
  }

  function owner(session,operation,input = {},headers = {}) {
    return post('/v1/account/core-company-' + operation,{tenant_id:session.tenant,...input},{
      origin,'sec-fetch-site':'same-origin','x-trackium-client':'cargo-v2',
      cookie:'trk_account=' + session.raw,'x-csrf-token':session.csrf,...headers
    });
  }

  function signed(operation,data,keys,signingAudience = audience) {
    const payload = JSON.stringify(data);
    const timestamp = Date.now(), nonce = randomUUID();
    return {
      public_key:keys.publicKey.export({type:'spki',format:'der'}).toString('base64url'),
      nonce,timestamp,payload,signature:sign('sha256',Buffer.from(
        ['trackium-core-device-v1',signingAudience,operation,nonce,timestamp,hash(payload)].join('\n')),
        keys.privateKey).toString('base64url')
    };
  }

  const core = (operation,input,headers) => post('/v1/core-company/' + operation,input,headers);
  return {pool,port,shipments,telemetry,company,customer,owner,signed,core,post};
}
