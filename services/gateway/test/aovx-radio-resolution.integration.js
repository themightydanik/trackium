import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';
import {readConfig} from '../src/config.js';
import {createRuntime} from '../src/cargo/runtime.js';
import {createTelemetryService, provisionTenant} from '../src/telemetry/service.js';
import {initialize, persistPacket} from '../src/journal.js';
import {migrate} from '../src/telemetry/migrate.js';
import {parseAovxMessage} from '../src/aovx/messages.js';
import {decodeAovxFrame,encodeAovxFrame} from '../src/aovx/frame.js';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL required (disposable database)');

for (const method of ['wifi','cell']) test(`fresh bound ${method} packets share custody, budget and API boundaries`, {timeout:25000}, async t => {
  const schema = 'radio_test_' + randomUUID().replaceAll('-','');
  const admin = new pg.Pool({connectionString:url});
  await admin.query('CREATE SCHEMA ' + schema);
  const db = new pg.Pool({connectionString:url,options:'-c search_path=' + schema});
  let runtime;
  t.after(async () => {
    if (runtime) await runtime.gateway.shutdown(); else await db.end();
    await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
    await admin.end();
  });
  await initialize(db);
  await migrate(db);
  const owner = await provisionTenant(db,'Radio test tenant');
  const foreign = await provisionTenant(db,'Unrelated test tenant');
  const telemetry = createTelemetryService(db);
  const device = await telemetry.register(owner.tenant_id,{label:'Synthetic packet fixture',mode:'real'});
  const identifier = '555555555555';
  const secondIdentifier = '666666666666';
  const secondDevice = await telemetry.register(foreign.tenant_id,{label:'Second physical tracker',mode:'real'});
  await telemetry.bindAovxDevice(foreign.tenant_id,foreign.id,{device_id:secondDevice.id,device_id_bcd:secondIdentifier});
  await telemetry.bindAovxDevice(owner.tenant_id,owner.id,{device_id:device.id,device_id_bcd:identifier});
  const requests = [];
  const radioProvider = {id:'test', async resolve(request) {requests.push(request);
    return method === 'cell' ? {source:'cell',ipFallback:false,latitude:48,longitude:30,accuracy:900} : null;}};
  runtime = createRuntime(db,{
    ...readConfig({DATABASE_URL:url}), host:'127.0.0.1',httpPort:0,tcpPort:0,
    aovxRadioResolutionEnabled:true, aovxRadioAllowUntimedCell:true, aovxRadioMethod:method, aovxRadioLteProfile:'gl110-ua-kyivstar'
  },{radioProvider,logger:{info(){},error(){}}});
  await runtime.gateway.start();
  const request = (key,path) => fetch('http://127.0.0.1:' + runtime.gateway.api.address().port +
    '/v1/devices/'+device.id+path,{headers:{authorization:'Bearer '+key.token}});
  const frame = (sequence,buffered=false,identifierForFrame=identifier, time=new Date()) => {
    const body = Buffer.alloc(40);
    if (buffered) body.writeUInt32BE(0x80000000,4);
    const digits = time.toISOString().slice(2,19).replace(/\D/g,'');
    Buffer.from(digits,'hex').copy(body,22);
    return encodeAovxFrame({messageId:512,deviceIdBcd:Buffer.from(identifierForFrame,'hex'),
      sequenceNumber:sequence,body:Buffer.concat([body,Buffer.from('f01a00ff000301234567000010000000ff0003011111110000100200f40e0011223344550010223344556600','hex')])});
  };
  async function process(payload,identifierForFrame=identifier) {
    const row = await persistPacket({payload,remoteAddress:'127.0.0.1',
      aovx:{messageId:512,deviceIdBcd:identifierForFrame,
        parsedPayload:parseAovxMessage(decodeAovxFrame(payload)).data}},db);
    return runtime.aovxIngestion.processPacket(row.id);
  }
  const fresh = frame(1);
  assert.equal((await process(fresh)).processed,true);
  assert.equal((await process(fresh)).duplicate,true);
  await process(frame(2,true));
  await process(frame(20,false,identifier,new Date(Date.now()-360_000)));
  for (let i=0;i<40 && !requests.length;i++) await delay(100);
  assert.deepEqual(requests,method === 'cell'
    ? [{radio:'lte',mcc:255,mnc:3,cells:[{cid:0x1234567,lac:4096},{cid:0x1111111,lac:4098}],allowIpFallback:false}]
    : [{wifi:['00:11:22:33:44:55','10:22:33:44:55:66'],allowIpFallback:false}]);
  assert.equal((await request(foreign,'/radio-positions')).status,404);
  assert.equal((await request(foreign,'/diagnostics')).status,404);
  for (let i=0;i<20;i++) {
    const result = await request(owner,'/radio-positions');
    assert.equal(result.status,200);
    const {positions:rows} = await result.json();
    if (method === 'cell') assert.ok(rows.some(row=>row.failure==='historical_observation'));
    const positions = rows.filter(row=>row.failure!=='historical_observation');
    assert.equal(positions.length,1);
    if (positions[0].status === (method === 'cell' ? 'resolved' : 'unresolved')) {
      assert.deepEqual(positions[0].position,method === 'cell'
        ? {source:'cell',trust:'unverified',latitude:48,longitude:30,accuracy_m:900} : null);
      break;
    }
    assert.ok(i<19,'pending outcome never persisted');
    await delay(50);
  }
  await process(frame(3));
  await delay(2200);
  assert.equal(requests.length,1,'device cooldown prevents an immediate second paid lookup');
  const secondTime = method === 'cell' ? new Date(Date.now()+86400_000) : new Date();
  await process(frame(4,false,secondIdentifier,secondTime),secondIdentifier);
  for (let i=0;i<40 && requests.length<2;i++) await delay(100);
  assert.equal(requests.length,2,'another active physical tracker is eligible without a device allowlist');
  const secondResponse = await fetch('http://127.0.0.1:' + runtime.gateway.api.address().port +
    '/v1/devices/' + secondDevice.id + '/radio-positions',
    {headers:{authorization:'Bearer '+foreign.token}});
  assert.equal(secondResponse.status,200);
  const {positions:secondPositions} = await secondResponse.json();
  assert.equal(secondPositions.length,1);
  if (method === 'cell') {
    assert.equal(secondPositions[0].measured_at,null);
    assert.equal(secondPositions[0].time_basis,'ambiguous_freshness');
    assert.equal(secondPositions[0].fresh,false);
    assert.equal(secondPositions[0].freshness,'unknown');
    assert.equal(secondPositions[0].position.source,'cell');
  }
  const location = await (await request(owner,'/location')).json();
  assert.equal(location.location,null);
  if (method === 'cell') {
    assert.equal(location.radio_positions[0].position.source,'cell');
    assert.equal(location.radio_positions[0].fresh,true);
    await db.query(`UPDATE telemetry_aovx_radio_resolution SET measured_at=now()-interval '10 minutes',
      attempted_at=now()-interval '2 minutes' WHERE binding_id IN
      (SELECT id FROM telemetry_aovx_device_bindings WHERE device_id=$1) AND status='resolved'`,[device.id]);
    await delay(2200);
    const history = (await (await request(owner,'/location')).json()).radio_positions;
    assert.equal(history[0].time_basis,'historical_observation');
    assert.equal(history[0].fresh,false);
    assert.ok(history.some(row=>row.failure==='duplicate_cell_set'));
    // More unresolved rows than the Fleet Map location response can hold.
    for (let i=30;i<43;i++) await process(frame(i,false,identifier,new Date(Date.now()-360_000)));
    const bounded = (await (await request(owner,'/location')).json()).radio_positions;
    assert.equal(bounded.length,10);
    assert.equal(bounded[0].packet_id,history[0].packet_id);
    assert.equal(bounded[0].fresh,false);
    assert.equal(bounded[0].position.source,'cell');
    assert.ok(bounded.slice(1).every(row=>row.status==='unresolved'));
    const diagnostics = await (await request(owner,'/diagnostics')).json();
    assert.equal(diagnostics.last_accepted_f0.cell_count,2);
    assert.ok(diagnostics.last_accepted_f0.received_at);
    assert.ok(diagnostics.observation.received_at);
    assert.equal(diagnostics.last_cell_position.packet_id,history[0].packet_id);
    assert.equal(diagnostics.last_cell_position.freshness,'historical');
    assert.equal(diagnostics.radio_positions[0].failure,'historical_observation');
    assert.ok(!JSON.stringify(diagnostics).includes('01234567'));
    assert.ok(!Object.hasOwn(diagnostics.last_accepted_f0,'records'));
    assert.equal(requests.length,2);
  }
  for (let i=5;i<(method === 'cell' ? 14 : 13);i++) await process(frame(i));
  await db.query(`UPDATE telemetry_aovx_radio_resolution
    SET attempted_at=now()-interval '1 day' WHERE binding_id IN
      (SELECT id FROM telemetry_aovx_device_bindings WHERE device_id=$1)`,[secondDevice.id]);
  await db.query(`UPDATE telemetry_aovx_radio_resolution SET attempted_at=now(),status='unresolved'
    WHERE (status='pending' OR attempted_at IS NOT NULL) AND binding_id IN (SELECT id FROM telemetry_aovx_device_bindings WHERE device_id=$1)`,[device.id]);
  await process(frame(25,false,secondIdentifier),secondIdentifier);
  await delay(2200);
  assert.equal(requests.length,2,'stored reservations enforce the shared daily budget across trackers');
  await telemetry.revokeAovxDevice(owner.tenant_id,identifier);
  assert.deepEqual((await (await request(owner,'/radio-positions')).json()).positions,[]);
  const revoked = await (await request(owner,'/diagnostics')).json();
  assert.equal(revoked.last_cell_position,null);
  assert.equal(revoked.last_accepted_f0,null);
  if (method === 'cell') {
    const rebound = await telemetry.register(foreign.tenant_id,{label:'Rebound tracker',mode:'real'});
    await telemetry.bindAovxDevice(foreign.tenant_id,foreign.id,{device_id:rebound.id,device_id_bcd:identifier});
    await process(frame(26,false,identifier,secondTime));
    const {rows:[{count}]} = await db.query(`SELECT count(*)::int FROM telemetry_aovx_radio_resolution r
      JOIN telemetry_aovx_device_bindings b ON b.id=r.binding_id WHERE b.device_id=$1 AND (r.status='pending' OR r.attempted_at IS NOT NULL)`,[rebound.id]);
    assert.equal(count,0);
  }
});
