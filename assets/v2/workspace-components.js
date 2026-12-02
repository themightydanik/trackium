/* Small shared presentation components. No credentials or network operations. */
(function (root) {
  'use strict';
  const esc = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;'
        })[c]
    );
  const date = (v) =>
    v && Number.isFinite(Date.parse(v)) ? new Date(v).toLocaleString() : 'Not reported';
  const label = (s) => String(s ?? 'Unknown').replaceAll('_', ' ');
  function pagination(kind, state) {
    const p = state.pages?.[kind];
    if (!p) return '';
    return (
      '<nav class="ux-pagination" aria-label="' +
      kind +
      ' pages"><button class="button secondary" data-server-action="page-' +
      kind +
      '-previous" ' +
      (!p.previous.length || state.loading ? 'disabled' : '') +
      '>Previous page</button><span>Page ' +
      (p.previous.length + 1) +
      ' · up to 25 records</span><button class="button secondary" data-server-action="page-' +
      kind +
      '-next" ' +
      (!p.next || state.loading ? 'disabled' : '') +
      '>Next page</button></nav>'
    );
  }
  function chart(events) {
    return (
      '<section class="telemetry-charts"><h3>Returned measurement series</h3><p>Discrete observations only · missing values omitted · reported observation time on the horizontal axis. No smoothing or invented samples.</p>' +
      [
        ['temperature_c', 'Temperature', '°C'],
        ['humidity_pct', 'Humidity', '%'],
        ['battery_pct', 'Battery', '%']
      ]
        .map(([key, title, unit]) => {
          const samples = (events || [])
            .filter(
              (e) =>
                typeof e.payload?.[key] === 'number' &&
                Number.isFinite(e.payload[key]) &&
                Number.isFinite(Date.parse(e.occurred_at))
            )
            .map((e) => ({
              x: Date.parse(e.occurred_at),
              y: e.payload[key],
              trust: e.payload.trust
            }))
            .sort((a, b) => a.x - b.x);
          if (samples.length < 2 || samples[0].x === samples.at(-1).x)
            return (
              '<div class="ux-chart-empty"><strong>' +
              title +
              '</strong><p>Insufficient data · at least two observation times are needed.</p></div>'
            );
          const xmin = samples[0].x,
            xmax = samples.at(-1).x,
            ymin = Math.min(...samples.map((p) => p.y)),
            ymax = Math.max(...samples.map((p) => p.y));
          return (
            '<figure class="ux-chart"><figcaption>' +
            title +
            ' (' +
            unit +
            ') · ' +
            samples.length +
            ' reported samples</figcaption><svg viewBox="0 0 440 160" role="img" aria-label="' +
            title +
            ' observations over reported time"><path class="chart-grid" d="M45 25H425M45 70H425M45 115H425"/><path class="chart-axis" d="M45 15V125H425"/><text x="0" y="20">' +
            esc(ymax) +
            '</text><text x="0" y="125">' +
            esc(ymin) +
            '</text>' +
            samples
              .map(
                (p) =>
                  '<circle tabindex="0" cx="' +
                  (45 + ((p.x - xmin) / (xmax - xmin)) * 370) +
                  '" cy="' +
                  (115 - ((p.y - ymin) / (ymax - ymin || 1)) * 90) +
                  '" r="4"><title>' +
                  esc(
                    date(new Date(p.x).toISOString()) +
                      ' · ' +
                      p.y +
                      ' ' +
                      unit +
                      ' · ' +
                      (p.trust || 'unknown')
                  ) +
                  '</title></circle>'
              )
              .join('') +
            '<text x="45" y="150">' +
            esc(new Date(xmin).toLocaleTimeString()) +
            '</text><text x="425" y="150" text-anchor="end">' +
            esc(new Date(xmax).toLocaleTimeString()) +
            '</text></svg><small>' +
            esc(date(new Date(xmin).toISOString())) +
            ' — ' +
            esc(date(new Date(xmax).toISOString())) +
            '</small></figure>'
          );
        })
        .join('') +
      '</section>'
    );
  }
  function connection(state) {
    const phase = state.phase || 'unpaired';
    const title =
      {
        checking: 'Checking Gateway session',
        unpaired: 'Connect your logistics workspace',
        pairing: 'Waiting for owner approval',
        expired: 'Session expired',
        unavailable: 'Gateway unavailable',
        offline: 'You are offline',
        forbidden: 'Access not authorized'
      }[phase] || 'Connect your logistics workspace';
    const steps =
      '<ol class="connection-steps"><li><strong>Identify your tenant</strong><span>Use its public UUID, never an owner key.</span></li><li><strong>Request owner approval</strong><span>A short-lived one-use challenge is approved on the trusted Gateway host.</span></li><li><strong>Open your workspace</strong><span>The Gateway grants a scoped HttpOnly browser session.</span></li></ol>';
    return (
      '<div class="page-heading"><div><div class="eyebrow">TRACKIUM LITE · GATEWAY</div><h1>' +
      title +
      '</h1><p>No shipment data is shown until an authenticated Gateway observation succeeds.</p></div></div><section class="panel server-content connection-state"><div class="connection-status" role="status"><strong>' +
      {
        checking: 'Connection unknown · checking',
        unavailable: 'Unavailable · loaded data cleared',
        offline: 'Offline · tenant data cleared',
        forbidden: 'Reachable · authorization denied',
        expired: 'Expired · owner re-pairing required',
        pairing: 'Reachable · approval pending',
        unpaired: 'Unpaired · owner approval required'
      }[phase] +
      '</strong><p>' +
      esc(state.error) +
      '</p>' +
      (['offline', 'unavailable', 'expired', 'forbidden'].includes(phase)
        ? '<button class="button secondary" data-server-action="reconnect">Retry session check</button>'
        : '') +
      '</div>' +
      steps +
      '</section>'
    );
  }
  const valid = (p) =>
    p &&
    Number.isFinite(p.latitude) &&
    Number.isFinite(p.longitude) &&
    Math.abs(p.latitude) <= 90 &&
    Math.abs(p.longitude) <= 180;
  function historyPosition(device, event) {
    const payload = event.payload;
    const eligible = device.identity_kind === 'physical'
      ? payload?.source === 'aovx-gal-v1' && payload.trust === 'unverified' &&
        payload.device_measured_at && payload.extra?.gnss_fix === true
      : payload?.trust === 'synthetic';
    return eligible && valid(payload.gps) ? payload.gps : null;
  }
  function positionHistory(device, events) {
    const points = events.map((event) => historyPosition(device, event)).filter(Boolean);
    if (!points.length) return '<p>No historical positions on this page.</p>';
    const latitudes = points.map((point) => point.latitude);
    const longitudes = points.map((point) => point.longitude);
    const minLat = Math.min(...latitudes), minLon = Math.min(...longitudes);
    const latSpan = Math.max(...latitudes) - minLat, lonSpan = Math.max(...longitudes) - minLon;
    const caption = device.identity_kind === 'physical'
      ? 'Unverified AOVX positions on this page' : 'Synthetic position observations on this page';
    return '<figure class="ux-chart"><figcaption>' + caption + '</figcaption>' +
      '<svg viewBox="0 0 440 160" role="img" aria-label="Discrete historical positions">' +
      points.map((point) => {
        const x = lonSpan ? 20 + (point.longitude - minLon) / lonSpan * 400 : 220;
        const y = latSpan ? 140 - (point.latitude - minLat) / latSpan * 120 : 80;
        return '<circle cx="' + x + '" cy="' + y + '" r="4"><title>' +
          point.latitude + ', ' + point.longitude + '</title></circle>';
      }).join('') +
      '</svg><small>Positions are shown as individual samples. Lines between observations are omitted.</small></figure>';
  }
  const roadGeometryCache = new WeakMap();
  function nearRoadStop(point, stop) {
    const rad = Math.PI / 180;
    const halfChord = Math.sin((point[0] - stop.latitude) * rad / 2) ** 2 +
      Math.cos(point[0] * rad) * Math.cos(stop.latitude * rad) *
      Math.sin((point[1] - stop.longitude) * rad / 2) ** 2;
    return halfChord <= Math.sin(1000 / 12742000) ** 2;
  }
  function roadGeometry(revision) {
    return revision?.state === 'active' ? routeGeometry(revision) : null;
  }
  function routeGeometry(revision) {
    if (!revision || typeof revision !== 'object') return null;
    if (roadGeometryCache.has(revision)) return roadGeometryCache.get(revision);
    const route = revision.calculation?.route;
    let geometry = null, remaining = 30000;
    try {
      if (route?.geometry_format !== 'polyline6' ||
          !Array.isArray(route.legs) || !route.legs.length || route.legs.length > 9 ||
          !Array.isArray(revision.stops) || revision.stops.length !== route.legs.length + 1 ||
          !revision.stops.every(valid)) throw new Error('Invalid route');
      geometry = route.legs.map(({shape}, index) => {
        if (typeof shape !== 'string' || shape.length > 300000) throw new Error('Invalid shape');
        let offset = 0, lat = 0, lon = 0;
        const points = [];
        function delta() {
          let number = 0;
          for (let shift = 0; shift <= 30; shift += 5) {
            const part = shape.charCodeAt(offset++) - 63;
            if (!(part >= 0 && part <= 63)) break;
            number += (part & 31) * 2 ** shift;
            if (part < 32) return number % 2 ? -Math.ceil(number / 2) : number / 2;
          }
          throw new Error('Invalid coordinate delta');
        }
        while (offset < shape.length) {
          lat += delta();
          lon += delta();
          if (Math.abs(lat) > 90e6 || Math.abs(lon) > 180e6 || --remaining < 0)
            throw new Error('Shape out of bounds');
          points.push([lat / 1e6, lon / 1e6]);
        }
        if (points.length < 2 || !nearRoadStop(points[0], revision.stops[index]) ||
            !nearRoadStop(points.at(-1), revision.stops[index + 1])) throw new Error('Incomplete shape');
        return points;
      });
    } catch (_) { geometry = null; }
    roadGeometryCache.set(revision, geometry);
    return geometry;
  }

  function placeCountryLabels(map, countries) {
    const labels = L.layerGroup().addTo(map);
    const candidates = [];
    const metrics = document.createElement('canvas').getContext('2d');
    metrics.font = '11px system-ui';
    countries.eachLayer(layer => {
      const props = layer.feature.properties;
      const name = props.NAME_EN || props.NAME;
      const anchor = {latitude:props.LABEL_Y,longitude:props.LABEL_X};
      if (name) candidates.push({
        name, center:valid(anchor) ? [anchor.latitude,anchor.longitude] : layer.getBounds().getCenter(),
        width:Math.ceil(metrics.measureText(name).width) + 8,
        rank:props.LABELRANK, population:props.POP_EST
      });
    });
    candidates.sort((a,b) => a.rank-b.rank || b.population-a.population);
    let previous = '';
    function layout() {
      const size = map.getSize(), zoom = map.getZoom(), center = map.getCenter();
      const signature = [zoom,center.lat,center.lng,size.x,size.y].join('/');
      if (signature === previous) return;
      previous = signature;
      const narrow = size.x < 420;
      const limit = narrow ? (zoom <= 5 ? 5 : 8) : 20;
      const height = 16, margin = 4;
      const taken = [];
      labels.clearLayers();
      if (zoom < 4) return;
      for (const candidate of candidates) {
        const point = map.latLngToContainerPoint(candidate.center);
        const left = point.x - candidate.width/2, top = point.y - height/2;
        const right = left + candidate.width, bottom = top + height;
        if (left < 8 || right > size.x-8 || top < 8 || bottom > size.y-30 ||
            (left < 56 && top < 82)) continue;
        if (taken.some(box => left < box.right+margin && right+margin > box.left &&
            top < box.bottom+margin && bottom+margin > box.top)) continue;
        taken.push({left,top,right,bottom});
        L.marker(candidate.center,{
          pane:'fleetCountryLabels', interactive:false, keyboard:false,
          icon:L.divIcon({className:'fleet-country-label',html:esc(candidate.name),
            iconSize:[candidate.width,height], iconAnchor:[candidate.width/2,height/2]})
        }).addTo(labels);
        if (taken.length >= limit) break;
      }
    }
    map.on('moveend resize', layout);
    // Leaflet may deliver a debounced moveend after removing the map panes.
    map.once('unload', () => map.off('moveend resize', layout));
    return layout;
  }

  let mapInstance = null, mapContainer = null, countries = null, mapStyle = '',
    currentPage = null, syncRoadStyle = null, pickDraftStop = null, basemapName = null;
  const mapLayers = new Map();
  const mapViews = new Map();
  function beforeRender(reset) {
    if (mapInstance) {
      mapViews.set(currentPage, {center: mapInstance.getCenter(), zoom: mapInstance.getZoom(), basemapName});
      mapInstance.remove();
      syncRoadStyle = null;
      basemapName = null;
      mapInstance = null;
      pickDraftStop = null;
      mapContainer = null;
      mapLayers.clear();
    }
    if (reset) mapViews.clear();
  }
  function reportedPosition(device) {
    if (device.suppressUnverifiedMap || device.registry.enabled === false || device.status?.enabled === false) return null;
    const position = device.location?.location;
    const eligible = device.registry.identity_kind === 'physical'
      ? position?.trust === 'unverified' && Number.isFinite(Date.parse(position.received_at)) &&
        Number.isFinite(Date.parse(position.occurred_at))
      : position?.trust === 'synthetic';
    return eligible && valid(position.gps) ? position : null;
  }
  const radioLabel = source => source === 'cell' ? 'Cell/LBS' : source === 'wifi' ? 'Wi-Fi' : 'Radio';
  function radioPosition(device) {
    if (device.registry.identity_kind !== 'physical' || device.registry.enabled === false || device.status?.enabled === false) return null;
    const positions = (device.location?.radio_positions || []).filter(row => row.status === 'resolved' &&
      ['wifi','cell'].includes(row.position?.source) && row.position.trust === 'unverified' &&
      Number.isFinite(row.position.accuracy_m) && row.position.accuracy_m > 0 && valid(row.position));
    const fresh = positions.find(row => row.fresh === true && Date.parse(row.measured_at) >= Date.now() - 300000);
    const lastCell = positions.find(row => row.position.source === 'cell');
    return fresh ? {...fresh, displayState:'Approximate'} : lastCell ? {...lastCell, displayState:'Last known'} : null;
  }
  function physicalBreadcrumbs(device) {
    if (device?.suppressUnverifiedMap || device?.registry.identity_kind !== 'physical' || device.registry.enabled === false ||
        device.status?.enabled === false) return [];
    return (device.history?.events || []).slice(0,20).flatMap(event => {
      const sample = event.payload;
      return sample?.device_id === device.registry.id && historyPosition(device.registry,event) &&
        Number.isFinite(Date.parse(sample.device_measured_at)) && Number.isFinite(Date.parse(event.received_at))
        ? [{gps:sample.gps, measured:sample.device_measured_at, received:event.received_at,
          buffered:sample.extra.buffered === true}] : [];
    });
  }
  function distanceFromRoad(position, revision) {
    const geometry = roadGeometry(revision);
    if (position?.trust !== 'unverified' || !geometry || !valid(position.gps) ||
        Date.now() - Date.parse(position.occurred_at) > 15 * 60 * 1000 ||
        !Number.isFinite(Date.parse(position.occurred_at))) return null;
    const point = L.latLng(position.gps.latitude,position.gps.longitude);
    // Evaluate the closest point on each short road segment, including across ±180°.
    const scale = Math.cos(point.lat * Math.PI / 180);
    if (scale < .05) return null;
    const nearestLongitude = delta => ((delta + 540) % 360) - 180;
    let distance = Infinity;
    for (const leg of geometry) for (let i = 1; i < leg.length; i++) {
      const [lat, lon] = leg[i-1], [nextLat, nextLon] = leg[i];
      const ax = nearestLongitude(lon - point.lng) * scale, ay = lat - point.lat;
      const dx = nearestLongitude(nextLon - lon) * scale, dy = nextLat - lat;
      const length = dx*dx + dy*dy;
      const fraction = length ? Math.max(0,Math.min(1,-(ax*dx + ay*dy)/length)) : 0;
      distance = Math.min(distance,point.distanceTo([lat + fraction*(nextLat-lat),lon + fraction*dx/scale]));
    }
    return Number.isFinite(distance) ? Math.round(distance) : null;
  }
  function focusKyiv() {
    if (currentPage === 'map' && mapInstance)
      mapInstance.setView([50.4504, 30.5236], 13, {animate:false});
  }
  function mountMap(data, page, fleet) {
    const el = document.getElementById('workspace-map');
    if (!el || !root.L || !root.TrackiumWorldMap) return;
    const style = getComputedStyle(document.documentElement),
      accent = style.getPropertyValue('--tc-accent').trim(),
      signalColor = fleet ? style.getPropertyValue('--tc-info').trim() : accent,
      land = style.getPropertyValue('--tc-surface-raised').trim(),
      outline = style.getPropertyValue('--tc-outline').trim();
    const fresh = mapContainer !== el;
    let layoutLabels, startBasemap;
    if (fresh) {
      beforeRender(false);
      currentPage = page;
      const maxNativeZoom = Number(document.documentElement.dataset.roadTileMaxZoom);
      const lite = document.documentElement.classList.contains('lite-workspace');
      const openFreeMap = Boolean(fleet && document.documentElement.dataset.openFreeMap === 'true');
      const vectorRelease = lite ? document.documentElement.dataset.vectorTileRelease : null;
      const roadEnabled = lite &&
        Number.isInteger(maxNativeZoom) && maxNativeZoom >= 1 && maxNativeZoom <= 19;
      mapInstance = L.map(el, {
        scrollWheelZoom: false, zoomAnimation: false, fadeAnimation: false,
        markerZoomAnimation: false, minZoom: 1, maxZoom: roadEnabled || vectorRelease || openFreeMap ? 19 : 12, attributionControl: true
      }).setView([25, 10], 2);
      mapContainer = el;
      if (roadEnabled || vectorRelease || openFreeMap || fleet) mapInstance.createPane('trackiumGeography').style.zIndex = '190';
      if (fleet) {
        for (const [name, z] of Object.entries({fleetCountryLabels:390,fleetOverview:400,
          fleetPlan:410,fleetComparison:415,fleetRoad:420,fleetDraft:425,fleetPreview:426,fleetPositions:430}))
          mapInstance.createPane(name).style.zIndex = String(z);
        if (typeof ResizeObserver === 'function') {
          const instance = mapInstance;
          const resize = new ResizeObserver(() => instance.invalidateSize({animate:false,debounceMoveend:true}));
          resize.observe(el);
          instance.once('unload', () => resize.disconnect());
        }
        const updateDensity = () => el.classList.toggle('fleet-wide-view',mapInstance.getZoom() <= 7);
        mapInstance.on('zoomend',updateDensity);
        updateDensity();
        const keyboardPick = event => {
          if (event.target === el && event.key === 'Enter' && pickDraftStop) {
            event.preventDefault();
            pickDraftStop(mapInstance.getCenter(),true);
          }
        };
        el.addEventListener('keydown', keyboardPick);
        mapInstance.once('unload', () => el.removeEventListener('keydown', keyboardPick));
        mapInstance.on('click', event => pickDraftStop?.(event.latlng));
      }
      countries = L.geoJSON(root.TrackiumWorldMap, {
        interactive: false, className: 'workspace-map-land', pane: roadEnabled || vectorRelease || fleet ? 'trackiumGeography' : 'overlayPane'
      }).addTo(mapInstance);
      if (roadEnabled || vectorRelease || openFreeMap) {
        const media = matchMedia('(prefers-color-scheme: dark)');
        const theme = () => {
          const explicit = document.documentElement.dataset.tcTheme;
          return explicit || (media.matches ? 'dark' : 'light');
        };
        const tilesUrl = () => {
          const variant = theme() === 'dark' && document.documentElement.dataset.roadTileDark === 'true' ? 'dark/' : '';
          return '/app/assets/road-tiles/' + variant + '{z}/{x}/{y}.png';
        };
        let currentRoadUrl = tilesUrl();
        const raster = () => L.tileLayer(currentRoadUrl, {
          maxNativeZoom, maxZoom: 19, noWrap: true, updateWhenIdle: true,
          className: 'trackium-road-tiles',
          attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
        });
        const roads = roadEnabled ? raster() : null;
        let vector, vectorBacking;
        if (vectorRelease || openFreeMap) {
          const pane = mapInstance.createPane('trackiumVectorRoads');
          pane.style.zIndex = '250';
          pane.style.pointerEvents = 'none';
          pane.setAttribute('aria-hidden','true');
          if (vectorRelease) vector = root.TrackiumVectorBasemap.create(vectorRelease,el,theme);
          if (roads && vector) vectorBacking = raster();
        }
        const external = openFreeMap ? root.TrackiumOpenFreeMap.create(el,theme,vector?.layer) : null;
        syncRoadStyle = () => {
          const url = tilesUrl();
          if (roads && url !== currentRoadUrl) {
            roads.setUrl(currentRoadUrl = url);
            vectorBacking?.setUrl(url);
          }
          vector?.updateTheme();
          void external?.updateTheme();
        };
        const updateStyle = syncRoadStyle;
        media.addEventListener('change', updateStyle);
        const appearance = new MutationObserver(updateStyle);
        appearance.observe(document.documentElement,{attributes:true,attributeFilter:['data-tc-theme']});
        mapInstance.on('unload', () => {
          media.removeEventListener('change', updateStyle);
          appearance.disconnect();
          vector?.dispose();
        });
        const basemaps = {};
        if (external) basemaps.OpenFreeMap = external.layer;
        if (vector) basemaps['Vector roads'] = L.layerGroup([...(vectorBacking ? [vectorBacking] : []), vector.layer]);
        if (roads) basemaps.Roads = roads;
        const instance = mapInstance;
        startBasemap = saved => {
          basemapName = Object.hasOwn(basemaps,saved) ? saved : Object.keys(basemaps)[0];
          basemaps[basemapName].addTo(instance);
          instance.on('baselayerchange', event => { basemapName = event.name; });
        };
        const chooser = L.control.layers(basemaps, {}, {
          collapsed: false, position: 'bottomleft'
        }).addTo(mapInstance);
        chooser.getContainer().setAttribute('aria-label', 'Basemap layer');
      }
      mapInstance.attributionControl.setPrefix('');
      mapInstance.attributionControl.addAttribution('Leaflet (BSD-2-Clause) · Natural Earth (public domain)');
      if (fleet) layoutLabels = placeCountryLabels(mapInstance,countries);
      else mapInstance.on('zoomend', countryLabels);
    }
    const map = mapInstance;
    pickDraftStop = fleet?.pick || null;
    if (fleet) el.classList.toggle('fleet-has-selection',Boolean(fleet.selected));
    syncRoadStyle?.();
    const planColor = document.documentElement.classList.contains('lite-workspace')
      ? style.getPropertyValue('--tc-gold').trim() : accent;
    const theme = [outline, land].join('/');
    if (fresh || mapStyle !== theme) {
      countries.setStyle({ color: outline, weight: 1, fillColor: land, fillOpacity: 1 });
      mapStyle = theme;
    }
    const seen = new Set();
    function place(key, signature, create) {
      seen.add(key);
      const previous = mapLayers.get(key);
      if (previous?.signature === signature) return;
      const open = previous?.layer.isPopupOpen();
      previous?.layer.remove();
      const layer = create().addTo(map);
      mapLayers.set(key, { signature, layer });
      if (fleet && key.startsWith('device:')) {
        layer.getElement()?.setAttribute('aria-label',layer.options.title);
      }
      const marker = key.startsWith('stop:') && fleet ? layer.getElement() : null;
      if (marker) {
        marker.setAttribute('tabindex','0');
        marker.setAttribute('role','button');
        marker.setAttribute('aria-label','Inspect planned checkpoint');
        marker.addEventListener('keydown', event => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          layer.openPopup();
          layer.getPopup().getElement()?.querySelector('button')?.focus();
        });
      }
      if (open && layer.getPopup()) {
        layer.getPopup().options.autoPan = false;
        layer.openPopup();
        layer.getPopup().options.autoPan = true;
      }
    }
    const bounds = [];
    if (fleet?.layers.planned !== false) for (const s of (page === 'dashboard' ? data.shipments.filter(s => s.status === 'active') : data.shipments)) {
      const selected = fleet?.selected === s.id;
      const pane = !fleet ? 'overlayPane' : selected ? 'fleetPlan' : 'fleetOverview';
      const muted = fleet && !selected;
      const points = (s.route || []).filter(valid).map((p) => [p.latitude, p.longitude]);
      bounds.push(...points);
      const details = '<button class="button secondary" data-server-action="view-shipment" data-server-id="' +
        esc(s.id) + '">Shipment details</button>';
      if (points.length)
        place('shipment:' + s.id, JSON.stringify([points,s.name,planColor,outline,selected]), () =>
          L.polyline(points, { pane, color: muted ? outline : planColor, weight: !fleet ? 3 : muted ? 2 : 4,
              opacity: fleet ? 1 : .9, dashArray: muted ? '3 5' : '6 6' })
            .bindPopup('<p>Planned route · ' + esc(s.name) + '</p>' + details, { minWidth: 170 }));
      for (const [index, stop] of (s.route || []).entries()) {
        if (!valid(stop)) continue;
        const kind = index === 0 ? 'Origin' : index === s.route.length - 1 ? 'Destination' : 'Checkpoint';
        const select = fleet ? '<button class="button secondary" data-fleet-shipment="' +
          esc(s.id) + '">Select shipment</button>' : '';
        place('stop:' + s.id + ':' + index, JSON.stringify([stop,kind,outline,planColor,selected]), () =>
          L.circleMarker([stop.latitude,stop.longitude], { pane,className:'ux-route-stop',radius:!fleet ? 6 : muted ? 4 : 7,
              color:!fleet || muted ? outline : planColor, weight:fleet ? 2 : 3,
              fillColor:!fleet ? planColor : muted ? outline : land,fillOpacity:fleet ? 1 : .85 })
            .bindPopup('<p>' + kind + ' · ' + esc(stop.name) + '</p>' + select + details, { minWidth: 170 }));
        if (selected) place('stop-icon:' + s.id + ':' + index, JSON.stringify([stop,kind]), () =>
          L.marker([stop.latitude,stop.longitude], {pane,interactive:false,keyboard:false,
            icon:L.divIcon({className:'fleet-checkpoint-icon',iconSize:[14,14],
              html:root.TrackiumMapIcons(kind === 'Destination' ? 'flag' : 'map-pin')})}));
      }
    }
    const revision = fleet?.road?.displayRevision ?? fleet?.road?.revision;
    const geometry = fleet?.layers.calculated !== false && routeGeometry(revision);
    if (geometry) {
      const active = revision.state === 'active';
      const roadColor = active ? accent : '#ae83ff';
      const signature = revision.id + '/' + revision.state + '/' + accent;
      place('road:' + fleet.selected, signature, () =>
        L.polyline(geometry, {pane:'fleetRoad',color:roadColor, dashArray:active ? undefined : '4 8', weight:5, opacity:.95, className:'fleet-road-line', interactive:false}));
      for (const [index, stop] of revision.stops.entries()) {
        const title = index === 0 ? 'Road origin' : index === revision.stops.length - 1 ? 'Road destination' : 'Road waypoint ' + index;
        place('road-stop:' + index, signature, () => L.circleMarker([stop.latitude,stop.longitude],
          {pane:'fleetRoad',className:'fleet-road-stop',radius:index === 0 || index === revision.stops.length - 1 ? 8 : 6,weight:3,color:roadColor,fillColor:land,fillOpacity:1}).bindPopup(title));
      }
    }
    const inspected = fleet?.revisionDetail;
    if (fleet?.layers.calculated !== false && inspected?.id !== revision?.id && ['proposed','approved'].includes(inspected?.state)) {
      const preview = routeGeometry(inspected);
      if (preview) place('inspected-revision', inspected.id + '/' + inspected.state, () =>
        L.polyline(preview, {pane:'fleetComparison', className:'fleet-inspected-road',
          color:'#ae83ff', weight:5, dashArray:'4 8'}).bindPopup(
            esc(inspected.state === 'approved' ? 'Approved revision' : 'Proposed revision') + ' · v' + esc(inspected.version)));
    }
    if (fleet?.comparison) {
      fleet.comparison.forEach((revision,index) => {
        const shapes = routeGeometry(revision);
        if (shapes) place('road-comparison:' + index,revision.id, () => L.polyline(shapes,{
          pane:'fleetComparison',className:'route-comparison-' + (index === 0 ? 'base' : 'target'),
          weight:8,dashArray:index === 0 ? '10 8' : '2 5',interactive:false
        }));
      });
    }
    if (fleet?.draft) {
      const {draft} = fleet;
      for (const [index,row] of draft.rows.entries()) {
        const point = root.TrackiumRoutePlanner.point(row);
        if (point) {
          const label = index === 0 ? 'A' : index === draft.rows.length - 1 ? 'B' : String(index);
          const title = root.TrackiumRoutePlanner.stopName(index,draft.rows.length);
          place('draft-stop:' + index,JSON.stringify([draft.token,point,label,Boolean(draft.saveInput)]),() =>
            L.marker([point.latitude,point.longitude],{pane:'fleetPreview',zIndexOffset:1000,
              draggable:!draft.saveInput,title,alt:title,bubblingMouseEvents:false,
              icon:L.divIcon({className:'planner-map-marker',iconSize:[30,30],iconAnchor:[15,15],html:label})})
              .on('dragend',event => fleet.move?.(index,event.target.getLatLng(),draft.token)));
        }
      }
      const preview = draft.preview;
      const shapes = routeGeometry(preview);
      if (shapes) {
        place('planner-preview',String(preview.id), () => L.polyline(shapes,{pane:'fleetPreview',
          className:'planner-preview-line',weight:5,dashArray:'8 4',interactive:false}));
        preview.stops.forEach((stop,index) => place('preview-stop:' + index,String(preview.id), () =>
          L.circleMarker([stop.latitude,stop.longitude],{pane:'fleetPreview',className:'planner-preview-stop',
            radius:5,weight:2,fillOpacity:1,bubblingMouseEvents:false})
            .bindPopup(root.TrackiumRoutePlanner.stopName(index,preview.stops.length))));
      }
    }
    const linkedDeviceId = fleet && data.shipments.find(s => s.id === fleet.selected)?.device_id;
    if (fleet && fleet.layers.observed !== false) {
      const device = data.devices.find(d => d.registry.id === linkedDeviceId);
      for (const [i, fix] of physicalBreadcrumbs(device).entries()) {
        place('physical-history:' + i, JSON.stringify([fix,signalColor]), () =>
          L.circleMarker([fix.gps.latitude,fix.gps.longitude],{pane:'fleetPositions',
            className:'fleet-gps-breadcrumb',radius:4,weight:2,color:signalColor,
            fillOpacity:fix.buffered ? 0 : .4})
            .bindPopup('<p>Physical history · unverified' + (fix.buffered ? ' · buffered' : '') +
              '</p><p>Measured: ' + esc(date(fix.measured)) + '</p><p>Received: ' + esc(date(fix.received)) + '</p>'));
      }
    }
    if (fleet?.layers.observed !== false) for (const d of data.devices) {
      const radio = radioPosition(d);
      if (radio) {
        const p = [radio.position.latitude, radio.position.longitude];
        const showLabel = fleet?.layers.radioLabels !== false;
        const reportAge = Date.now() - Date.parse(d.status?.last_event_at);
        const noRecentReport = Number.isFinite(reportAge) && reportAge > 300000;
        bounds.push(p);
        place('radio:' + d.registry.id, JSON.stringify([radio,d.registry.label,showLabel,noRecentReport]), () => {
          const sourceLabel = radioLabel(radio.position.source);
          const color = radio.position.source === 'cell' ? '#0369a1' : '#6d28d9';
          const pane = fleet ? 'fleetPositions' : 'overlayPane';
          const radius = L.circle(p,{pane, radius:radio.position.accuracy_m,
            color, dashArray:'4 3', weight:1, fillOpacity:.12, interactive:false});
          const layer = L.circleMarker(p,{
            pane, radius:8, weight:2,
            color, dashArray:'4 3', fillOpacity:.2
          }).bindPopup('<strong>' + esc(d.registry.label) + '</strong><p>' + radio.displayState + ' ' + sourceLabel + ' position · unverified</p>' +
            '<p>Provider: ' + esc(radio.provider) + '<br>Device measurement: ' + esc(date(radio.measured_at)) +
            '<br>Gateway receipt: ' + esc(date(radio.received_at)) + '<br>Provider resolution: ' + esc(date(radio.resolved_at)) +
            (radio.time_basis === 'ambiguous_freshness' ? '<br>Measurement time unknown' : '') +
            (noRecentReport ? '<br>No recent processed device report' : '') +
            '<br>Estimated accuracy: ' +
            esc(radio.position.accuracy_m == null ? 'Unknown' : radio.position.accuracy_m + ' m') + '</p>');
          if (showLabel) layer.bindTooltip(sourceLabel + (radio.displayState === 'Last known' ? ' · last known' : ' · approximate'),{permanent:true,direction:'right'});
          return L.layerGroup([radius,layer]);
        });
      }
      const obs = reportedPosition(d);
      if (!obs) continue;
      const p = [obs.gps.latitude, obs.gps.longitude];
      bounds.push(p);
      const stale = Date.now() - Date.parse(obs.occurred_at) > 15 * 60 * 1000;
      const linked = linkedDeviceId === d.registry.id;
      const markerClass = 'ux-device-position' + (stale ? ' fleet-stale-fix' : '');
      place('device:' + d.registry.id, JSON.stringify([obs,d.registry.label,stale,signalColor,linked]), () =>
        (fleet ? L.marker(p, {
          pane:'fleetPositions', title:d.registry.label, alt:d.registry.label,
          icon:L.divIcon({className:'fleet-pin ' + markerClass,iconSize:[26,26],
            html:root.TrackiumMapIcons(linked ? 'truck' : 'radio')})
        }) : L.circleMarker(p, {
          pane:'overlayPane',className:markerClass,radius:7,color:signalColor,
          fillColor:signalColor,fillOpacity:.9
        }))
        .bindPopup(
          '<strong>' +
            esc(d.registry.label) +
            '</strong><p>' + (obs.trust === 'unverified' ? 'Last known fix: ' : 'Last reported: ') +
            esc(obs.trust === 'unverified' ? obs.occurred_at : date(obs.occurred_at)) +
            ' · ' + (stale ? 'Older than 15 minutes' : 'Recent sample') +
            (obs.received_at ? '</p><p>Gateway received: ' + esc(date(obs.received_at)) : '') +
            '</p><p>Source: ' +
            esc(obs.trust || 'unknown') +
            '</p><p>' +
            obs.gps.latitude +
            ', ' +
            obs.gps.longitude +
            '</p>'
        ));
    }
    for (const [key, record] of mapLayers) if (!seen.has(key)) {
      record.layer.remove();
      mapLayers.delete(key);
    }
    if (fresh) {
      const savedView = mapViews.get(page);
      if (savedView) map.setView(savedView.center, savedView.zoom);
      // The authenticated map mounts after the first complete snapshot.
      // Later snapshots reuse the same Leaflet host and leave its camera alone.
      else if (fleet?.initiallyEmpty && !fleet.selected && (document.documentElement.dataset.vectorTileRelease ||
        document.documentElement.dataset.openFreeMap === 'true')) focusKyiv();
      else if (bounds.length) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 7 });
      map.invalidateSize();
      startBasemap?.(savedView?.basemapName);
      if (layoutLabels) layoutLabels();
      else countryLabels();
    }
    function countryLabels() {
      countries.eachLayer((layer) => {
        layer.unbindTooltip();
        if (map.getZoom() >= 4 && map.getBounds().intersects(layer.getBounds()))
          layer
            .bindTooltip(esc(layer.feature.properties.NAME_EN || layer.feature.properties.NAME), {
              permanent: true,
              direction: 'center',
              className: 'country-label'
            })
            .openTooltip();
      });
    }
  }
  function focusMap(key) {
    if (!mapInstance) return;
    const target = mapLayers.get(key)?.layer;
    const layers = target ? [target] : key === 'road-comparison' ?
      [...mapLayers].filter(([id]) => id.startsWith('road-comparison:')).map(([,record]) => record.layer) :
      key ? [] : [...mapLayers.values()].map(record => record.layer);
    if (!layers.length) return;
    const bounds = L.latLngBounds([]);
    for (const layer of layers) bounds.extend(layer.getBounds ? layer.getBounds() : layer.getLatLng());
    mapInstance.fitBounds(bounds, {
      padding: [30, 30], animate: false,
      maxZoom: document.documentElement.dataset.roadTileMaxZoom || document.documentElement.dataset.vectorTileRelease ||
        document.documentElement.dataset.openFreeMap === 'true' ? 16 : key === 'planner-preview' ? 12 : 8
    });
    target?.openPopup();
  }
  root.TrackiumComponents = {
    esc,
    date,
    label,
    pagination,
    chart,
    connection,
    beforeRender,
    mountMap,
    focusShipment(id) {
      focusMap(mapLayers.has('road:' + id) ? 'road:' + id : 'shipment:' + id);
    },
    focusMap,
    reportedPosition,
    radioPosition,
    radioLabel,
    physicalBreadcrumbs,
    distanceFromRoad,
    roadGeometry,
    routeGeometry,
    historyPosition,
    positionHistory
  };
})(window);
