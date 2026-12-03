import assert from 'node:assert/strict';
import test from 'node:test';
import { coreCompanyFixture, keyPair } from './helpers/core-company-fixture.js';
import { coreCompanyOrigin } from '../src/cargo/core-company-pairing.js';

test('company QR pairing requires a canonical HTTPS DNS origin', () => {
  assert.equal(coreCompanyOrigin('https://gateway.example.test'),'https://gateway.example.test');
  for (const origin of ['http://gateway.example.test','https://127.0.0.1','https://[::1]',
    'https://gateway.example.test/','https://gateway.example.test/path','https://user@gateway.example.test',
    'https://gateway.example.test?redirect=evil','https://GATEWAY.example.test'])
    assert.throws(() => coreCompanyOrigin(origin), /canonical HTTPS/);
});

test('company QR pairing binds consent and approval to one tenant and installation key', async t => {
  const origin = 'https://gateway.example.test';
  const {pool,company,customer,owner,signed,core,post,shipments,telemetry} = await coreCompanyFixture(t,origin);
  const a = await company('Fixture Company A'), b = await company('Fixture Company B');
  const ownerA = await customer(a,'owner');
  const ownerB = await customer(b,'owner',ownerA.account);
  const viewer = await customer(a,'viewer');
  const admin = await customer(a,'admin');
  const key = keyPair(), alternate = keyPair();
  const send = (operation, data, keys = key) => core(operation,signed(operation,data,keys));
  assert.equal((await owner(viewer,'create')).status,403);
  assert.equal((await owner(admin,'create')).status,403);
  assert.equal((await owner(ownerA,'create',{}, {'x-csrf-token':'invalid'})).status,403);
  assert.equal((await owner(ownerA,'create',{}, {origin:'https://untrusted.example.test'})).status,403);
  const created = await owner(ownerA,'create');
  assert.equal(created.status,201);
  assert.match(created.qr_image,/^data:image\/gif;base64,/);
  const {invitation} = created.qr_payload;
  assert.deepEqual(created.qr_payload,{type:'trackium-core-company',version:1,origin,invitation});
  assert.match(invitation,/^[A-Za-z0-9_-]{43}$/);
  assert.equal((await core('inspect',{invitation},{host:'untrusted.example.test'})).status,401);
  assert.equal((await core('inspect',{invitation},{origin})).status,401);
  const inspected = await core('inspect',{invitation});
  assert.equal(inspected.status,200);
  assert.equal(inspected.company_name,'Fixture Company A');
  assert.deepEqual(inspected.scopes,['read']);
  assert.equal(inspected.id,created.id);
  assert.ok(Date.parse(inspected.expires_at)-Date.now() <= 300000);
  const binding = {id:inspected.id,tenant_id:inspected.tenant_id};
  const register = {...binding,invitation,label:'Fixture Core'};
  assert.equal((await core('register',signed('register',register,key,
    'trackium:core-company:v1:https://untrusted.example.test'))).status,401);
  const proof = signed('register',register,key);
  assert.equal((await core('register',{...proof,payload:JSON.stringify({...register,label:'Changed'})})).status,401);
  assert.equal((await send('register',{...register,tenant_id:b})).status,409);
  assert.equal((await send('register',{...register,scopes:['publish']})).status,400);
  const pending = await core('register',proof);
  assert.equal(pending.status,201);
  assert.match(pending.fingerprint,/^[a-f0-9]{64}$/);
  assert.equal((await core('register',proof)).status,409);
  assert.equal((await send('register',register,alternate)).status,409);
  const approval = {id:created.id,fingerprint:pending.fingerprint};
  assert.equal((await owner(viewer,'approve',approval)).status,403);
  assert.equal((await owner(admin,'approve',approval)).status,403);
  assert.equal((await owner(ownerB,'approve',approval)).status,409);
  assert.equal((await owner(ownerB,'list',{tenant_id:a})).status,409);
  assert.deepEqual((await owner(ownerB,'list')).installations,[]);
  const listing = await owner(ownerA,'list');
  assert.equal(listing.installations[0].state,'pending');
  assert.ok(!JSON.stringify(listing).includes(invitation));
  assert.equal((await owner(ownerA,'approve',{...approval,fingerprint:'0'.repeat(64)})).status,409);
  const claim = {...binding,invitation};
  assert.equal((await send('claim',claim)).status,409);
  assert.equal((await owner(ownerA,'approve',approval)).state,'approved');
  assert.equal((await send('claim',claim,alternate)).status,401);
  assert.equal((await send('claim',{...claim,tenant_id:b})).status,409);
  const claims = await Promise.all(Array.from({length:5},() => send('claim',claim)));
  assert.deepEqual(claims.map(result => result.status).sort(),[201,409,409,409,409]);
  const connected = claims.find(result => result.status === 201);
  assert.deepEqual(connected.scopes,['read']);
  assert.equal(connected.tenant_id,a);
  assert.equal((await send('claim',claim)).status,409);
  const duplicate = await owner(ownerA,'create');
  const duplicateClaim = {...binding,id:duplicate.id,invitation:duplicate.qr_payload.invitation};
  const duplicatePending = await send('register',{...duplicateClaim,label:'Same installation'});
  assert.equal(duplicatePending.status,201);
  assert.equal((await owner(ownerA,'approve',{id:duplicate.id,fingerprint:pending.fingerprint})).status,200);
  assert.equal((await send('claim',duplicateClaim)).status,409);
  async function createShipment(tenant,name) {
    const device = await telemetry.register(tenant,{label:'Fixture tracker',mode:'real'});
    return shipments.create(tenant,{name,device_id:device.id,
      route:[{name:'Origin',latitude:50,longitude:30},{name:'Destination',latitude:51,longitude:30}],
      conditions:{temperature_min_c:0,temperature_max_c:8}});
  }
  const shipment = await createShipment(a,'Fixture shipment');
  const hidden = await createShipment(b,'Other company shipment');
  const read = {...binding,session:connected.session,resource:'shipments'};
  const signedRead = signed('read',read,key);
  const page = await core('read',signedRead);
  assert.equal(page.status,200);
  assert.deepEqual(page.shipments.map(item => item.id),[shipment.id]);
  assert.equal((await core('read',signedRead)).status,409);
  assert.equal((await send('read',read,alternate)).status,401);
  assert.equal((await send('read',{...read,resource:'shipment',shipment_id:hidden.id})).status,404);
  const events = await send('read',{...read,resource:'events',shipment_id:shipment.id});
  assert.equal(events.status,200);
  assert.ok(events.events.length);
  assert.ok(events.events.every(event => !Object.hasOwn(event,'canonical_payload')));
  assert.equal((await send('read',{...read,resource:'device-locations'})).status,403);
  assert.equal((await send('read',{...read,resource:'publish'})).status,403);
  assert.equal((await post('/v1/shipments',{}, {authorization:'Bearer '+connected.session})).status,401);
  await pool.query("UPDATE core_company_invitations SET session_expires_at=now()-interval '1 second' WHERE id=$1",[binding.id]);
  assert.equal((await send('read',read)).status,401);
  const renewed = await send('renew',binding);
  assert.equal(renewed.status,200);
  assert.equal((await send('read',{...read,session:renewed.session})).status,200);
  assert.equal((await owner(ownerB,'revoke',{id:binding.id})).status,409);
  assert.equal((await owner(ownerA,'revoke',{id:binding.id})).state,'revoked');
  assert.equal((await send('read',{...read,session:renewed.session})).status,401);
  assert.equal((await send('renew',binding)).status,401);
  const {rows} = await pool.query(
    'SELECT action FROM core_company_pairing_audit WHERE invitation_id=$1 ORDER BY event_id',[binding.id]);
  assert.deepEqual(rows.map(row => row.action),['created','registered','approved','claimed','revoked']);
});

test('expired, rejected and cancelled company invitations cannot issue sessions', async t => {
  const {pool,company,customer,owner,signed,core} = await coreCompanyFixture(t,'https://gateway.example.test');
  const tenant = await company('Fixture Company');
  const session = await customer(tenant,'owner');
  const key = keyPair();
  for (const action of ['cancel','expire']) {
    const created = await owner(session,'create');
    const {invitation} = created.qr_payload;
    if (action === 'cancel') {
      assert.equal((await owner(session,'cancel',{id:created.id})).status,200);
    } else {
      await pool.query("UPDATE core_company_invitations SET expires_at=now()-interval '1 second' WHERE id=$1",[created.id]);
    }
    assert.equal((await core('inspect',{invitation})).status,409);
    assert.equal((await core('register',signed('register',{
      tenant_id:tenant,id:created.id,invitation,label:'Fixture Core'
    },key))).status,409);
  }
  for (const action of ['cancel','reject','expire']) {
    const created = await owner(session,'create');
    const {invitation} = created.qr_payload;
    const target = {tenant_id:tenant,id:created.id,invitation};
    const pending = await core('register',signed('register',{...target,label:'Fixture Core'},key));
    assert.equal(pending.status,201);
    if (action !== 'reject') assert.equal((await owner(session,'approve',{
      id:created.id,fingerprint:pending.fingerprint})).status,200);
    if (action === 'expire') {
      await pool.query("UPDATE core_company_invitations SET expires_at=now()-interval '1 second' WHERE id=$1",[created.id]);
    } else {
      const result = await owner(session,action,action === 'reject'
        ? {id:created.id,fingerprint:pending.fingerprint} : {id:created.id});
      assert.equal(result.status,200);
    }
    assert.equal((await core('inspect',{invitation})).status,409);
    assert.equal((await core('claim',signed('claim',target,key))).status,409);
  }
});
