import test from 'node:test';
import assert from 'node:assert/strict';
import {wifiRequest, cellRequest, cellSignature, radioRequest, validateResolution} from '../src/aovx/radio-resolution.js';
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

const profile = 'gl110-ua-kyivstar';
const record = {mccHex:'00ff',mncHex:'0003',cellIdHex:'01234567',lacHex:'00001000'};
const f0 = (...records) => ({matchesObservedEnvelope:true,recordLength:13,recordCount:records.length,records});

test('F0 uses the explicit Kyivstar LTE profile and preserves first-seen cell order', () => {
  const second = {...record,cellIdHex:'01111111',lacHex:'00001002'};
  const input = f0(record,second,record);
  const expected = {radio:'lte',mcc:255,mnc:3,cells:[{cid:0x1234567,lac:4096},{cid:0x1111111,lac:4098}],allowIpFallback:false};
  assert.deepEqual(cellRequest(input,profile),expected);
  assert.equal(cellRequest(input),null);
  assert.equal(cellRequest(input,'gsm'),null);
  for (const change of [{mccHex:'ff00'},{mncHex:'0002'},{cellIdHex:'ffffffff'},
    {cellIdHex:'0000ffff'},{cellIdHex:'012g4567'},{lacHex:'00010000'},{lacHex:'00000000'}])
    assert.equal(cellRequest(f0({...record,...change}),profile),null);
  assert.equal(cellRequest(f0(record,{...record,lacHex:'00001001'}),profile),null);
  assert.equal(cellRequest({...input,recordCount:2},profile),null);
  assert.equal(cellRequest({...input,recordLength:12},profile),null);
  assert.equal(cellRequest(f0(),profile),null);
  assert.equal(cellRequest(f0(...Array.from({length:8},(_,i)=>({...record,
    cellIdHex:(0x1234500+i).toString(16).padStart(8,'0')}))),profile).cells.length,6);
  const wifiList = {matchesObservedEnvelope:true,records:[{macHex:'001122334455'},{macHex:'102233445566'}]};
  assert.deepEqual(radioRequest({baseStationInformation:input,wifiList},'cell',profile),expected);
  assert.equal(radioRequest({wifiList},'cell',profile),null);
  assert.deepEqual(radioRequest({baseStationInformation:input,wifiList},'wifi'),wifiRequest(wifiList));
});

test('Cell-only configuration and adapter require a non-fallback LTE result with positive accuracy', async () => {
  const env = {DATABASE_URL:'postgres://localhost/test',AOVX_RADIO_RESOLUTION_ENABLED:'true',
    AOVX_RADIO_PROVIDER:'unwired-labs',AOVX_UNWIRED_LABS_TOKEN:'unit-test',AOVX_RADIO_METHOD:'cell'};
  assert.throws(()=>readConfig(env),/validated LTE profile/);
  assert.equal(readConfig({...env,AOVX_RADIO_LTE_PROFILE:profile}).aovxRadioMethod,'cell');
  const request = cellRequest(f0(record),profile);
  const valid = {status:'ok',lat:48,lon:30,accuracy:900};
  const cases = [valid,{...valid,fallback:'lacf'},{...valid,aged:1},{...valid,lat:91},
    {...valid,accuracy:0},{...valid,accuracy:undefined},{...valid,accuracy:'900'}];
  for (const body of cases) {
    const provider = createUnwiredProvider('unit-test',async (_,options) => {
      assert.deepEqual(JSON.parse(options.body),{token:'unit-test',radio:'lte',mcc:255,mnc:3,
        cells:request.cells,address:0,fallbacks:{all:0,ipf:0,lacf:0,scf:0}});
      return Response.json(body);
    });
    const position = validateResolution(await provider.resolve(request,{signal:AbortSignal.timeout(100)}));
    assert.deepEqual(position,body===valid
      ? {latitude:48,longitude:30,accuracy_m:900,source:'cell',trust:'unverified'} : null);
  }
});

test('provider no-match and access denials are distinct and never retain raw messages', async () => {
  const request = cellRequest(f0(record),profile);
  for (const [response,failure] of [
    [Response.json({status:'error',message:'No matches found'}),'provider_no_matches'],
    [Response.json({status:'error',message:'WiFi access not enabled'}),'provider_access_denied'],
    [new Response('private error',{status:403}),'provider_access_denied']
  ]) {
    const result = await createUnwiredProvider('unit-test',async()=>response)
      .resolve(request,{signal:AbortSignal.timeout(100)});
    assert.deepEqual(result,{failure});
    assert.equal(validateResolution(result),null);
  }
  assert.equal(cellSignature([{cid:20,lac:3},{cid:30,lac:4}]),
    cellSignature([{cid:30,lac:4},{cid:20,lac:3}]));
});
