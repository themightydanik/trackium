import test from 'node:test';
import assert from 'node:assert/strict';
import {wifiRequest, validateResolution} from '../src/aovx/radio-resolution.js';
import {createUnwiredProvider} from '../src/aovx/unwired-provider.js';
import {readConfig} from '../src/config.js';

test('F4 request excludes duplicate, reserved, multicast, local and malformed addresses', () => {
  const records = ['001122334455','001122334455','102233445566','020011223344',
    '010011223344','00005e112233','000000000000','bad'].map(macHex => ({macHex,rssiRaw:123}));
  assert.deepEqual(wifiRequest({matchesObservedEnvelope:true,records}),
    {wifi:['00:11:22:33:44:55','10:22:33:44:55:66'],allowIpFallback:false});
  assert.equal(wifiRequest({matchesObservedEnvelope:true,records:records.slice(0,2)}),null);
});

test('resolver rejects absent, invalid or fallback positions and stays off by default', () => {
  assert.equal(validateResolution(null),null);
  assert.equal(validateResolution({source:'wifi',ipFallback:false,latitude:48,longitude:30}),null);
  assert.equal(validateResolution({source:'wifi',ipFallback:false,latitude:48,longitude:30,accuracy:0}),null);
  assert.deepEqual(validateResolution({source:'wifi',ipFallback:false,latitude:48,longitude:30,accuracy:100}),
    {latitude:48,longitude:30,accuracy_m:100,source:'wifi',trust:'unverified'});
  assert.equal(validateResolution({source:'wifi',ipFallback:false,latitude:91,longitude:181}),null);
  assert.equal(validateResolution({source:'wifi',ipFallback:true}),null);
  assert.equal(readConfig({DATABASE_URL:'postgres://localhost/test'}).aovxRadioResolutionEnabled,false);
  assert.throws(() => readConfig({DATABASE_URL:'postgres://localhost/test',AOVX_RADIO_RESOLUTION_ENABLED:'true'}),/requires Unwired Labs provider and token/);
});

test('Unwired request is radio-only and fails closed for fallback, error and overlarge data', async () => {
  const request = {wifi:['00:11:22:33:44:55','10:22:33:44:55:66'],allowIpFallback:false};
  for (const body of [{status:'ok',fallback:'ipf'},{status:'error'},{status:'ok',aged:1},
    {status:'ok',unused:'x'.repeat(9000)}]) {
    const provider = createUnwiredProvider('unit-test', async (url,options) => {
      assert.equal(url,'https://eu1.unwiredlabs.com/v2/process');
      assert.equal(options.redirect,'error');
      assert.deepEqual(JSON.parse(options.body),{token:'unit-test',wifi:request.wifi.map(bssid=>({bssid})),
        address:0,fallbacks:{all:0,ipf:0,lacf:0,scf:0}});
      return Response.json(body);
    });
    assert.equal(await provider.resolve(request,{signal:AbortSignal.timeout(100)}),null);
  }
});
