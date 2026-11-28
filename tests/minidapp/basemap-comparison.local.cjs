/* Opt-in interactive Chromium comparison using the existing Fleet Map and Gateway tile handler. */
const assert = require('node:assert/strict');
const {mkdir, readFile, writeFile} = require('node:fs/promises');
const {join} = require('node:path');
const {fixture, fixturePage, openFleetExplorer, start, stop} = require('./fixture.cjs');

const release = '20261124-kyiv-zhytomyr-lviv-rzeszow-z13';
const graph = '44850cd34dc802e77101349be1d44df3f0641c7f5856aed3eeb188d2aedc40f6';
const osmURL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ofmURL = 'https://tiles.openfreemap.org/styles/';
const location = [50.4504,30.5236];
const views = [
  ...[7,10,13,16].map(zoom => ({name:'kyiv-z'+zoom,center:location,zoom})),
  {name:'kyiv-zhytomyr',corridor:true},
  {name:'lviv-z13',center:[49.8397,24.0297],zoom:13},
  {name:'odesa-z13',center:[46.4825,30.7233],zoom:13}
];

// Installed on the existing Leaflet instance. Production has no entry point for this code.
async function installComparison({dark,ofmURL,osmURL}) {
  const map = window.comparisonMap;
  const chooser = window.comparisonChooser;
  const pane = map.createPane('a3Basemap');
  pane.style.zIndex = '250';
  pane.style.pointerEvents = 'none';
  const local = Object.values(map._layers).find(layer =>
    layer instanceof L.LayerGroup && layer.getLayers().some(child => child instanceof L.MaplibreGL));
  if (!local) throw Error('Current vector basemap is not mounted');

  const credit = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
  const style = dark ? 'dark' : 'liberty';
  const styleStart = performance.now();
  const styleResponse = await fetch(ofmURL+style);
  if (!styleResponse.ok) throw Error('OpenFreeMap style HTTP '+styleResponse.status);
  const styleDocument = await styleResponse.json();
  const styleFetchMs = Math.round(performance.now()-styleStart);
  // Pin the public release and fetch bytes through the browser's page context.
  // The comparison environment did not load cross-origin PBFs from the worker.
  maplibregl.addProtocol('review-ofm',async ({url},abort) => {
    const tile = await fetch(url.replace('review-ofm:','https:'),{signal:abort.signal,credentials:'omit'});
    if (!tile.ok) throw Error('OpenFreeMap tile HTTP '+tile.status);
    return {data:await tile.arrayBuffer()};
  });
  styleDocument.sources.openmaptiles = {type:'vector',minzoom:0,maxzoom:14,
    tiles:['review-ofm://tiles.openfreemap.org/backup_planet/20261122_124456_pt/{z}/{x}/{y}.pbf']};
  const ComparisonVector = L.MaplibreGL.extend({
    _resize() {
      const {x,y} = this.getSize();
      Object.assign(this.getContainer().style,{width:x+'px',height:y+'px'});
      this.getMaplibreMap()?.resize();
      this._update();
    }
  });
  const vector = new ComparisonVector({
    pane:'a3Basemap',interactive:false,padding:0,renderWorldCopies:false,
    style:styleDocument,
    attribution:'<a href="https://openfreemap.org/">OpenFreeMap</a> · © ' +
      '<a href="https://openmaptiles.org/">OpenMapTiles</a> · '+credit
  });
  const raster = L.tileLayer(osmURL,{
    pane:'a3Basemap',noWrap:true,keepBuffer:0,referrerPolicy:'origin',
    className:dark ? 'a3-raster-dark' : '',attribution:credit
  });
  if (dark) {
    const css = document.createElement('style');
    css.textContent = '.a3-raster-dark { filter: invert(1) hue-rotate(180deg) saturate(.68); }';
    document.head.append(css);
  }
  chooser.addBaseLayer(vector,'OpenFreeMap ('+style+')');
  chooser.addBaseLayer(raster,'OSM Standard raster');
  window.comparison = {map,local,vector,raster,errors:[]};
  for (const layer of [vector,raster]) {
    let timer;
    let rendered = false;
    const clear = () => clearTimeout(timer);
    const fail = () => {
      if (!map.hasLayer(layer)) return;
      map.removeLayer(layer);
      local.addTo(map);
      document.querySelector('#workspace-map').dataset.comparisonState = 'provider-fallback';
    };
    const ready = () => {
      rendered = true;
      clear();
    };
    layer.on('add', () => {
      rendered = false;
      delete document.querySelector('#workspace-map').dataset.comparisonState;
      timer = setTimeout(fail,8000);
      if (layer === vector) {
        const renderer = layer.getMaplibreMap();
        renderer.on('idle', () => { if (renderer.queryRenderedFeatures().some(feature => feature.sourceLayer)) ready(); });
        renderer.on('error', event => {
          window.comparison.errors.push(event.error?.message || 'Renderer error');
          if (!rendered && !renderer.getStyle()?.sources) fail();
        });
        renderer.on('webglcontextlost',fail);
      }
    });
    layer.on('remove',clear);
    if (layer === raster) layer.on('tileload',ready);
  }
  return styleFetchMs;
}

async function run() {
  const [directory, routePath, output] = process.argv.slice(2);
  assert.ok(directory && routePath && output,'Usage: node basemap-comparison.local.cjs <tile tree> <Valhalla JSON> <output>');
  const raw = JSON.parse(await readFile(routePath,'utf8'));
  const stops = raw.trip.locations.map(({lat,lon},index) => ({
    name:index ? 'Zhytomyr' : 'Kyiv',latitude:lat,longitude:lon
  }));
  const {parseCalculation,normalizeRoute} = await import('../../services/gateway/src/routing/contract.js');
  const [origin,destination] = stops.map(({latitude,longitude}) => ({latitude,longitude}));
  const calculation = normalizeRoute(raw,parseCalculation({origin,destination,profile:'auto'}),
    {id:graph,engine_version:'3.6.3',osm_snapshot:'2026-11-24'},'2026-11-28T00:00:00Z');
  const shipment = {...fixture.shipment,name:'Local review · Kyiv → Zhytomyr',
    route:stops,checkpoints:stops};
  const road = {id:'review-valhalla-route',state:'active',version:1,stops,calculation};
  await mkdir(output,{recursive:true});
  const interactive = process.env.TRACKIUM_A3_INTERACTIVE === '1';
  const themes = interactive ? [process.env.TRACKIUM_A3_THEME === 'dark' ? 'dark' : 'light'] : ['light','dark'];
  await start(undefined,null,{directory,release},{headless:!interactive});
  const results = [];
  try {
    for (const theme of themes) {
      const {context,page} = await fixturePage(1440,theme,{
        customer:true,fleet:[shipment],road,physicalLocation:null,init:() => {
          Object.defineProperty(window,'L',{configurable:true,set(leaflet) {
            Object.defineProperty(window,'L',{value:leaflet,writable:true,configurable:true});
            leaflet.Map.addInitHook(function() { window.comparisonMap = this; });
            leaflet.Control.Layers.addInitHook(function() { window.comparisonChooser = this; });
          }});
        }
      },{bypassCSP:true});
      try {
        await openFleetExplorer(page);
        await page.getByRole('button',{name:/Local review · Kyiv/}).click();
        await page.locator('.fleet-road-line').waitFor({state:'attached'});
        await page.getByRole('button',{name:'Full screen',exact:true}).click();
        await page.waitForFunction(() => window.L?.maplibreGL);
        const styleFetchMs = await page.evaluate(installComparison,{dark:theme==='dark',ofmURL,osmURL});
        if (interactive) {
          await page.evaluate(center => window.comparison.map.setView(center,10,{animate:false}),location);
          console.log('Use the basemap radio buttons in Chromium. Close the page to stop.');
          await page.waitForEvent('close',{timeout:0});
          return;
        }
        const matching = {
          local:url => url.includes('/app/assets/vector-tiles/'),
          openfreemap:url => url.startsWith('https://tiles.openfreemap.org/'),
          raster:url => url.startsWith('https://tile.openstreetmap.org/')
        };
        const labels = {local:'Vector roads',openfreemap:'OpenFreeMap ('+(theme==='dark'?'dark':'liberty')+')',
          raster:'OSM Standard raster'};
        const host = page.locator('#workspace-map');
        for (const provider of Object.keys(labels)) {
          await page.getByText('Geographic overview',{exact:true}).click();
          const traffic = new Map();
          const record = request => { if (matching[provider](request.url())) traffic.set(request,0); };
          const received = response => {
            if (traffic.has(response.request())) traffic.set(response.request(),response.status());
          };
          page.on('request',record);
          page.on('response',received);
          for (const [index,view] of views.entries()) {
            traffic.clear();
            const timestamp = performance.now();
            await page.evaluate(({view,stops}) => {
              const map = window.comparison.map;
              delete map.getContainer().dataset.vectorState;
              window.comparison.errors.length = 0;
              if (view.corridor) map.fitBounds(stops.map(p=>[p.latitude,p.longitude]),{padding:[60,60],animate:false});
              else map.setView(view.center,view.zoom,{animate:false});
            },{view,stops});
            if (index === 0) await page.getByText(labels[provider],{exact:true}).click();
            let settled = true;
            try {
              await page.waitForFunction(provider => {
                const {local,vector,raster,map} = window.comparison;
                if (provider === 'local') return map.hasLayer(local) &&
                  ['overview','ready','partial','fallback','renderer-failure'].includes(map.getContainer().dataset.vectorState);
                if (provider === 'raster') return map.hasLayer(raster) && !raster.isLoading() &&
                  !!raster.getContainer()?.querySelector('.leaflet-tile-loaded');
                const gl = vector.getMaplibreMap();
                return map.hasLayer(vector) && gl?.loaded() &&
                  gl.queryRenderedFeatures().some(feature => feature.sourceLayer);
              },provider,{timeout:12000});
            } catch { settled = false; }
            const settleMs = Math.round(performance.now()-timestamp);
            const state = await page.evaluate(provider => {
              const {map,vector} = window.comparison;
              const center = map.getCenter();
              const gl = vector.getMaplibreMap();
              const features = provider === 'openfreemap' && gl?.isStyleLoaded() ? gl.queryRenderedFeatures() : [];
              return {center:[center.lat,center.lng],zoom:map.getZoom(),
                state:map.getContainer().dataset.comparisonState ||
                  (provider==='local' ? map.getContainer().dataset.vectorState : null),
                visibleFeatureLayers:[...new Set(features.map(f=>f.sourceLayer).filter(Boolean))].sort(),
                rendererErrors:[...new Set(window.comparison.errors)]
              };
            },provider);
            const statuses = [...traffic.values()];
            const row = {provider,theme,view:view.name,settled,settleMs,requests:statuses.length,
              successful:statuses.filter(code=>code>=200 && code<400).length,
              unsuccessful:statuses.filter(code=>code===0 || code>=400).length,
              networkErrors:[...new Set([...traffic.keys()].map(request=>request.failure()?.errorText).filter(Boolean))],...state};
            if (provider==='openfreemap' && index===0) row.styleFetchMs = styleFetchMs;
            if (view.corridor) {
              assert.ok(await page.evaluate(stops => stops.every(stop =>
                window.comparison.map.getBounds().contains([stop.latitude,stop.longitude])),stops));
              assert.notEqual(await page.locator('.fleet-road-line').getAttribute('d'),'M0 0');
            }
            results.push(row);
            console.log(JSON.stringify(row));
            assert.equal(await page.locator('.fleet-road-line').count(),1);
            assert.ok(await page.locator('.leaflet-fleetPlan-pane .ux-route-stop').count());
            await host.screenshot({path:join(output,provider+'-'+theme+'-'+view.name+'.png')});
          }
          page.off('request',record);
          page.off('response',received);
        }
        if (theme === 'dark') {
          await page.evaluate(stops => window.comparison.map.fitBounds(
            stops.map(p=>[p.latitude,p.longitude]),{padding:[60,60],animate:false}),stops);
          for (const provider of ['local','openfreemap','raster']) {
            await page.getByText('Geographic overview',{exact:true}).click();
            const pattern = provider==='local' ? '**/app/assets/vector-tiles/**' :
              provider==='raster' ? 'https://tile.openstreetmap.org/**' : 'https://tiles.openfreemap.org/**';
            let intercepted = 0;
            const abort = route => {
              intercepted++;
              return route.abort('failed');
            };
            await page.route(pattern,abort);
            const timestamp = performance.now();
            await page.getByText(labels[provider],{exact:true}).click();
            const status = provider==='local' ? '[data-vector-state="fallback"]' :
              '[data-comparison-state="provider-fallback"]';
            await host.and(page.locator(status)).waitFor({timeout:14000}).catch(async error => {
              throw Error(provider+' outage state: '+await host.getAttribute('data-vector-state')+
                '; intercepted '+intercepted,{cause:error});
            });
            assert.ok(intercepted>0);
            results.push({provider,theme,view:'simulated-provider-failure',intercepted,
              state:await host.getAttribute(provider==='local' ? 'data-vector-state' : 'data-comparison-state'),
              settleMs:Math.round(performance.now()-timestamp)});
            assert.equal(await page.locator('.fleet-road-line').count(),1);
            assert.ok(await host.locator('.workspace-map-land').count());
            await host.screenshot({path:join(output,provider+'-failure.png')});
            await page.unroute(pattern,abort);
          }
        }
      } finally { await context.close(); }
    }
  } finally {
    await writeFile(join(output,'measurements.json'),JSON.stringify(results,null,2)+'\n');
    await stop();
  }
}
run().catch(error => { console.error(error); process.exitCode=1; });
