import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import pg from 'pg';
import { readConfig } from '../src/config.js';
import { createRuntime } from '../src/cargo/runtime.js';
import { appendEvent, createShipmentService, shipment } from '../src/cargo/shipments.js';
import { hash, transaction } from '../src/cargo/shared.js';
import { csrf } from '../src/cargo/pairing.js';
import { encodeAovxFrame } from '../src/aovx/frame.js';
import { persistPacket } from '../src/journal.js';
import { createIntegritas } from '../src/proofs/integritas.js';
import { createRouteRevisions } from '../src/routing/revisions.js';
import { buildCommitment } from '../src/proofs/commitment.js';
import { createTelemetryService, provisionTenant, issueKey } from '../src/telemetry/service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL required (disposable database)');

test('evidence timeline is scoped, stable and explicit about provenance', async t => {
  const schema = 'timeline_test_' + randomUUID().replaceAll('-', '');
  const admin = new pg.Pool({ connectionString: url });
  await admin.query('CREATE SCHEMA ' + schema);
  const directory = await mkdtemp(join(tmpdir(), 'trackium-evidence-mail-'));
  const db = new pg.Pool({ connectionString: url, options: '-c search_path=' + schema });
  const config = {
    ...readConfig({ DATABASE_URL: url, PUBLIC_ORIGIN: 'http://127.0.0.1', ENABLE_WEB_WORKSPACE: 'true',
      INTEGRITAS_MODE: 'test', ENABLE_LOCAL_NOTIFICATIONS: 'true', CUSTOMER_ACCOUNTS_ENABLED: 'true', CUSTOMER_MAIL_PROVIDER: 'local', ACCOUNT_MAIL_DIRECTORY: directory }),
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
  const routesPath = path(first.id)+'/road-routes';
  const membershipSentinel = 'private-membership-sentinel';
  const auditSentinel = 'private-audit-sentinel';
  const privateData = {actor_account_id:manager.id,membership_epoch:membershipSentinel,audit_note:auditSentinel};
  const stops = first.route.map(({latitude,longitude}) => ({latitude,longitude,...privateData}));
  const graph = {id:'1'.repeat(64),engine_version:'3.6.3',osm_snapshot:'2026-01-01',...privateData};
  const truck = {height_m:4,width_m:2.5,length_m:12,weight_t:20,axle_load_t:8,...privateData};
  let distance = 14000;
  const routeFixture = createRouteRevisions(db,{async calculate() {
    return {profile:'truck',calculated_at:'2026-01-01T00:00:00Z',graph,truck,
      route:{geometry_format:'polyline6',distance_m:distance,estimated_duration_s:1200,...privateData,
        legs:[{shape:'_gwj~A_k{fj@_ibE_ibE',distance_m:distance,estimated_duration_s:1200,...privateData,
          maneuvers:[{type:1,instruction:'Continue',distance_m:distance,estimated_duration_s:1200,
            begin_shape_index:0,end_shape_index:1,...privateData}]}]},
      alternatives:{status:'unsupported',routes:[],...privateData},
      warnings:['STATIC_OSM_SNAPSHOT',privateData], ...privateData};
  }});
  const keys = [tenant,first.id];
  const {revision:base} = await routeFixture.propose({account_id:manager.id},keys,{points:stops,profile:'truck',truck},0,randomUUID());
  await routeFixture.transition({account_id:manager.id},keys,base.id,'approve',1);
  await routeFixture.transition({account_id:manager.id},keys,base.id,'activate',2);
  distance += 1000;
  const {revision:target} = await routeFixture.propose({account_id:manager.id},keys,{points:stops,profile:'truck',truck},3,randomUUID());
  const comparePath = routesPath+'/compare?base_revision='+base.id+'&target_revision='+target.id;
  const assertMinimized = response => {
    assert.equal(response.status,200);
    for (const sentinel of [manager.id,owner.id,membershipSentinel,auditSentinel,'Private closure rationale'])
      assert.ok(!JSON.stringify(response.body).includes(sentinel),'private sentinel escaped');
    return response.body;
  };
  for (const endpoint of [routesPath,routesPath+'/active',routesPath+'/'+target.id,comparePath]) {
    const allowed = await call(manager,endpoint);
    assert.equal(allowed.status,200);
    assert.ok(JSON.stringify(allowed.body).includes(membershipSentinel));
    const restricted = assertMinimized(await call(viewer,endpoint));
    assert.equal(restricted.generation,4);
    assert.equal(restricted.active_revision_id,base.id);
  }
  const active = (await call(viewer,routesPath+'/active')).body.revision;
  assert.equal(active.calculation.route.legs[0].shape,base.calculation.route.legs[0].shape);
  assert.equal(active.calculation.route.legs[0].maneuvers[0].instruction,'Continue');
  assert.deepEqual(active.audit.map(entry=>entry.state),['proposed','approved','active']);
  assert.deepEqual(Object.keys(active.audit[0]).sort(),['generation','occurred_at','state']);
  const compare = (await call(viewer,comparePath)).body;
  assert.deepEqual(compare.delta,{distance_m:1000,estimated_duration_s:0});
  assert.equal(compare.from.id,base.id);
  assert.equal(compare.to.id,target.id);
  assert.equal(compare.to.truck.weight_t,20);
  assert.deepEqual(compare.from.stops,stops.map(({latitude,longitude}) => ({latitude,longitude})));
  assert.equal((await call(other,comparePath)).status,404);

  // Legacy JSONB can contain extra keys even though current writes validate their input.
  await db.query(`UPDATE cargo_shipments SET route=(
    SELECT jsonb_agg(stop || $2::jsonb ORDER BY ordinal)
    FROM jsonb_array_elements(route) WITH ORDINALITY AS entries(stop,ordinal)
  ), conditions=conditions || $2::jsonb WHERE id=$1`,[first.id,privateData]);
  assert.ok(JSON.stringify((await call(manager,path(first.id))).body).includes(auditSentinel));
  assertMinimized(await call(viewer,path(first.id)));
  assertMinimized(await call(viewer,'/v1/shipments'));
  await db.query('UPDATE cargo_shipments SET route=$2,conditions=$3 WHERE id=$1',
    [first.id,JSON.stringify(first.route),first.conditions]);

  const timeline = (actor,id = first.id,query = '') => call(actor,path(id)+'/evidence-timeline'+query);
  assert.equal((await timeline(owner)).status,404);
  config.shipmentEvidenceEnabled = true;
  config.shipmentOperationsEnabled = true;
  config.shipmentCompletionEnabled = true;
  const write = (actor,endpoint,input) => call(actor,path(first.id)+'/'+endpoint,'POST',input);
  for (const actor of [other,driver,warehouse]) assert.equal((await timeline(actor)).status,404);
  assert.equal((await timeline(owner,foreign.id)).status,404);
  assert.equal((await timeline(owner,first.id,'?limit=101')).status,400);
  assert.equal((await timeline(owner,first.id,'?cursor=invalid')).status,400);
  assert.equal((await write(owner,'evidence-timeline',{})).status,405);

  // Invisible additions do not invalidate a Viewer cursor.
  await runtime.shipments.change(tenant,first.id,'active');
  const bcd = '111222333444';
  await telemetry.bindAovxDevice(tenant,null,{device_id:first.device_id,device_id_bcd:bcd});
  const raw = Buffer.alloc(40);
  raw.writeUInt32BE(0x80000012,4);
  Buffer.from('261119163552','hex').copy(raw,22);
  const packet = await persistPacket({
    payload:encodeAovxFrame({messageId:0x0200,deviceIdBcd:Buffer.from(bcd,'hex'),sequenceNumber:1,body:raw}),
    aovx:{messageId:0x0200,deviceIdBcd:bcd,sequenceNumber:1}
  },db);
  const processed = await runtime.aovxIngestion.processPacket(packet.id);
  assert.equal(processed.duplicate,false);

  const {rows:[point]} = await db.query('SELECT id FROM cargo_checkpoints WHERE shipment_id=$1 ORDER BY ordinal',[first.id]);
  const makeOperation = (kind,version,extra) => ({kind,request_id:randomUUID(),expected_version:version,
    occurred_at:new Date().toISOString(),reason:'checkpoint_activity',...extra});
  const report = await write(dispatcher,'operations',makeOperation('arrival',0,{checkpoint_id:point.id,note:'Private report'}));
  assert.equal(report.status,201);
  const accept = await write(manager,'operations',makeOperation('review',1,{report_id:report.body.event.id,decision:'accept'}));
  assert.equal(accept.status,201);
  const basis = (await call(owner,path(first.id)+'/completion')).body;
  const corrected = await write(manager,'operations',makeOperation('invalidate',2,{
    report_id:accept.body.event.id,reason:'correction',note:'Correction',expected_cargo_sequence:basis.cargo_sequence
  }));
  assert.equal(corrected.status,201);
  const invalidatedReport = (await timeline(owner)).body.items.find(item=>item.source_id===report.body.event.id);
  assert.equal(invalidatedReport.operational_disposition,'requires_review');
  assert.ok(invalidatedReport.related.some(link=>link.id===corrected.body.event.id && link.relation==='requires_review_due_to'));
  const replacement = await write(dispatcher,'operations',makeOperation('arrival',3,{checkpoint_id:point.id}));
  assert.equal(replacement.status,201);
  const replacementDecision = await write(manager,'operations',makeOperation('review',4,{
    report_id:replacement.body.event.id,decision:'accept'
  }));
  assert.equal(replacementDecision.status,201);
  const issue = await write(dispatcher,'operations',makeOperation('issue',5,{reason:'damage'}));
  assert.equal(issue.status,201);
  const closure = await write(owner,'completion',{method:'exceptional',exception_category:'unresolved_incident',
    reason:'Private closure rationale',request_id:randomUUID(),expected_cargo_sequence:basis.cargo_sequence,expected_operational_version:6});
  assert.equal(closure.status,201);
  const beforeDisposition = await timeline(owner,first.id,'?limit=2');
  const resolved = await write(manager,'operations',makeOperation('review',6,{
    report_id:issue.body.event.id,decision:'resolve',expected_cargo_sequence:closure.body.closure.cargo_sequence
  }));
  assert.equal(resolved.status,201);
  assert.equal((await timeline(owner,first.id,'?cursor='+beforeDisposition.body.next_cursor)).status,409);

  const {rows:[anchor]} = await db.query(
    "SELECT * FROM cargo_events WHERE tenant_id=$1 AND shipment_id=$2 AND event_type='status_changed'",[tenant,first.id]);
  const integritas = createIntegritas(db);
  const prepared = await integritas.prepare(tenant,anchor.id);
  await integritas.tick(); await integritas.tick(); await integritas.tick();
  const minima = randomUUID();
  const address = '0x'+'1'.repeat(64);
  const commitment = buildCommitment(anchor,{mode:'live',chain:'0x00',publisherAddress:address});
  await db.query(`INSERT INTO cargo_proofs(id,tenant_id,shipment_id,event_id,sequence,mode,chain_id,publisher_address,
    commitment,commitment_canonical,commitment_sha256,wire,custom_id,required_depth,state)
    VALUES($1,$2,$3,$4,$5,'live','0x00',$6,$7,$8,$9,$10,$11,2,'submitted')`,
  [minima,tenant,first.id,anchor.id,anchor.sequence,address,commitment.envelope,commitment.canonical,
    commitment.digest,commitment.wire,'timeline-fixture']);
  await db.query('UPDATE cargo_proofs SET test_receipt=$2 WHERE id=$1',[minima,JSON.stringify(privateData)]);
  await db.query(`INSERT INTO cargo_notification_deliveries(tenant_id,event_id,state,attempts,last_error)
    VALUES($1,$2,'failed',3,'LOCAL_INBOX_WRITE_FAILED')`,[tenant,anchor.id]);
  const notifications = assertMinimized(await call(viewer,'/v1/notifications'));
  assert.equal(notifications.notifications[0].event_id,anchor.id);
  assert.ok(!Object.hasOwn(notifications.notifications[0],'last_error'));
  assert.equal((await call(manager,'/v1/notifications')).body.notifications[0].last_error,'LOCAL_INBOX_WRITE_FAILED');
  const [{sequence:closingSequence,canonical_payload:originalBytes,sha256:originalHash}] = (await db.query(
    "SELECT sequence,canonical_payload,sha256 FROM cargo_events WHERE shipment_id=$1 AND event_type='operational_status_changed' ORDER BY sequence LIMIT 1",
    [first.id])).rows;
  assert.ok(originalBytes.includes('Private closure rationale'));
  const events = path(first.id)+'/events';
  const laterPage = '?limit=1&after='+(Number(closingSequence)-1);
  const restricted = await call(viewer,events+laterPage);
  assertMinimized(restricted);
  assert.equal(restricted.status,200);
  assert.equal(restricted.body.next_after,Number(closingSequence));
  assert.deepEqual(Object.keys(restricted.body.events[0]).sort(),
    ['id','shipment_id','sequence','event_type','event_time','recorded_at','source_trust','payload'].sort());
  assert.deepEqual(restricted.body.events[0].payload,{from:'active',to:'delivered'});
  const original = await call(manager,events+laterPage);
  assert.equal(original.body.events[0].canonical_payload,originalBytes);
  assert.equal(original.body.events[0].sha256,originalHash);
  const detail = await call(viewer,path(first.id));
  assert.equal(detail.status,200);
  assert.ok(detail.body.checkpoints.length);
  assert.ok(detail.body.checkpoints.every(row=>!Object.hasOwn(row,'telemetry_event_id')));
  assert.ok(!Object.hasOwn(detail.body,'head_hash'));
  const proofPage = path(first.id)+'/proofs?limit=1';
  const proofDetail = '/v1/proofs/'+minima;
  const testProof = '/v1/integritas/proofs/'+prepared.id;
  for (const target of [proofPage,proofDetail,'/v1/integritas/proofs']) {
    const response = await call(viewer,target);
    assert.equal(response.status,200);
    assertMinimized(response);
    const row = response.body.proofs?.[0] ?? response.body;
    for (const field of ['canonical_payload','commitment','wire','evidence_sha3_256','operation_id','publisher_address','test_receipt'])
      assert.ok(!Object.hasOwn(row,field),field);
  }
  assert.equal((await call(viewer,proofPage)).body.next_cursor,minima);
  for (const target of [proofDetail,testProof]) {
    assert.equal((await call(viewer,target+'/bundle')).status,403);
    assert.equal((await call(viewer,target+'/verify','POST',{})).status,403);
    assert.equal((await call(owner,target+'/bundle')).status,200);
    assert.equal((await call(other,target+'/bundle')).status,404);
  }
  assert.equal((await call(viewer,proofDetail+'/local-job')).status,403);
  const reader = await issueKey(db,tenant,['read']);
  const readerAuth = {authorization:'Bearer '+reader.token};
  assert.deepEqual((await call(null,events+laterPage,'GET',undefined,readerAuth)).body,restricted.body);
  assert.equal((await call(null,proofDetail+'/bundle','GET',undefined,readerAuth)).status,403);
  const exported = await call(owner,proofDetail+'/bundle');
  assert.equal(exported.body.proof.wire,commitment.wire);
  assert.deepEqual(JSON.parse(exported.body.proof.test_receipt),privateData);
  assert.equal(exported.body.records.at(-1).canonical_payload,anchor.canonical_payload);
  assert.equal((await call(other,events)).status,404);
  assert.equal((await call(other,proofDetail)).status,404);
  assert.equal((await call(viewer,path(foreign.id))).status,404);

  const initial = await timeline(owner);
  assert.equal(initial.status,200,JSON.stringify(initial.body));
  const anchorItem = initial.body.items.find(item=>item.source_id===anchor.id);
  assert.equal(anchorItem.integrity.length,2);
  assert.deepEqual(anchorItem.integrity.map(({system,state,integrity_status})=>({system,state,integrity_status})),[
    {system:'integritas',state:'verified',integrity_status:'test_only'},
    {system:'minima',state:'submitted',integrity_status:'not_confirmed'}
  ]);
  assert.equal(anchorItem.integrity[0].id,prepared.id);
  assert.equal(initial.body.items.filter(item=>item.source_id===anchor.id).length,1);
  const reportItem = initial.body.items.find(item=>item.source_id===report.body.event.id);
  assert.equal(reportItem.recorded_outcome,'pending_review');
  assert.equal(reportItem.operational_disposition,'historically_accepted');
  assert.ok(reportItem.related.some(link=>link.id===accept.body.event.id && link.relation==='decision'));
  const acceptItem = initial.body.items.find(item=>item.source_id===accept.body.event.id);
  assert.equal(acceptItem.operational_disposition,'invalidated');
  assert.equal(initial.body.items.find(item=>item.source_id===issue.body.event.id).operational_disposition,'resolved');
  const close = initial.body.items.find(item=>item.source==='closure');
  assert.equal(close.data.telemetry_corroborated,false);
  assert.deepEqual(close.related.filter(link=>link.source==='cargo').map(link=>link.id),closure.body.closure.cargo_event_ids);
  assert.deepEqual(close.related.filter(link=>link.source==='operational').map(link=>link.id),
    [replacement.body.event.id,replacementDecision.body.event.id]);
  assert.ok(!initial.body.items.find(item=>item.source_id===corrected.body.event.id).related
    .some(link=>link.id===replacementDecision.body.event.id));
  const observed = initial.body.items.find(item=>item.observation);
  assert.equal(observed.observation.trust,'unverified');
  assert.equal(observed.observation.position_recorded,false);
  assert.equal(observed.integrity.length,0);
  assert.ok(!Object.hasOwn(observed.observation,'payload'));
  assert.equal((await timeline(owner,second.id)).body.items.length,1);

  const firstPage = await timeline(owner,first.id,'?limit=1');
  const viewerPage = await timeline(viewer,first.id,'?limit=1');
  assert.ok(viewerPage.body.next_cursor);
  await db.query(`UPDATE cargo_proofs SET state='confirmed',confirmations=2,txpow_id=$2,
    verification='{"status":"confirmed"}',last_checked_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1`,
  [minima,'0x'+'2'.repeat(64)]);
  assert.equal((await timeline(owner,first.id,'?cursor='+firstPage.body.next_cursor)).status,409);
  assert.equal((await timeline(owner,second.id,'?cursor='+firstPage.body.next_cursor)).status,409);
  const validViewer = await timeline(viewer,first.id,'?limit=1&cursor='+viewerPage.body.next_cursor);
  assert.equal(validViewer.status,200);
  assert.deepEqual(new Set([...viewerPage.body.items,...validViewer.body.items].map(item=>item.source)),new Set(['cargo','closure']));
  for (const item of [...viewerPage.body.items,...validViewer.body.items]) {
    for (const key of ['actor','related','integrity','trust','associated_device_id','observation']) assert.ok(!Object.hasOwn(item,key));
    assert.ok(!Object.hasOwn(item.data,'reason'));
  }
  const checked = (await timeline(owner)).body.items.find(item=>item.source_id===anchor.id).integrity[1];
  assert.equal(checked.integrity_status,'confirmed_at_last_check');
  assert.ok(checked.checked_at);
  assert.ok(!Object.hasOwn(checked,'publisher_address'));

  const synthetic = await create(tenant,'synthetic');
  await runtime.shipments.change(tenant,synthetic.id,'active');
  const sample = {schema_version:1,source_event_id:randomUUID(),occurred_at:new Date().toISOString(),gps:{latitude:50,longitude:30}};
  await telemetry.ingestFixture(tenant,synthetic.device_id,sample,JSON.stringify(sample));
  const syntheticItems = (await timeline(dispatcher,synthetic.id)).body.items;
  const syntheticObserved = syntheticItems.find(item=>item.observation);
  assert.equal(syntheticObserved.observation.trust,'synthetic');
  assert.ok(syntheticObserved.related.some(link=>link.source==='checkpoint'));
  assert.equal(syntheticItems.filter(item=>item.observation).length,1);

  await transaction(db,tenant,async client=>{
    const row = await shipment(client,tenant,second.id,true);
    for (let i=0;i<215;i++) await appendEvent(client,row,'test_audit',{},'fixture:'+i);
  });
  let cursor = null, revision, seen = [];
  do {
    const page = await timeline(owner,second.id,'?limit=37'+(cursor ? '&cursor='+cursor : ''));
    assert.equal(page.status,200,JSON.stringify(page.body));
    revision ??= page.body.revision;
    assert.equal(page.body.revision,revision);
    assert.ok(page.body.items.length<=37);
    seen.push(...page.body.items);
    cursor = page.body.next_cursor;
  } while (cursor);
  assert.equal(seen.length,216);
  assert.equal(new Set(seen.map(item=>item.id)).size,216);
  const expected = (await db.query('SELECT id FROM cargo_events WHERE shipment_id=$1 ORDER BY recorded_at DESC,id DESC',[second.id])).rows;
  assert.deepEqual(seen.map(item=>item.source_id),expected.map(row=>row.id));
  const stale = await timeline(owner,second.id,'?limit=1');
  await runtime.shipments.change(tenant,second.id,'cancelled');
  assert.equal((await timeline(owner,second.id,'?cursor='+stale.body.next_cursor)).status,409);
  await db.query('DELETE FROM customer_members WHERE account_id=$1',[manager.id]);
  assert.equal((await timeline(manager)).status,404);
  await db.query('DELETE FROM customer_members WHERE account_id=$1',[viewer.id]);
  for (const target of [events,proofDetail,testProof+'/bundle']) {
    const response = await call(viewer,target);
    assert.ok([401,403,404].includes(response.status));
    assert.ok(!JSON.stringify(response.body).includes('Private closure rationale'));
  }
});
