/* Opt-in real-release acceptance. Requires disposable PostgreSQL, the verified
 * composite tree and four raw Valhalla responses from the documented B1 graphs. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createServer } = require('node:net');
const { once } = require('node:events');
const { join, resolve } = require('node:path');
const { mkdtemp, readFile, readdir, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const pg = require('../../services/gateway/node_modules/pg');
const { chromium } = require('playwright');

const scenarios = [
  ['Kyiv','kyiv','ukraine'], ['Lviv','lviv','ukraine'],
  ['Kyiv → Zhytomyr','kyiv-zhytomyr','ukraine'], ['Lviv → Rzeszów','lviv-rzeszow','arterial']
];
const graphs = {
  ukraine:'44850cd34dc802e77101349be1d44df3f0641c7f5856aed3eeb188d2aedc40f6',
  arterial:'6a707e47f877bd471dce66baa5fb0e1e54d4a1bfe6a0f2c49156eb1f9d992f29'
};
const releaseDirectory=process.env.TRACKIUM_MAP_RELEASE_DIR;
const routesDirectory=process.env.TRACKIUM_MAP_ROUTES_DIR;

test('real Gateway serves both regional road datasets to one authenticated fleet map',
  {timeout:120000,skip:!releaseDirectory || !routesDirectory || !process.env.TEST_DATABASE_URL}, async t=>{
    const DB=process.env.TEST_DATABASE_URL;
    if (!['127.0.0.1','localhost'].includes(new URL(DB).hostname))
      throw Error('The map integration requires loopback PostgreSQL');
    const admin=new pg.Pool({connectionString:DB});
    const schema='maps_review_'+randomUUID().replaceAll('-','');
    await admin.query('CREATE SCHEMA '+schema);
    const db=new pg.Pool({connectionString:DB,options:'-c search_path='+schema});
    const mailbox=await mkdtemp(join(tmpdir(),'trackium-map-mail-'));
    const reservation=createServer().listen(0,'127.0.0.1');
    await once(reservation,'listening');
    const port=reservation.address().port;
    await new Promise(resolve=>reservation.close(resolve));
    const origin='http://127.0.0.1:'+port;
    const manifest=JSON.parse(await readFile(join(releaseDirectory,'manifest.json'),'utf8'));
    const {createRuntime}=await import('../../services/gateway/src/cargo/runtime.js');
    const {readConfig}=await import('../../services/gateway/src/config.js');
    const {createRouteRevisions}=await import('../../services/gateway/src/routing/revisions.js');
    const {createTelemetryService}=await import('../../services/gateway/src/telemetry/service.js');
    const {parseCalculation,normalizeRoute}=await import('../../services/gateway/src/routing/contract.js');
    const {gateway,shipments}=createRuntime(db,{
      ...readConfig({DATABASE_URL:DB,PUBLIC_ORIGIN:origin,CUSTOMER_ACCOUNTS_ENABLED:'true',
        CUSTOMER_MAIL_PROVIDER:'local',ACCOUNT_MAIL_DIRECTORY:mailbox,ENABLE_WEB_WORKSPACE:'true',
        ENABLE_TCP_RECEIVER:'false',PROOF_MODE:'disabled',WEB_ROOT:resolve(__dirname,'../..'),
        LITE_VECTOR_TILES_DIR:releaseDirectory,LITE_VECTOR_TILES_RELEASE:manifest.release}),
      host:'127.0.0.1',httpPort:port
    },{worker:false,logger:{info(){},error(){}}});
    let browser;
    t.after(async()=>{
      await browser?.close();
      await gateway.shutdown();
      await admin.query('DROP SCHEMA '+schema+' CASCADE');
      await admin.end();
      await rm(mailbox,{recursive:true,force:true});
    });
    await gateway.start();
    const base=origin+'/app/assets/vector-tiles/'+manifest.release+'/';
    const tileStart=performance.now();
    const tile=Object.keys(manifest.tiles).find(key=>key.startsWith('13/'));
    const sample=await fetch(base+tile+'.pbf');
    assert.equal(sample.status,200);
    assert.equal(sample.headers.get('content-type'),'application/vnd.mapbox-vector-tile');
    assert.equal(sample.headers.get('content-encoding'),'gzip');
    assert.equal(sample.headers.get('cache-control'),'public, max-age=86400, immutable');
    await sample.arrayBuffer();
    const tileMs=performance.now()-tileStart;
    const glyph=await fetch(base+'glyphs/NotoSansRegular/0-255.pbf');
    assert.equal(glyph.status,200);
    assert.equal(glyph.headers.get('content-type'),'application/x-protobuf');
    await glyph.arrayBuffer();
    const coverage=await fetch(base+'coverage.json');
    assert.equal((await coverage.json()).release,manifest.release);
    for (const path of ['13/8192/0.pbf','13/0/0.pbf','%2e%2e%2fmanifest.json','manifest.json'])
      assert.equal((await fetch(base+path)).status,404);
    assert.equal((await fetch(base.replace(manifest.release,'wrong-release')+tile+'.pbf')).status,404);

    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
    const context=await browser.newContext({viewport:{width:1440,height:1000}});
    const page=await context.newPage();
    page.setDefaultTimeout(15000);
    const shots=process.env.TRACKIUM_MAP_RELEASE_SCREENSHOTS;
    const shot=async(name,locator=page)=>{if(shots) await locator.screenshot({path:join(shots,name+'.png')});};
    await page.goto(origin+'/app/');
    await page.getByRole('button',{name:'Create account',exact:true}).click();
    await page.getByLabel('Work email').fill('review@example.test');
    await page.getByRole('button',{name:'Send confirmation code'}).click();
    await page.getByRole('heading',{name:'Confirm your email'}).waitFor();
    const [message]=await readdir(mailbox);
    const {code}=JSON.parse(await readFile(join(mailbox,message),'utf8'));
    const password='disposable maps review '+randomUUID();
    await page.getByLabel('Email code').fill(code);
    await page.getByLabel('New password').fill(password);
    await page.getByRole('button',{name:'Confirm email'}).click();
    await page.getByLabel('Work email').fill('review@example.test');
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByLabel('Company name').fill('Trackium · Local map review');
    await page.getByRole('button',{name:'Create company'}).click();
    await page.getByRole('heading',{name:'Fleet Map',exact:true}).waitFor();

    const {rows:[owner]}=await db.query("SELECT tenant_id,account_id,role FROM customer_members WHERE role='owner'");
    const device=await createTelemetryService(db).register(owner.tenant_id,{label:'Unbound review fixture',mode:'synthetic'});
    for (const [name,file,graph] of scenarios) {
      const raw=JSON.parse(await readFile(join(routesDirectory,file+'.json'),'utf8'));
      const stops=raw.trip.locations.map(({lat,lon},i)=>({latitude:lat,longitude:lon,name:i?'Destination':'Origin'}));
      const routeInput=parseCalculation({origin:{latitude:stops[0].latitude,longitude:stops[0].longitude},
        destination:{latitude:stops.at(-1).latitude,longitude:stops.at(-1).longitude},profile:'auto'});
      const result=normalizeRoute(raw,routeInput,{id:graphs[graph],engine_version:'3.6.3',osm_snapshot:'2026-11-24'},new Date().toISOString());
      const shipment=await shipments.create(owner.tenant_id,{name,device_id:device.id,route:stops,conditions:{temperature_min_c:2,temperature_max_c:8}});
      const keys=[owner.tenant_id,shipment.id];
      const revisions=createRouteRevisions(db,{calculate:async()=>result});
      const proposed=await revisions.propose(owner,keys,routeInput,0,randomUUID());
      await revisions.transition(owner,keys,proposed.revision.id,'approve',1);
      await revisions.transition(owner,keys,proposed.revision.id,'activate',2);
      if (file==='kyiv') await shipments.change(owner.tenant_id,shipment.id,'active');
    }
    await shipments.create(owner.tenant_id,{name:'Outside coverage · planned only',device_id:device.id,
      conditions:{temperature_min_c:2,temperature_max_c:8},route:[
        {name:'Berlin',latitude:52.520,longitude:13.405},
        {name:'Potsdam',latitude:52.390,longitude:13.064}
      ]});
    await page.reload();
    const map=page.locator('#workspace-map');
    const fit = () => page.locator('[data-fleet-fit]').evaluate(el=>el.click());
    const loaded=()=>page.waitForFunction(()=>['ready','partial'].includes(document.querySelector('#workspace-map')?.dataset.vectorState));
    const settle=async()=>{await page.waitForTimeout(550); await loaded();};
    const select=async (name, requireDetail=true)=>{
      await page.locator('.fleet-manifest-list button').filter({has:page.getByText(name,{exact:true})}).click();
      await page.getByText('Active · v1',{exact:true}).waitFor();
      await fit();
      if (requireDetail) await settle();
      await map.locator('.fleet-road-line').waitFor({state:'attached'});
    };
    await map.evaluate(el=>{window.originalMap=el;});
    await select('Kyiv');
    await shot('kyiv-light',map);
    await page.emulateMedia({colorScheme:'dark'});
    await settle();
    await shot('kyiv-dark',map);
    await page.emulateMedia({colorScheme:'light'});
    await select('Lviv');
    await shot('lviv-light',map);
    assert.ok(await map.evaluate(el=>el===window.originalMap));
    assert.equal(await map.locator('.ux-device-position').count(),0);
    assert.ok(await map.getByRole('link',{name:'OpenStreetMap contributors'}).count());

    for (const [name,file] of scenarios.slice(2)) {
      await select(name,false);
      await page.getByRole('button',{name:'Full screen',exact:true}).click();
      await fit();
      await settle();
      await shot(file+'-fullscreen');
      await page.keyboard.press('Escape');
    }
    await page.locator('.fleet-manifest-list button').filter({hasText:'Outside coverage'}).click();
    await fit();
    await page.locator('#workspace-map[data-vector-state="fallback"]').waitFor();
    await shot('outside-coverage');
    await select('Kyiv');
    await shot('selected-shipment');
    await page.setViewportSize({width:390,height:920});
    await fit();
    await settle();
    await shot('mobile-390',map);
    await page.setViewportSize({width:320,height:900});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.getByText('Geographic overview',{exact:true}).click();
    assert.equal(await map.locator('canvas').count(),0);
    await shot('geographic-fallback',map);
    await page.getByText('Vector roads',{exact:true}).click();
    await settle();
    const lost=await map.locator('.maplibregl-canvas').evaluate(canvas=>{
      const gl=canvas.getContext('webgl2')||canvas.getContext('webgl');
      const extension=gl?.getExtension('WEBGL_lose_context');
      if(!extension) return false;
      extension.loseContext();
      return true;
    });
    if(lost) {
      await page.locator('#workspace-map[data-vector-state="renderer-failure"]').waitFor();
      assert.equal(await map.locator('.maplibregl-canvas').count(),0);
      await page.getByText('Geographic overview',{exact:true}).click();
      await page.getByText('Vector roads',{exact:true}).click();
      await settle();
    }
    await page.evaluate(()=>location.hash='#dashboard');
    await page.locator('.dispatch-map #workspace-map canvas').waitFor();
    for (let i=0;i<8;i++) await map.getByRole('button',{name:'Zoom in'}).click();
    await settle();
    await shot('overview',map);
    await page.evaluate(()=>location.hash='#map');
    await page.locator('.fleet-map-canvas #workspace-map canvas').waitFor();
    assert.equal(await page.locator('#workspace-map canvas').count(),1);
    console.log(JSON.stringify({release:manifest.release,tileMs:Math.round(tileMs),webglLossExercised:lost}));
  });
