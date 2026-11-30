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
import { createIntegritas } from '../src/proofs/integritas.js';
import { TYPES as proofTypes } from '../src/proofs/commitment.js';
import { createTelemetryService, provisionTenant } from '../src/telemetry/service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL required (disposable database)');

test('completion policies close shipments atomically without creating observations', async t => {
  const schema = 'completion_test_' + randomUUID().replaceAll('-', '');
  const admin = new pg.Pool({ connectionString: url });
  await admin.query('CREATE SCHEMA ' + schema);
  const directory = await mkdtemp(join(tmpdir(), 'trackium-completion-mail-'));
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
  const telemetry = createTelemetryService(db,{onEvent:runtime.shipments.onTelemetry});
  const shipments = createShipmentService(db);
  const create = async (tenant,mode = 'real') => {
    const device = await telemetry.register(tenant, { label: 'Test tracker', mode });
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
  const tenant = a.tenant_id;
  const path = id => '/v1/shipments/' + id;
  const result = id => call(owner,path(id)+'/completion');
  const change = (id,status) => call(dispatcher,path(id)+'/transitions','POST',{status});
  const complete = (actor,id,body) => call(actor,path(id)+'/completion','POST',body);
  const command = (versions,method,extra = {}) => ({
    request_id:randomUUID(),expected_cargo_sequence:versions.cargo_sequence,
    expected_operational_version:versions.operational_version,method,reason:'Reviewed delivery evidence',...extra
  });
  const ops = (actor,id,body) => call(actor,path(id)+'/operations','POST',body);
  const event = (kind,version,extra = {}) => ({request_id:randomUUID(),kind,expected_version:version,
    occurred_at:new Date().toISOString(),reason:'checkpoint_activity',...extra});
  assert.equal((await result(first.id)).status,404);
  config.shipmentCompletionEnabled = true;
  config.shipmentOperationsEnabled = true;
  for (const id of [first.id,second.id]) assert.equal((await change(id,'active')).status,200);
  const current = await result(first.id);
  const initial = current.body;
  assert.equal((await result(foreign.id)).status,404);
  assert.equal((await call(other,path(first.id)+'/completion')).status,404);
  for (const actor of [viewer,driver,warehouse]) assert.equal((await complete(actor,first.id,command(initial,'manual'))).status,404);
  assert.deepEqual((await call(viewer,path(first.id)+'/completion')).body,
    {cargo_status:'active',archived:false,closure:null});
  assert.equal((await complete(dispatcher,first.id,command(initial,'manual'))).status,409);
  assert.equal((await complete(dispatcher,first.id,command(initial,'exceptional',{exception_category:'checkpoint_visits_unconfirmed'}))).status,403);
  assert.equal((await complete(owner,second.id,command((await result(second.id)).body,'exceptional',
    {exception_category:'unresolved_incident'}))).status,409);
  assert.equal((await call(owner,path(second.id)+'/completion','POST',command((await result(second.id)).body,'manual'),
    {'x-csrf-token':'invalid'})).status,403);

  const {rows:points} = await db.query('SELECT id FROM cargo_checkpoints WHERE shipment_id=$1 ORDER BY ordinal',[first.id]);
  const [start,end] = points.map(p=>p.id);
  let version = 0;
  const add = async (actor,kind,data) => {
    const answer = await ops(actor,first.id,event(kind,version,data));
    assert.equal(answer.status,201,JSON.stringify(answer.body));
    version++;
    return answer.body.event;
  };
  const accept = report => add(manager,'review',{report_id:report.id,decision:'accept'});
  await accept(await add(dispatcher,'arrival',{checkpoint_id:start}));
  await accept(await add(dispatcher,'departure',{checkpoint_id:start}));
  await accept(await add(dispatcher,'arrival',{checkpoint_id:end}));
  const handoff = await add(dispatcher,'handoff',{checkpoint_id:end});
  let state = (await result(first.id)).body;
  assert.equal((await complete(dispatcher,first.id,command(state,'manual'))).status,409);
  assert.ok(state.unmet_conditions.some(item=>item.step==='handoff'));
  const receipt = await add(manager,'confirm_receipt',{report_id:handoff.id});
  const blocking = await add(dispatcher,'issue',{reason:'damage'});
  state = (await result(first.id)).body;
  assert.equal((await complete(dispatcher,first.id,command(state,'manual'))).status,409);
  assert.ok(state.unmet_conditions.some(item=>item.code==='open_issues'));
  assert.equal((await change(first.id,'delivered')).status,409);
  await add(manager,'review',{report_id:blocking.id,decision:'resolve'});
  const extraReport = await add(dispatcher,'arrival',{checkpoint_id:start});
  const pendingState = (await result(first.id)).body;
  assert.deepEqual(pendingState.unmet_conditions,[{code:'pending_reports',count:1}]);
  assert.equal((await complete(dispatcher,first.id,command(pendingState,'manual'))).status,409);
  await add(manager,'review',{report_id:extraReport.id,decision:'reject'});
  state = (await result(first.id)).body;
  assert.deepEqual(state.unmet_conditions,[]);
  const {rows:[priorAudit]} = await db.query('SELECT * FROM cargo_operational_events WHERE id=$1',[receipt.id]);
  const invalidation = event('invalidate',version,{report_id:state.accepted_evidence[0].decision_id,
    reason:'correction',note:'Original checkpoint acceptance was in error.',expected_cargo_sequence:state.cargo_sequence});
  assert.equal((await ops(dispatcher,first.id,invalidation)).status,403);
  const invalidated = await ops(manager,first.id,invalidation);
  assert.equal(invalidated.status,201,JSON.stringify(invalidated.body));
  version++;
  assert.equal(invalidated.body.outcome,'invalidated');
  assert.equal(invalidated.body.projection.requires_review[end].handoff.decision_id,receipt.id);
  assert.deepEqual((await db.query('SELECT * FROM cargo_operational_events WHERE id=$1',[receipt.id])).rows[0],priorAudit);
  assert.equal((await complete(dispatcher,first.id,command(state,'manual'))).status,409);
  assert.equal((await complete(dispatcher,first.id,command((await result(first.id)).body,'manual'))).status,409);

  await accept(await add(dispatcher,'arrival',{checkpoint_id:start}));
  await accept(await add(dispatcher,'departure',{checkpoint_id:start}));
  await accept(await add(dispatcher,'arrival',{checkpoint_id:end}));
  await add(manager,'confirm_receipt',{report_id:(await add(dispatcher,'handoff',{checkpoint_id:end})).id});
  state = (await result(first.id)).body;
  assert.deepEqual(state.unmet_conditions,[]);
  const legacy = await db.query('SELECT id,sha256,previous_hash FROM cargo_events WHERE shipment_id=$1 ORDER BY sequence',[first.id]);
  const integritas = createIntegritas(db);
  const existingProof = await integritas.prepare(tenant,legacy.rows.at(-1).id);
  const priorProof = (await db.query('SELECT * FROM cargo_integritas_requests WHERE id=$1',[existingProof.id])).rows[0];
  const payload = command(state,'manual');
  const before = await db.query('SELECT count(*)::int AS n FROM telemetry_events WHERE tenant_id=$1',[tenant]);
  const [one,two] = await Promise.all([complete(dispatcher,first.id,payload),complete(dispatcher,first.id,payload)]);
  assert.deepEqual([one.status,two.status].sort(),[200,201]);
  assert.deepEqual(one.body.closure,two.body.closure);
  const closure = one.body.closure;
  assert.equal(closure.cargo_status,'completed');
  assert.equal(closure.method,'manual');
  assert.equal(closure.actor_account_id,dispatcher.id);
  assert.equal(closure.telemetry_corroborated,false);
  assert.equal(closure.accepted_evidence.length,4);
  assert.equal((await complete(dispatcher,first.id,{...payload,reason:'different'})).status,409);
  const ledger = await db.query('SELECT * FROM cargo_events WHERE shipment_id=$1 ORDER BY sequence',[first.id]);
  assert.deepEqual(ledger.rows.slice(0,legacy.rowCount).map(({id,sha256,previous_hash})=>({id,sha256,previous_hash})),legacy.rows);
  assert.deepEqual(ledger.rows.slice(-2).map(row=>row.event_type),['operational_status_changed','operational_status_changed']);
  assert.equal(ledger.rows.at(-1).previous_hash,ledger.rows.at(-2).sha256);
  assert.ok(!proofTypes.includes('operational_status_changed'));
  for (const id of closure.cargo_event_ids) await assert.rejects(integritas.prepare(tenant,id),{status:409});
  assert.deepEqual((await db.query('SELECT * FROM cargo_integritas_requests WHERE id=$1',[existingProof.id])).rows[0],priorProof);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM cargo_checkpoints WHERE shipment_id=$1 AND (visited_at IS NOT NULL OR telemetry_event_id IS NOT NULL)',[first.id])).rows[0].n,0);
  assert.deepEqual((await db.query('SELECT count(*)::int AS n FROM telemetry_events WHERE tenant_id=$1',[tenant])).rows,before.rows);
  await assert.rejects(db.query('UPDATE cargo_shipment_completions SET summary=summary WHERE shipment_id=$1',[first.id]),/immutable/);
  await db.query('DELETE FROM customer_members WHERE account_id=$1',[dispatcher.id]);
  assert.equal((await complete(dispatcher,first.id,payload)).status,404);

  const pending = await ops(owner,second.id,event('issue',0,{reason:'damage'}));
  assert.equal(pending.status,201);
  const exceptionalState = (await result(second.id)).body;
  const exceptionCommand = command(exceptionalState,'exceptional',{exception_category:'unresolved_incident'});
  const exceptional = await complete(owner,second.id,exceptionCommand);
  assert.equal(exceptional.status,201,JSON.stringify(exceptional.body));
  assert.ok(exceptional.body.closure.unmet_conditions.some(item=>item.code==='open_issues'));
  assert.equal((await result(second.id)).body.pending_reports_classification,'terminal_history');
  const terminal = event('review',1,{report_id:pending.body.event.id,decision:'resolve',
    expected_cargo_sequence:exceptional.body.closure.cargo_sequence});
  assert.equal((await ops(manager,second.id,event('review',1,{report_id:pending.body.event.id,decision:'accept',
    expected_cargo_sequence:exceptional.body.closure.cargo_sequence}))).status,409);
  assert.equal((await ops(manager,second.id,terminal)).body.outcome,'resolved');
  const replay = await complete(owner,second.id,exceptionCommand);
  assert.equal(replay.status,200);
  assert.deepEqual(replay.body.closure,exceptional.body.closure);
  const legacyStatus = (await call(owner,path(second.id))).body;
  assert.equal((await call(owner,path(second.id)+'/workspace/archive','POST',{
    request_id:randomUUID(),expected_version:legacyStatus.workspace_version,
    expected_sequence:String(legacyStatus.event_sequence)
  })).status,200);
  assert.deepEqual((await complete(owner,second.id,exceptionCommand)).body,replay.body);

  const synthetic = await create(tenant,'synthetic');
  await runtime.shipments.change(tenant,synthetic.id,'active');
  for (const gps of [{latitude:50,longitude:30},{latitude:50.1,longitude:30.1}]) {
    const input = {schema_version:1,source_event_id:randomUUID(),occurred_at:new Date().toISOString(),gps};
    await telemetry.ingestFixture(tenant,synthetic.device_id,input,JSON.stringify(input));
  }
  const standard = (await result(synthetic.id)).body;
  assert.equal(standard.cargo_status,'delivered');
  assert.equal(standard.standard_prerequisites_met,true);
  const standardClose = await complete(manager,synthetic.id,command(standard,'standard'));
  assert.equal(standardClose.status,201);
  assert.equal(standardClose.body.closure.checkpoint_visit_basis,'synthetic');
  assert.equal(standardClose.body.closure.telemetry_corroborated,false);

  // An existing observation can coexist with an incomplete Cargo visit record.
  const partial = await create(tenant,'synthetic');
  await runtime.shipments.change(tenant,partial.id,'active');
  const sample = {schema_version:1,source_event_id:randomUUID(),occurred_at:new Date().toISOString(),
    gps:{latitude:50,longitude:30}};
  await telemetry.ingestFixture(tenant,partial.device_id,sample,JSON.stringify(sample));
  const incomplete = (await result(partial.id)).body;
  assert.equal(incomplete.cargo_status,'active');
  assert.equal(incomplete.standard_prerequisites_met,false);
  assert.equal((await complete(owner,partial.id,command(incomplete,'exceptional',{
    exception_category:'telemetry_unavailable'
  }))).status,400);
  const declared = command(incomplete,'exceptional',{
    exception_category:'checkpoint_visits_unconfirmed',reason:'Manager reports intermittent tracker contact.'
  });
  const corrected = await complete(owner,partial.id,declared);
  assert.equal(corrected.status,201);
  const recorded = corrected.body.closure;
  assert.equal(recorded.exception_category,'checkpoint_visits_unconfirmed');
  assert.equal(recorded.reason,declared.reason);
  assert.equal(recorded.source,'MANUAL_USER');
  assert.equal(recorded.telemetry_corroborated,false);
  const {rows: recordedEvents} = await db.query(
    'SELECT canonical_payload FROM cargo_events WHERE id=ANY($1::uuid[])',[recorded.cargo_event_ids]);
  assert.equal(recordedEvents.length,2);
  for (const row of recordedEvents) {
    const {completion} = JSON.parse(row.canonical_payload).data;
    assert.equal(completion.exception_category,recorded.exception_category);
    assert.equal(completion.reason,recorded.reason);
    assert.equal(completion.source,recorded.source);
    assert.equal(completion.telemetry_corroborated,false);
  }
  assert.deepEqual((await result(partial.id)).body.closure,recorded);

  const raceShipment = await create(tenant);
  await runtime.shipments.change(tenant,raceShipment.id,'active');
  const raceState = (await result(raceShipment.id)).body;
  const race = await Promise.all([
    complete(owner,raceShipment.id,command(raceState,'exceptional',{exception_category:'checkpoint_visits_unconfirmed'})),
    ops(manager,raceShipment.id,event('issue',0)),
    call(owner,path(raceShipment.id)+'/transitions','POST',{status:'cancelled'})
  ]);
  assert.ok(race.every(response => [200,201,409].includes(response.status)));
  const after = (await result(raceShipment.id)).body;
  assert.ok(['completed','cancelled'].includes(after.cargo_status));
  assert.equal(Boolean(after.closure),race[0].status===201);
  assert.equal(after.operational_version,race[1].status===201 ? 1 : 0);
});
