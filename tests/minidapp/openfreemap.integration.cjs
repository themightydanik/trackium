/* Real-provider acceptance. Browser auth and shipment are fixtures, tiles and route geometry are real. */
const assert = require('node:assert/strict');
const test = require('node:test');
const {mkdir,writeFile} = require('node:fs/promises');
const {join} = require('node:path');
const {fixture,fixturePage,start,stop,openFleetExplorer} = require('./fixture.cjs');
const cityDemo = process.env.TRACKIUM_OPENFREEMAP_KYIV_DEMO === '1';
const raw = cityDemo ? require('../../docs/maps-a3-2/kyiv-valhalla.json')
  : require('../../docs/maps-a3/kyiv-zhytomyr-valhalla.json');

const directory = process.env.TRACKIUM_OPENFREEMAP_TILES;
const output = process.env.TRACKIUM_OPENFREEMAP_SCREENSHOTS;
const release = '20261124-kyiv-zhytomyr-lviv-rzeszow-z13';
const provider = 'https://tiles.openfreemap.org/';
const kyiv = [50.4504,30.5236];
const trackMap = () => Object.defineProperty(window,'L',{configurable:true,set(leaflet) {
  Object.defineProperty(window,'L',{value:leaflet,configurable:true,writable:true});
  leaflet.Map.addInitHook(function() { window.reviewMap = this; });
}});

test('real OpenFreeMap through the scoped Gateway page and worker policies',
  {skip:!directory,timeout:180000},async () => {
    const stops = raw.trip.locations.map(({lat,lon},i) => ({
      name:i ? (cityDemo ? 'Lybidska' : 'Zhytomyr') : 'Kyiv',latitude:lat,longitude:lon
    }));
    const [origin,destination] = stops.map(({latitude,longitude})=>({latitude,longitude}));
    const {parseCalculation,normalizeRoute} = await import('../../services/gateway/src/routing/contract.js');
    const calculation = normalizeRoute(raw,parseCalculation({origin,destination,profile:'auto'}),
      {id:'44850cd34dc802e77101349be1d44df3f0641c7f5856aed3eeb188d2aedc40f6',
        engine_version:'3.6.3',osm_snapshot:'2026-11-24'},'2026-11-28T00:00:00Z');
    const shipment = {...fixture.shipment,name:'Local review · Kyiv → '+stops[1].name,route:stops,checkpoints:stops};
    const road = {id:'review-valhalla-route',state:'active',version:1,stops,calculation};
    if (output) await mkdir(output,{recursive:true});
    await start(undefined,null,{directory,release},{},true);
    const measurements = [];
    try {
      const t0 = performance.now();
      const external = new Map();
      const violations = [];
      const workers = [];
      const {page,context} = await fixturePage(1440,'light',{customer:true,fleet:[shipment],road,
        physicalLocation:null,init:trackMap,observePage(page,context) {
          page.on('worker',worker=>workers.push(worker.url()));
          page.on('console',msg=>{
            if (msg.type()==='error' && /Content Security Policy|CORS policy/i.test(msg.text())) violations.push(msg.text());
          });
          context.on('response',response=>{
            if (response.url().startsWith(provider)) external.set(response.request(),response);
          });
        }});
      try {
        const map = page.locator('#workspace-map');
        async function ready() {
          await page.waitForFunction(() => {
            const host = document.querySelector('#workspace-map');
            if (host?.dataset.openMapState !== 'ready') return false;
            const renderer = Object.values(window.reviewMap._layers)
              .find(layer => typeof layer.getMaplibreMap === 'function')?.getMaplibreMap();
            if (!renderer?.loaded()) return false;
            const canvas = renderer.getCanvas();
            return Math.abs(canvas.clientWidth-host.clientWidth)<=1 &&
              Math.abs(canvas.clientHeight-host.clientHeight)<=1 &&
              renderer.queryRenderedFeatures().some(feature => feature.sourceLayer === 'transportation');
          },{},{timeout:20000});
        }
        const photo = name => output && map.screenshot({path:join(output,name+'.png')});
        const cdp = await context.newCDPSession(page);
        await cdp.send('Performance.enable');
        async function measure(view,began,theme) {
          const settleMs = Math.round(performance.now()-began);
          const responses = [...external.values()];
          let bytes = 0;
          for (const response of responses) {
            const req = response.request();
            const headers = await req.allHeaders();
            assert.ok(!headers.authorization && !headers.cookie && !headers.referer);
            assert.equal(new URL(req.url()).search,'');
            bytes += (await req.sizes()).responseBodySize;
          }
          const {metrics} = await cdp.send('Performance.getMetrics');
          measurements.push({theme,view,settleMs,requests:responses.length,bodyBytes:bytes,
            errors:responses.filter(response=>response.status()>=400).length,
            pageJsHeapBytes:metrics.find(item=>item.name==='JSHeapUsedSize')?.value});
        }
        await ready();
        await measure('cold-navigation',t0);
        assert.ok(workers.some(url=>url.endsWith('/maplibre-gl-csp-worker.js')));
        for (const path of ['/styles/', '/sprites/', '/fonts/','/backup_planet/'])
          assert.ok([...external.values()].some(response=>new URL(response.url()).pathname.startsWith(path)));
        await openFleetExplorer(page);
        await page.getByRole('button',{name:/Local review · Kyiv/}).click();
        await page.locator('.fleet-road-line').waitFor({state:'attached'});
        if (cityDemo) {
          assert.ok((await page.evaluate(revision => TrackiumComponents.roadGeometry(revision),road))[0].length > 2);
          await page.getByText('4.9 km',{exact:true}).waitFor();
          await page.getByText('7 min',{exact:true}).waitFor();
          assert.equal(await page.locator('.ux-device-position').count(),0);
        }
        await page.getByRole('button',{name:'Full screen',exact:true}).click();
        await page.evaluate(() => {window.originalMap=window.reviewMap;});
        for (const theme of ['light','dark']) {
          if (theme==='dark') {
            const mark = page.waitForResponse(response => response.url()===provider+'styles/dark');
            await page.emulateMedia({colorScheme:'dark'});
            await mark;
            await ready();
          }
          const views = [
            ...[7,10,13,16].map(zoom=>['kyiv-z'+zoom,kyiv,zoom]),
            ['lviv-z13',[49.8397,24.0297],13],['odesa-z13',[46.4825,30.7233],13],
            [cityDemo ? 'kyiv-city-route' : 'kyiv-zhytomyr',null,null]
          ];
          for (const [name,center,zoom] of views) {
            external.clear();
            const began = performance.now();
            await page.evaluate(({center,zoom,stops}) => {
              const map=window.reviewMap;
              map.getContainer().dataset.openMapState='loading';
              if (center) map.setView(center,zoom,{animate:false});
              else map.fitBounds(stops.map(stop=>[stop.latitude,stop.longitude]),{padding:[60,60],animate:false});
            },{center,zoom,stops});
            await ready();
            await measure(name,began,theme);
            await photo(theme+'-'+name);
            assert.equal(await page.locator('.fleet-road-line').count(),1);
            assert.ok(await page.locator('.leaflet-fleetPlan-pane .ux-route-stop').count());
          }
        }
        assert.deepEqual(violations,[]);
        assert.ok(await page.evaluate(() => window.originalMap===window.reviewMap));
        const worker = await page.request.get(new URL('/app/assets/v2/maplibre-gl-csp-worker.js',page.url()).href);
        assert.match(worker.headers()['content-security-policy'],/connect-src 'self' https:\/\/tiles.openfreemap.org/);
        await page.getByText('Geographic overview',{exact:true}).click();
        const fail = route => route.abort('internetdisconnected');
        await page.route(provider+'**',fail);
        await page.getByText('OpenFreeMap',{exact:true}).first().click();
        await map.and(page.locator('[data-open-map-state="fallback"]')).waitFor();
        assert.ok(await map.locator('.workspace-map-land').count());
        assert.equal(await page.locator('.fleet-road-line').count(),1);
        await photo('provider-fallback');
        await page.unroute(provider+'**',fail);
        await page.evaluate(() => dispatchEvent(new Event('online')));
        await ready();
        await page.keyboard.press('Escape');
        for (const width of [390,320]) {
          await page.setViewportSize({width,height:850});
          await page.evaluate(() => window.reviewMap.setView([50.4504,30.5236],13,{animate:false}));
          await page.waitForFunction(() => window.reviewMap.getZoom() === 13);
          await ready();
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          await photo('mobile-'+width);
        }
        await page.setViewportSize({width:1440,height:1000});
        const calculated = page.getByRole('checkbox',{name:'Road route'});
        await calculated.uncheck();
        await page.locator('.fleet-road-line').waitFor({state:'detached'});
        await calculated.check();
        await page.locator('.fleet-road-line').waitFor({state:'attached'});
        for (const name of ['Planned','Device observations']) {
          const toggle = page.getByRole('checkbox',{name,exact:true});
          await toggle.uncheck();
          await toggle.check();
        }
        await page.getByRole('button',{name:'Fit shipment',exact:true}).click();
        const fitted = await page.evaluate(() => [window.reviewMap.getCenter(),window.reviewMap.getZoom()]);
        await page.locator('a[href="#dashboard"]').first().click();
        await page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
        assert.equal(await page.getByText('OpenFreeMap',{exact:true}).count(),0);
        await page.locator('a[href="#map"]').first().click();
        await ready();
        const cameraDifference = await page.evaluate(([center,zoom])=>{
          const map = window.reviewMap;
          return map.getZoom() === zoom && map.project(center).distanceTo(map.project(map.getCenter())) <= 1;
        },fitted);
        assert.ok(cameraDifference,'Overview round-trip must restore the camera within one Leaflet pixel');
        await page.setViewportSize({width:1024,height:1000});
        await page.locator('html').evaluate(el=>{el.style.fontSize='200%';});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await page.locator('html').evaluate(el=>{el.style.fontSize='';});
        await page.setViewportSize({width:1440,height:1000});
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions',{
          offline:false,latency:180,downloadThroughput:100000,uploadThroughput:50000
        });
        await page.getByText('Geographic overview',{exact:true}).click();
        external.clear();
        const slow = performance.now();
        await page.getByText('OpenFreeMap',{exact:true}).first().click();
        await map.and(page.locator('[data-open-map-state="delayed"], [data-open-map-state="ready"], [data-open-map-state="fallback"]')).waitFor();
        const firstMapState = await map.getAttribute('data-open-map-state');
        if (firstMapState === 'delayed') {
          assert.ok(await map.locator('.workspace-map-land:visible').count());
          measurements.push({view:'throttled-visible-geography',settleMs:Math.round(performance.now()-slow)});
          await map.and(page.locator('[data-vector-state="ready"], [data-vector-state="partial"], [data-open-map-state="ready"]'))
            .waitFor({timeout:8000}).catch(() => {});
          await measure('throttled-provisional-'+await map.getAttribute('data-vector-state'),slow);
        }
        await map.and(page.locator('[data-open-map-state="ready"], [data-open-map-state="fallback"]')).waitFor();
        const throttledState = await map.getAttribute('data-open-map-state');
        await measure('throttled-tab-switch-'+throttledState,slow);
        await cdp.send('Network.emulateNetworkConditions',{
          offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1
        });
        external.clear();
        const warm = performance.now();
        await page.reload();
        await ready();
        await measure('warm-navigation',warm);
      } finally {await context.close();}
    } finally {
      await stop();
      if (output) await writeFile(join(output,'measurements.json'),JSON.stringify(measurements,null,2)+'\n');
    }
  });

test('standard renderer isolates worker, sprite, glyph, tile timeout and GPU failures',
  {skip:!directory,timeout:120000},async () => {
    await start(undefined,null,{directory,release},{},true);
    try {
      const cases = [
        ['worker','**/maplibre-gl-csp-worker.js'],
        ['sprite',provider+'sprites/**'],
        ['glyph',provider+'fonts/**'],
        ['tile-timeout',/https:\/\/tiles\.openfreemap\.org\/.*_pt\/.*\.pbf/],
        ['webgl',null]
      ];
      for (const [name,pattern] of cases) {
        let interrupted = 0;
        let releaseTile;
        const tileGate = new Promise(resolve => { releaseTile = resolve; });
        const {page,context} = await fixturePage(390,'light',{
          customer:true,empty:true,init:trackMap,observePage:async (page,context) => {
            if (pattern) await context.route(pattern,async route => {
              interrupted++;
              if (name==='tile-timeout') await tileGate;
              await route.abort('failed').catch(()=>{});
            });
          }
        });
        try {
          const map = page.locator('#workspace-map');
          const before = await page.evaluate(() => {
            window.savedFailureMap = window.reviewMap;
            return [window.reviewMap.getCenter(),window.reviewMap.getZoom()];
          });
          if (name==='webgl') {
            await map.and(page.locator('[data-open-map-state="ready"]')).waitFor();
            await map.evaluate(el => {
              const canvas = el.querySelector('canvas');
              const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
              gl.getExtension('WEBGL_lose_context').loseContext();
            });
          }
          await map.and(page.locator('[data-open-map-state="fallback"]')).waitFor({timeout:26000});
          assert.ok(!pattern || interrupted>0,name);
          assert.ok(await map.locator('.workspace-map-land').count());
          assert.deepEqual(await page.evaluate(() => {
            if (window.savedFailureMap !== window.reviewMap) throw Error('Replaced Leaflet');
            return [window.reviewMap.getCenter(),window.reviewMap.getZoom()];
          }),before);
          console.log('Fallback verified:',name);
        } finally {
          releaseTile();
          await context.close();
        }
      }
    } finally {await stop();}
  });
