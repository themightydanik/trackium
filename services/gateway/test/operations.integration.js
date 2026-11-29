import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import pg from 'pg';
import { readConfig } from '../src/config.js';
import { createRuntime } from '../src/cargo/runtime.js';
import { createShipmentService } from '../src/cargo/shipments.js';
import { hash } from '../src/cargo/shared.js';
import { csrf } from '../src/cargo/pairing.js';
import { createTelemetryService, provisionTenant } from '../src/telemetry/service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL required (disposable database)');

test('operational commands preserve an independent append-only ledger', async t => {
  const schema = 'operations_test_' + randomUUID().replaceAll('-', '');
  const admin = new pg.Pool({ connectionString: url });
  await admin.query('CREATE SCHEMA ' + schema);
  const directory = await mkdtemp(join(tmpdir(), 'trackium-operations-mail-'));
  const db = new pg.Pool({ connectionString: url, options: '-c search_path=' + schema });
  const config = {
    ...readConfig({ DATABASE_URL: url, PUBLIC_ORIGIN: 'http://127.0.0.1', ENABLE_WEB_WORKSPACE: 'true',
      CUSTOMER_ACCOUNTS_ENABLED: 'true', CUSTOMER_MAIL_PROVIDER: 'local', ACCOUNT_MAIL_DIRECTORY: directory }),
    host: '127.0.0.1', httpPort: 0, tcpPort: 0
  };
  const runtime = createRuntime(db, config, { worker: false });
  t.after(async () => {
    await runtime.gateway.shutdown();
    await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
    await admin.end();
    await rm(directory, { recursive: true, force: true });
  });
  await runtime.gateway.start();
  config.publicOrigin = 'http://127.0.0.1:' + runtime.gateway.api.address().port;
  const a = await provisionTenant(db, 'Operations A');
  const b = await provisionTenant(db, 'Operations B');
  const telemetry = createTelemetryService(db);
  const shipments = createShipmentService(db);
  const create = async tenant => {
    const device = await telemetry.register(tenant, { label: 'Test tracker', mode: 'real' });
    return shipments.create(tenant, {
      name: 'Test shipment', device_id: device.id,
      route: [{ name: 'Origin', latitude: 50, longitude: 30, radius_m: 100 },
        { name: 'Destination', latitude: 50.1, longitude: 30.1, radius_m: 100 }],
      conditions: { temperature_min_c: 2, temperature_max_c: 8 }
    });
  };
  const first = await create(a.tenant_id);
  const second = await create(a.tenant_id);
  const foreign = await create(b.tenant_id);
  const account = async (role, tenant = a.tenant_id) => {
    const id = randomUUID(), token = randomBytes(32).toString('base64url');
    await db.query('INSERT INTO customer_accounts VALUES($1,$2,$3,now())', [id, id + '@example.test', 'unused']);
    await db.query('INSERT INTO customer_members(account_id,tenant_id,role) VALUES($1,$2,$3)', [id, tenant, role]);
    const session = randomUUID();
    await db.query('INSERT INTO customer_sessions(id,account_id,tenant_id,token_hash) VALUES($1,$2,$3,$4)',
      [session, id, tenant, hash(token)]);
    return { id, token, session };
  };
  const owner = await account('owner');
  const manager = await account('admin');
  const dispatcher = await account('dispatcher');
  const viewer = await account('viewer');
  const driver = await account('driver');
  const warehouse = await account('warehouse');
  const other = await account('owner', b.tenant_id);
  const call = async (actor, path, method = 'GET', data, extra = {}) => {
    const response = await fetch(config.publicOrigin + path, {
      method,
      headers: {
        'sec-fetch-site': 'same-origin', 'x-trackium-client': 'cargo-v2', origin: config.publicOrigin,
        ...(actor ? { cookie: 'trk_account=' + actor.token, 'x-csrf-token': csrf(actor.token) } : {}),
        ...(data && { 'content-type': 'application/json' }), ...extra
      },
      body: data && JSON.stringify(data)
    });
    return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie') };
  };
  const path = id => '/v1/shipments/' + id + '/operations';
  const endpoint = path(first.id);
  const {rows: points} = await db.query('SELECT id FROM cargo_checkpoints WHERE shipment_id=$1 ORDER BY ordinal',[first.id]);
  const [origin,destination] = points.map(point => point.id);
  const {rows:[wrong]} = await db.query('SELECT id FROM cargo_checkpoints WHERE shipment_id=$1 LIMIT 1',[second.id]);
  const time = (offset = 0) => new Date(Date.now() + offset).toISOString();
  const command = (kind, version, extra = {}) => ({
    request_id:randomUUID(), kind, expected_version:version, occurred_at:time(),
    reason:'checkpoint_activity', ...extra
  });
  const post = (actor, input, at = endpoint) => call(actor,at,'POST',input);
  assert.equal((await call(owner,endpoint)).status,404);
  config.shipmentOperationsEnabled = true;
  for (const actor of [viewer,driver,warehouse])
    assert.equal((await post(actor,command('arrival',0,{checkpoint_id:origin}))).status,404);
  assert.equal((await call(other,endpoint)).status,404);
  assert.equal((await call(owner,path(foreign.id))).status,404);
  assert.equal((await call(null,endpoint,'GET',undefined,{authorization:'Bearer '+a.token})).status,404);
  assert.equal((await call(null,endpoint)).status,401);
  assert.equal((await call(owner,endpoint,'POST',command('issue',0),{'x-csrf-token':'bad'})).status,403);
  assert.equal((await post(owner,command('arrival',0,{checkpoint_id:origin}))).status,409);
  await shipments.update(a.tenant_id,first.id,{
    route:[{name:'Replaced origin',latitude:50,longitude:30,radius_m:100},
      {name:'Reordered destination',latitude:50.1,longitude:30.1,radius_m:100}]
  });
  const {rows: replaced} = await db.query('SELECT id FROM cargo_checkpoints WHERE shipment_id=$1 ORDER BY ordinal',[first.id]);
  const [start,end] = replaced.map(point => point.id);
  assert.notEqual(start,origin);
  assert.notEqual(end,destination);
  await shipments.change(a.tenant_id,first.id,'active');
  for (const checkpoint_id of [wrong.id,origin])
    assert.equal((await post(owner,command('arrival',0,{checkpoint_id}))).status,404);
  assert.equal((await post(owner,command('issue',0,{gps:{latitude:1, longitude:2}}))).status,400);
  const snapshot = async () => {
    const records = ['cargo_shipments','cargo_checkpoints','cargo_events','cargo_outbox',
      'telemetry_events','cargo_road_route_revisions','cargo_proofs','cargo_integritas_requests'];
    return Promise.all(records.map(table => db.query('SELECT to_jsonb(t) AS record FROM '+table+' t ORDER BY 1')
      .then(result=>result.rows)));
  };
  const before = await snapshot();
  const earlyDeparture = command('departure',0,{checkpoint_id:start,occurred_at:time(-2000)});
  const firstReport = await post(dispatcher,earlyDeparture);
  assert.equal(firstReport.status,201,JSON.stringify(firstReport.body));
  assert.equal(firstReport.body.event.actor_account_id,dispatcher.id);
  assert.equal(firstReport.body.event.actor_role,'dispatcher');
  assert.equal(firstReport.body.event.source,'MANUAL_USER');
  assert.equal(firstReport.body.event.occurred_at,earlyDeparture.occurred_at);
  assert.ok(Date.parse(firstReport.body.event.received_at) > Date.parse(earlyDeparture.occurred_at));
  assert.deepEqual(firstReport.body.event.checkpoint,{id:start,name:'Replaced origin',ordinal:0});
  assert.deepEqual(firstReport.body.event.review_flags,['missing_prerequisite']);
  assert.equal(firstReport.body.outcome,'pending_review');
  assert.deepEqual(firstReport.body.projection.checkpoints,{});
  assert.equal((await post(dispatcher,{...earlyDeparture,reason:'correction',note:'Different payload'})).status,409);
  assert.equal((await post(owner,earlyDeparture)).status,409);
  const decision = (kind, version, report, extra = {}) =>
    command(kind,version,{report_id:report.body.event.id,...extra});
  const review = (actor, version, report, action) =>
    post(actor,decision('review',version,report,{decision:action}));
  assert.equal((await review(dispatcher,1,firstReport,'reject')).status,403);
  assert.equal((await review(owner,1,firstReport,'accept')).status,409);
  const late = await post(dispatcher,command('arrival',1,{checkpoint_id:start,occurred_at:time(-90000000)}));
  assert.equal(late.status,201);
  assert.deepEqual(late.body.event.review_flags,['late_report']);
  assert.equal((await review(manager,2,late,'accept')).body.outcome,'accepted');
  assert.equal((await review(manager,3,firstReport,'accept')).body.outcome,'accepted');
  const arrival = await post(owner,command('arrival',4,{checkpoint_id:end}));
  assert.equal((await review(manager,5,arrival,'accept')).body.outcome,'accepted');
  const wrongHandoff = await post(dispatcher,command('handoff',6,{checkpoint_id:start}));
  assert.deepEqual(wrongHandoff.body.event.review_flags,['wrong_checkpoint_kind']);
  assert.equal((await post(manager,decision('confirm_receipt',7,wrongHandoff))).status,409);
  assert.equal((await review(manager,7,wrongHandoff,'reject')).body.outcome,'rejected');
  const handoff = await post(owner,command('handoff',8,{checkpoint_id:end}));
  assert.equal(handoff.body.outcome,'pending_review');
  assert.equal(handoff.body.projection.checkpoints[end].handoff,undefined);
  assert.equal((await review(manager,9,handoff,'accept')).status,409);
  assert.equal((await post(owner,decision('confirm_receipt',9,handoff))).status,409);
  const receiptCommand = decision('confirm_receipt',9,handoff);
  const receipt = await post(manager,receiptCommand);
  assert.equal(receipt.body.outcome,'accepted');
  assert.equal(receipt.body.projection.checkpoints[end].handoff.report_id,handoff.body.event.id);
  const duplicate = await post(dispatcher,earlyDeparture);
  assert.equal(duplicate.status,200);
  assert.deepEqual(duplicate.body,{...firstReport.body,replayed:true});
  assert.equal((await post(dispatcher,command('issue',9))).status,409);
  const competing = await Promise.all([post(owner,command('issue',10)),post(manager,command('issue',10))]);
  assert.deepEqual(competing.map(r=>r.status).sort(),[201,409]);
  const winner = competing.find(r=>r.status===201);
  assert.equal(winner.body.projection.open_issues,1);
  assert.equal((await review(owner,11,winner,'resolve')).body.projection.open_issues,0);
  const read = await call(owner,endpoint+'?after=0&limit=2');
  assert.equal(read.body.version,12);
  assert.equal(read.body.next_after,2);
  assert.equal(read.body.events[0].outcome,'pending_review');
  assert.deepEqual(await snapshot(),before);
  const conflicting = await post(owner,command('arrival',12,{checkpoint_id:end,occurred_at:time(-3600000)}));
  assert.equal(conflicting.status,201);
  assert.ok(conflicting.body.event.review_flags.includes('already_accepted'));
  assert.ok(conflicting.body.event.review_flags.includes('occurrence_precedes_prerequisite'));
  assert.equal((await review(manager,13,conflicting,'accept')).status,409);
  assert.equal((await review(manager,13,conflicting,'reject')).body.outcome,'rejected');
  const ledgerCounts = await call(owner,endpoint+'?after=14');
  assert.deepEqual(ledgerCounts.body.events,[]);
  await assert.rejects(db.query('UPDATE cargo_operational_events SET note=$2 WHERE id=$1',
    [firstReport.body.event.id,'mutable']),/immutable/);
  await db.query('UPDATE customer_sessions SET expires_at=now() WHERE id=$1',[dispatcher.session]);
  assert.equal((await post(dispatcher,earlyDeparture)).status,401);

  const secondPath = path(second.id);
  await shipments.change(a.tenant_id,second.id,'active');
  const race = await Promise.all([
    call(owner,'/v1/shipments/'+second.id+'/transitions','POST',{status:'cancelled'}),
    post(owner,command('issue',0),secondPath)
  ]);
  assert.equal(race[0].status,200);
  assert.ok([201,409].includes(race[1].status));
  assert.equal((await call(owner,secondPath)).body.version,race[1].status === 201 ? 1 : 0);
  assert.equal((await post(owner,command('issue',0),secondPath)).status,409);
  const ledgerBeforeReplay = (await call(owner,endpoint)).body;
  await shipments.change(a.tenant_id,first.id,'cancelled');
  const archivedState = (await call(owner,'/v1/shipments/'+first.id)).body;
  const assertReplay = async (actor,input,original,at = endpoint) => {
    const replay = await post(actor,input,at);
    assert.equal(replay.status,200);
    assert.deepEqual(replay.body,{...original.body,replayed:true});
  };
  await assertReplay(manager,receiptCommand,receipt);
  assert.equal((await post(owner,receiptCommand)).status,409);
  assert.equal((await post(manager,{...receiptCommand,reason:'handoff'})).status,409);
  assert.equal((await post(owner,command('issue',14))).status,409);
  assert.equal((await call(owner,'/v1/shipments/'+first.id+'/workspace/archive','POST',{
    request_id:randomUUID(),expected_version:archivedState.workspace_version,
    expected_sequence:String(archivedState.event_sequence)
  })).status,200);
  await assertReplay(manager,receiptCommand,receipt);
  assert.equal((await post(owner,command('issue',14))).status,409);
  await db.query("UPDATE customer_members SET role='dispatcher' WHERE account_id=$1",[manager.id]);
  assert.equal((await post(manager,receiptCommand)).status,403);
  await db.query("UPDATE customer_members SET role='admin' WHERE account_id=$1",[manager.id]);
  assert.equal((await post(manager,receiptCommand)).status,409);
  await db.query('DELETE FROM customer_members WHERE account_id=$1',[manager.id]);
  assert.equal((await post(manager,receiptCommand)).status,404);
  assert.equal((await post(dispatcher,earlyDeparture)).status,401);
  assert.deepEqual((await call(owner,endpoint)).body,ledgerBeforeReplay);

  const finished = await create(a.tenant_id);
  const finishedPath = path(finished.id);
  await shipments.change(a.tenant_id,finished.id,'active');
  const issue = command('issue',0);
  const original = await post(owner,issue,finishedPath);
  assert.equal(original.status,201);
  // Satisfy Cargo's existing delivery prerequisite independently of the report.
  await db.query('UPDATE cargo_checkpoints SET visited_at=now() WHERE tenant_id=$1 AND shipment_id=$2',
    [a.tenant_id,finished.id]);
  for (const status of ['delivered','completed']) {
    await shipments.change(a.tenant_id,finished.id,status);
    await assertReplay(owner,issue,original,finishedPath);
    assert.equal((await post(owner,command('issue',1),finishedPath)).status,409);
    const ledger = (await call(owner,finishedPath)).body;
    assert.equal(ledger.version,1);
    assert.deepEqual(ledger.events,[original.body.event]);
    assert.deepEqual(ledger.projection,original.body.projection);
  }
});
