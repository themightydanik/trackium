(function (root) {
  'use strict';
  const {esc} = root.TrackiumComponents;
  const truckFields = {
    height_m:['Height (m)',1,5], width_m:['Width (m)',1,3], length_m:['Length (m)',2,25],
    weight_t:['Gross weight (t)',2,60], axle_load_t:['Axle load (t)',1,15]
  };
  const blank = () => ({latitude:'',longitude:''});
  const allowed = session => session?.customer && ['owner','admin','dispatcher'].includes(session.role) &&
    session.scopes?.includes('shipments');
  const number = (value,min,max,precision) => {
    if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(String(value).trim())) return null;
    const n = Number(value), scale = 10 ** precision;
    return Number.isFinite(n) && n >= min && n <= max && Math.round(n*scale)/scale === n ? n : null;
  };
  function point(row) {
    const latitude = number(row.latitude,-90,90,6), longitude = number(row.longitude,-180,180,6);
    return latitude === null || longitude === null ? null : {latitude,longitude};
  }
  const stopName = (index,length) => index === 0 ? 'Origin' : index === length-1 ? 'Destination' : 'Waypoint ' + index;
  const errors = {
    INVALID_COORDINATES:'Check the latitude and longitude of every stop.',
    INVALID_WAYPOINTS:'Use distinct stops at least 10 m apart and a total distance within 3,000 km.',
    INVALID_VEHICLE_DIMENSIONS:'Check all truck dimensions and weights.',
    COVERAGE_UNAVAILABLE:'A stop could not be matched to a covered road. Check its coordinates.',
    ROUTE_NOT_FOUND:'No connected route for these stops and vehicle. Adjust a stop or review the vehicle profile.',
    ROUTING_RATE_LIMITED:'Routing capacity reached. Wait a minute before calculating again.',
    ROUTING_TIMEOUT:'Routing timed out. Check connectivity and calculate again.',
    ROUTING_RESPONSE_INVALID:'Gateway returned an invalid route. Try again later.',
    GRAPH_RELEASE_MISMATCH:'Road graph is unavailable. Ask your Gateway operator to check the routing release.'
  };
  function errorText(error) {
    if (error.name === 'AbortError') return errors.ROUTING_TIMEOUT;
    if ([401,403].includes(error.status)) return 'Routing permission denied. Check your company role and session.';
    return errors[error.code] || 'Routing unavailable. Check the Gateway connection and calculate again.';
  }
  function payload(draft) {
    const stops = draft.rows.map(point);
    const invalid = stops.indexOf(null);
    if (invalid !== -1) throw new Error(stopName(invalid,stops.length) + ': enter valid latitude and longitude with up to six decimals.');
    const result = {origin:stops[0],destination:stops.at(-1),waypoints:stops.slice(1,-1),profile:draft.profile};
    if (draft.profile === 'truck') {
      const truck = {};
      for (const [key,[label,min,max]] of Object.entries(truckFields)) {
        truck[key] = number(draft.truck[key],min,max,3);
        if (truck[key] === null) throw new Error(label + ': use ' + min + '–' + max + ' with up to three decimals.');
      }
      if (truck.axle_load_t > truck.weight_t) throw new Error('Axle load must not exceed gross weight.');
      result.truck = truck;
    }
    return {result,stops};
  }
  function create(request, changed) {
    let draft, suspended, serial = 0;
    function invalidate() {
      draft.pending?.abort();
      draft.pending = null;
      draft.preview = null;
      draft.error = '';
    }
    return {
      async availability(owner) {
        try {
          const result = await request('/v1/geocoding');
          if (draft !== owner) return;
          owner.geocoding = result.enabled === true;
        } catch {
          if (draft !== owner) return;
          owner.geocoding = false;
        }
        changed();
      },
      async search(index) {
        const owner = draft, row = owner?.rows[index];
        if (!row || !owner.geocoding || owner.saveInput) return;
        const query = (row.query ?? row.name ?? '').trim();
        if (row.search?.query === query) return;
        row.search?.controller?.abort();
        const controller = new AbortController();
        const search = row.search = {query,controller,message:'Searching addresses…',results:[]};
        changed();
        try {
          const result = await request('/v1/geocoding','POST',{query},controller.signal);
          if (draft !== owner || row.search !== search || !owner.rows.includes(row)) return;
          search.results = result.results;
          search.message = search.results.length ? '' : 'No matching addresses. Try another search or pick on the map.';
        } catch (error) {
          if (controller.signal.aborted || draft !== owner || row.search !== search) return;
          search.message = error.status === 429 ? 'Search limit reached. Try again later or pick on the map.' :
            'Address search is temporarily unavailable. Choose the location on the map.';
          search.query = null;
        }
        search.controller = null;
        changed();
      },
      dismissSearch(index) {
        const row = draft?.rows[index];
        if (!row) return;
        row.search?.controller?.abort();
        row.search = null;
        changed();
      },
      addressInput(index,value) {
        this.edit(d => {
          const row = d.rows[index];
          row.search?.controller?.abort();
          row.search = null;
          if (row.geocoded && value !== row.query) {
            row.name = ''; row.latitude = ''; row.longitude = ''; row.geocoded = null; row.moved = false;
          }
          row.query = value;
          if (!d.geocoding) row.name = value;
        },Boolean(draft?.rows[index]?.geocoded));
      },
      selectAddress(index,resultIndex) {
        const result = draft?.rows[index]?.search?.results[resultIndex];
        if (!result) return false;
        this.edit(d => {
          const row = d.rows[index];
          Object.assign(row,{latitude:result.latitude.toFixed(6),longitude:result.longitude.toFixed(6),
            name:result.label.slice(0,80),query:result.label,geocoded:result.precision || 'location',search:null});
          d.pick = null;
        });
        return true;
      },
      get draft() { return draft; },
      suspendSave(identity) {
        if (!draft || (!draft.saveInput && !draft.initialRoute)) return false;
        draft.saveController?.abort();
        draft.error = draft.shipment ? 'Shipment saved. Route proposal needs attention.' :
          'Shipment status is uncertain. Retry the same save before leaving this workspace.';
        suspended = {identity,draft};
        draft = null;
        return true;
      },
      resumeSave(identity) {
        const recovery = suspended;
        suspended = null;
        if (recovery?.identity !== identity) return null;
        draft = recovery.draft;
        return draft;
      },
      discardSuspendedSave(identity) {
        if (suspended?.identity !== identity) suspended = null;
      },
      close(force = false) {
        if (!force && (draft?.saveInput || draft?.saving)) return false;
        if (!draft) return true;
        if (!force && draft.initialRoute && !root.confirm('Leave this shipment and check its route history later?')) return false;
        if (!force && draft.dirty && !root.confirm('Discard the unsaved route draft?')) return false;
        draft.saveController?.abort();
        invalidate();
        draft.rows.forEach(row=>row.search?.controller?.abort());
        draft = null;
        return true;
      },
      start(shipment, fromPlan, active) {
        const checkpoints = shipment.checkpoints?.length >= 2 ? shipment.checkpoints : shipment.route;
        const stops = active?.stops || (fromPlan ? checkpoints : []);
        const rows = (stops || []).flatMap(stop => point(stop) ? [{...point(stop),name:stop.name || ''}] : []);
        const vehicle = active?.calculation;
        draft = { shipment:shipment.id, rows:rows.length >= 2 && rows.length <= 10 ? rows : [blank(),blank()],
          profile:vehicle?.profile === 'truck' ? 'truck' : 'auto', truck:{...vehicle?.truck}, pick:null, dirty:false, preview:null, error:'', token:++serial };
        void this.availability(draft);
        if ((fromPlan || active) && (rows.length < 2 || rows.length > 10 || rows.length !== stops?.length)) {
          draft.rows = [blank(),blank()];
          draft.error = 'The existing plan needs 2–10 valid stops to import. Start with the blank draft.';
        }
      },
      startNew() {
        this.start({id:null},false);
        draft.name = '';
        draft.device = '';
        draft.conditions = {temperature_min_c:2,temperature_max_c:8,tolerance_c:1,max_deviation_m:1000};
      },
      startEdit(shipment) {
        this.start(shipment,true);
        draft.editingShipment = true;
        draft.name = shipment.name;
        draft.device = shipment.device_id;
        draft.conditions = {...shipment.conditions};
        draft.originalStops = shipment.route ?? [];
        draft.rows = draft.originalStops.map(stop=>({name:stop.name,latitude:stop.latitude,longitude:stop.longitude}));
        draft.error = '';
        draft.expectedSequence = shipment.event_sequence == null ? undefined : String(shipment.event_sequence);
      },
      async updateShipment(onSaved) {
        const owner = draft;
        if (!owner?.editingShipment || owner.saving) return;
        owner.saving = true;
        owner.error = '';
        changed();
        try {
          if (!owner.name.trim() || !owner.device) throw new Error('Enter a shipment name and select a device.');
          const route = owner.rows.map((row,index) => {
            const latitude = Number(row.latitude), longitude = Number(row.longitude);
            if (String(row.latitude ?? '').trim() === '' || String(row.longitude ?? '').trim() === '' ||
                !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude)>85 || Math.abs(longitude)>180)
              throw new Error(stopName(index,owner.rows.length) + ': choose a valid location.');
            const original = owner.originalStops.find(stop=>stop.latitude===latitude && stop.longitude===longitude);
            return {latitude,longitude,name:row.name?.trim() || stopName(index,owner.rows.length),
              ...(original?.radius_m && {radius_m:original.radius_m})};
          });
          const shipment = await request('/v1/shipments/' + owner.shipment,'PATCH',{
            name:owner.name.trim(),device_id:owner.device,route,conditions:{...owner.conditions},expected_sequence:owner.expectedSequence
          });
          if (draft !== owner) return;
          owner.saving = false;
          owner.dirty = false;
          this.close(true);
          onSaved(shipment);
        } catch (error) {
          if (draft !== owner) return;
          owner.error = error.message || 'Draft could not be saved. Refresh the shipment before retrying.';
        } finally {
          owner.saving = false;
          if (draft === owner) changed();
        }
      },
      edit(change, geometry = true) {
        if (!draft || draft.saveInput || draft.saving || draft.initialRoute) return;
        if (geometry) {
          draft.stale ||= Boolean(draft.preview);
          invalidate();
        }
        draft.dirty = true;
        change(draft);
        changed();
      },
      clearAddress(row) {
        row.search?.controller?.abort();
        row.search = null;
        // A map-picked point must not inherit a confirmed or merely typed address.
        // A blank stop has no previous address to invalidate.
        const hadAddress = Boolean(row.geocoded || row.name?.trim() || row.query?.trim());
        row.name = '';
        row.query = '';
        row.geocoded = null;
        row.moved = hadAddress || Boolean(row.moved);
      },
      move(index, latlng) {
        if (!draft?.rows[index]) return;
        this.edit(d => {
          this.clearAddress(d.rows[index]);
          Object.assign(d.rows[index], {
            latitude:Math.max(-90,Math.min(90,latlng.lat)).toFixed(6),
            longitude:((((latlng.lng + 180) % 360 + 360) % 360) - 180).toFixed(6)
          });
          d.pick = null;
        });
      },
      pick(latlng) {
        if (draft?.pick != null) this.move(draft.pick,latlng);
      },
      async saveShipment(onSaved, onRouteSaved) {
        if (!draft || draft.saving || !draft.preview || (draft.shipment && !draft.initialRoute)) return;
        const owner = draft;
        if (!owner.shipment && !owner.saveInput) {
          if (!owner.name.trim() || !owner.device) {
            owner.error = 'Enter a shipment name and select a device.';
            return changed();
          }
          owner.saveInput = {
            name:owner.name.trim(),device_id:owner.device,conditions:{...owner.conditions},
            route:owner.preview.stops.map((position,i) => ({...position,
              name:owner.rows[i].name?.trim() || stopName(i,owner.rows.length)})),
            request_id:root.crypto.randomUUID()
          };
        }
        owner.saving = true;
        const controller = owner.saveController = new AbortController();
        owner.error = '';
        changed();
        try {
          if (!owner.shipment) {
            const shipment = await request('/v1/shipments','POST',owner.saveInput,controller.signal);
            if (draft !== owner || controller.signal.aborted) return;
            owner.shipment = shipment.id;
            owner.dirty = false;
            owner.saveInput = null;
            owner.saved = true;
            // This operation may only claim the empty B3 head. The receipt is checked
            // before generation by the existing proposal endpoint.
            owner.initialRoute = {expected_generation:0,request_id:root.crypto.randomUUID(),
              calculation:structuredClone(owner.preview.input)};
            onSaved(shipment);
            changed();
          }
          const result = await request('/v1/shipments/' + owner.shipment + '/road-routes','POST',owner.initialRoute,controller.signal);
          if (draft !== owner || controller.signal.aborted) return;
          owner.initialRoute = null;
          owner.routeSaved = true;
          owner.preview = null;
          onRouteSaved(owner.shipment,result);
        } catch (error) {
          if (draft !== owner || controller.signal.aborted) return;
          if (owner.shipment) {
            owner.error = 'Shipment saved. Route proposal needs attention.';
            if (error.status === 409) {
              owner.initialRoute = null;
              owner.routeConflict = true;
              owner.error += ' Route history changed. Review the latest revisions before saving another proposal.';
              onRouteSaved(owner.shipment);
            }
          } else {
            const definitive = [400,403,404,409,422].includes(error.status);
            if (definitive) owner.saveInput = null;
            owner.error = definitive ? error.message :
              'Shipment status is uncertain. Retry the same save before leaving this workspace.';
          }
        } finally {
          owner.saving = false;
          owner.saveController = null;
          if (draft === owner) changed();
        }
      },
      async calculate() {
        if (!draft || draft.pending || draft.saveInput || draft.initialRoute || draft.saving) return;
        let input;
        invalidate();
        try { input = payload(draft); }
        catch (error) { draft.error = error.message; changed(); return; }
        const owner = draft, controller = new AbortController();
        owner.pending = controller;
        owner.pick = null;
        changed();
        try {
          const calculation = await request('/v1/routes/calculate','POST',input.result,controller.signal);
          if (draft !== owner || owner.pending !== controller) return;
          const preview = {id:++serial, calculation, stops:input.stops, input:input.result};
          if (!Number.isFinite(calculation.route?.distance_m) || calculation.route.distance_m <= 0 ||
              !Number.isFinite(calculation.route?.estimated_duration_s) || calculation.route.estimated_duration_s <= 0 ||
              calculation.profile !== input.result.profile || !root.TrackiumComponents.routeGeometry(preview))
            throw Object.assign(new Error('Invalid route'),{code:'ROUTING_RESPONSE_INVALID'});
          owner.preview = preview;
          owner.stale = false;
        } catch (error) {
          if (draft === owner && owner.pending === controller) owner.error = errorText(error);
        } finally {
          if (draft === owner && owner.pending === controller) {
            owner.pending = null;
            changed();
          }
        }
      }
    };
  }
  const button = (label, action, index, disabled = false) =>
    '<button type="button" class="button secondary" data-planner="' + action + '"' +
    (index === undefined ? '' : ' data-index="' + index + '"') + (disabled ? ' disabled' : '') + '>' + label + '</button>';
  function render(draft, proposal = '', devices = [], active) {
    const preview = draft.preview?.calculation, route = preview?.route, graph = preview?.graph;
    const rows = draft.rows.map((row,i) => {
      const intermediate = i > 0 && i < draft.rows.length-1;
      const title = stopName(i,draft.rows.length);
      return '<fieldset class="planner-stop"><legend>' + title + '</legend>' +
        '<label>' + (draft.geocoding ? 'Enter address or place' : 'Address or stop name') +
        '<input class="text-input" maxlength="' + (draft.geocoding ? 160 : 80) + '" data-planner-name data-index="' + i +
        '" value="' + esc(row.query ?? row.name ?? '') + '"></label>' +
        (draft.geocoding ? button('Search address','search-address',i,(row.query ?? row.name ?? '').trim().length < 3) : '') +
        (row.search?.message ? '<p role="status">' + esc(row.search.message) + '</p>' : '') +
        (row.search?.results.length ? '<ul class="planner-address-results" aria-label="Address results">' +
          row.search.results.map((result,j) => '<li><button type="button" data-planner="choose-address" data-index="' + i +
            '" data-result="' + j + '"><strong>' + esc(result.label) + '</strong><small>' +
            esc([result.city,result.region,result.country || result.country_code,result.precision].filter(Boolean).join(' · ')) +
            '</small></button></li>').join('') + '</ul>' : '') +
        '<p class="planner-point-status">' + (row.geocoded ? 'Location set · ' + esc(row.geocoded) :
          row.moved ? 'Marker moved. Previous address cleared.' : point(row) ? 'Location set' : 'Choose a location') + '</p>' +
        '<details data-view-key="coordinates:' + i + '"><summary>Enter coordinates</summary><div class="planner-coordinates">' +
        ['latitude','longitude'].map(key =>
          '<label>' + (key === 'latitude' ? 'Latitude' : 'Longitude') +
          '<input class="text-input" inputmode="decimal" aria-label="' + title + ' ' + key +
          '" data-planner-coordinate="' + key + '" data-index="' + i + '" value="' + esc(row[key]) + '"></label>').join('') +
        '</div></details><div class="planner-actions">' + button(draft.pick === i ? 'Cancel map pick' : 'Pick on map','pick',i) +
        (intermediate ? button('Move up','up',i,i === 1) + button('Move down','down',i,i === draft.rows.length-2) +
          button('Remove waypoint','remove',i) : '') + '</div></fieldset>';
    }).join('');
    const truck = draft.profile === 'truck' ? '<div class="planner-coordinates">' +
      Object.entries(truckFields).map(([key,[label,min,max]]) =>
        '<label>' + label + ' <small>' + min + '–' + max +
        '</small><input class="text-input" inputmode="decimal" data-planner-truck="' + key +
        '" value="' + esc(draft.truck[key] || '') + '"></label>').join('') + '</div>' : '';
    const minutes = route ? Math.ceil(route.estimated_duration_s/60) : 0;
    const duration = (minutes >= 60 ? Math.floor(minutes/60) + ' h ' : '') + minutes % 60 + ' min';
    const maneuvers = route?.legs.flatMap(leg => Array.isArray(leg.maneuvers) ? leg.maneuvers : []).slice(0,512) || [];
    return '<section class="fleet-planner" data-view-key="planner:' + draft.token + '" aria-labelledby="planner-title">' +
      '<header><h2 id="planner-title">' + (draft.editingShipment ? 'Edit draft shipment' : draft.shipment ? 'Road route planner' : 'New shipment') +
      '</h2>' + button('Return to fleet view','close',undefined,Boolean(draft.saveInput)) + '</header>' +
      '<button type="button" class="button secondary mobile-planner-review" data-inspector-jump="planner-review">Review route actions</button>' +
      (draft.routeSaved ? '<p role="status">Shipment and route saved</p>' : '') +
      (active ? '<p>Active v' + esc(active.version) + ' stays in use until another revision is activated.</p>' : '') +
      '<form id="fleet-planner-form" novalidate><fieldset class="planner-fields"' + (draft.saveInput || draft.initialRoute || draft.saving ? ' disabled' : '') + '>' +
      (!draft.shipment || draft.editingShipment ? '<details class="planner-setup" data-view-key="planner-setup" open><summary>Shipment setup</summary><label>Shipment name<input class="text-input" maxlength="120" id="planner-shipment-name" value="' +
        esc(draft.name) + '"></label><label>Device<select class="text-input" id="planner-device" aria-label="Device"><option value="">Select a device</option>' +
        devices.filter(d=>d.registry.enabled !== false).map(({registry})=>'<option value="' + esc(registry.id) + '"' +
          (draft.device === registry.id ? ' selected' : '') + '>' + esc(registry.label) + '</option>').join('') +
        '</select></label><details data-view-key="cargo-conditions"><summary>Cargo conditions</summary>' +
        Object.entries({temperature_min_c:'Minimum temperature (°C)',temperature_max_c:'Maximum temperature (°C)',
          tolerance_c:'Tolerance (°C)',max_deviation_m:'Deviation limit (m)'}).map(([key,label])=>
          '<label>' + label + '<input class="text-input" type="number" step="any" data-planner-condition="' + key +
          '" value="' + esc(draft.conditions[key]) + '"></label>').join('') + '</details></details>' : '') +
      (draft.geocoding ? '<p>Search sends the entered address to <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Geoapify</a>. ' +
        'Address data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>.</p>' :
        '<p>Address search is unavailable. Name each stop and set its location on the map or with coordinates.</p>') + rows +
      button('Add waypoint','add',undefined,draft.rows.length >= (draft.editingShipment ? 32 : 10)) +
      '<label class="planner-profile">Vehicle profile<select class="text-input" id="planner-profile">' +
      '<option value="auto"' + (draft.profile === 'auto' ? ' selected' : '') + '>Passenger car</option>' +
      '<option value="truck"' + (draft.profile === 'truck' ? ' selected' : '') + '>Truck</option></select></label>' + truck +
      '</fieldset><div class="planner-submit-bar" id="planner-review" tabindex="-1" aria-label="Route actions"><p role="status">' + esc(draft.error ||
        (draft.pending ? 'Waiting for Gateway routing.' : draft.stale ? 'Stops changed. Calculate a new route.' : '')) + '</p>' +
        '<div class="planner-actions">' +
        (draft.editingShipment ? button(draft.saving ? 'Saving shipment…' : 'Save draft changes','update',undefined,draft.saving) :
          '<button type="submit" class="button' + (preview ? ' secondary' : '') + '"' +
          (draft.pending || draft.saveInput || draft.initialRoute || draft.saving ? ' disabled' : '') +
          '>' + (draft.pending ? 'Calculating…' : 'Calculate route') + '</button>') +
        (preview && !draft.editingShipment ? (!draft.shipment || draft.initialRoute ?
          button(draft.saving ? (draft.shipment ? 'Saving route…' : 'Saving shipment…') :
            draft.initialRoute ? 'Retry saving route' : draft.saveInput ? 'Retry shipment save' : 'Save shipment',
          'save',undefined,draft.saving) : !draft.routeConflict ? proposal : '') : '') + '</div></div></form>' +
      (preview ? '<section aria-label="Calculated preview"><h3>Calculated preview</h3>' +
        '<strong>' + esc((route.distance_m/1000).toLocaleString(undefined,{maximumFractionDigits:1})) +
        ' km · ' + duration + ' estimated driving</strong> · ' +
        (preview.profile === 'truck' ? 'Truck' : 'Passenger car') +
        '<p>Driving estimate excludes traffic, border delays and mandatory rests.</p>' +
        (preview.profile === 'truck' ? '<p class="fleet-warning">Truck restrictions may be incomplete. Verify legal clearance independently.</p>' : '') +
        (preview.warnings?.includes('COVERAGE_MAY_BE_INCOMPLETE') ? '<p class="fleet-warning">Road network coverage may be incomplete.</p>' : '') +
        button('Fit preview','fit') +
        (active ? '<p>Compare with Active v' + esc(active.version) + ' on the map. Violet is the preview.</p>' : '') +
        '<details><summary>Preview stops</summary><ol>' + draft.preview.stops.map((stop,index,stops) =>
          '<li>' + stopName(index,stops.length) + ' · ' + stop.latitude + ', ' + stop.longitude + '</li>').join('') +
        '</ol></details>' +
        '<details><summary>Graph provenance</summary><dl><dt>Graph release</dt><dd>' + esc(graph?.id || 'Unavailable') +
        '</dd><dt>Engine</dt><dd>' + esc(graph?.engine_version || 'Unavailable') +
        '</dd><dt>OSM snapshot</dt><dd>' + esc(graph?.osm_snapshot || 'Unavailable') +
        '</dd><dt>Calculated at</dt><dd>' + esc(preview.calculated_at || 'Unavailable') + '</dd></dl></details>' +
        (maneuvers.length ? '<details><summary>Maneuvers</summary><ol>' +
          maneuvers.map(step => '<li>' + esc(step.instruction) + '</li>').join('') + '</ol></details>' : '') +
        '</section>' : '') + '</section>';
  }
  root.TrackiumRoutePlanner = {create, allowed, render, point, stopName};
})(window);
