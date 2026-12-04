import assert from 'node:assert/strict';
import test from 'node:test';
import { coreCompanyFixture, keyPair } from './helpers/core-company-fixture.js';

test('existing physical pilot owner can pair Core without customer mail or public signup', async t => {
  const origin = 'https://gateway.example.test';
  const f = await coreCompanyFixture(t,origin,{
    CUSTOMER_ACCOUNTS_ENABLED:'false',
    CUSTOMER_DEMO_ENABLED:'true',
    CUSTOMER_DEMO_PILOT_ENABLED:'true',
    INTEGRITAS_MODE:'test',
    PROOF_MODE:'disabled'
  });
  const tenant = await f.company('Existing pilot');
  const browser = await f.customer(tenant,'owner');
  await f.pool.query(
    "INSERT INTO customer_demo(account_id,tenant_id,username) VALUES($1,$2,'trackium-demo')",
    [browser.account,tenant]);
  await f.pool.query(
    'INSERT INTO customer_demo_pilot(account_id,tenant_id,active) VALUES($1,$2,true)',
    [browser.account,tenant]);

  const created = await f.owner(browser,'create');
  assert.equal(created.status,201);
  assert.equal(created.qr_payload.version,2);
  const key = keyPair();
  const target = {id:created.id,tenant_id:tenant,invitation:created.qr_payload.invitation};
  const registered = await f.core('register',f.signed('register',{...target,label:'Pilot Android'},key));
  assert.equal(registered.status,201);
  assert.equal((await f.core('claim',f.signed('claim',target,key))).status,409);
  assert.equal((await f.owner(browser,'approve',{id:created.id,fingerprint:registered.fingerprint})).status,200);
  const grant = await f.core('claim',f.signed('claim',target,key));
  assert.equal(grant.status,201);

  const session = await f.logistics(grant,key,'GET','/v1/session');
  assert.equal(session.status,200);
  assert.equal(session.demo,true);
  assert.equal(session.pilot,true);
  assert.equal(session.role,'owner');
  assert.equal(session.tenant_id,tenant);
  assert.equal((await f.logistics(grant,key,'GET','/v1/shipments')).status,200);
  assert.equal((await f.logistics(grant,key,'GET','/v1/proof-publisher')).status,404,
    'A pilot QR grant must not bypass demo publication restrictions');

  await f.pool.query('UPDATE customer_demo_pilot SET active=false WHERE account_id=$1',[browser.account]);
  assert.equal((await f.core('renew',f.signed('renew',{id:created.id,tenant_id:tenant},key))).status,401);
  assert.equal((await f.logistics(grant,key,'GET','/v1/session')).status,401);
  assert.equal((await f.owner(browser,'list')).status,401);
  // Restoring the pilot entitlement must not silently revive an old installation grant.
  await f.pool.query('UPDATE customer_demo_pilot SET active=true, changed_at=clock_timestamp() WHERE account_id=$1',
    [browser.account]);
  assert.equal((await f.core('renew',f.signed('renew',{id:created.id,tenant_id:tenant},key))).status,401);
});
