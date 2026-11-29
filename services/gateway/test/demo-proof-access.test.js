import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {createCargoApi} from '../src/cargo/api.js';

test('demo evidence uses a closed test profile and only pilot managers can prepare it', async () => {
  let role = 'viewer';
  const tenant_id = 'pilot-tenant';
  const config = {integritasMode:'test',proofs:{mode:'disabled',allowMainnet:false}};
  const results = [];
  const server = createServer(createCargoApi({
    config,
    authenticate:async () => ({
      kind:'session',customer:true,demo:true,pilot:true,account_id:'account',tenant_id,role,
      scopes:role === 'viewer' ? ['read'] : ['read','shipments']
    }),
    integritas:{
      list:tenant => { assert.equal(tenant,tenant_id); return {proofs:[]}; },
      prepare:(tenant,event) => { results.push([tenant,event]); return {id:'test-proof'}; }
    }
  }));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    const path = '/v1/integritas/proofs';
    const event_id = '00000000-0000-4000-8000-000000000001';
    const prepare = () => fetch(origin + path,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({event_id})});
    assert.equal((await fetch(origin + path)).status,200);
    assert.equal((await prepare()).status,403);
    role = 'dispatcher';
    assert.equal((await prepare()).status,403);
    role = 'admin';
    assert.equal((await prepare()).status,202);
    role = 'owner';
    assert.equal((await prepare()).status,202);
    config.proofs.mode = 'live';
    assert.equal((await prepare()).status,403);
    config.proofs.mode = 'disabled';
    config.proofs.allowMainnet = true;
    assert.equal((await prepare()).status,403);
    assert.equal((await fetch(origin + '/v1/proof-publisher')).status,404);
    assert.deepEqual(results,[[tenant_id,event_id],[tenant_id,event_id]]);
  } finally {
    server.close();
    await once(server,'close');
  }
});
