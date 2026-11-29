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
