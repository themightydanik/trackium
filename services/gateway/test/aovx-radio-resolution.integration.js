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
import {encodeAovxFrame} from '../src/aovx/frame.js';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL required (disposable database)');

test('only fresh bound F4 packets queue, with tenant isolation, no retry and no fabricated position', {timeout:18000}, async t => {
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
  const radioProvider = {id:'test', async resolve(request) {requests.push(request); return null;}};
  runtime = createRuntime(db,{
    ...readConfig({DATABASE_URL:url}), host:'127.0.0.1',httpPort:0,tcpPort:0,
    aovxRadioResolutionEnabled:true
  },{radioProvider,logger:{info(){},error(){}}});
  await runtime.gateway.start();
  const request = (key,path) => fetch('http://127.0.0.1:' + runtime.gateway.api.address().port +
    '/v1/devices/'+device.id+path,{headers:{authorization:'Bearer '+key.token}});
  const frame = (sequence,buffered=false,identifierForFrame=identifier) => {
    const body = Buffer.alloc(40);
    if (buffered) body.writeUInt32BE(0x80000000,4);
    const digits = new Date().toISOString().slice(2,19).replace(/\D/g,'');
    Buffer.from(digits,'hex').copy(body,22);
    return encodeAovxFrame({messageId:512,deviceIdBcd:Buffer.from(identifierForFrame,'hex'),
      sequenceNumber:sequence,body:Buffer.concat([body,Buffer.from('f40e0011223344550010223344556600','hex')])});
  };
  async function process(payload,identifierForFrame=identifier) {
    const row = await persistPacket({payload,remoteAddress:'127.0.0.1',
      aovx:{messageId:512,deviceIdBcd:identifierForFrame}},db);
    return runtime.aovxIngestion.processPacket(row.id);
  }
  const fresh = frame(1);
  assert.equal((await process(fresh)).processed,true);
  assert.equal((await process(fresh)).duplicate,true);
  await process(frame(2,true));
  for (let i=0;i<40 && !requests.length;i++) await delay(100);
  assert.deepEqual(requests,[{wifi:['00:11:22:33:44:55','10:22:33:44:55:66'],allowIpFallback:false}]);
  assert.equal((await request(foreign,'/radio-positions')).status,404);
  for (let i=0;i<20;i++) {
    const result = await request(owner,'/radio-positions');
    assert.equal(result.status,200);
    const {positions} = await result.json();
    assert.equal(positions.length,1);
    assert.equal(positions[0].position,null);
    if (positions[0].status==='unresolved') break;
    assert.ok(i<19,'pending outcome never persisted');
    await delay(50);
  }
  await process(frame(3));
  await delay(2200);
  assert.equal(requests.length,1,'device cooldown prevents an immediate second paid lookup');
  await process(frame(4,false,secondIdentifier),secondIdentifier);
  for (let i=0;i<40 && requests.length<2;i++) await delay(100);
  assert.equal(requests.length,2,'another active physical tracker is eligible without a device allowlist');
  const secondResponse = await fetch('http://127.0.0.1:' + runtime.gateway.api.address().port +
    '/v1/devices/' + secondDevice.id + '/radio-positions',
    {headers:{authorization:'Bearer '+foreign.token}});
  assert.equal(secondResponse.status,200);
  assert.equal((await secondResponse.json()).positions.length,1);
  assert.equal((await (await request(owner,'/location')).json()).location,null);
  await telemetry.revokeAovxDevice(owner.tenant_id,identifier);
  assert.deepEqual((await (await request(owner,'/radio-positions')).json()).positions,[]);
});
