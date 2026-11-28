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
