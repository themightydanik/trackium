import assert from 'node:assert/strict';
import test from 'node:test';
import { createGeocoding } from '../src/cargo/geocoding.js';

const identity = {account_id:'test-actor',tenant_id:'test-tenant'};
const signal = new AbortController().signal;
const successfulPool = {query:async () => ({rowCount:1,rows:[{attempts:1}]})};

test('geocoding request is bounded, server-side and carries only search fields', async () => {
  const requests = [];
  const endpoint = createGeocoding('unit-test-secret',successfulPool,async (url,options) => {
    requests.push(url);
    assert.equal(options.redirect,'error');
    return Response.json({results:[null,{place_id:'invalid',lat:200,lon:0,formatted:'Invalid'}]});
  });
  assert.deepEqual(await endpoint(identity,{query:'Київ, Хрещатик, 22'},signal),{results:[]});
  assert.deepEqual(Object.fromEntries(requests[0].searchParams),{
    text:'Київ, Хрещатик, 22',bias:'countrycode:ua',lang:'uk',limit:'5',format:'json',apiKey:'unit-test-secret'
  });
  assert.equal(requests[0].origin,'https://api.geoapify.com');
  assert.equal(requests[0].pathname,'/v1/geocode/search');
  await assert.rejects(endpoint(identity,{query:'a'},signal),{status:400});
  await assert.rejects(endpoint(identity,{query:'test',url:'https://example.test'},signal),{status:400});
  assert.equal(requests.length,1);
});

test('daily cap stops upstream requests, and provider failure messages remain generic', async () => {
  const capped = {query:async sql => sql.includes('geocode:daily') ? {rowCount:0} : successfulPool.query()};
  const never = () => assert.fail('no upstream request expected');
  assert.equal(createGeocoding('',successfulPool,never),null);
  await assert.rejects(createGeocoding('test',capped,never)(identity,{query:'test'},signal),{status:429});
  for (const response of [new Response(null,{status:503}),new Response(null,{status:401}),
    new Response('x'.repeat(65*1024)),new Response('invalid')]) {
    await assert.rejects(createGeocoding('test',successfulPool,async()=>response)(identity,{query:'test'},signal),{status:503});
  }
  let calls = 0;
  const limited = createGeocoding('test',successfulPool,async()=>{
    calls++;
    return new Response(null,{status:429});
  });
  await assert.rejects(limited(identity,{query:'test'},signal),{status:429});
  await assert.rejects(limited(identity,{query:'test'},signal),{status:429});
  assert.equal(calls,1);
});

test('Gateway denies unscoped, token-based, demo and viewer access before resolving addresses', async () => {
  const {createServer} = await import('node:http');
  const {once} = await import('node:events');
  const {createCargoApi} = await import('../src/cargo/api.js');
  const authorized = {...identity,kind:'session',customer:true,role:'dispatcher',scopes:['read','shipments']};
  let session = authorized;
  const calls = [];
  const server = createServer(createCargoApi({
    config:{webEnabled:true},
    authenticate:async () => session,
    geocoding:async (actor,input) => {
      calls.push([actor.tenant_id,input]);
      return {results:[]};
    }
  }));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    const post = (input,headers) => fetch(origin + '/v1/geocoding',{method:'POST',
      headers:{'content-type':'application/json',...headers},body:JSON.stringify(input)});
    for (const denied of [{role:'viewer'},{scopes:['shipments']},{demo:true},{tenant_id:null},{kind:'native'}]) {
      session = {...authorized,...denied};
      assert.equal((await post({query:'Kyiv'})).status,403);
    }
    session = authorized;
    assert.equal((await post({query:'Kyiv'},{authorization:'Bearer test-only'})).status,403);
    const capability = await fetch(origin + '/v1/geocoding');
    assert.deepEqual(await capability.json(),{enabled:true});
    assert.equal((await fetch(origin + '/v1/geocoding?query=Kyiv')).status,400);
    assert.equal((await post({query:'Kyiv'})).status,200);
    assert.deepEqual(calls,[[identity.tenant_id,{query:'Kyiv'}]]);
  } finally {
    server.close();
    await once(server,'close');
  }
});
