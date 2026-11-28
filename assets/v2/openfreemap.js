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

  function tuneDark(style) {
    const roads = {
      highway_minor:'#414953', highway_major_inner:'#566171', highway_major_subtle:'#495565',
      highway_major_casing:'#313842', highway_motorway_casing:'#404750'
    };
    for (const layer of style.layers) {
      if (layer.type === 'symbol' && layer['source-layer'] === 'place')
        layer.paint = {...layer.paint,'text-color':'#aab5c0'};
      if (layer.type === 'line' && Object.hasOwn(roads,layer.id))
        layer.paint = {...layer.paint,'line-color':roads[layer.id]};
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
        if (nextTheme === 'dark') tuneDark(style);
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
