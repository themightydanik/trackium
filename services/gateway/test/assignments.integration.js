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

test('field assignments confine browser principals and serialize revocation', async t => {
  const schema = 'field_test_' + randomUUID().replaceAll('-', '');
  const admin = new pg.Pool({ connectionString: url });
  await admin.query('CREATE SCHEMA ' + schema);
  const directory = await mkdtemp(join(tmpdir(), 'trackium-field-mail-'));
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
  const a = await provisionTenant(db, 'Assignments A');
  const b = await provisionTenant(db, 'Assignments B');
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
  const { rows: [checkpoint] } = await db.query(
    'SELECT id FROM cargo_checkpoints WHERE tenant_id=$1 AND shipment_id=$2 ORDER BY ordinal',
    [a.tenant_id, first.id]);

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
  const other = await account('driver', b.tenant_id);
  const teammate = await account('driver');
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
  const field = '/v1/field/assignments';
  const cargo = id => '/v1/shipments/' + id;
  const assignment = id => cargo(id) + '/assignments';
  const forDriver = { account_id: driver.id, category: 'driver' };
  assert.equal((await call(driver, field)).status, 404);
  assert.deepEqual((await call(driver, '/v1/account/session')).body.scopes, []);
  config.fieldAssignmentsEnabled = true;
  assert.equal((await call(null, field)).status, 401);
  assert.equal((await call(null, field, 'GET', undefined, { authorization: 'Bearer ' + a.token })).status, 404);
  assert.equal((await call(owner, assignment(first.id), 'POST', forDriver, { 'x-csrf-token': 'invalid' })).status, 403);
  assert.equal((await call(viewer, assignment(first.id))).status, 404);
  assert.equal((await call(dispatcher, assignment(first.id), 'POST', forDriver)).status, 404);
  assert.equal((await call(owner, assignment(foreign.id), 'POST', forDriver)).status, 404);
  assert.equal((await call(owner, assignment(first.id), 'POST', { ...forDriver, account_id: other.id })).status, 404);
  assert.equal((await call(owner, assignment(second.id), 'POST',
    { account_id: warehouse.id, category: 'warehouse', checkpoint_id: checkpoint.id, task: 'pickup' })).status, 404);

  const grant = await call(manager, assignment(first.id), 'POST', forDriver);
  assert.equal(grant.status, 201);
  assert.equal(grant.body.created_by, manager.id);
  const next = await call(owner, assignment(second.id), 'POST', forDriver);
  assert.equal(next.status, 201);
  const later = await call(owner, assignment(second.id), 'POST',
    { ...forDriver, valid_from: '2099-01-01T00:00:00.000Z' });
  assert.equal(later.status, 201);
  const task = await call(owner, assignment(first.id), 'POST',
    { account_id: warehouse.id, category: 'warehouse', checkpoint_id: checkpoint.id, task: 'receiving' });
  assert.equal(task.status, 201);
  const teamGrant = await call(owner, assignment(first.id), 'POST', { ...forDriver, account_id: teammate.id });
  assert.equal(teamGrant.status, 201);
  assert.equal((await call(teammate, field + '/' + teamGrant.body.id)).status, 200);
  assert.equal((await call(driver, field + '/' + teamGrant.body.id)).status, 404);
  assert.equal((await call(owner, assignment(first.id))).body.assignments.length, 3);
  assert.equal((await call(other, field + '/' + grant.body.id)).status, 404);
  assert.equal((await call(warehouse, field + '/' + grant.body.id)).status, 404);
  assert.deepEqual((await call(other, field)).body, { assignments: [], next_cursor: null });
  assert.deepEqual((await call(warehouse, field + '/' + task.body.id)).body, {
    id: task.body.id, shipment_id: first.id, shipment_name: 'Test shipment', shipment_status: 'draft',
    category: 'warehouse', checkpoint_id: checkpoint.id, checkpoint_name: 'Origin', task: 'receiving'
  });
  const page = await call(driver, field + '?limit=1');
  const page2 = await call(driver, field + '?limit=1&cursor=' + page.body.next_cursor);
  assert.deepEqual(new Set([...page.body.assignments, ...page2.body.assignments].map(row => row.id)),
    new Set([grant.body.id, next.body.id]));
  assert.equal(page2.body.next_cursor, null);
  assert.equal((await call(driver, field + '?count=true')).status, 400);

  for (const actor of [driver, warehouse]) {
    for (const path of ['/v1/shipments?limit=1', cargo(first.id), cargo(foreign.id),
      ...['road-routes','road-routes/active','road-routes/compare','events','proofs','assignments'].map(p => cargo(first.id) + '/' + p),
      '/v1/devices', '/v1/devices/' + first.device_id + '/lab-history', '/v1/proofs/' + randomUUID() + '/bundle',
      '/v1/integritas/proofs', '/v1/notifications', '/v1/shipment-export', '/v1/account/members']) {
      assert.equal((await call(actor, path)).status, 404, path);
    }
    assert.equal((await call(actor, cargo(first.id) + '/transitions', 'POST', { status: 'active' })).status, 404);
    assert.equal((await call(actor, field, 'POST', forDriver)).status, 404);
  }
  for (const actor of [owner, manager, dispatcher, viewer])
    assert.equal((await call(actor, cargo(first.id))).status, 200);
  assert.equal((await call(manager, '/v1/devices', 'POST', { label: 'Unprivileged' })).status, 403);

  const revokePath = assignment(first.id) + '/' + grant.body.id;
  assert.equal((await call(owner, assignment(second.id) + '/' + grant.body.id, 'DELETE')).status, 404);
  const revoked = await Promise.all([call(owner, revokePath, 'DELETE'), call(manager, revokePath, 'DELETE')]);
  assert.equal(revoked[0].status, 200);
  assert.deepEqual(revoked[0].body, revoked[1].body);
  assert.equal((await call(driver, field + '/' + grant.body.id)).status, 404);
  await db.query("UPDATE cargo_shipment_assignments SET valid_from=now()-interval '2 hours', valid_until=now()-interval '1 hour' WHERE id=$1",
    [teamGrant.body.id]);
  assert.equal((await call(teammate, field + '/' + teamGrant.body.id)).status, 404);

  const newTeammateGrant = await call(owner, assignment(first.id), 'POST',
    { ...forDriver, account_id: teammate.id });
  assert.equal(newTeammateGrant.status, 201);
  const scheduled = await call(owner, assignment(first.id), 'POST',
    { ...forDriver, valid_from: '2099-01-01T00:00:00.000Z' });
  assert.equal(scheduled.status, 201);
  const status = await call(dispatcher, cargo(first.id) + '/transitions', 'POST', { status: 'cancelled' });
  assert.equal(status.status, 200);
  const detail = await call(owner, cargo(first.id));
  const archivePath = cargo(first.id) + '/workspace/archive';
  const restorePath = cargo(first.id) + '/workspace/restore';
  const archive = { request_id: randomUUID(), expected_version: detail.body.workspace_version,
    expected_sequence: String(detail.body.event_sequence) };
  assert.equal((await call(dispatcher, archivePath, 'POST',
    { ...archive, expected_version: archive.expected_version + 1 })).status, 409);
  assert.equal((await call(teammate, field + '/' + newTeammateGrant.body.id)).status, 200);
  assert.equal((await call(warehouse, field + '/' + task.body.id)).status, 200);
  assert.deepEqual((await call(dispatcher, archivePath, 'POST', archive)).body, { replayed: false });
  assert.equal((await call(owner, assignment(first.id), 'POST', forDriver)).status, 404);
  const history = (await call(owner, assignment(first.id))).body.assignments;
  assert.deepEqual(history.find(row => row.id === grant.body.id), revoked[0].body);
  for (const original of [teamGrant, newTeammateGrant, task, scheduled]) {
    const record = history.find(row => row.id === original.body.id);
    assert.equal(record.revoked_by, dispatcher.id);
    assert.ok(record.revoked_at);
    assert.equal(record.created_by, original.body.created_by);
    assert.equal(record.created_at, original.body.created_at);
  }
  const restore = { ...archive, request_id: randomUUID(), expected_version: archive.expected_version + 1 };
  assert.deepEqual((await call(owner, restorePath, 'POST', restore)).body, { replayed: false });
  const restored = (await call(owner, cargo(first.id))).body;
  assert.equal(restored.status, 'cancelled');
  assert.equal(restored.event_sequence, detail.body.event_sequence);
  assert.equal(restored.archived_at, null);
  assert.deepEqual((await call(owner, assignment(first.id))).body.assignments, history);
  for (const [actor, id] of [[driver, grant.body.id], [warehouse, task.body.id],
    [teammate, newTeammateGrant.body.id]]) {
    assert.equal((await call(actor, field + '/' + id)).status, 404);
    assert.ok(!(await call(actor, field)).body.assignments.some(row => row.shipment_id === first.id));
  }
  const reassigned = await call(owner, assignment(first.id), 'POST', forDriver);
  assert.equal(reassigned.status, 201);
  assert.notEqual(reassigned.body.id, grant.body.id);
  assert.deepEqual((await call(dispatcher, archivePath, 'POST', archive)).body, { replayed: true });
  assert.deepEqual((await call(owner, restorePath, 'POST', restore)).body, { replayed: true });
  assert.equal((await call(driver, field + '/' + reassigned.body.id)).status, 200);
  assert.equal((await call(warehouse, field + '/' + task.body.id)).status, 404);
  const { rows: workspaceAudit } = await db.query(
    'SELECT action,actor_account_id FROM cargo_shipment_workspace_audit WHERE tenant_id=$1 AND shipment_id=$2 ORDER BY occurred_at',
    [a.tenant_id, first.id]);
  assert.deepEqual(workspaceAudit, [
    { action: 'archive', actor_account_id: dispatcher.id }, { action: 'restore', actor_account_id: owner.id }
  ]);

  // Reproduce a shipment archived by the earlier A7.1a build, with a grant
  // still stored as unrevoked. Restore must also close that grant.
  const { rows: [legacyArchive] } = await db.query(
    `UPDATE cargo_shipments SET archived_at=now(), workspace_version=workspace_version+1
     WHERE tenant_id=$1 AND id=$2 RETURNING workspace_version,event_sequence`,
    [a.tenant_id, first.id]);
  assert.equal((await call(driver, field + '/' + reassigned.body.id)).status, 404);
  assert.deepEqual((await call(owner, restorePath, 'POST', {
    request_id: randomUUID(), expected_version: legacyArchive.workspace_version,
    expected_sequence: String(legacyArchive.event_sequence)
  })).body, { replayed: false });
  const legacyGrant = (await call(owner, assignment(first.id))).body.assignments
    .find(row => row.id === reassigned.body.id);
  assert.equal(legacyGrant.revoked_by, owner.id);
  assert.ok(legacyGrant.revoked_at);
  assert.equal((await call(driver, field + '/' + reassigned.body.id)).status, 404);
  assert.equal((await call(driver, field + '/' + next.body.id)).status, 200);

  // Role changes are read from the server; restoring the old role cannot revive its grant.
  await db.query("UPDATE customer_members SET role='warehouse' WHERE account_id=$1", [driver.id]);
  assert.equal((await call(driver, field + '/' + next.body.id)).status, 404);
  await db.query("UPDATE customer_members SET role='driver' WHERE account_id=$1", [driver.id]);
  assert.equal((await call(driver, field + '/' + next.body.id)).status, 404);
  const fresh = await call(owner, assignment(second.id), 'POST', forDriver);
  assert.equal((await call(driver, field + '/' + fresh.body.id)).status, 200);
  await db.query("INSERT INTO customer_members(account_id,tenant_id,role) VALUES($1,$2,'driver')",
    [driver.id, b.tenant_id]);
  const switched = await call(driver, '/v1/account/switch', 'POST', { company: b.tenant_id });
  assert.equal(switched.status, 200);
  const switchedActor = { token: switched.cookie.match(/^trk_account=([^;]+)/)[1] };
  assert.equal((await call(switchedActor, field + '/' + fresh.body.id)).status, 404);
  assert.equal((await call(driver, field)).status, 401);
});
