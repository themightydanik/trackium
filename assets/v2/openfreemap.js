(function (root) {
  'use strict';

  const origin = 'https://tiles.openfreemap.org';
  const resourcePaths = [
    /^\/styles\/(?:liberty|dark)$/,
    /^\/(?:backup_)?planet(?:\/\d{8}_\d{6}_pt\/\d+\/\d+\/\d+\.pbf)?$/,
    /^\/natural_earth\/ne2sr\/\d+\/\d+\/\d+\.png$/,
    /^\/sprites\/ofm_[a-z0-9]+\/ofm(?:@2x)?\.(?:png|json)$/,
    /^\/fonts\/(?:[a-zA-Z0-9,-]|%20|%2[Cc])+\/\d+-\d+\.pbf$/
  ];

  function request(url) {
    const target = new URL(url);
    if (target.origin !== origin || target.username || target.password || target.search || target.hash ||
        target.pathname.length > 256 || !resourcePaths.some(path => path.test(target.pathname))) throw new Error('Unsupported OpenFreeMap resource');
    return {url:target.href, credentials:'omit', referrerPolicy:'no-referrer'};
  }

  function tuneStyle(style, theme) {
    const dark = theme === 'dark';
    if (dark && !style.layers.some(layer => layer['source-layer'] === 'poi')) {
      style.layers.push({
        id:'trackium-transit-label',type:'symbol',source:'openmaptiles','source-layer':'poi',minzoom:14,
        filter:['in',['get','class'],['literal',['airport','bus','rail']]],
        layout:{'text-field':['coalesce',['get','name'],['get','name:en'],''],
          'text-font':['Noto Sans Regular'],'text-size':11,'text-max-width':9}
      });
    }
    const darkRoadNames = dark && style.layers.find(layer => layer.id === 'highway_name_other');
    if (darkRoadNames) {
      const primary = ['in',['get','class'],['literal',['trunk','primary','secondary','tertiary']]];
      const majorNames = {...darkRoadNames,id:'highway_name_major',
        filter:['all',darkRoadNames.filter,primary],layout:{...darkRoadNames.layout},paint:{...darkRoadNames.paint}};
      darkRoadNames.filter = ['all',darkRoadNames.filter,['!',primary]];
      darkRoadNames.minzoom = 13;
      style.layers.splice(style.layers.indexOf(darkRoadNames),0,majorNames);
    }
    const surfaces = {
      background:'#222b34', water:'#233d50', landuse_residential:'#293540',
      landcover_wood:'#2b423b', landuse_park:'#30493c', building:'#3b4853'
    };
    const lines = {
      waterway:'#35566e', highway_path:'#46505a', highway_minor:'#485762',
      highway_major_inner:'#667683', highway_major_subtle:'#516777',
      highway_major_casing:'#263640', highway_motorway_casing:'#3c443e',
      highway_motorway_inner:'#9b896d', highway_motorway_subtle:'#796b56',
      boundary_state:'#546876', 'boundary_country_z5-':'#738693'
    };
    const scale = (low,high) => ['interpolate',['linear'],['zoom'],9,low,16,high];
    for (const layer of style.layers) {
      const source = layer['source-layer'];
      const paint = layer.paint ??= {};
      if (dark && Object.hasOwn(surfaces,layer.id)) {
        paint[layer.type === 'background' ? 'background-color' : 'fill-color'] = surfaces[layer.id];
        if (layer.id === 'building') paint['fill-outline-color'] = '#465560';
      }
      if (dark && layer.type === 'line' && Object.hasOwn(lines,layer.id))
        paint['line-color'] = lines[layer.id];
      if (layer.type !== 'symbol') continue;
      const layout = layer.layout;
      const road = source === 'transportation_name' && /^highway[-_]name/.test(layer.id);
      const place = source === 'place';
      const poi = source === 'poi' && layout?.['text-field'];
      if (!road && !place && !poi) continue;
      if (poi) {
        layer.minzoom = Math.max(layer.minzoom ?? 0,14);
        paint['text-color'] = dark ? '#acb9c3' : '#455867';
      } else {
        const major = /major|motorway|city|capital|country/.test(layer.id);
        if (road && major) layer.minzoom = Math.min(layer.minzoom ?? 9,9);
        if (road) {
          layout['text-font'] = [major ? 'Noto Sans Bold' : 'Noto Sans Regular'];
          layout['text-size'] = major ? scale(12,15) : scale(11,13);
          layout['symbol-spacing'] = major ? 265 : 310;
          if (!layer.id.includes('motorway')) {
            layout['text-field'] = ['coalesce',['get','name'],['get','name:nonlatin'],
              ['get','name:latin'],['get','name_en'],''];
            layout['text-transform'] = 'none';
          }
        } else if (place && !/country|state/.test(layer.id)) {
          layout['text-size'] = major ? scale(15,18) : scale(12,14);
          layout['text-field'] = ['coalesce',['get','name'],['get','name:nonlatin'],
            ['get','name:latin'],['get','name_en'],''];
          layout['text-transform'] = 'none';
        }
        paint['text-color'] = dark ? (major ? '#edf2f6' : '#c4d0d9') : '#243743';
      }
      paint['text-halo-color'] = dark ? '#222b34' : '#fffdf8';
      paint['text-halo-width'] = road || place ? 1.55 : 1;
      paint['text-halo-blur'] = .25;
    }
  }

  // MapLibre 4.7.1 can report idle after an absent tile or while rendering
  // parent tiles. Match decoded tiles against the current native viewport.
  function viewportState(gl) {
    const cache = gl.style?.sourceCaches?.openmaptiles;
    const source = gl.getSource('openmaptiles');
    if (!cache || !source || !gl.isSourceLoaded('openmaptiles')) return null;
    const needed = gl.transform.coveringTiles({
      tileSize:source.tileSize,minzoom:source.minzoom,maxzoom:source.maxzoom,
      roundZoom:source.roundZoom,reparseOverscaled:source.reparseOverscaled
    });
    const decoded = new Set();
    for (const id of cache.getRenderableIds()) {
      const tile = cache.getTileByID(id);
      if (tile?.state === 'loaded' && tile.latestFeatureIndex?.rawTileData)
        decoded.add(tile.tileID.canonical.key);
    }
    if (!needed.length || !needed.every(tile => decoded.has(tile.canonical.key))) return null;
    return gl.queryRenderedFeatures().some(feature => feature.source === 'openmaptiles') ? 'ready' : 'empty';
  }

  function create(container, theme, local) {
    const layer = root.L.layerGroup();
    let renderer, gl, controller, timer, delay, settingStyle, active = false, retried = false, currentTheme;
    const status = value => { container.dataset.openMapState = value; };
    const clearTimers = () => {
      clearTimeout(timer);
      clearTimeout(delay);
      timer = delay = undefined;
    };
    const stop = () => {
      clearTimers();
      controller?.abort();
      controller = null;
      currentTheme = null;
      gl = null;
      if (renderer) layer.removeLayer(renderer);
      renderer = null;
    };
    const fail = attempt => {
      if (!active || !attempt || controller !== attempt) return;
      stop();
      if (local) layer.addLayer(local);
      status('fallback');
    };
    const arm = attempt => {
      if (timer || !attempt) return;
      delay = setTimeout(() => {
        if (!active || controller !== attempt) return;
        if (local) layer.addLayer(local);
        status('delayed');
      }, 650);
      timer = setTimeout(() => fail(attempt), 20000);
    };
    async function updateTheme() {
      const nextTheme = theme();
      if (!active || nextTheme === currentTheme || container.dataset.openMapState === 'fallback') return;
      clearTimers();
      controller?.abort();
      const attempt = controller = new AbortController();
      currentTheme = nextTheme;
      settingStyle = true;
      status(local && layer.hasLayer(local) ? 'delayed' : 'loading');
      arm(attempt);
      try {
        const url = request(origin + '/styles/' + (nextTheme === 'dark' ? 'dark' : 'liberty')).url;
        const [response] = await Promise.all([
          fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:attempt.signal}),
          root.TrackiumVectorBasemap.loadRenderer()
        ]);
        if (!response.ok) throw new Error('OpenFreeMap style unavailable');
        const style = await response.json();
        if (controller !== attempt) return;
        settingStyle = false;
        tuneStyle(style,nextTheme);
        if (gl) {
          gl.setStyle(style,{diff:false});
          return;
        }
        renderer = root.TrackiumVectorBasemap.rendererLayer({
          pane:'trackiumVectorRoads', className:'trackium-openfreemap', interactive:false, renderWorldCopies:false, maxTileCacheSize:48,
          fadeDuration:0, padding:0, transformRequest:request, style,
          attribution:'<a href="https://openfreemap.org/">OpenFreeMap</a> · © ' +
            '<a href="https://openmaptiles.org/">OpenMapTiles</a> · © ' +
            '<a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
        });
        renderer.on('add', () => {
          gl = renderer.getMaplibreMap();
          gl.getCanvas().tabIndex = -1;
          gl.on('error', event => {
            if (event.error?.name === 'AbortError') return;
            const failed = controller;
            queueMicrotask(() => fail(failed));
          });
          gl.on('webglcontextlost', () => fail(controller));
          gl.on('dataloading', () => arm(controller));
          gl.on('idle', () => {
            if (settingStyle || !gl?.isStyleLoaded()) return;
            const result = viewportState(gl);
            if (!result) { arm(controller); return; }
            clearTimers();
            if (local) layer.removeLayer(local);
            status(result);
          });
        });
        layer.addLayer(renderer);
      } catch {
        fail(attempt);
      }
    }
    function reconnect() {
      if (!active || retried || container.dataset.openMapState !== 'fallback') return;
      retried = true;
      // Keep the already useful local layer visible during this retry.
      status('delayed');
      void updateTheme();
    }
    layer.on('add', () => {
      active = true;
      retried = false;
      status('loading');
      root.addEventListener('online',reconnect);
      void updateTheme();
    });
    layer.on('remove', () => {
      active = false;
      root.removeEventListener('online',reconnect);
      stop();
      if (local) layer.removeLayer(local);
      status('hidden');
    });
    return {layer, updateTheme};
  }
  root.TrackiumOpenFreeMap = {create};
})(window);
