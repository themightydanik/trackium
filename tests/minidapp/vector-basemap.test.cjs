const test = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { start, stop, fixture, fixturePage } = require('./fixture.cjs');

test('vector XYZ basemap renders locally, retains Leaflet state and falls back on network or WebGL failure', async () => {
  await start(undefined,null,{directory:join(__dirname,'vector-tiles-fixture'),release:'synthetic-m1'});
  try {
    const {page,context} = await fixturePage(390,'light',{
      customer:true,location:{latitude:50.4504,longitude:30.5236}
    });
    try {
      const map = page.locator('#workspace-map');
      const tile = new URL(page.url()).origin + '/app/assets/vector-tiles/synthetic-m1/15/19162/11049.pbf';
      const response = await page.request.get(tile);
      assert.equal(response.status(),200);
      assert.equal(response.headers()['content-type'],'application/vnd.mapbox-vector-tile');
      assert.equal(response.headers()['content-encoding'],'gzip');
      assert.equal((await page.request.get(tile.replace('synthetic-m1','wrong-release'))).status(),404);
      assert.equal((await page.request.get(tile.replace('19162','32768'))).status(),404);
      const coverage = await page.request.get(new URL('/app/assets/vector-tiles/synthetic-m1/coverage.json',page.url()).href);
      assert.equal(coverage.status(),200);
      assert.equal((await coverage.json()).maxZoom,15);
      assert.equal((await page.request.get(coverage.url().replace('coverage.json','manifest.json'))).status(),404);
      const focus = async () => {
        await page.locator('#map-selection').selectOption('device:'+fixture.registry.id);
        await page.getByRole('button',{name:'Show on map'}).click();
        await page.locator('.leaflet-popup-close-button').click();
      };
      const state = value => page.locator('#workspace-map[data-vector-state="'+value+'"]').waitFor();
      await focus();
      await state('partial');
      await map.evaluate(el => {window.m1State=[el,el.querySelector('.maplibregl-canvas'),
        el.querySelector('.leaflet-map-pane').style.transform];});
      await page.emulateMedia({colorScheme:'dark'});
      await state('partial');
      await page.locator('html').evaluate(el => { el.dataset.tcTheme = 'light'; });
      await state('partial');
      assert.ok(await map.evaluate(el => el === window.m1State[0] &&
        el.querySelector('.maplibregl-canvas') === window.m1State[1] &&
        el.querySelector('.leaflet-map-pane').style.transform === window.m1State[2]));
      assert.ok(await map.locator('.ux-device-position').count());
      assert.ok(await map.getByRole('link',{name:'OpenStreetMap contributors'}).count());

      const canvasesFit = () => page.waitForFunction(() => {
        const map = document.querySelector('#workspace-map');
        const canvas = map?.querySelector('.maplibregl-canvas');
        return canvas && Math.abs(canvas.clientWidth-map.clientWidth)<=1 &&
          Math.abs(canvas.clientHeight-map.clientHeight)<=1;
      });
      await page.getByRole('button',{name:'Full screen',exact:true}).click();
      await canvasesFit();
      await page.keyboard.press('Escape');
      await canvasesFit();
      assert.ok(await map.evaluate(el => el.querySelector('.maplibregl-canvas')===window.m1State[1]));

      await page.getByText('Geographic overview',{exact:true}).click();
      assert.equal(await map.locator('.maplibregl-canvas').count(),0);
      await page.route('**/vector-tiles/**',route=>route.abort('failed'));
      await page.getByText('Vector roads',{exact:true}).click();
      await state('fallback');
      assert.ok(await map.locator('.workspace-map-land').count());
      assert.ok(await map.locator('.ux-device-position').count());
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.unroute('**/vector-tiles/**');
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type,...args) {
          return type.startsWith('webgl') ? null : getContext.call(this,type,...args);
        };
      });
      await page.reload();
      await state('renderer-failure');
      assert.equal(await map.locator('.maplibregl-canvas').count(),0);
      assert.ok(await map.locator('.workspace-map-land').count());
    } finally { await context.close(); }
  } finally { await stop(); }
});

test('decoded roadless tiles are ready and missing or corrupt tiles are unavailable', async () => {
  await start(undefined,null,{directory:join(__dirname,'vector-tiles-fixture'),release:'synthetic-m1'});
  try {
    const {page,context}=await fixturePage(390,'light',{
      customer:true,location:{latitude:50.4504,longitude:30.5236}
    });
    try {
      const map=page.locator('#workspace-map');
      const state=value=>page.locator('#workspace-map[data-vector-state="'+value+'"]').waitFor();
      const tiles='**/synthetic-m1/*/*/*.pbf';
      // A single empty MVT layer with a valid name, extent and version.
      const roadless=Buffer.from('1a0c0a0565617274682880207802','hex');
      await page.route(tiles,route=>route.fulfill({status:200,body:roadless,
        contentType:'application/vnd.mapbox-vector-tile'}));
      await page.locator('#map-selection').selectOption('device:'+fixture.registry.id);
      await page.getByRole('button',{name:'Show on map'}).click();
      await page.locator('.leaflet-popup-close-button').click();
      await state('ready');
      await map.evaluate(el=>{window.originalCanvas=el.querySelector('canvas');});
      await page.emulateMedia({colorScheme:'dark'});
      const zoomedTile=page.waitForResponse(response=>response.url().includes('/synthetic-m1/14/'));
      await map.getByRole('button',{name:'Zoom out'}).click();
      await zoomedTile;
      await state('ready');
      assert.ok(await map.evaluate(el=>el.querySelector('canvas')===window.originalCanvas));

      for (const [status,body] of [[404,''],[200,Buffer.from([0x0f])]]) {
        await page.getByText('Geographic overview',{exact:true}).click();
        await page.unroute(tiles);
        await page.route(tiles,route=>route.fulfill({status,body,
          contentType:'application/vnd.mapbox-vector-tile'}));
        await page.getByText('Vector roads',{exact:true}).click();
        await state('fallback');
        assert.equal(await map.locator('.maplibregl-canvas').count(),1);
        assert.ok(await map.locator('.ux-device-position').count());
      }
    } finally { await context.close(); }
  } finally { await stop(); }
});

test('Fleet Map opens an empty workspace at Kyiv and keeps camera ownership with the user', async () => {
  const directory = process.env.TRACKIUM_A2_TILES;
  const release = directory ? '20261124-kyiv-zhytomyr-lviv-rzeszow-z13' : 'synthetic-m1';
  await start(undefined,null,{directory:directory || join(__dirname,'vector-tiles-fixture'),release});
  try {
    for (const width of [1440,390,320]) {
      const source = {customer:true,empty:true,touch:width < 400,init:() => {
        Object.defineProperty(window,'L',{configurable:true,set(leaflet) {
          Object.defineProperty(window,'L',{value:leaflet,writable:true,configurable:true});
          leaflet.Map.addInitHook(function() { window.reviewMap = this; });
        }});
      }};
      const {page,context} = await fixturePage(width,'light',source);
      try {
        const host = page.locator('#workspace-map');
        const kyivButton = page.getByRole('button',{name:'Go to Kyiv — Zhytomyr'});
        const camera = () => page.evaluate(() => {
          const map = window.reviewMap;
          const point = map.getCenter();
          return [point.lat,point.lng,map.getZoom()];
        });
        const kyiv = async () => {
          const [lat,lon,zoom] = await camera();
          assert.ok(Math.abs(lat-50.4504)<0.0002 && Math.abs(lon-30.5236)<0.0002);
          assert.equal(zoom,13);
        };
        const shot = async name => {
          if (process.env.TRACKIUM_A2_SCREENSHOTS)
            await page.screenshot({path:join(process.env.TRACKIUM_A2_SCREENSHOTS,name+'.png')});
        };
        await kyiv();
        if (directory) {
          await page.waitForFunction(() => ['ready','partial'].includes(
            document.querySelector('#workspace-map')?.dataset.vectorState));
          const tile = await page.request.get(new URL('/app/assets/vector-tiles/'+release+'/13/4790/2762.pbf',page.url()).href);
          assert.equal(tile.status(),200);
          console.log('A2 width %d, initial vector state %s, tile HTTP %d',width,
            await host.getAttribute('data-vector-state'),tile.status());
        }
        await shot('kyiv-light-'+width);
        await host.focus();
        await page.evaluate(() => { window.panFinished = new Promise(resolve => window.reviewMap.once('moveend',resolve)); });
        await page.keyboard.press('ArrowLeft');
        await page.evaluate(() => window.panFinished.then(() => {}));
        const panned = await camera();
        assert.ok(panned[1] < 30.52);
        if (width === 1440) {
          await page.waitForResponse(response => response.url().includes('/v1/shipments?') &&
            response.ok(),{timeout:22000});
          assert.deepEqual(await camera(),panned);
          await page.locator('a[href="#dashboard"]').first().click();
          await page.waitForFunction(() => location.hash === '#dashboard');
          await page.locator('#fleet-v3').waitFor({state:'detached'});
          await host.waitFor();
          await page.locator('a[href="#map"]').first().click();
          await page.locator('#fleet-v3').waitFor();
          assert.deepEqual(await camera(),panned);
        }
        await page.evaluate(() => { window.originalMap = window.reviewMap; });
        await page.getByText('Geographic overview',{exact:true}).click();
        assert.equal(await kyivButton.count(),0);
        assert.equal(await host.locator('.maplibregl-canvas').count(),0);
        await page.getByText('Vector roads',{exact:true}).click();
        await page.emulateMedia({colorScheme:'dark'});
        if (directory) await page.waitForFunction(() => ['ready','partial'].includes(
          document.querySelector('#workspace-map')?.dataset.vectorState));
        await shot('kyiv-dark-'+width);
        await page.getByRole('button',{name:'Full screen',exact:true}).click();
        assert.equal(await kyivButton.count(),0);
        assert.ok(await page.evaluate(() => window.originalMap === window.reviewMap));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await shot('kyiv-fullscreen-'+width);
        await page.keyboard.press('Escape');
        await page.getByText('Geographic overview',{exact:true}).click();
        await page.route('**/vector-tiles/**',route => route.abort());
        await page.getByText('Vector roads',{exact:true}).click();
        await host.and(page.locator('[data-vector-state="fallback"]')).waitFor();
        assert.ok(await host.locator('.workspace-map-land').count());
        assert.equal((source.errors || []).length,0);
        await shot('kyiv-fallback-'+width);
      } finally { await context.close(); }
    }
  } finally { await stop(); }
});

test('OpenFreeMap falls back on an HTTP outage and retries online only once', async () => {
  const provider = 'https://tiles.openfreemap.org/';
  const ctx = {styleRequests:0};
  await start(undefined,null,{directory:join(__dirname,'vector-tiles-fixture'),release:'synthetic-m1'},{},true);
  try {
    const {page,context} = await fixturePage(390,'light',{
      customer:true,empty:true,observePage:async page => {
        await page.route(provider+'**',route => {
          ctx.styleRequests++;
          return route.fulfill({status:503,headers:{'access-control-allow-origin':'*'}});
        });
      }
    });
    try {
      const map = page.locator('#workspace-map');
      const fallback = () => map.and(page.locator('[data-open-map-state="fallback"]')).waitFor();
      await fallback();
      assert.equal(ctx.styleRequests,1);
      assert.ok(await map.locator('.workspace-map-land').count());
      await page.getByText('OpenFreeMap unavailable. Showing the available basemap.').waitFor();
      await page.evaluate(()=>dispatchEvent(new Event('online')));
      await fallback();
      assert.equal(ctx.styleRequests,2);
      await page.getByText('Geographic overview',{exact:true}).click();
      await page.evaluate(()=>dispatchEvent(new Event('online')));
      assert.equal(await map.getAttribute('data-open-map-state'),'hidden');
      assert.equal(ctx.styleRequests,2);
      assert.equal(await page.getByRole('button',{name:'Go to Kyiv — Zhytomyr'}).count(),0);
      assert.equal(await map.locator('.maplibregl-canvas').count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    } finally {await context.close();}
  } finally {await stop();}
});

test('OpenFreeMap keeps loading behind local tiles and accepts decoded empty tiles', async () => {
  const provider = 'https://tiles.openfreemap.org/';
  const options = {directory:join(__dirname,'vector-tiles-fixture'),release:'synthetic-m1'};
  await start(undefined,null,options,{},true);
  let resumeTiles;
  const waitForTiles = new Promise(resolve => { resumeTiles = resolve; });
  let styleRequests = 0;
  try {
    const {page,context} = await fixturePage(390,'light',{
      customer:true,empty:true,observePage:async (page,context) => {
        await context.route(provider+'styles/liberty',route => {
          styleRequests++;
          return route.fulfill({json:{version:8,sources:{
            openmaptiles:{type:'vector',tiles:[provider+'planet/20261122_124456_pt/{z}/{x}/{y}.pbf']}
          },layers:[
            {id:'background',type:'background',paint:{'background-color':'#eee'}},
            {id:'land',type:'fill',source:'openmaptiles','source-layer':'earth'}
          ]},headers:{'access-control-allow-origin':'*'}});
        });
        await context.route(provider+'planet/**',async route => {
          await waitForTiles;
          await route.fulfill({body:Buffer.from('1a0c0a0565617274682880207802','hex'),
            contentType:'application/vnd.mapbox-vector-tile',headers:{'access-control-allow-origin':'*'}});
        });
      }
    });
    try {
      const host = page.locator('#workspace-map');
      await host.and(page.locator('[data-open-map-state="delayed"]')).waitFor();
      assert.ok(await host.locator('.workspace-map-land').count());
      assert.equal(await host.locator('.trackium-openfreemap').evaluate(el=>getComputedStyle(el).visibility),'hidden');
      await host.and(page.locator('[data-vector-state]')).waitFor();
      resumeTiles();
      await host.and(page.locator('[data-open-map-state="empty"]')).waitFor();
      assert.equal(styleRequests,1);
      assert.equal(await host.getAttribute('data-vector-state'),'hidden');
    } finally { resumeTiles(); await context.close(); }
  } finally { await stop(); }
});
