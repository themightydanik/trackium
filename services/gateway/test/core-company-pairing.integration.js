import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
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
  const graphId = '1'.repeat(64);
  const summary = {length:0.11,time:20};
  const router = createServer((req,res) => {
    req.resume();
    const result = req.url === '/status' ? {version:'3.6.3',has_tiles:true} : {
      trip:{status:0,units:'kilometers',summary,legs:[{shape:'???o}@',summary,maneuvers:[{type:1,travel_mode:'drive',travel_type:'car',instruction:'Continue',length:0.11,time:20,begin_shape_index:0,end_shape_index:1}]}]}
    };
    res.writeHead(200,{'content-type':'application/json','x-trackium-graph-id':graphId,
      'x-trackium-engine-version':'3.6.3','x-trackium-osm-snapshot':'2026-01-01'}).end(JSON.stringify(result));
  }).listen(0,'127.0.0.1');
  await once(router,'listening');
  t.after(() => new Promise(resolve => router.close(resolve)));
  const {pool,company,customer,owner,signed,core,post,shipments,telemetry,logistics,requestHeaders} =
    await coreCompanyFixture(t,origin,{ROUTING_VALHALLA_ORIGIN:'http://127.0.0.1:'+router.address().port,
      ROUTING_GRAPH_RELEASE_ID:graphId});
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
  assert.deepEqual(created.qr_payload,{type:'trackium-core-company',version:2,origin,invitation});
  assert.match(invitation,/^[A-Za-z0-9_-]{43}$/);
  assert.equal((await core('inspect',{invitation},{host:'untrusted.example.test'})).status,401);
  assert.equal((await core('inspect',{invitation},{origin})).status,401);
  const inspected = await core('inspect',{invitation});
  assert.equal(inspected.status,200);
  assert.equal(inspected.company_name,'Fixture Company A');
  assert.deepEqual(inspected.scopes,['read','shipments','admin','publish','simulate']);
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
  assert.deepEqual(connected.scopes,['read','shipments','admin','publish','simulate']);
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
  const hidden = await createShipment(b,'Other company shipment');
  const call = (method,path,input) => logistics(connected,key,method,path,input);
  const tracker = await call('POST','/v1/account/device',{label:'Fixture tracker'});
  assert.equal(tracker.status,201);
  assert.equal((await call('POST','/v1/account/rename-device',{device_id:tracker.id,label:'Dispatch tracker'})).status,200);
  assert.equal((await call('GET','/v1/devices/'+tracker.id+'/location')).status,200);
  assert.equal((await call('GET','/v1/devices/'+tracker.id+'/diagnostics')).status,200);
  const shipmentInput = {
    name:'Core dispatch',device_id:tracker.id,request_id:randomUUID(),
    route:[{name:'Origin',latitude:0,longitude:0},{name:'Destination',latitude:0,longitude:0.001}],
    conditions:{temperature_min_c:0,temperature_max_c:8}
  };
  const signedWrite = requestHeaders(connected,key,'POST','/v1/shipments',shipmentInput);
  assert.equal((await post('/v1/shipments',{...shipmentInput,name:'Tampered'},signedWrite)).status,401);
  const shipment = await post('/v1/shipments',shipmentInput,signedWrite);
  assert.equal(shipment.httpStatus,201,JSON.stringify(shipment));
  assert.equal((await post('/v1/shipments',shipmentInput,signedWrite)).status,409);
  const path = '/v1/shipments/'+shipment.id;
  assert.equal((await call('PATCH',path,{name:'Edited from Core'})).httpStatus,200);
  const page = await call('GET','/v1/shipments?limit=1');
  assert.equal(page.status,200);
  assert.deepEqual(page.shipments.map(item => item.name),['Edited from Core']);
  const signedRead = requestHeaders(connected,key,'GET','/v1/shipments?limit=1');
  assert.equal((await post('/v1/shipments?limit=2',undefined,signedRead,'GET')).status,401);
  assert.equal((await logistics(connected,alternate,'GET',path)).status,401);
  assert.equal((await call('GET','/v1/shipments/'+hidden.id)).status,404);
  assert.equal((await call('POST','/v1/account/switch',{company:b})).status,404);
  assert.equal((await call('POST','/v1/pairing/challenges',{tenant_id:a})).status,404);
  const calculation = {origin:{latitude:0,longitude:0},destination:{latitude:0,longitude:0.001},profile:'auto'};
  const planned = await call('POST','/v1/routes/calculate',calculation);
  assert.equal(planned.status,200,JSON.stringify(planned));
  const proposed = await call('POST',path+'/road-routes',{
    expected_generation:0,request_id:randomUUID(),calculation
  });
  assert.equal(proposed.status,201,JSON.stringify(proposed));
  const revision = path+'/road-routes/'+proposed.revision.id;
  assert.equal((await call('POST',revision+'/approve',{expected_generation:1})).status,200);
  assert.equal((await call('POST',revision+'/activate',{expected_generation:2})).status,200);
  const active = await call('GET',path+'/road-routes/active');
  assert.equal(active.revision.id,proposed.revision.id);
  assert.deepEqual(active.revision.audit.map(({state,actor_account_id}) => [state,actor_account_id]),[
    ['proposed',ownerA.account],['approved',ownerA.account],['active',ownerA.account]
  ]);
  assert.equal((await call('POST',path+'/transitions',{status:'active'})).httpStatus,200);
  const {checkpoints} = await call('GET',path);
  const [first,last] = checkpoints;
  let version = 0;
  async function report(kind,fields) {
    const result = await call('POST',path+'/operations',{
      request_id:randomUUID(),kind,expected_version:version++,
      occurred_at:new Date().toISOString(),reason:'checkpoint_activity',...fields
    });
    assert.equal(result.status,201,JSON.stringify(result));
    assert.equal(result.event.actor_account_id,ownerA.account);
    assert.equal(result.event.source,'MANUAL_USER');
    return result.event.id;
  }
  for (const [kind,checkpoint] of [['arrival',first],['departure',first],['arrival',last]]) {
    const id = await report(kind,{checkpoint_id:checkpoint.id});
    await report('review',{report_id:id,decision:'accept'});
  }
  const handoff = await report('handoff',{checkpoint_id:last.id});
  const receipt = {request_id:randomUUID(),kind:'confirm_receipt',expected_version:version,
    occurred_at:new Date().toISOString(),reason:'checkpoint_activity',report_id:handoff};
  assert.equal((await call('POST',path+'/operations',receipt)).status,409);
  // Independent receipt confirmation is an existing business rule.
  const reviewer = await customer(a,'admin');
  const received = await post(path+'/operations',receipt,{
    origin,'sec-fetch-site':'same-origin','x-trackium-client':'cargo-v2',
    cookie:'trk_account='+reviewer.raw,'x-csrf-token':reviewer.csrf
  });
  assert.equal(received.status,201,JSON.stringify(received));
  const ready = await call('GET',path+'/completion');
  assert.deepEqual(ready.unmet_conditions,[]);
  const closed = await call('POST',path+'/completion',{
    request_id:randomUUID(),expected_cargo_sequence:ready.cargo_sequence,
    expected_operational_version:ready.operational_version,method:'manual',reason:'Reviewed delivery evidence'
  });
  assert.equal(closed.status,201,JSON.stringify(closed));
  assert.equal(closed.closure.actor_account_id,ownerA.account);
  assert.equal((await call('GET',path)).name,'Edited from Core');
  assert.equal((await call('GET',path+'/completion')).closure.cargo_status,'completed');
  const events = await call('GET',path+'/events');
  assert.ok(events.events.some(event => event.event_type === 'operational_status_changed'));
  assert.equal((await call('GET',path+'/evidence-timeline')).status,200);
  assert.equal((await call('GET',path+'/proofs')).status,200);
  assert.equal((await call('GET','/v1/proof-publisher')).status,200);
  const deniedPublication = await call('POST','/v1/proof-publisher/policy',{});
  assert.equal(deniedPublication.status,403);
  assert.equal(deniedPublication.error,'Mainnet publication is disabled');
  const {rows:receipts} = await pool.query(
    'SELECT actor_account_id FROM cargo_shipment_completions WHERE shipment_id=$1',[shipment.id]);
  assert.deepEqual(receipts,[{actor_account_id:ownerA.account}]);
  assert.equal((await post('/v1/shipments',{}, {authorization:'Bearer '+connected.session})).status,401);
  await pool.query("UPDATE core_company_invitations SET session_expires_at=now()-interval '1 second' WHERE id=$1",[binding.id]);
  assert.equal((await call('GET',path)).status,401);
  const renewed = await send('renew',binding);
  assert.equal(renewed.status,200);
  assert.equal((await logistics(renewed,key,'GET',path)).httpStatus,200);
  await pool.query("UPDATE customer_members SET role='admin' WHERE account_id=$1 AND tenant_id=$2",[ownerA.account,a]);
  assert.equal((await logistics(renewed,key,'GET',path)).status,401);
  assert.equal((await send('renew',binding)).status,401);
  await pool.query("UPDATE customer_members SET role='owner' WHERE account_id=$1 AND tenant_id=$2",[ownerA.account,a]);
  assert.equal((await send('renew',binding)).status,401);
  assert.equal((await owner(ownerB,'revoke',{id:binding.id})).status,409);
  assert.equal((await owner(ownerA,'revoke',{id:binding.id})).state,'revoked');
  assert.equal((await logistics(renewed,key,'PATCH',path,{name:'Revoked edit'})).status,401);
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

test('signed Core logout revokes the installation grant and blocks renewal', async t => {
  const origin = 'https://gateway.example.test';
  const {pool,company,customer,owner,signed,core,logistics,post} = await coreCompanyFixture(t,origin);
  const tenant = await company('Disconnect fixture');
  const browser = await customer(tenant,'owner');
  const key = keyPair();
  const created = await owner(browser,'create');
  const binding = {id:created.id,tenant_id:tenant};
  const invitation = created.qr_payload.invitation;
  const pending = await core('register',signed('register',{...binding,invitation,label:'Dispatch tablet'},key));
  assert.equal((await owner(browser,'approve',{id:binding.id,fingerprint:pending.fingerprint})).status,200);
  const grant = await core('claim',signed('claim',{...binding,invitation},key));
  assert.equal(grant.status,201);
  assert.equal((await logistics(grant,key,'GET','/v1/session')).status,200);

  assert.equal((await logistics(grant,keyPair(),'DELETE','/v1/session')).status,401);
  const disconnected = await logistics(grant,key,'DELETE','/v1/session');
  assert.equal(disconnected.status,200);
  assert.equal(disconnected.revoked,true);
  const {rows:[stored]} = await pool.query(
    'SELECT state,revoked_at,session_hash,session_expires_at FROM core_company_invitations WHERE id=$1',[grant.id]);
  assert.equal(stored.state,'revoked');
  assert.ok(stored.revoked_at);
  assert.equal(stored.session_hash,null);
  assert.equal(stored.session_expires_at,null);
  assert.equal((await logistics(grant,key,'GET','/v1/shipments')).status,401);
  assert.equal((await core('renew',signed('renew',binding,key))).status,401);
  assert.equal((await logistics(grant,key,'DELETE','/v1/session')).status,401);

  const listing = await owner(browser,'list');
  assert.equal(listing.installations.find(row => row.id === grant.id).state,'revoked');
  const {rows:revocations} = await pool.query(
    "SELECT account_id FROM core_company_pairing_audit WHERE invitation_id=$1 AND action='revoked'",[grant.id]);
  assert.deepEqual(revocations,[{account_id:null}]);

  const cookieHeaders = {origin,'sec-fetch-site':'same-origin','x-trackium-client':'cargo-v2',
    cookie:'trk_account='+browser.raw,'x-csrf-token':browser.csrf};
  const browserLogout = await post('/v1/session',undefined,cookieHeaders,'DELETE');
  assert.equal(browserLogout.status,200);
  assert.equal(browserLogout.revoked,true);
  assert.equal((await owner(browser,'list')).status,401);
});
