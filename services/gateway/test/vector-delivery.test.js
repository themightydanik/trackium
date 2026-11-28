import assert from 'node:assert/strict';
import {mkdtemp, mkdir, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createVectorTileHandler, vectorTilesConfig} from '../src/cargo/vector-tiles.js';

test('regional tile delivery bounds concurrency, file size and allowed paths',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'vector-delivery-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const mount=join(dir,'maps');
  await mkdir(join(mount,'13','1'),{recursive:true});
  await writeFile(join(mount,'13','1','1.pbf'),Buffer.from([0x1f,0x8b,8,0]));
  await writeFile(join(mount,'13','1','2.pbf'),Buffer.alloc(512*1024+1));
  await writeFile(join(dir,'private.pbf'),'outside the public mount');
  await symlink(join(dir,'private.pbf'),join(mount,'13','1','3.pbf'));
  const release='20261124-kyiv-zhytomyr-lviv-rzeszow-z13';
  const options=vectorTilesConfig({ENABLE_WEB_WORKSPACE:'true',
    LITE_VECTOR_TILES_DIR:mount,LITE_VECTOR_TILES_RELEASE:release});
  const serve=createVectorTileHandler(options);
  const request=async path=>{
    let status,headers;
    assert.ok(await serve('/app/assets/vector-tiles/'+release+'/'+path,{
      writeHead(s,h){status=s;headers=h;},end(){}
    }));
    return {status,headers};
  };
  const batch=await Promise.all(Array.from({length:30},()=>request('13/1/1.pbf')));
  assert.equal(batch.filter(r=>r.status===200).length,24);
  assert.equal(batch.filter(r=>r.status===503 && r.headers['retry-after']==='2').length,6);
  assert.equal((await request('13/1/1.pbf')).status,200);
  for(const path of ['13/1/2.pbf','13/1/3.pbf','13/8192/0.pbf','../private.pbf','manifest.json'])
    assert.equal((await request(path)).status,404);
});

test('OpenFreeMap is opt-in and scopes provider access to the Lite page and MapLibre worker', async () => {
  const {readConfig} = await import('../src/config.js');
  const {createWebHandler} = await import('../src/cargo/web.js');
  const provider = 'https://tiles.openfreemap.org';
  const worker = '/app/assets/v2/maplibre-gl-csp-worker.js';
  const request = async (path, env) => {
    const config = readConfig({DATABASE_URL:'postgres://trackium@127.0.0.1/unused',
      ENABLE_WEB_WORKSPACE:'true',...env});
    const serve = createWebHandler(config);
    let status, headers, body;
    await serve({url:path,method:'GET'},{
      writeHead(s,h){status=s;headers=h;},
      end(result){body=result.toString();}
    });
    assert.equal(status,200);
    assert.equal(headers['referrer-policy'],'no-referrer');
    return {policy:headers['content-security-policy'],body};
  };
  const enabled = {LITE_OPENFREEMAP_ENABLED:'true'};
  for (const disabled of [{},{LITE_OPENFREEMAP_ENABLED:'false'},{LITE_OPENFREEMAP_ENABLED:'1'}]) {
    assert.ok(!(await request('/app/',disabled)).body.includes('data-open-free-map'));
    for (const path of ['/app/',worker])
      assert.ok(!(await request(path,disabled)).policy.includes(provider));
  }
  const lite = await request('/app/',enabled);
  assert.match(lite.body,/data-open-free-map="true"/);
  assert.doesNotMatch(lite.body,/http-equiv="Content-Security-Policy"/);
  assert.ok(lite.policy.includes("connect-src 'self' "+provider));
  assert.ok(lite.policy.includes("worker-src 'self'"));
  assert.ok((await request(worker,enabled)).policy.includes("connect-src 'self' "+provider));
  for (const path of ['/app/core','/app/assets/v2/cargo.js'])
    assert.ok(!(await request(path,enabled)).policy.includes(provider));
});
