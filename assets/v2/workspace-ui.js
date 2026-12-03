(function (root) {
  'use strict';
  const legacy = root.TrackiumServerView;
  const C = root.TrackiumComponents;
  let verificationEvidence = {};
  const sorted = (items, view, key = 'name') =>
    [...items].sort((a, b) => {
      const field = view.sort || key;
      const cmp = String(a[field] ?? a.registry?.[field] ?? '').localeCompare(
        String(b[field] ?? b.registry?.[field] ?? ''),
        undefined,
        { numeric: true }
      );
      return view.order === 'desc' ? -cmp : cmp;
    });
  const selected = (items, view, key) =>
    sorted(
      items.filter((r) => matches(r.registry || r, view)),
      view,
      key
    );
  const eventName = (e) => C.label(e.event_type);
  const isAlert = (e) =>
    ['temperature_violation', 'temperature_excursion', 'route_deviation'].includes(e.event_type);
  const deviceLink = (id, data) =>
    action(
      data.devices.find((d) => d.registry.id === id)?.registry.label || 'Device details',
      'view-device',
      id,
      !data.devices.some((d) => d.registry.id === id)
    );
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
  const arr = (v) => (Array.isArray(v) ? v : []);
  const value = (v, unit = '') =>
    v === null || v === undefined || v === '' ? 'Not reported' : esc(v) + unit;
  const date = (v) => (v ? esc(new Date(v).toLocaleString()) : 'Not reported');
  const badge = (label, kind = 'neutral') =>
    '<span class="badge ' + kind + '">' + esc(label ?? 'Unknown') + '</span>';
  const action = (label, type, id = '', disabled = false) =>
    '<button class="button secondary" data-server-action="' +
    type +
    '" data-server-id="' +
    esc(id) +
    '" ' +
    (disabled ? 'disabled' : '') +
    '>' +
    esc(label) +
    '</button>';
  const panel = (title, body, cls = '') =>
    '<section class="panel server-content ' +
    cls +
    '"><div class="section-title"><h2>' +
    esc(title) +
    '</h2></div>' +
    body +
    '</section>';
  const glyph = (kind) => '<svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + ({
    shipments: '<path d="M4 11l12-6 12 6v11l-12 6-12-6zM4 11l12 6 12-6M16 17v11M10 8l12 6"/>',
    devices: '<rect x="9" y="3" width="14" height="26" rx="4"/><path d="M14 7h4m-3 17h2m-5-9h3l2-3 2 3h1"/>',
    events: '<path d="M5 16h5l3-7 5 14 3-7h6"/><circle cx="16" cy="16" r="13"/>',
    proofs: '<path d="M16 3l11 5v8c0 6-5 11-11 14-6-3-11-8-11-14V8zM11 16l3 3 7-7"/>',
    map: '<path d="M5 8l8 4 7-4 7 4v16l-7-4-7 4-8-4zM13 12v16m7-20v16"/>'
  }[kind] || '<path d="M5 26l7-8 6 3 8-13"/><circle cx="26" cy="8" r="3"/><circle cx="5" cy="26" r="2"/>') + '</svg>';
  const emptyIcons = { shipments: 'package-open', devices: 'scan-line', events: 'list-checks' };
  const empty = (title, text, kind = 'map') =>
    '<div class="ux-empty"><span class="empty-glyph" aria-hidden="true">' +
    (isLite() && Object.hasOwn(emptyIcons,kind) ? root.TrackiumMapIcons(emptyIcons[kind]) : glyph(kind)) + '</span><div><h3>' +
    esc(title) +
    '</h3><p>' +
    esc(text) +
    '</p></div></div>';
  const metric = (label, v, unit = '') =>
    '<div class="ux-metric"><span>' +
    esc(label) +
    '</span><strong>' +
    value(v, unit) +
    '</strong></div>';
  const fields = (rows) =>
    '<dl class="evidence-grid">' +
    rows.map(([k, v]) => '<div><dt>' + esc(k) + '</dt><dd>' + value(v) + '</dd></div>').join('') +
    '</dl>';
  const receiptTime = (event) => event?.payload?.event_time_basis === 'gateway_received_at';
  const observationFields = (event) =>
    receiptTime(event)
      ? [
          ['Gateway received', event.received_at ?? event.occurred_at],
          [event.payload.device_measured_at ? 'Device measurement time (UTC)' : 'Device measurement time',
            event.payload.device_measured_at ?? 'Unavailable']
        ]
      : [[
          event?.payload?.trust === 'synthetic' ? 'Synthetic sample time' : 'Device measurement time',
          event?.occurred_at
        ]];
  const observationTime = (event) =>
    receiptTime(event)
      ? 'Gateway received: ' + date(event.received_at ?? event.occurred_at) +
        (event.payload.device_measured_at
          ? ' · Device measurement time (UTC): ' + esc(event.payload.device_measured_at)
          : ' · Device measurement time unavailable') +
        (event.payload.extra?.buffered === true ? ' · Buffered' : '')
      : date(event?.occurred_at);
  const provenanceBadge = (trust) =>
    badge(trust || 'unknown', trust === 'synthetic' ? 'synthetic' : 'neutral');
  function cargoObservation(event) {
    if (event.event_type !== 'telemetry_recorded') return null;
    try {
      return {
        occurred_at: event.event_time,
        payload: JSON.parse(event.canonical_payload)?.data?.payload
      };
    } catch {
      return null;
    }
  }
  const cargoEventTime = (event) =>
    observationTime(cargoObservation(event) ?? { occurred_at: event.event_time });
  function positionFields(device) {
    const radio = isLite() && C.radioPosition(device);
    const position = C.reportedPosition(device);
    return [
      ...(radio ? [
        ['Radio position', radio.displayState + ' · ' + C.radioLabel(radio.position.source) + ' · Unverified'],
        ['Estimated accuracy radius', radio.position.accuracy_m + ' m'],
        ['Radio measurement (UTC)', radio.measured_at ?? 'Unknown'],
        ['Radio receipt (UTC)', radio.received_at],
        ['Radio resolution (UTC)', radio.resolved_at]
      ] : []),
      ...(position
      ? [
          [position.trust === 'synthetic' ? 'Synthetic position time' : radio ? 'Last known GNSS fix (UTC)' : 'Last known fix (UTC)', position.occurred_at],
          ...(position.received_at ? [['Gateway received', position.received_at]] : []),
          ['Latitude', position.gps.latitude],
          ['Longitude', position.gps.longitude],
          ['Position trust', position.trust],
          ...(position.trust === 'unverified' && Date.now() - Date.parse(position.occurred_at) > 15 * 60000
            ? [['Position age', 'Older than 15 minutes']] : [])
        ]
      : [[radio ? 'Current GNSS position' : 'Current position', 'Unavailable']])
    ];
  }
  const stateLabel = (p) =>
    ({
      created: 'Created · no inclusion evidence',
      pending: 'Pending · no inclusion evidence',
      submitting: 'Pending · no inclusion evidence',
      submitted: 'Submitted · inclusion not established',
      included: 'Inclusion observed · confirmation depth may change',
      confirmed: 'Gateway reports confirmed · independently recheck',
      failed: 'Failed / blocked · inspect reported error',
      retryable_error: 'Failed / blocked · inspect reported error',
      blocked: 'Failed / blocked · inspect reported error'
    })[p.state] || 'Unknown · inspect Gateway evidence';

  const isLite = () => document.documentElement.classList.contains('lite-workspace');
  const heading = (page, state) =>
    '<div class="page-heading"><div>' + (isLite() && state.session.customer ? '' :
      '<div class="eyebrow">' + (state.session.customer ? esc(state.session.company_name) :
        'TRACKIUM LITE · TENANT WORKSPACE') + '</div>') + '<h1>' +
    {
      dashboard: 'Overview',
      shipments: 'Shipments',
      devices: 'Devices',
      map: isLite() ? 'Fleet Map' : 'Routes & reported positions',
      events: 'Event history',
      proofs: 'Proof records',
      settings: state.session.customer ? 'Company settings' : 'Gateway settings'
    }[page] +
    '</h1><p>' +
    (isLite() ? '' : state.updated
      ? 'Observed ' + date(state.updated) + ' · loaded snapshot, not a live stream'
      : 'Waiting for an authenticated observation') +
    '</p></div>' +
    action('Refresh', 'refresh', '', !isLite() && state.loading) +
    '</div>';
  function search(page, view, data) {
    const q = esc(view.query || '');
    const options = [
      'all',
      ...new Set(
        (page === 'shipments'
          ? data.shipments
          : page === 'devices'
            ? data.devices.map((d) => d.registry)
            : page === 'events'
              ? data.events
              : data.proofs
        )
          .flatMap((r) => [r.status, r.mode, r.source_trust, r.event_type, r.state])
          .filter(Boolean)
      )
    ];
    return (
      '<div class="toolbar ux-filter"' + (isLite() ? ' data-filters-open="' + Boolean(view.filtersOpen) + '"' : '') +
      '><label class="search-field" for="server-search"><span>Search loaded ' +
      esc(page) +
      '</span><input id="server-search" class="text-input" type="search" value="' +
      q +
      '" placeholder="Name, identifier or status" autocomplete="off"></label>' +
      (isLite() ? '<button type="button" class="button secondary mobile-filter-toggle" data-mobile-filters aria-controls="register-filters" aria-expanded="' +
        Boolean(view.filtersOpen) + '">Filters &amp; sort' + (view.filter && view.filter !== 'all' || view.eventKind ? ' · applied' : '') +
        '</button>' : '') +
      '<div id="register-filters" class="register-filters"><label>Filter<select id="server-filter" class="text-input">' +
      options
        .map(
          (v) =>
            '<option value="' +
            esc(v) +
            '" ' +
            (view.filter === v ? 'selected' : '') +
            '>' +
            esc(v === 'all' ? 'All records' : page === 'proofs' && isLite() && v === 'verified'
              ? 'TEST_ONLY evidence checked' : C.label(v)) +
            '</option>'
        )
        .join('') +
      '</select></label><label>Sort by<select id="server-sort" class="text-input">' +
      (page === 'shipments'
        ? ['name', 'status', 'created_at']
        : page === 'devices'
          ? ['label', 'id', 'mode']
          : page === 'events'
            ? ['event_time', 'event_type', 'source_trust']
            : ['created_at', 'state', 'sequence']
      )
        .map(
          (k) =>
            '<option value="' +
            k +
            '" ' +
            ((view.sort ||
              {
                shipments: 'name',
                devices: 'label',
                events: 'event_time',
                proofs: 'created_at'
              }[page]) === k
              ? 'selected'
              : '') +
            '>' +
            esc(C.label(k)) +
            '</option>'
        )
        .join('') +
      '</select></label><label>Order<select id="server-order" class="text-input"><option value="asc">Ascending</option><option value="desc" ' +
      (view.order === 'desc' ? 'selected' : '') +
      '>Descending</option></select></label>' +
      (page === 'events' && isLite() ? '<label>Event category<select id="event-kind" class="text-input">' +
        Object.entries(eventKinds).map(([kind,label]) => '<option value="' + kind + '"' +
          ((view.eventKind || '') === kind ? ' selected' : '') + '>' + label + '</option>').join('') +
        '</select></label>' : '') +
      '</div><small>Only the returned snapshot is searched and sorted.</small></div>'
    );
  }
  const matches = (r, view) => {
    const fields = [
      r.name,
      r.label,
      r.id,
      r.status,
      r.state,
      r.mode,
      r.source_trust,
      r.event_type,
      r.shipment_id,
      r.identity_kind,
      r.shipmentName
    ].filter((v) => typeof v === 'string');
    return (
      (fields.join(' ') + ' ' + fields.map(C.label).join(' '))
        .toLowerCase()
        .includes((view.query || '').toLowerCase()) &&
      (!view.filter || view.filter === 'all' || fields.includes(view.filter))
    );
  };
  function shipmentWorkspaceActions(s,state) {
    if (!isLite() || !state.session.customer || !state.session.scopes.includes('shipments') ||
        !['owner','admin','dispatcher'].includes(state.session.role)) return '';
    const archive = ['cancelled','completed'].includes(s.status);
    const remove = s.can_delete && ['owner','admin'].includes(state.session.role);
    if (!archive && !remove) return '';
    return '<details class="shipment-workspace-actions" data-view-key="manage-shipment:' + esc(s.id) + '">' +
      '<summary>Manage shipment</summary>' +
      (archive ? action(s.archived_at ? 'Restore from archive' : 'Archive shipment',
        s.archived_at ? 'workspace:restore' : 'workspace:archive',s.id) : '') +
      (remove ? action('Delete shipment','workspace:delete',s.id) : '') + '</details>';
  }
  function shipmentActions(s, state, data) {
    const can = (scope) => state.session.scopes.includes(scope),
      next =
        {
          draft: ['active', 'cancelled'],
          active: ['cancelled'],
          delivered: ['completed']
        }[s.status] || [];
    const run = arr(data.simulations).find(
      (r) => r.shipment_id === s.id && ['running', 'paused'].includes(r.state)
    );
    return (
      '<div class="form-actions">' +
      (s.status === 'draft' ? action('Edit draft', 'edit-draft', s.id, !can('shipments')) : '') +
      next
        .map((n) =>
          action(
            n === 'active' ? 'Activate' : n === 'completed' ? 'Complete shipment' : 'Cancel',
            'transition:' + n,
            s.id,
            !can('shipments')
          )
        )
        .join('') +
      '</div>' +
      (state.session.simulation_enabled && can('simulate')
        ? '<div class="simulation-tools"><h3>Synthetic simulation</h3><p>Authorized server simulation; never a physical tracker connection.</p>' +
          (run
            ? badge('Synthetic run · ' + run.state) +
              action(
                run.state === 'running' ? 'Pause' : 'Resume',
                run.state === 'running' ? 'pause' : 'resume',
                run.id
              ) +
              action('Finish simulation', 'finish', run.id)
            : s.status === 'active'
              ? action('Start normal simulation', 'start:normal', s.id) +
                action('Start temperature excursion', 'start:temperature-excursion', s.id)
              : '') +
          '</div>'
        : '')
    );
  }
  function statusOptions(shipment,state) {
    if (shipment.archived_at || !root.TrackiumRoutePlanner.allowed(state.session)) return [];
    if (shipment.status === 'draft') {
      const device = state.data.devices.find(row=>row.registry.id === shipment.device_id);
      return shipment.device_id && device?.registry.enabled !== false && device?.status?.enabled !== false
        ? ['active','cancelled'] : ['cancelled'];
    }
    if (shipment.status === 'active') return shipment.checkpoints?.length &&
      shipment.checkpoints.every(stop=>stop.visited_at) ? ['delivered','cancelled'] : ['cancelled'];
    return shipment.status === 'delivered' ? ['completed'] : [];
  }

  function shipmentStatus(shipment,state,policyManaged = false) {
    const choices = statusOptions(shipment,state).filter(status => !policyManaged || !['delivered','completed'].includes(status));
    const labels = {draft:'Draft',active:'Active',delivered:'Delivered',completed:'Completed',cancelled:'Cancelled'};
    const verbs = {active:'Activate',delivered:'Mark delivered',completed:'Complete shipment',cancelled:'Cancel shipment'};
    const status = labels[shipment.status] || shipment.status;
    if (!choices.length) return badge(status);
    const pending = state.shipmentTransitions?.has(shipment.id);
    return '<select class="shipment-status badge" data-shipment-status="' + esc(shipment.id) +
      '" aria-label="Shipment status for ' + esc(shipment.name) + '"' + (pending ? ' disabled aria-busy="true"' : '') +
      '><option value="">' + (pending ? 'Updating…' : esc(status)) + '</option>' +
      choices.map(key=>'<option data-view-key="status:' + key + '" value="' + key + '">' + verbs[key] + '</option>').join('') + '</select>';
  }

  function registryCard(shipment,state) {
    const device = state.data.devices.find(row=>row.registry.id === shipment.device_id);
    const stops = arr(shipment.checkpoints?.length ? shipment.checkpoints : shipment.route);
    const road = state.lastRoadRoute;
    const revision = road?.id === shipment.id ? road.displayRevision ?? road.revision : null;
    return '<article class="panel server-content server-shipment shipment-registry-record" data-view-key="shipment:' +
      esc(shipment.id) + '"><div class="server-shipment-heading"><span class="ops-glyph">' + glyph('shipments') +
      '</span><h2>' + esc(shipment.name) + '</h2>' + badge(shipment.status) +
      (shipment.archived_at ? badge('Archived') : '') + '</div><p>' + esc(device?.registry.label || (shipment.device_id ? 'Assigned device · details unavailable' : 'No device assigned')) +
      '</p>' + (stops.length ? '<p>' + esc(stops[0].name) + ' → ' + esc(stops.at(-1).name) + '</p>' : '') +
      '<p><small>' + (shipment.created_at ? 'Created ' + date(shipment.created_at) : '') +
      (shipment.updated_at ? ' · Updated ' + date(shipment.updated_at) : '') + '</small></p>' +
      (revision ? '<p>' + esc(roadStateLabel(revision.state)) + ' road route · v' + esc(revision.version) + '</p>' : '') +
      action('Open on Fleet Map','map-entry',shipment.id) + '</article>';
  }
  function shipmentCard(s, state) {
    const data = state.data,
      device = data.devices.find((d) => d.registry.id === s.device_id);
    const stops = arr(s.checkpoints);
    const visited = stops.filter(stop => stop.visited_at).length;
    const issues = [s.route_violation && 'Route deviation recorded', s.temperature_violation && 'Temperature violation recorded'].filter(Boolean);
    const lite = isLite();
    return (
      '<article class="panel server-content server-shipment" data-view-key="shipment:' + esc(s.id) + '">' + (lite ? '<div class="freight-record"><div>' : '') + '<div class="server-shipment-heading">' +
      '<span class="ops-glyph">' + glyph('shipments') + '</span><h2>' +
      esc(s.name) +
      '</h2>' +
      badge(s.status) + (s.archived_at ? badge('Archived') : '') +
      provenanceBadge(s.source_trust) +
      '</div><p>' +
      '<span class="freight-device">' + glyph('devices') + esc(device?.registry.label || (lite ? (s.device_id ? 'Assigned device · details unavailable' : 'No device assigned') : s.device_id)) + '</span>' +
      '</p>' + issues.map(issue => '<p class="ops-alert">' + esc(issue) + '</p>').join('') +
      (lite ? '</div><div class="freight-checkpoints">' : '') +
      (stops.length ? '<label class="ops-progress">Checkpoint progress · ' + visited + ' / ' + stops.length +
        '<meter min="0" max="' + stops.length + '" value="' + visited + '"></meter></label>' : '') +
      (isLite() ? routeStrip(stops) : '<ol class="ux-route">' +
      arr(s.checkpoints)
        .map(
          (cp) =>
            '<li class="' +
            (cp.visited_at ? 'visited' : '') +
            '"><strong>' +
            esc(cp.name) +
            '</strong><span>' +
            (cp.visited_at ? 'Reached ' + date(cp.visited_at) : 'Arrival not recorded') +
            '</span></li>'
        )
        .join('') +
      '</ol>') + (lite ? '</div></div><footer class="freight-actions">' : '') +
      action('Open shipment', 'view-shipment', s.id) +
      shipmentActions(s, state, data) + shipmentWorkspaceActions(s,state) +
      (lite ? '</footer>' : '') + '</article>'
    );
  }
  function deviceTable(items) {
    return (
      '<div class="table-wrap"><table class="ux-device-table"><thead><tr><th>Device</th><th>Reported state</th><th>Temperature</th><th>Humidity</th><th>Battery</th><th>Provenance / observation time</th><th>Details</th></tr></thead><tbody>' +
      items
        .map((d) => {
          const e = d.history?.events?.[0],
            p = e?.payload || {};
          const position = C.reportedPosition(d);
          const radio = C.radioPosition(d);
          return (
            '<tr data-view-key="device:' + esc(d.registry.id) + '"><td data-label="Device"><span class="ops-glyph">' + glyph('devices') + '</span><strong>' +
            esc(d.registry.label) +
            '</strong><small class="cell-note">' +
            esc(d.registry.serial || d.registry.id) +
            '</small></td><td data-label="Reported state">' +
            (d.registry.enabled === false ? badge('Disabled', 'neutral') : d.registry.identity_kind === 'physical' && !e
              ? badge('No decoded telemetry', 'neutral') : badge(d.status?.status || 'unknown')) +
            '</td><td class="fleet-reading" data-label="Temperature">' +
            value(p.temperature_c, ' °C') +
            '</td><td class="fleet-reading" data-label="Humidity">' +
            value(p.humidity_pct, ' %') +
            '</td><td class="fleet-reading" data-label="Battery">' +
            value(p.battery_pct, ' %') +
            '</td><td data-label="Provenance / observation time">' +
            provenanceBadge(p.trust) +
            '<small class="cell-note">' +
            (d.registry.identity_kind === 'physical' && !e ? 'Awaiting a decoded observation' : observationTime(e)) +
            (radio ? '<br>' + radio.displayState + ' ' + C.radioLabel(radio.position.source) + ' position · unverified · ' +
              esc(radio.position.accuracy_m) + ' m accuracy radius' : '') +
            (d.registry.identity_kind === 'physical' ? (position
              ? '<br>Last known fix · unverified · ' + esc(position.occurred_at)
              : radio ? '' : d.registry.serial && d.registry.enabled !== false ? '<br>No eligible GNSS fix' : '<br>Current position unavailable') : '') +
            '</small></td><td data-label="Details">' +
            action('Device details', 'view-device', d.registry.id) +
            '</td></tr>'
          );
        })
        .join('') +
      '</tbody></table></div>'
    );
  }
  function map(data, picker = false, fleet, routeState) {
    const external = isLite() && fleet && document.documentElement.dataset.openFreeMap === 'true';
    const options = (prefix, records, name) => records.map(record =>
      '<option value="' + prefix + ':' + esc(record.id) + '">' + esc(name(record)) + '</option>').join('');
    return (
      '<div id="workspace-map" class="ux-geo" role="region" aria-label="Geographic routes and last reported positions"></div>' +
      (external || isLite() && document.documentElement.dataset.vectorTileRelease ?
        '<div class="vector-map-status" role="status"><span class="open-map-loading">Loading OpenFreeMap…</span>' +
        '<span class="open-map-delay">OpenFreeMap is still loading. Showing the available basemap.</span><span class="open-map-fallback">OpenFreeMap unavailable. Showing the available basemap.</span><span class="vector-map-loading">Loading vector roads…</span>' +
        '<span class="vector-map-partial">Vector road coverage is partial at this view.</span>' +
        '<span class="vector-map-renderer">Vector renderer unavailable. Showing the available basemap.</span>' +
        '<span class="vector-map-fallback">Vector roads unavailable at this view. Showing the available basemap.</span></div>' : '') +
      (picker && isLite() ? '<div class="ops-map-tools"><label for="map-selection">Map objects</label>' +
        '<select class="text-input" id="map-selection"><option value="">All routes and positions</option>' +
        options('shipment', data.shipments, item => item.name) +
        options('device', data.devices.filter(C.reportedPosition).map(item => item.registry), item => item.label) +
        '</select><button class="button secondary" type="button" data-fit-report-map>Show on map</button></div>' : '') +
      '<div class="lite-map-key" aria-label="Map legend"><span class="planned">Planned checkpoints</span>' +
      (fleet ? '<span class="calculated' + (['approved','proposed'].includes(routeState) ? ' pending-road' : '') +
        '">' + (['approved','proposed'].includes(routeState) ? roadStateLabel(routeState) + ' road revision' : 'Calculated road route') + '</span>' : '') +
      '<span class="reported">Last reported positions</span></div>' +
      '<p class="map-caption">' + (external ? 'Drag or use keyboard arrows, +/− to zoom.'
        : isLite() && document.documentElement.dataset.roadTileMaxZoom
        ? 'Road tiles where installed; geographic overview elsewhere. ' +
          (document.documentElement.dataset.roadTileDate
            ? 'Dataset date: ' + esc(document.documentElement.dataset.roadTileDate) + '. '
            : 'Dataset date unavailable. ') + 'Drag or use keyboard arrows, +/− to zoom.'
        : isLite() && document.documentElement.dataset.vectorTileRelease
          ? 'Vector release ' + esc(document.documentElement.dataset.vectorTileRelease) + ' · drag or use keyboard arrows, +/− to zoom.'
          : 'Coarse geographic basemap · drag or use keyboard arrows, +/− to zoom.') + '</p>' +
      (data.devices.some(C.reportedPosition)
        ? ''
        : '<p class="lite-position-state">No reported device positions in this page. Only eligible positions appear on the map.</p>')
    );
  }
  function evidenceLink(state,id) {
    return id && isLite() && root.TrackiumEvidenceTimeline.allowed(state?.session) ?
      action('Open shipment timeline','open-evidence',id) : '';
  }
  function investigationLinks(state,id) {
    if (!id || !state || !isLite()) return '';
    return action('Open on Fleet Map','map-entry',id) + evidenceLink(state,id);
  }
  function shipmentAssociation(record) {
    return '<p class="record-shipment">Shipment · ' + esc(record.shipmentName ||
      (record.shipment_id ? 'Linked record outside this snapshot' : 'No explicit association')) + '</p>';
  }
  function evidenceScope(state, type) {
    const more = state.pages?.shipments?.next ? ' More shipments are available in Shipments.' : '';
    const limit = type === 'events' ? 'Up to 50 Cargo events per loaded shipment.' :
      'Up to 50 Minima records per loaded shipment and 50 Integritas records when available.';
    const count = state.data.shipments.length;
    return '<p class="evidence-scope">Loaded snapshot · ' + count +
      (count === 1 ? ' shipment' : ' shipments') + ' · Page-bounded</p>' +
      '<details class="evidence-scope"><summary>Limits and last refresh</summary><p>' + limit + more +
      '</p><p>Snapshot loaded · ' + date(state.updated) +
      (type === 'proofs' ? '. Publication and integrity status come from stored records and separate checks.' : '.') + '</p></details>';
  }
  const eventKinds = {'':'All categories',alert:'Warnings',observation:'Device observations',
    decision:'Operational decisions',record:'Shipment records'};
  function eventKind(event) {
    if (isAlert(event)) return 'alert';
    if (event.event_type === 'telemetry_recorded') return 'observation';
    if (event.event_type === 'operational_status_changed') return 'decision';
    return 'record';
  }
  function evidenceEventProvenance(event) {
    if (isAlert(event)) return 'Cargo alert';
    const sample = cargoObservation(event)?.payload;
    return root.TrackiumEvidenceTimeline.provenance({
      category:event.event_type,trust:event.event_type === 'operational_status_changed' ? 'human_decision' : null,
      observation:sample?.trust ? {trust:sample.trust} : null
    });
  }
  function eventCheckpoint(event, shipment, session) {
    if (!['owner','admin','dispatcher'].includes(session.role) || event.event_type !== 'checkpoint_reached' ||
        !shipment || typeof event.canonical_payload !== 'string') return null;
    try {
      const id = JSON.parse(event.canonical_payload)?.data?.checkpoint_id;
      return shipment.checkpoints?.find(checkpoint=>checkpoint.id && checkpoint.id === id);
    } catch { return null; }
  }
  function proofCards(items, nativeWorkspace, state) {
    return (
      '<div class="ux-card-grid">' +
      items
        .map(
          (p) =>
            '<article class="panel server-content minima-record" data-view-key="minima:' + esc(p.id) + '"><div class="section-title"><h2>' +
            esc(C.label(p.commitment?.event_type || 'Proof')) +
            '</h2>' +
            badge(isLite() ? (p.mode === 'test' ? 'Minima · TEST_ONLY' : 'Minima commitment') : 'minima_native · ' + p.mode, 'synthetic') +
            '</div>' + (isLite() ? '<p class="proof-stage-label">Publication</p>' : '') + '<h3>' +
            esc(isLite() ? root.TrackiumEvidenceTimeline.publication(p) : stateLabel(p)) +
            '</h3><p>Reported confirmations ' +
            value(p.confirmations) +
            ' / ' +
            value(p.required_depth) +
            '</p><p>Created ' +
            date(p.created_at) +
            (isLite() ? ' · Last publication check ' : ' · checked ') +
            date(p.last_checked_at) +
            '</p>' +
            (isLite() ? shipmentAssociation(p) +
              '<details class="ops-disclosure"><summary>Technical identifiers</summary>' +
              fields([['Proof ID',p.id],['Shipment ID',p.shipment_id],['TxPoW',p.txpow_id]]) + '</details>' :
              '<p>' + (p.txpow_id ? 'TxPoW ' + esc(p.txpow_id) : 'No blockchain TXID') +
              '</p><p>Shipment ' + esc(p.shipment_id || 'Not reported') + '</p>') +
            (isLite() ? '<p class="proof-stage-label">Independent integrity check</p>' : '') +
            (verificationEvidence[p.id]
              ? '<p class="verification-evidence">Integrity check against configured node: ' +
                esc(verificationEvidence[p.id].result.verified ? 'passed' : 'not verified') +
                ' · ' +
                date(verificationEvidence[p.id].at) +
                ' · ' +
                esc(verificationEvidence[p.id].result.status) +
                '</p>'
              : '<p>No independent node check in this session. Verify requests a fresh integrity check.</p>') +
            badge('Source trust · ' + (p.commitment?.source_trust || 'unknown'), 'synthetic') +
            '<div class="form-actions">' +
            investigationLinks(state,p.shipment_id) +
            action('Evidence details', 'view-proof', p.id) +
            (state.session?.role === 'viewer' ? '' : action('Verify', 'proof-verify', p.id) +
              action('Export bundle', 'proof-export', p.id)) +
            (nativeWorkspace && p.publisher_kind === 'local'
              ? action('Export Local Core job', 'local-job', p.id)
              : '') +
            '</div></article>'
        )
        .join('') +
      '</div>'
    );
  }
  function notificationPanel(feed) {
    if (!feed) return '';
    const preferences = feed.preferences.enabled
      ? 'Enabled by the tenant owner.' + (feed.preferences.include_synthetic ? ' Includes synthetic events.' : '')
      : 'New notifications are disabled by the tenant owner.';
    const items = feed.notifications.map((notice) => {
      const attempts = notice.attempts === 1 ? ' attempt' : ' attempts';
      return '<li>' + esc(notice.event_type.replaceAll('_', ' ')) +
        (notice.shipment_status ? ' · ' + esc(notice.shipment_status) : '') +
        ' · shipment ' + esc(notice.shipment_id) +
        ' · ' + esc(notice.source_trust) + ' · ' + esc(notice.recorded_at) +
        ' · ' + esc(notice.state) + ' (' + esc(notice.attempts) + attempts + ')' +
        (notice.last_error ? ' · Local inbox write failed' : '') + '</li>';
    });
    return panel('Local shipment notifications',
      '<p>' + preferences + ' Delivery means an entry reached this inbox.</p>' +
      (items.length ? '<ul>' + items.join('') + '</ul>' : '<p>No notifications.</p>'));
  }
  function routeStrip(stops) {
    if (!stops.length) return '<p class="freight-route-empty">Route not configured</p>';
    return '<ol class="freight-legs" aria-label="Planned checkpoints">' + stops.map(stop =>
      '<li class="' + (stop.visited_at ? 'reached' : '') + '"><span class="freight-node"></span><strong>' +
      esc(stop.name) + '</strong><small>' + (stop.visited_at ? 'Reached' : 'Planned') + '</small></li>'
    ).join('') + '</ol>';
  }

  function dispatchOverview(state) {
    const {data, session, updated, pages} = state;
    if (session.customer && data.workspaceRoute !== 'dashboard')
      return '<p class="loading-state" role="status">Loading the Overview snapshot…</p>';
    const {shipments, events} = data;
    const shipmentById = new Map(shipments.map(shipment => [shipment.id, shipment]));
    const timestamp = value => Date.parse(value) || 0;
    const byId = (a,b) => a.id.localeCompare(b.id);
    const byRecentEvent = (a,b) => timestamp(b.event_time) - timestamp(a.event_time) || byId(a,b);
    const orderedEvents = events.slice().sort(byRecentEvent);
    const alertTypes = [
      ['temperature_violation', 'temperature_violation', 'Temperature outside Cargo limits'],
      ['route_violation', 'route_deviation', 'Route deviation']
    ];
    const latestAlerts = new Map();
    for (const event of orderedEvents) {
      if (!shipmentById.has(event.shipment_id) || !alertTypes.some(([,type]) => type === event.event_type)) continue;
      const key = event.shipment_id + '/' + event.event_type;
      if (!latestAlerts.has(key)) latestAlerts.set(key,event);
    }
    const attention = shipments.flatMap(shipment => {
      const flags = alertTypes.filter(([flag]) => shipment[flag] === true);
      if (!flags.length) return [];
      const alert = flags.map(([,type]) => latestAlerts.get(shipment.id + '/' + type))
        .filter(Boolean).sort(byRecentEvent)[0];
      return [{shipment,flags,alert}];
    }).sort((a,b) => b.flags.length - a.flags.length ||
      timestamp(b.alert?.event_time) - timestamp(a.alert?.event_time) ||
      byId(a.shipment,b.shipment));
    const stats = [
      ['Loaded shipments',shipments.length],
      ['Active · loaded snapshot',shipments.filter(s => s.status === 'active').length],
      ['Delivered · loaded snapshot',shipments.filter(s => s.status === 'delivered').length],
      ['Cargo alerts · loaded snapshot',attention.length],
      ['Cargo events · loaded records',events.length]
    ];
    const scope = '<section class="dispatch-scope" aria-labelledby="dispatch-scope-title">' +
      '<h2 id="dispatch-scope-title">Snapshot scope</h2><p>' +
      (session.demo ? '<strong>Demo workspace · authorized demo data.</strong> ' : '') +
      (pages.shipments.next ? 'Partial shipment page. More shipments are available in Shipments.' :
        'No further shipment page reported.') +
      ' Each snapshot loads one page of up to 25 shipments and up to 50 Cargo events per loaded shipment.</p>' +
      '<p>' + (Number.isFinite(Date.parse(updated)) ? 'Snapshot loaded <time datetime="' + esc(updated) + '">' +
        date(updated) + '</time>' : 'Refresh time unavailable') + '</p>' +
      '<p id="dispatch-freshness" role="status" hidden></p>' +
      (!shipments.length ? '<p>No shipments loaded in this snapshot.</p>' : '') +
      '<dl class="dispatch-metrics">' + stats.map(([label,count]) =>
        '<div><dt>' + label + '</dt><dd>' + count + '</dd></div>').join('') + '</dl></section>';
    const board = panel('Shipments requiring attention',
      '<p>Current Cargo flags on loaded shipments.</p>' +
      (attention.length ? attention.slice(0, 6).map(({shipment,flags,alert}) =>
        '<article class="dispatch-record" data-view-key="dispatch:' + esc(shipment.id) + '"><header><h3>' +
        esc(shipment.name) + '</h3>' + badge('Cargo · ' + C.label(shipment.status).replace(/^./,letter => letter.toUpperCase())) + '</header><p>' +
        flags.map(([, ,label]) => esc(label)).join(' · ') + '</p>' +
        (alert && timestamp(alert.event_time) ? '<p>Latest loaded alert <time datetime="' + esc(alert.event_time) +
          '">' + date(alert.event_time) + '</time></p>' : '') +
        '<div class="dispatch-row-actions">' + provenanceBadge(shipment.source_trust) +
        action('Open on Fleet Map','map-entry',shipment.id) + '</div></article>').join('') +
        (attention.length > 6 ? '<p>Showing 6 of ' + attention.length + ' flagged shipments in this snapshot.</p>' : '') :
        '<p>No Cargo attention flags in the loaded snapshot.</p>' +
        '<a class="button secondary mobile-dispatch-entry" href="#shipments">Find a shipment</a>'), 'dispatch-board');
    const activity = panel('Recent Cargo activity',
      '<p>Up to 5 loaded Cargo events. The organization’s history may include other records.</p>' +
      (orderedEvents.length ? '<ol class="dispatch-feed">' + orderedEvents.slice(0,5).map(event => {
        const shipment = shipmentById.get(event.shipment_id);
        return '<li data-view-key="activity:' + esc(event.id) + '"><span class="ops-glyph">' + glyph('events') +
          '</span><div><strong>' + esc(eventName(event)) + '</strong><p>' +
          (shipment ? esc(shipment.name) : 'Shipment unavailable in this snapshot') +
          '</p><time>' + cargoEventTime(event) + '</time>' + provenanceBadge(event.source_trust) +
          '</div>' + (shipment ? action('Open on Fleet Map','map-entry',shipment.id) : '') + '</li>';
      }).join('') + '</ol>' : '<p>No Cargo events loaded in this snapshot.</p>') +
      '<a class="text-link" href="#events">Open Events</a>', 'dispatch-activity');
    const recentlyChanged = shipments.filter(shipment => timestamp(shipment.updated_at))
      .sort((a,b) => timestamp(b.updated_at) - timestamp(a.updated_at) || byId(a,b)).slice(0,3);
    const changed = recentlyChanged.length ? panel('Recently changed shipments',
      recentlyChanged.map(shipment => '<article class="dispatch-record"><h3>' + esc(shipment.name) +
        '</h3><time datetime="' + esc(shipment.updated_at) + '">' + date(shipment.updated_at) +
        '</time>' + action('Open on Fleet Map','map-entry',shipment.id) + '</article>').join(''),
      'mobile-dispatch-changes') : '';
    return '<div class="dispatch-overview">' + scope + '<div class="dispatch-stage">' + board + activity +
      '</div>' + changed + '<nav class="dispatch-links" aria-label="Dispatch workspace">' +
      '<a class="button secondary" href="#map">Open Fleet Map</a>' +
      '<a class="button secondary" href="#shipments">Browse Shipments</a></nav></div>';
  }

  const roadStateLabel = state => ({active:'Active',approved:'Approved',proposed:'Proposed'})[state] ?? 'Unavailable';

  function fleetRoute(road, selected, customer) {
    if (!selected) return '<p>Select a shipment to inspect its road plan.</p>';
    if (!customer) return '<p>Road revisions require a company sign-in.</p>';
    const entries = {
      loading:'Loading road route…', unavailable:'Road route information is unavailable.',
      pending:'Route revisions exist. No route is active.',
      changed:'Route changed while loading. Checking again on the next refresh.',
      none:'No saved road route'
    };
    const revision = road?.displayRevision ?? road?.revision;
    if (!revision) return '<p role="status">' + entries[road?.status || 'loading'] + '</p>' +
      (road?.status === 'unavailable' ? '<button type="button" class="button secondary" data-fleet-retry>Retry route</button>' : '');
    const calc = revision.calculation;
    const route = calc?.route;
    const distance = Number.isFinite(route?.distance_m) ? (route.distance_m / 1000).toLocaleString(undefined, {maximumFractionDigits:1}) + ' km' : 'Unavailable';
    const minutes = Number.isFinite(route?.estimated_duration_s) ? Math.ceil(route.estimated_duration_s / 60) : null;
    const duration = minutes === null ? 'Unavailable' : (minutes >= 60 ? Math.floor(minutes / 60) + ' h ' : '') + minutes % 60 + ' min';
    const stops = C.routeGeometry(revision) ? revision.stops : [];
    const warnings = {
      STATIC_OSM_SNAPSHOT:'Calculated from static road data. ETA is an estimate.',
      COVERAGE_MAY_BE_INCOMPLETE:'Road network coverage may be incomplete.',
      HGV_RESTRICTIONS_MAY_BE_INCOMPLETE:'Truck restrictions may be incomplete.'
    };
    const routeNotes = arr(calc?.warnings).filter(key => Object.hasOwn(warnings,key))
      .map(key => '<p class="fleet-warning">' + warnings[key] + '</p>').join('');
    return '<div class="fleet-summary"><span>' + (calc?.profile === 'truck' ? 'Truck' : calc?.profile === 'auto' ? 'Passenger car' : 'Profile unavailable') +
      '</span></div><dl class="fleet-estimates"><div><dt>Distance</dt><dd>' + distance +
      '</dd></div><div><dt>Estimated duration</dt><dd>' + duration + '</dd></div></dl>' +
      (stops.length ? '<details><summary>Calculated route stops · ' + stops.length + '</summary><ol class="fleet-stops" aria-label="Calculated route stops">' + stops.map((point, index) =>
        '<li><strong>' + (index === 0 ? 'Origin' : index === stops.length - 1 ? 'Destination' : 'Waypoint ' + index) +
        '</strong><span>' + point.latitude.toFixed(4) + ', ' + point.longitude.toFixed(4) + '</span></li>').join('') +
        '</ol></details>' : '<p role="status">Road geometry unavailable.</p>') +
      (routeNotes ? shipmentDisclosure('Route notes',routeNotes) : '') +
      '<details><summary>Graph provenance</summary>' + fields([
        ['Graph release', calc?.graph?.id], ['Engine version', calc?.graph?.engine_version],
        ['OSM snapshot', calc?.graph?.osm_snapshot], ['Calculated at', calc?.calculated_at]
      ]) + '</details>';
  }

  function checkpointList(points, linkable = false) {
    return '<ol class="shipment-checkpoints">' + points.map((point,index) =>
      '<li' + (linkable && point.id ? ' data-checkpoint-entry="' + esc(point.id) + '" tabindex="-1"' : '') +
      '><span>' + (index + 1) + '</span><strong>' + esc(point.name) +
      '</strong><small>' + (point.visited_at ? 'Recorded visit · ' + date(point.visited_at) : 'Planned') +
      '</small></li>').join('') + '</ol>';
  }

  function shipmentDisclosure(label, content) {
    return '<details class="shipment-disclosure" data-view-key="shipment-section:' + esc(label) +
      '"><summary>' + esc(label) + '</summary>' + content + '</details>';
  }

  function mapWorkspace(data, view, state) {
    const selected = data.shipments.find(shipment => shipment.id === view.shipment);
    const road = selected && state.roadRoute?.id === selected.id ? state.roadRoute : null;
    const policyManaged = view.operations?.completionPhase === 'ready' && view.operations.completion.operational_version > 0;
    const filter = view.fleetFilter || 'working';
    const statuses = ['working','active','draft','delivered','history','archived','completed','cancelled','all'];
    const query = (view.fleetQuery || '').toLowerCase().trim();
    const devices = new Map(data.devices.map(d => [d.registry.id,d]));
    const list = data.shipments.filter(shipment => (filter === 'all' ||
      (filter === 'working' && !shipment.archived_at && ['draft','active','delivered'].includes(shipment.status)) ||
      (filter === 'history' && (shipment.archived_at || ['cancelled','completed'].includes(shipment.status))) ||
      (filter === 'archived' && shipment.archived_at) || (!shipment.archived_at && shipment.status === filter)) &&
      [shipment.name, devices.get(shipment.device_id)?.registry.label].some(value => String(value || '').toLowerCase().includes(query)));
    const deviceFacts = (d) => {
      const observation = d.history?.events?.[0];
      const position = C.reportedPosition(d);
      const stamp = Date.parse(position?.occurred_at);
      const age = Math.max(0,Math.floor((Date.now()-stamp)/60000));
      const elapsed = age >= 1440 ? Math.floor(age/1440) + ' d' : age >= 60 ? Math.floor(age/60) + ' h' : age + ' min';
      return fields([
        ['Device state',d.status?.enabled === false ? 'Disabled' : d.status?.last_event_at ? 'Observation received' : 'No observations'],
        ...positionFields(d),
        ...(Number.isFinite(stamp) ? [['Observation age', elapsed + (Date.now() - stamp > 15 * 60000 ? ' · stale' : '')]] : [])
      ]) + (observation ? provenanceBadge(observation.payload?.trust) :
        position ? provenanceBadge(position.trust) : '');
    };
    const linked = selected && devices.get(selected.device_id);
    const historyCount = C.physicalBreadcrumbs(linked).length;
    const offset = linked && C.distanceFromRoad(C.reportedPosition(linked),road?.revision);
    const threshold = selected?.conditions?.max_deviation_m;
    const movement = linked?.registry.identity_kind === 'physical' ?
      '<p>' + (historyCount ? historyCount + ' recent physical breadcrumbs · unverified' : linked.suppressUnverifiedMap ? 'No verified physical GPS observations yet' : 'Waiting for physical GPS history') + '</p>' +
      (Number.isFinite(offset) ? '<p>Approximate distance from active road: ' + offset + ' m' +
        (Number.isFinite(threshold) && offset > threshold ? ' · outside shipment tolerance' : '') +
        ' · advisory only</p>' : '') : '';
    const layers = view.layers || {};
    const planner = root.TrackiumRoutePlanner;
    const events = selected ? '<section class="fleet-events"><h3>Recent shipment events</h3>' +
      (data.events.some(e => e.shipment_id === selected.id) ?
        '<ol>' + sorted(data.events.filter(e => e.shipment_id === selected.id),
          {sort:'event_time',order:'desc'}).slice(0,4).map(e =>
          '<li><strong>' + esc(eventName(e)) + '</strong><time>' + cargoEventTime(e) +
          '</time>' + provenanceBadge(e.source_trust) + '</li>').join('') + '</ol>' :
        '<p>No events for this shipment in the loaded snapshot.</p>') + '</section>' : '';
    const icon = root.TrackiumMapIcons;
    const panelToggle = (key,label,iconName,expanded) =>
      '<button type="button" id="fleet-toggle-' + key + '" class="button secondary fleet-toggle" ' +
      'data-fleet-panel="' + key + '" aria-controls="fleet-' + key + '" aria-expanded="' + expanded + '">' +
      icon(iconName) + '<span>' + label + '</span></button>';
    const fullscreen = view.fleetFullscreen === true;
    const routeState = (road?.displayRevision ?? road?.revision)?.state;
    const newShipment = '<button type="button" class="button" data-planner="new">+ New shipment</button>';
    const canvas = '<section class="fleet-map-canvas" id="fleet-map-canvas" aria-label="Fleet map canvas"' +
      (fullscreen ? ' role="dialog" aria-modal="true"' : '') + '>' +
      '<div class="fleet-map-heading"><h2>Fleet operations</h2>' +
      (selected ? '<div class="fleet-canvas-selection"><strong>' + esc(selected.name) + '</strong>' +
        (routeState ? '<span>' + roadStateLabel(routeState) + ' road route</span>' : '') + '</div>' : '') +
      panelToggle('map-canvas',fullscreen ? 'Exit full screen' : 'Full screen',fullscreen ? 'minimize' : 'maximize',fullscreen) + '</div>' +
      (view.planner ? '<p class="planner-map-note">' + (view.planner.pick == null
        ? 'Dotted circles show draft stops. Dashed violet lines show the calculated preview.'
        : 'Choose a point on the map or press Enter to use the map center.') + '</p>' : '') +
      map(data,true,true,routeState) +
      '<div class="fleet-map-toolbar"><fieldset><legend class="sr-only">Map layers</legend>' +
      [['planned','Planned'],['calculated','Road route'],['observed','Device observations'],
        ...(data.devices.some(d => Array.isArray(d.location?.radio_positions))
          ? [['radioLabels','Show positioning labels']] : [])].map(([key,label]) =>
        '<label><input type="checkbox" data-fleet-layer="' + key + '" ' + (layers[key] !== false ? 'checked' : '') + '>' +
        '<span>' + label + '</span></label>').join('') + '</fieldset>' +
          '</div>' +
      '</section>';
    const explorer = '<aside class="fleet-manifest" id="fleet-explorer" aria-labelledby="fleet-manifest-heading">' +
      '<h2 id="fleet-manifest-heading">Fleet Explorer <span>' + data.shipments.length + '</span></h2>' +
      (planner.allowed(state.session) ? newShipment : '') +
      '<label class="sr-only" for="fleet-query">Search shipments or devices</label><input id="fleet-query" class="text-input" type="search" placeholder="Search shipments or devices" value="' +
      esc(view.fleetQuery || '') + '"><label class="sr-only" for="fleet-filter">Shipment status</label>' +
      '<select class="text-input" id="fleet-filter">' + statuses.map(key => '<option value="' + key + '"' +
        (filter === key ? ' selected' : '') + '>' + (key === 'all' ? 'All shipment statuses' : C.label(key)) + '</option>').join('') + '</select>' +
      '<div class="fleet-manifest-list">' + (list.length ? list.map(s =>
        '<div class="fleet-shipment-row" data-view-key="fleet:' + esc(s.id) + '"><button type="button" data-fleet-shipment="' + esc(s.id) + '" aria-pressed="' +
        String(s === selected) + '"><span><strong>' + esc(s.name) + '</strong><small>' +
        esc(devices.get(s.device_id)?.registry.label || 'Device not on this page') + '</small></span></button>' +
        shipmentStatus(s,state,s === selected && policyManaged) + '</div>').join('') : '<p>' +
        (data.shipments.length ? 'No shipments match these filters.' : 'No shipments on this page.') + '</p>') + '</div>' +
      C.pagination('shipments',state) + '</aside>';
    const operations = root.TrackiumShipmentOperations;
    const lifecycle = root.TrackiumRouteLifecycle;
    const activity = operations.activity(view.operations);
    const {attention,report,completion,paused,stale} = operations.recommendations(view.operations);
    const next = !view.planner && !paused && (attention || report || lifecycle.recommendedReview(view.lifecycle) || completion);
    const routeHistory = view.lifecycle ? '<details class="fleet-history" data-view-key="fleet-history"><summary>Route history</summary>' +
      lifecycle.render(view.lifecycle) + '</details>' : '';
    const section = view.fleetSection || (view.fleetInspector ? 'inspector' : 'map');
    const revision = road?.displayRevision ?? road?.revision;
    const roadLabel = revision ? roadStateLabel(revision.state) + ' · v' + revision.version :
      ({none:'No saved road route',pending:'No active revision',changed:'Refreshing',
        unavailable:'Unavailable'})[road?.status] || (state.session.customer ? 'Loading' : 'Company sign-in required');
    const observation = linked && C.reportedPosition(linked);
    const radio = linked && C.radioPosition(linked);
    const observedAt = Date.parse(observation?.occurred_at);
    const source = observation && (observation.trust === 'synthetic' ? 'Synthetic' :
      observation.trust === 'unverified' ? 'Unverified' : C.label(observation.trust || 'unknown'));
    const context = selected ? '<dl class="inspector-context">' +
      '<div><dt>Cargo status</dt><dd>' + shipmentStatus(selected,state,policyManaged) +
      (selected.archived_at ? ' ' + badge('Archived') : '') + '</dd></div>' +
      '<div><dt>B3 road route</dt><dd>' + esc(roadLabel) + '</dd></div>' +
      (linked ? '<div><dt>Assigned device</dt><dd>' + esc(linked.registry.label) + '</dd></div>' +
        '<div><dt>Device observation</dt><dd>' + (Number.isFinite(observedAt)
          ? esc([source,Date.now() - observedAt > 15 * 60000 ? 'Stale' : 'Recent'].join(' · ')) +
            '<br><time datetime="' + esc(observation.occurred_at) + '">' + date(observation.occurred_at) + '</time>'
          : 'No timestamped GNSS observation') + '</dd></div>' +
        (radio ? '<div><dt>Radio position</dt><dd>' + esc(radio.displayState + ' · ' + C.radioLabel(radio.position.source) +
          ' · Unverified · accuracy radius ' + radio.position.accuracy_m + ' m') + '</dd></div>' : '') : '') + '</dl>' : '';
    const mobileSwitch = (key,title,id) => '<button type="button" class="button secondary" id="fleet-section-' + key + '" data-fleet-section="' + key +
      '" aria-controls="' + id + '" aria-pressed="' + (section === key) + '">' + title + '</button>';
    return '<div class="fleet-map-workspace fleet-v3" id="fleet-v3"' +
      ' data-explorer="' + (view.fleetExplorer ?? 'auto') + '" data-inspector="' + (view.fleetInspector ?? 'auto') +
      '" data-workspace-section="' + section + '" data-fullscreen="' + fullscreen + '"><div class="fleet-command">' +
      panelToggle('explorer','Fleet Explorer','panel-left',view.fleetExplorer ?? !matchMedia('(max-width: 1000px)').matches) +
      panelToggle('inspector','Shipment Inspector','panel-right',view.fleetInspector ?? !matchMedia('(max-width: 1000px)').matches) +
      '<div class="fleet-section-switch" role="group" aria-label="Fleet workspace">' +
      mobileSwitch('explorer','Explorer','fleet-explorer') + mobileSwitch('map','Map','fleet-map-canvas') +
      mobileSwitch('inspector','Inspector','fleet-inspector') + '</div>' +
      (planner.allowed(state.session) ? newShipment : '') +
      (selected ? '<p class="fleet-selection-caption"><strong>' + esc(selected.name) + '</strong> <span>· ' +
        esc(C.label(selected.status)) + (selected.archived_at ? ' · Archived' : '') + '</span></p>' : '') + '</div>' +
      explorer + canvas +
      '<section class="fleet-context" id="fleet-inspector" aria-label="Shipment context">' +
      '<header><div><h2 id="fleet-inspector-heading" tabindex="-1">' + (selected ? esc(selected.name) : 'Shipment Inspector') + '</h2>' +
      context +
      '</div><button type="button" class="button secondary fleet-sheet-toggle" data-fleet-panel="inspector" ' +
      'aria-controls="fleet-inspector-body" aria-expanded="' + (view.fleetInspector ?? !matchMedia('(max-width: 1000px)').matches) +
      '">Details</button></header><div id="fleet-inspector-body">' +
      (view.navigationNotice ? '<p id="fleet-navigation-notice" role="status" tabindex="-1">' +
        esc(view.navigationNotice) + '</p>' + (view.investigationOrigin ? '<a class="button secondary" href="#' +
          view.investigationOrigin + '">Return to ' + (view.investigationOrigin === 'events' ? 'Events' : 'Proofs') + '</a>' : '') : '') +
      (view.planner ? planner.render(view.planner,
        lifecycle.proposal(view.lifecycle,view.planner),data.devices,road?.revision) + lifecycle.nextAction(view.lifecycle) + routeHistory :
      selected ? (next ? '<section class="inspector-next" data-view-key="inspector-next" aria-labelledby="fleet-next-heading">' +
        '<h3 id="fleet-next-heading">Next action</h3><button type="button" class="button primary" data-inspector-next="' +
        esc(next.id) + '">' + esc(next.label) + '</button></section>' : stale
          ? '<p role="status">Activity and completion are out of sync. Refresh completion to see the next action.</p>' : '') +
      '<div class="mobile-inspector-sections" role="group" aria-label="Shipment sections">' +
        '<button class="button secondary" type="button" data-inspector-jump="fleet-route-heading">Route</button>' +
        (view.operations ? '<button class="button secondary" type="button" data-inspector-jump="fleet-issues-heading">Operations</button>' : '') +
        '<button class="button secondary" type="button" data-inspector-jump="fleet-history-heading">History</button></div>' +
      '<div class="fleet-context-actions shipment-investigation">' +
        action('Shipment events','shipment-events',selected.id) +
        (linked ? action('Assigned device details','view-device',linked.registry.id) : '') + '</div>' +
      (!observation && !radio ?
        '<p class="shipment-observation-note">No eligible location in this snapshot. Checkpoint reports are separate from device observations.</p>' : '') +
      '<section class="inspector-section" data-view-key="inspector-route" aria-labelledby="fleet-route-heading"><h3 id="fleet-route-heading" tabindex="-1">Route and checkpoints</h3>' +
      '<div class="fleet-context-actions">' +
        (!selected.archived_at && planner.allowed(state.session) ?
          '<button type="button" class="button" data-planner="' +
          (C.roadGeometry(road?.revision) ? 'active' : 'import') + '">Edit route</button>' : '') +
        '<button class="button secondary" type="button" data-fleet-fit>Fit shipment</button></div>' +
      lifecycle.nextAction(view.lifecycle) +
      '<div class="fleet-route-summary"><h4>Road route</h4>' + fleetRoute(road,selected,state.session.customer) + '</div>' +
      shipmentDisclosure('Planned checkpoints',
        checkpointList(arr(selected.checkpoints?.length ? selected.checkpoints : selected.route),true)) + operations.progress(view.operations) +
      (linked ? movement : '') +
      (!selected.archived_at && planner.allowed(state.session)
        ? shipmentDisclosure('Route editing options','<button type="button" class="button secondary" data-planner="blank">Start blank route</button>') : '') +
      routeHistory + '</section>' +
      (view.operations ? '<section class="inspector-section" data-view-key="inspector-issues" aria-labelledby="fleet-issues-heading">' +
        '<h3 id="fleet-issues-heading" tabindex="-1">Issues and completion</h3>' + (activity.panel || '') +
        operations.completionPanel(view.operations) + '</section>' : '') +
      '<section class="inspector-section" data-view-key="inspector-history" aria-labelledby="fleet-history-heading"><h3 id="fleet-history-heading" tabindex="-1">History and details</h3>' +
      (view.investigationOrigin ? '<p><a class="button secondary" href="#' + view.investigationOrigin +
        '">Return to ' + (view.investigationOrigin === 'events' ? 'Events' : 'Proofs') + '</a></p>' : '') +
      root.TrackiumEvidenceTimeline.render(view.evidence) + (activity.history || '') +
      (events ? shipmentDisclosure('Recent cargo events',events) : '') +
      shipmentDisclosure('Technical details', (linked ? deviceFacts(linked) +
        action('Device details','view-device',linked.registry.id) : '') + fields([
          ['Shipment reference', selected.id], ['Created', selected.created_at ? date(selected.created_at) : undefined],
          ['Last updated', selected.updated_at ? date(selected.updated_at) : undefined]
        ])) +
      '<div class="fleet-context-actions">' + action('Shipment details','view-shipment',selected.id) +
        (selected.status === 'draft' && !selected.archived_at && planner.allowed(state.session) ?
          '<button type="button" class="button secondary" data-planner="edit-shipment">Edit draft</button>' : '') +
        shipmentWorkspaceActions(selected,state) + '</div></section>' :
      '<p>Select a shipment in Fleet Explorer to see its status and available actions.</p>') +
      '</div></section>' +
      '<details class="fleet-directory"><summary>Device observations · ' + data.devices.length + '</summary>' +
      (data.devices.length ? '<ul class="geo-directory">' + data.devices.map(d =>
        '<li data-view-key="geo:' + esc(d.registry.id) + '"><span class="ops-glyph">' + glyph('devices') +
        '</span><div><strong>' + esc(d.registry.label) + '</strong>' + deviceFacts(d) + '</div>' +
        action('Device details','view-device',d.registry.id) + '</li>').join('') + '</ul>' :
        '<p>No devices on this page.</p>') + C.pagination('devices',state) + '</details></div>';
  }

  function proofJourney(proof) {
    const checks = [
      ['Prepared', ['prepared','submitted','pending','anchored','verified'].includes(proof.status)],
      ['Test transport', ['submitted','anchored','verified'].includes(proof.status)],
      ['Evidence checked', proof.status === 'verified']
    ];
    return '<ol class="proof-journey" aria-label="Test evidence progress">' + checks.map(([label, done]) =>
      '<li class="' + (done ? 'reached' : '') + '"><span class="freight-node"></span>' + label +
      '<span class="sr-only">' + (done ? ' · recorded' : ' · not shown as completed') + '</span></li>'
    ).join('') + '</ol>';
  }
  function render(page, state, view = {}) {
    verificationEvidence = state.verifications || {};
    if (!state.data)
      return (
        heading(page, state) +
        panel(
          'Loading your workspace',
          '<div role="status" class="loading-state">Loading authenticated Gateway data…</div>'
        )
      );
    if (isLite() && state.session.customer && ['events','proofs'].includes(page) && state.data.workspaceRoute !== page)
      return heading(page,state) + '<p class="loading-state" role="status">Loading the authorized snapshot…</p>';
    const d = state.data,
      can = (scope) => state.session.scopes.includes(scope),
      old = () => {
        const t = document.createElement('template');
        t.innerHTML = legacy.render(page, state);
        return t.content;
      };
    let body = '';
    if (page === 'dashboard' && isLite()) body = dispatchOverview(state);
    else if (page === 'dashboard')
      body =
        '<div class="ops-overview-metrics" aria-label="Loaded workspace metrics">' +
        [
          ['Active shipments', d.shipments.filter(s => s.status === 'active').length, 'shipments', 'shipments'],
          ['Physical devices', d.devices.filter(device => device.registry.identity_kind === 'physical').length, 'devices', 'devices'],
          ['Shipments with issues', d.shipments.filter(s => s.route_violation || s.temperature_violation).length, 'events', 'shipments'],
          ['Integritas proof records', arr(d.integritas?.proofs).length, 'proofs', 'proofs']
        ].map(([label, n, icon, path]) =>
          '<a class="ops-stat" href="#' + path + '"><span class="ops-glyph">' + glyph(icon) + '</span><span>' +
          label + '</span><strong>' + n + '</strong></a>'
        ).join('') +
        '</div><div class="ux-dashboard-grid ops-operations">' +
        panel('Routes & positions', map(d) + '<a class="text-link" href="#map">Open map →</a>') +
        panel(
          'Activity',
          d.events.length
            ? '<ol class="ux-timeline">' +
                sorted(d.events, { sort: 'event_time', order: 'desc' })
                  .slice(0, 5)
                  .map(
                    (e) =>
                      '<li><strong>' +
                      esc(eventName(e)) +
                      '</strong><time>' +
                      cargoEventTime(e) +
                      '</time>' +
                      provenanceBadge(e.source_trust) +
                      action('Event details', 'view-event', e.id) +
                      '</li>'
                  )
                  .join('') +
                '</ol>'
            : empty(
                'No events in this snapshot',
                'New events appear after the Gateway records them.'
              )
        ) +
        '</div>' +
        panel(
          'Shipments',
          d.shipments.length
            ? '<div class="ux-card-grid">' +
                d.shipments
                  .slice(0, 3)
                  .map((s) => shipmentCard(s, state))
                  .join('') +
                '</div>'
            : empty(
                'No shipments loaded',
                'An authorized operator can create a shipment on the Shipments page.'
              )
        );
    if (page === 'shipments')
      body =
        '<div class="shipment-register">' + search(page, view, d) +
        '<div class="toolbar freight-toolbar"><strong>Shipment manifest</strong>' +
        (isLite() && state.session.customer ? '<label for="shipment-workspace-filter">Shipment view</label>' +
          '<select id="shipment-workspace-filter" class="text-input">' +
          ['working','draft','completed','cancelled','archived','all'].map(key =>
            '<option value="' + key + '"' + ((view.workspaceFilter || 'working') === key ? ' selected' : '') +
            '>' + C.label(key) + '</option>').join('') + '</select>' : '') +
        (isLite() ? (root.TrackiumRoutePlanner.allowed(state.session) ? action('Create shipment','create-on-map') : '') :
          action('Create shipment', 'create', '', !can('shipments'))) +
        '</div><div class="' + (isLite() ? 'freight-manifest' : 'ux-card-grid') + '">' +
        selected(d.shipments, view, 'name')
          .map(s => isLite() ? registryCard(s,state) : shipmentCard(s,state))
          .join('') +
        '</div>' +
        (d.shipments.filter((s) => matches(s, view)).length
          ? ''
          : empty(
              d.shipments.length ? 'No matching shipments' : 'No shipments in this view',
              d.shipments.length ? 'Change the loaded-snapshot filters or refresh the Gateway.' :
                'Choose a different shipment view or create a shipment if your role allows it.'
            )) + '</div>';
    if (page === 'shipments') body += C.pagination('shipments', state);
    if (page === 'devices')
      body =
        search(page, view, d) +
        panel(
          state.session?.customer && (!state.session.demo || state.session.pilot) ? 'My Devices' : 'Device inventory',
          (!isLite() || can('simulate') && state.session.simulation_enabled
            ? '<div class="toolbar"><p>Latest reported samples with measurement time and provenance.</p>' +
            action(
              'Create simulator identity',
              'device',
              '',
              !can('simulate') || !state.session.simulation_enabled
            ) +
            '</div>' : '') +
            deviceTable(selected(d.devices, view, 'label'))
        ) +
        (d.devices.filter((x) => matches(x.registry, view)).length
          ? ''
          : empty('No matching devices', 'No device records match the loaded snapshot.'));
    if (page === 'devices' && isLite()) {
      const physical = d.devices.filter(x => x.registry.identity_kind === 'physical');
      const reported = d.devices.filter(C.reportedPosition);
      const revoke = state.session.pilot && state.session.can_enroll_aovx &&
        ['owner','admin'].includes(state.session.role) && physical.length ? panel('Physical tracker access',
          physical.map(device => '<p>' + esc(device.registry.label) + '</p>' +
            (device.status?.aovx_binding_active ? action('Revoke tracker binding','aovx-revoke',device.registry.id) :
              '<p>No active tracker binding.</p>')).join('')) : '';
      body = '<details class="device-inventory-scope"><summary>Loaded devices · ' + d.devices.length + '</summary>' +
        '<dl class="fleet-counters" aria-label="Loaded device inventory">' +
        [['Registered on this page', d.devices.length, 'devices'], ['Physical identities', physical.length, 'shipments'],
         ['Eligible reported fixes', reported.length, 'map']].map(([label, n, icon]) =>
           '<div><span class="ops-glyph">' + glyph(icon) + '</span><dt>' + label + '</dt><dd>' + n + '</dd></div>'
         ).join('') + '</dl></details>' + body + revoke;
    }
    if (page === 'devices') body += C.pagination('devices', state);
    if (page === 'map' && isLite()) body = mapWorkspace(d, view, state);
    else if (page === 'map')
      body =
        panel('Routes & last reported locations', map(d, true)) +
        '<div class="ux-card-grid">' +
        d.devices
          .map((x) =>
            panel(
              x.registry.label,
              fields([
                ...positionFields(x),
                ...(x.history?.events?.length
                  ? [
                      ['Observation trust', x.history.events[0].payload?.trust],
                      ...observationFields(x.history.events[0])
                    ]
                  : [])
              ]) + action('Device details', 'view-device', x.registry.id)
            )
          )
          .join('') +
        '</div>';
    const shipmentNames = ['events','proofs'].includes(page) ?
      new Map(d.shipments.map(shipment => [shipment.id,shipment.name])) : null;
    const withShipmentName = record => ({...record,shipmentName:shipmentNames.get(record.shipment_id)});
    if (page === 'events') {
      const events = isLite() ? d.events.map(withShipmentName) : d.events;
      const loadedTestEvidence = new Set(arr(d.integritas?.proofs).filter(proof => proof.shipment_id && proof.event_id)
        .map(proof => proof.shipment_id + ':' + proof.event_id));
      const scoped = isLite() && view.eventShipment;
      const scopedShipment = scoped && shipmentNames.get(scoped);
      const rows = selected(events.filter(event => (!scoped || event.shipment_id === scoped) &&
        (!isLite() || !view.eventKind || eventKind(event) === view.eventKind)), view, 'event_time');
      const eventFilters = search(page,view,{...d,events});
      body = (scoped ? '<div class="shipment-event-scope"><p>Shipment · <strong>' +
        esc(scopedShipment || 'Outside this shipment page') + '</strong></p><div class="form-actions">' +
        action('Back to shipment','map-entry',scoped) +
        action('Show all events','all-shipment-events',scoped) + '</div></div>' +
        '<p class="evidence-scope">Up to 50 events from the authorized shipment snapshot.</p>' +
        shipmentDisclosure('Filter shipment events',eventFilters) :
        (isLite() ? evidenceScope(state,'events') +
          '<div class="event-brief"><span class="ops-glyph">' + glyph('events') +
          '</span><div>Cargo alerts <strong>' + events.filter(isAlert).length + '</strong></div>' +
          '<div>Loaded Cargo events <strong>' + events.length + '</strong></div></div>' : '') + eventFilters) +
        panel(isLite() ? 'Cargo event register' : 'Recorded event timeline',
          '<p>' + (isLite() ? 'Cargo alerts reflect recorded conditions. Manual operational reports belong in Shipment history.' :
            'First 50 events per loaded shipment. Outbox status records delivery only.') + '</p>' +
          (rows.length ? '<ol class="ux-timeline event-register">' + rows.map(e => {
            const checkpoint = isLite() && eventCheckpoint(e,d.shipments.find(s=>s.id===e.shipment_id),state.session);
            return '<li data-view-key="event:' + esc(e.id) + '" class="' + (isAlert(e) ? 'ops-event-alert' : 'ops-event') +
            (isLite() ? ' evidence-event-' + eventKind(e) : '') +
            '"><span class="ops-glyph">' + glyph('events') + '</span><div class="section-title"><h3>' +
            esc(eventName(e)) + '</h3>' + (isLite() ? badge(evidenceEventProvenance(e)) : provenanceBadge(e.source_trust)) +
            '</div>' + (isLite() ? shipmentAssociation(e) + '<p class="record-category">' +
              (eventKind(e) === 'record' ? 'Shipment record' : eventKinds[eventKind(e)]) + '</p>' :
              '<p>' + esc(shipmentNames.get(e.shipment_id) || e.shipment_id) + '</p>') +
            (e.severity ? '<p>Severity · ' + esc(e.severity) + '</p>' : '') +
            (isLite() && loadedTestEvidence.has(e.shipment_id + ':' + e.id) ?
              '<p>' + badge('Linked Integritas · TEST_ONLY', 'synthetic') + '</p>' : '') +
            '<time>' + cargoEventTime(e) + '</time>' +
            (isLite() && e.recorded_at ? '<p>Recorded · ' + date(e.recorded_at) + '</p>' : '') +
            (isLite() ? '<p>Source trust · ' + esc(e.source_trust || 'unknown') + '</p>' :
              '<p>' + esc(e.outbox_state || 'unknown') + ' · delivery only</p>') +
            ((e.device_id || !isLite()) ? deviceLink(e.device_id || d.shipments.find(s => s.id === e.shipment_id)?.device_id,d) : '') +
            '<div class="form-actions">' + investigationLinks(state,e.shipment_id) +
            (checkpoint ? '<button class="button secondary" type="button" data-server-action="map-entry" data-server-id="' +
              esc(e.shipment_id) + '" data-checkpoint-target="' + esc(checkpoint.id) + '">Open checkpoint · ' +
              esc(checkpoint.name) + '</button>' : '') +
            action('Event details','view-event',e.id) +
            (state.session.pilot && state.session.integritas_proofs && ['owner','admin'].includes(state.session.role) &&
              ['status_changed','checkpoint_reached','route_deviation','temperature_violation'].includes(e.event_type)
              ? action('Prepare TEST_ONLY evidence','integritas-prepare',e.id) : '') + '</div></li>';
          }).join('') + '</ol>' : empty(events.length ? 'No matching events' : 'No Cargo events loaded',
            events.length ? 'Adjust the search or filter for the loaded snapshot.' : 'The authorized snapshot contains no Cargo events.'))) + (isLite() ? C.pagination('shipments',state) : '');
    }
    const integritasProofs = page === 'proofs' ? arr(d.integritas?.proofs).map(proof =>
      withShipmentName({...proof,state:proof.status,mode:'test'})) : [];
    const minimaProofs = page === 'proofs' && !state.session.demo ? arr(d.proofs) : [];
    const searchableMinima = isLite() ? minimaProofs.map(proof =>
      withShipmentName({...proof,event_type:proof.commitment?.event_type,source_trust:proof.commitment?.source_trust})) :
      minimaProofs;
    if (page === 'proofs' && isLite())
      body = evidenceScope(state,'proofs') + search(page,view,{...d,proofs:[...integritasProofs,...searchableMinima]});
    if (page === 'proofs' && d.integritas) {
      const cards = selected(integritasProofs,view,'created_at').map(proof => {
        const label = ({
          prepared: 'Evidence prepared', pending: 'Awaiting processing', submitted: 'Submitted to test transport',
          anchored: 'Provider reports an anchor', verified: 'Test evidence checked',
          unknown: 'Result unknown', failed: 'Processing failed'
        })[proof.status] || 'Result unknown';
        return '<article class="ops-proof" data-view-key="integritas:' + esc(proof.id) +
          '"><header><span class="ops-glyph">' + glyph('proofs') + '</span><div><h3>Integritas · TEST_ONLY</h3>' +
          '<strong>' + esc(label) + '</strong></div></header>' +
          shipmentAssociation(proof) + '<p>' + esc(C.label(proof.event_type)) +
          ' · ' + date(proof.created_at) + '</p>' + provenanceBadge(proof.source_trust) +
          proofJourney(proof) + '<p class="ops-proof-boundary">No blockchain confirmation</p>' +
          '<div class="form-actions">' + investigationLinks(state,proof.shipment_id) +
          (state.session?.role === 'viewer' ? '' : action('Recheck test evidence', 'integritas-verify', proof.id) +
            action('Export test evidence', 'integritas-export', proof.id)) + '</div>' +
          '<details class="ops-disclosure"><summary>Technical evidence</summary>' + fields([
            ['Proof ID', proof.id], ['Shipment ID', proof.shipment_id], ['Cargo event ID', proof.event_id], ['Network', proof.network],
            ['Operation ID', proof.operation_id], ['Error', proof.error]
          ]) + '</details></article>';
      });
      body += panel('Integritas proofs', cards.length ? '<div class="lite-proof-grid">' + cards.join('') + '</div>'
        : empty(integritasProofs.length ? 'No matching Integritas proofs' : 'No Integritas proofs loaded', 'The current view contains no test evidence records.'));
    }
    if (page === 'proofs' && !state.session.demo) {
      const controls = state.nativeWorkspace ? old().querySelector('section.panel.server-content') : null;
      body +=
        (state.nativeWorkspace ? '' : '<h2>Native Minima proof history · read-only</h2>') +
        '<details class="ops-disclosure evidence-scope"><summary>How to read proof status</summary><p>Gateway confirmation records a past publication observation. Verify performs a fresh integrity check. Neither establishes physical sensor authenticity. Test receipts are not blockchain transactions.</p></details>' +
        (isLite() ? '' : search(page, view, d)) +
        proofCards(selected(searchableMinima, view, 'created_at'), state.nativeWorkspace,state) +
        (!searchableMinima.some(p => matches(p,view))
          ? empty(
              'No matching proof records',
              'Publication stays governed by the existing owner policy.'
            )
          : '') +
        (controls ? '<details class="panel ux-advanced" id="native-publisher-controls"><summary>Advanced publisher policy & Local Core exchange</summary>' +
          controls.innerHTML + '</details>' : '');
    }
    if (page === 'proofs' && isLite() && !d.integritas)
      body += '<p>Integritas test evidence is unavailable in this workspace.</p>';
    if (page === 'settings' && state.session.customer)
      body = '<div class="settings-workbench"><section aria-label="Appearance">' + TrackiumAppearance.form() +
        '</section>' + (d.notifications ? '<section aria-label="Notifications">' + notificationPanel(d.notifications) +
          '</section>' : '') + (state.session.core_company_pairing
            ? '<section id="core-company-pairing" class="panel" aria-label="Connected Core devices"></section>' : '') + '</div>';
    if (page === 'settings' && !state.session.customer) {
      const original = old().querySelector('section.settings-panel');
      const appearance = root.TrackiumAppearance.form();
      const connection = panel(
          'Gateway origin & tenant',
          fields([
            ['Origin', location.origin],
            ['Tenant', state.session.tenant_id],
            ['Session audience', state.session.audience],
            ['Expires', state.session.expires_at],
            ['Scopes', state.session.scopes.join(', ')]
          ]) +
            '<p>Owner-approved, short-lived session. HttpOnly cookies remain unavailable to JavaScript. No owner key or bearer-token form.</p>' +
            action('Disconnect and revoke', 'disconnect')
        );
      const technical = '<details class="panel ux-advanced"><summary>Session & technical details</summary>' +
        (original?.innerHTML || '') + '</details>';
      body = (isLite() ? '<div class="settings-workbench"><section aria-label="Appearance">' + appearance +
        '</section><section aria-label="Connection and access">' + connection + technical + '</section></div>' :
        appearance + connection + technical) + notificationPanel(d.notifications);
    }
    const age = state.updated ? Date.now() - Date.parse(state.updated) : 0;
    return (
      heading(page, state) +
      (isLite() ? '' : '<div class="ux-observation" role="status">' +
      badge(
        navigator.onLine === false
          ? 'Offline · last loaded observation'
          : 'Authenticated observation',
        'teal'
      ) +
      (state.session.customer ? '<span>Company snapshot' : '<span>Gateway reached at last fetch · authorized scopes: ' +
      esc(state.session.scopes.join(', '))) +
      '</span>' +
      '<span>Current pages only · counts, search and sorting exclude unloaded records.</span>' +
      (age > 300000 ? badge('Snapshot older than five minutes · refresh', 'warning') : '') +
      (state.loading ? '<span>Refreshing…</span>' : '') +
      '</div>') +
      body
    );
  }
  function labelRadioPosition(row) {
    return row.position ? 'Approximate ' + C.radioLabel(row.position.source) + ' position · unverified' : ({
      pending:'Awaiting resolution',attempted:'Resolution in progress',unresolved:'Position unavailable'
    }[row.status] || 'Position unavailable');
  }
  function radioFailure(reason) {
    const explanation = {
      provider_no_matches:'No matching cells',
      provider_access_denied:'Provider access denied',
      provider_timeout:'Provider timed out',
      historical_observation:'Measurement is outside the lookup window',
      ambiguous_freshness:'Measurement time cannot establish freshness',
      custody_ineligible:'Outside the authorized custody window'
    }[reason];
    return explanation ? explanation + ' (' + reason + ')' : reason;
  }
  function deviceDiagnostics(d) {
    const observation = d.observation;
    const position = d.position;
    const packet = d.packet;
    const lastF0 = d.last_accepted_f0;
    const recentAttempt = d.radio_positions?.[0];
    const lastCell = d.last_cell_position;
    const ingestion = {
      pending: 'Pending processing or retry', rejected: 'Processing failure',
      unbound: 'No eligible binding at ingestion', processed: 'Processed',
      not_applicable: 'Packet is outside telemetry ingestion'
    };
    const packetResult = { checksum: 'Checksum mismatch', message_decode: 'Message decode failed',
      ingestion: 'Telemetry ingestion rejected the packet', custody_ineligible: 'Outside the authorized custody window' };
    const reasons = {
      device_disabled: 'Device disabled', unbound_device: 'Unbound device',
      no_decoded_observation: 'No decoded observation', legacy_parser: 'Earlier parser version',
      invalid_device_time: 'Clock anomaly: invalid timestamp',
      future_device_time: 'Clock anomaly: future timestamp',
      no_gnss_fix: 'GNSS Unfix', invalid_position: 'Invalid position',
      buffered_report: 'Buffered report', delayed_report: 'Delayed report or clock lag',
      out_of_order: 'Out-of-order observation', conflicting_fixes: 'Conflicting fixes in the same second',
      eligible: 'Eligible real-time fix'
    };
    return '<p class="lab-observation-state">' + esc(d.binding === 'active' ? 'Active binding' : 'Unbound device') +
      ' · ' + esc(d.packet_recency === 'recent' ? 'Recent packet receipt' : 'No recent packet receipt') +
      ' · ' + provenanceBadge(d.trust) + '</p><h4>Connectivity and receipt</h4>' + fields([
        ['Last packet received (UTC)', packet?.received_at],
        ['Packet processing', packetResult[packet?.failure_stage] ??
          (packet?.decoding === 'opaque' ? 'Unsupported message retained in journal' :
            packet?.decoding === 'failed' ? 'Processing failure' : ingestion[packet?.ingestion])],
        ['Last accepted report received (UTC)', observation?.received_at ?? 'None returned']
      ]) + '<h4>Radio resolution</h4>' + fields([
        ['Last accepted F0 received (UTC)', lastF0?.received_at ?? 'None returned'],
        ['Cells in last accepted F0', lastF0?.cell_count],
        ['Latest radio outcome', recentAttempt ? labelRadioPosition(recentAttempt) : 'No resolution record returned'],
        ['Outcome reason', radioFailure(recentAttempt?.failure)],
        ['Latest scan timing', recentAttempt?.freshness],
        ['Last successful Cell/LBS resolved (UTC)', lastCell?.resolved_at],
        ['Cell/LBS measurement (UTC)', lastCell ? lastCell.measured_at ?? 'Unknown' : null],
        ['Cell/LBS receipt (UTC)', lastCell?.received_at],
        ['Cell/LBS estimate', lastCell ? 'Unverified · ' + lastCell.freshness : null],
        ['Cell/LBS accuracy radius', lastCell ? lastCell.position.accuracy_m + ' m' : null]
      ]) + '<h4>GNSS and device timing</h4>' + fields([
        ['Device measurement time (UTC)', observation?.measured_at],
        ['Latest valid GNSS measurement (UTC)', d.last_valid_gnss_at],
        ['GNSS', { fix: 'Fix', unfix: 'Unfix' }[observation?.gnss]],
        ['Delivery', { buffered: 'Buffered', real_time: 'Real-time' }[observation?.delivery]],
        ['Receive minus measurement', observation?.receive_lag_ms == null ? null : observation.receive_lag_ms + ' ms'],
        ['GNSS position state', position.observation_eligible ? 'Current observation · Unverified' :
          position.last_known ? (position.last_known.stale ? 'Last known fix · Unverified' : 'Recent fix · Unverified') : 'Unavailable'],
        ['Observation eligibility', reasons[position.reason]],
        ['Last-known position age', position.last_known ? (position.last_known.stale ? 'Older than 15 minutes' : 'Within 15 minutes') : null],
        ['Last known fix (UTC)', position.conflict ? 'Unavailable: conflicting fixes' : position.last_known_at]
      ]) + (Array.isArray(d.radio_positions) ? '<details class="ops-disclosure"><summary>Radio positioning history</summary>' +
        (d.radio_positions.length ? '<ol class="ux-timeline">' + d.radio_positions.map(row => '<li>' + fields([
          ['Status', labelRadioPosition(row)],
          ['Device measurement (UTC)', row.measured_at], ['Gateway receipt (UTC)', row.received_at],
          ['Provider', row.provider], ['Resolution time (UTC)', row.resolved_at],
          ['Latitude', row.position?.latitude], ['Longitude', row.position?.longitude],
          ['Estimated accuracy', row.position ? (row.position.accuracy_m == null ? 'Unknown' : row.position.accuracy_m + ' m') : null],
          ['Timing', {ambiguous_freshness:'Measurement time unknown',historical_observation:'Historical measurement'}[row.time_basis]],
          ['Reason', radioFailure(row.failure)], ['Packet reference', row.packet_id]
        ]) + '</li>').join('') + '</ol>' : '<p>No radio resolution records.</p>') + '</details>' : '') +
        '<details class="ops-disclosure"><summary>Packet & parser details</summary>' + fields([
        ['Last received packet reference', packet?.packet_ref],
        ['Last accepted F0 packet reference', lastF0?.packet_ref],
        ['Last received message type', Number.isInteger(packet?.message_id)
          ? '0x' + packet.message_id.toString(16).padStart(4,'0') : null],
        ['Parser version', observation?.parser_version], ['Linked observation packet reference', observation?.packet_ref]
      ]) + '</details>';
  }
  function physicalDeviceLab(id, suppressUnverifiedMap) {
    const now = new Date(Math.ceil(Date.now() / 60000) * 60000);
    const yesterday = new Date(now - 86400000);
    return '<div data-device-lab id="physical-device-lab" tabindex="-1" aria-label="Physical Device Lab">' + panel('Physical Device Lab',
      '<div class="lab-signal-flow" aria-label="Device observation path"><span>' + glyph('devices') +
      'Tracker</span><span>' + glyph('events') + 'Gateway receipt</span><span>' + glyph('map') +
      'Measurement history</span></div>' +
      '<div class="form-actions">' +
      action('Read now', 'load-device-diagnostics', id) +
      action('Start monitoring', 'start-device-diagnostics', id) +
      action('Stop monitoring', 'stop-device-diagnostics', id) +
      '</div><p data-device-diagnostics-state role="status">Monitoring is off.</p>' +
      '<div data-device-diagnostics></div>' +
      '<div class="ops-lab-history"><h3>Position history</h3>' +
      (suppressUnverifiedMap ? '<p>No verified physical GPS observations yet</p>' :
        '<p>Coarse geographic basemap. Points are discrete unverified fixes.</p>' +
        '<div class="ux-geo" data-device-lab-map role="region" aria-label="Physical device positions" hidden></div>' +
        action('Fit recorded positions', 'fit-device-lab-map', id)) +
      '<div class="form-actions"><label>From (UTC)<input class="text-input" type="datetime-local" name="lab-from" value="' +
      yesterday.toISOString().slice(0, 16) + '"></label>' +
      '<label>To (UTC)<input class="text-input" type="datetime-local" name="lab-to" value="' +
      now.toISOString().slice(0, 16) + '"></label>' +
      action('Load period', 'load-device-lab-range', id) + '</div>' +
      '<p data-device-lab-range-state role="status"></p><div data-device-lab-rows></div>' +
      '<label><input type="checkbox" name="lab-export-coordinates"> Include precise coordinates in JSON</label><p>Share diagnostic files only with authorized recipients.</p>' +
      action('Export period JSON', 'export-device-diagnostics', id, true) + '</div>') + '</div>';
  }
  function deviceLabHistory(range) {
    return '<ol class="ux-timeline">' + range.observations.map(row => '<li>' + fields([
      ['Gateway received (UTC)', row.received_at],
      ['Measured (UTC)', row.measured_at],
      ['GNSS', row.fix == null ? null : row.fix ? 'Fix' : 'Unfix'],
      ['Delivery', row.buffered == null ? null : row.buffered ? 'Buffered' : 'Real-time'],
      ['Signal (raw code)', row.signal_raw_code],
      ['Satellites (raw code)', row.satellites_raw_code],
      ['Unverified position', row.position ? row.position.latitude + ', ' + row.position.longitude : null]
    ]) + '</li>').join('') + '</ol>';
  }
  function deviceHistory(device, history) {
    const events = arr(history?.page?.events);
    return '<section id="device-history" class="panel server-content" aria-labelledby="device-history-title">' +
      '<h3 id="device-history-title" tabindex="-1">Returned telemetry history</h3>' +
      (device.suppressUnverifiedMap ? '<p>No verified physical GPS observations yet</p>' :
        C.positionHistory(device.registry, events)) + C.chart(events) +
      (events.length
        ? '<ol class="ux-timeline">' + events.map((event) => {
            const point = C.historyPosition(device.registry, event);
            return '<li><time>' + observationTime(event) + '</time>' +
              provenanceBadge(event.payload?.trust) +
              (point ? '<p>Reported position: ' + point.latitude + ', ' + point.longitude + '</p>' : '') +
              '<div class="ux-sensors freight-temperature">' +
              metric('Temperature', event.payload?.temperature_c, ' °C') +
              metric('Humidity', event.payload?.humidity_pct, ' %') +
              metric('Battery', event.payload?.battery_pct, ' %') + '</div></li>';
          }).join('') + '</ol>'
        : '<p>No telemetry observations have been returned.</p>') +
      '<nav class="ux-pagination" aria-label="Device history pages">' +
      action('Newer observations', 'history-newer', device.registry.id, !history?.previous?.length) +
      '<span aria-live="polite">Page ' + ((history?.previous?.length ?? 0) + 1) + '</span>' +
      action('Older observations', 'history-older', device.registry.id, !history?.page?.next_cursor) +
      '</nav></section>';
  }
  function detail(type, id, data, evidence = {}, observed, history, session) {
    verificationEvidence = evidence;
    let title = 'Reported evidence',
      body = '',
      record;
    if (type === 'shipment') {
      record = data.shipments.find((s) => s.id === id);
      if (!record) return null;
      title = record.name;
      body = '<div class="shipment-detail-sheet">' +
        fields([
          ['Status', record.status],
          ['Device', record.device_id],
          ['Source trust', record.source_trust],
          ['Identifier', record.id]
        ]) +
        deviceLink(record.device_id, data) +
        shipmentDisclosure(
          'Latest linked device observation',
          (() => {
            const d = data.devices.find((x) => x.registry.id === record.device_id),
              e = d?.history?.events?.[0];
            return d
              ? fields([
                  ...observationFields(e),
                  ['Temperature (°C)', e?.payload?.temperature_c],
                  ['Humidity (%)', e?.payload?.humidity_pct],
                  ['Battery (%)', e?.payload?.battery_pct],
                  ['Source trust', e?.payload?.trust]
                ])
              : '<p>Linked device is not in the current device page. Open Devices to browse it.</p>';
          })()
        ) +
        shipmentDisclosure(
          'Cargo conditions',
          fields([
            ['Minimum temperature (°C)', record.conditions?.temperature_min_c],
            ['Maximum temperature (°C)', record.conditions?.temperature_max_c],
            ['Tolerance (°C)', record.conditions?.tolerance_c],
            ['Route deviation limit (m)', record.conditions?.max_deviation_m]
          ])
        ) +
        shipmentDisclosure(
          'Route & checkpoints',
          checkpointList(arr(record.checkpoints?.length ? record.checkpoints : record.route)) +
          shipmentDisclosure('Checkpoint coordinates & provenance','<ol class="ux-timeline">' +
            arr(record.checkpoints)
              .map(
                (cp) =>
                  '<li><h3>' +
                  esc(cp.name) +
                  '</h3>' +
                  fields([
                    ['Latitude', cp.latitude],
                    ['Longitude', cp.longitude],
                    ['Visited', cp.visited_at],
                    ['Source trust', cp.source_trust]
                  ]) +
                  '</li>'
              )
              .join('') +
            '</ol>')
        ) +
        shipmentDisclosure(
          'Event history',
          arr(data.events)
            .filter((e) => e.shipment_id === id)
            .map(
              (e) =>
                '<p>' +
                esc(eventName(e)) +
                ' · ' +
                cargoEventTime(e) +
                ' · ' +
                esc(e.source_trust) +
                '</p>'
            )
            .join('') || 'No events'
        ) +
        shipmentDisclosure('Linked proofs', proofCards(arr(data.proofs).filter(p => p.shipment_id === id)
          .map(proof => ({...proof,shipmentName:record.name})), data.nativeWorkspace, {session})) + '</div>';
    } else if (type === 'device') {
      const d = data.devices.find((x) => x.registry.id === id);
      if (!d) return null;
      record = d;
      title = d.registry.label;
      const latest = d.history?.events?.[0];
      body =
        (isLite() ? '<nav class="device-detail-shortcuts" aria-label="Device history shortcuts">' +
          '<button type="button" class="button secondary" data-detail-jump="device-history-title">Observation history</button>' +
          (d.registry.identity_kind === 'physical' && !data.nativeWorkspace ?
            '<button type="button" class="button secondary" data-detail-jump="physical-device-lab">GNSS and radio diagnostics</button>' : '') +
          '</nav>' : '') +
        fields([
          ['Identifier', d.registry.id],
          ...(d.registry.serial ? [['Serial number', d.registry.serial]] : []),
          ['Identity', d.registry.identity_kind],
          ['Status', d.status?.status],
          ...positionFields(d),
          ...observationFields(latest),
          ['Observation trust', latest?.payload?.trust]
        ]) +
        '<div class="ux-sensors freight-temperature">' +
        metric('Temperature', latest?.payload?.temperature_c, ' °C') +
        metric('Humidity', latest?.payload?.humidity_pct, ' %') +
        metric('Battery', latest?.payload?.battery_pct, ' %') +
        '</div>' +
        (d.registry.identity_kind === 'physical' && !latest
          ? empty('No decoded telemetry yet', 'Check Gateway packet receipt in Physical Device Lab.', 'devices')
          : '') +
        (d.registry.identity_kind === 'physical' && !data.nativeWorkspace
          ? physicalDeviceLab(d.registry.id, d.suppressUnverifiedMap)
          : '') +
        deviceHistory(d, history ?? { page: d.history });
    } else {
      record = arr(type === 'proof' ? data.proofs : data.events).find((e) => e.id === id);
      if (!record) return null;
      title = type === 'proof' ? 'Proof evidence' : record.event_type;
      const event = type === 'event' ? cargoObservation(record) : null;
      body = fields(
        type === 'proof'
          ? [
              ['Shipment', record.shipment_id],
              [
                'Device',
                record.commitment?.device_id ||
                  (!isLite() ? data.shipments.find((s) => s.id === record.shipment_id)?.device_id : null)
              ],
              ['Created', record.created_at],
              ['Publication status', isLite() ? root.TrackiumEvidenceTimeline.publication(record) : stateLabel(record)],
              ['Confirmations', record.confirmations],
              ['Required depth', record.required_depth],
              ['Last checked', record.last_checked_at],
              ['Source trust', record.commitment?.source_trust],
              ['TxPoW', record.txpow_id],
              ['Commitment', record.wire?.slice(14)],
              ['Error', record.last_error_code]
            ]
          : [
              ['Event', record.event_type],
              ...(event ? observationFields(event) : [['Event time', record.event_time]]),
              ['Shipment', record.shipment_id],
              ['Source trust', record.source_trust],
              ['SHA-256', record.sha256],
              ['Previous hash', record.previous_hash],
              ['Outbox message delivery', record.outbox_state]
            ]
      );
    }
    const minimized = isLite() && session?.role === 'viewer' && ['event','proof'].includes(type);
    return (
      '<h2 id="dialog-title">' +
      esc(title) +
      '</h2><p>Reported evidence only. Measurement time, source trust and fetch time are separate; missing readings are not zeros.</p>' +
      body +
      '<p>Last successful workspace fetch: ' +
      date(observed) +
      '</p>' + (minimized ? '' : '<details class="ux-advanced"><summary>' +
      (type === 'device' ? 'Initial workspace snapshot (raw)' : 'Advanced Raw Data') +
      '</summary><pre>' + esc(JSON.stringify(record, null, 2)) +
      '</pre></details>')
    );
  }
  function stopFields(p, i) {
    return (
      '<div data-route-stop><h3>Stop ' +
      (i + 1) +
      '</h3>' +
      [
        ['name', 'Name', 'text'],
        ['latitude', 'Latitude', 'number'],
        ['longitude', 'Longitude', 'number'],
        ['radius_m', 'Radius (m)', 'number']
      ]
        .map(
          ([key, label, type]) =>
            '<label>' +
            label +
            '<input class="text-input" data-route-field="' +
            key +
            '" type="' +
            type +
            '" ' +
            (type === 'number' ? 'step="any"' : '') +
            ' value="' +
            esc(p[key] ?? '') +
            '" required></label>'
        )
        .join('') +
      '<button class="button secondary" type="button" data-route-remove>Remove stop</button></div>'
    );
  }
  function createForm(devices, draft, customer = false) {
    const t = document.createElement('template');
    t.innerHTML = legacy.createForm(devices, draft);
    const raw = t.content.querySelector('[name=route]');
    const points = customer && !draft ? [{ radius_m: 200 }, { radius_m: 200 }] : JSON.parse(raw.value);
    raw.closest('label').outerHTML =
      '<fieldset class="ux-route-editor"><legend>Draft route · edit stops before saving</legend><div id="route-stops">' +
      points.map(stopFields).join('') +
      '</div><button class="button secondary" type="button" data-route-add>Add route stop</button><p>2–32 ordered checkpoints; the Gateway validates the final route.</p><details><summary>Advanced route JSON</summary><label>Route JSON<textarea id="advanced-route-json" class="text-input" rows="6">' +
      esc(JSON.stringify(points, null, 2)) +
      '</textarea></label><button class="button secondary" type="button" data-route-apply>Use JSON stops</button></details><p id="route-feedback" role="status"></p></fieldset>';
    return t.innerHTML;
  }
  function route(form) {
    return [...form.querySelectorAll('[data-route-stop]')].map((stop) =>
      Object.fromEntries(
        ['name', 'latitude', 'longitude', 'radius_m'].map((key) => [
          key,
          key === 'name'
            ? stop.querySelector('[data-route-field=' + key + ']').value
            : Number(stop.querySelector('[data-route-field=' + key + ']').value)
        ])
      )
    );
  }
  document.addEventListener('click', (event) => {
    const add = event.target.closest('[data-route-add]'),
      remove = event.target.closest('[data-route-remove]'),
      apply = event.target.closest('[data-route-apply]');
    if (!add && !remove && !apply) return;
    const form = event.target.closest('form'),
      list = form.querySelector('#route-stops'),
      feedback = form.querySelector('#route-feedback');
    if (add) {
      if (list.children.length >= 32) {
        feedback.textContent = 'Maximum 32 stops.';
        return;
      }
      list.insertAdjacentHTML('beforeend', stopFields({}, list.children.length));
      list.lastElementChild.querySelector('input').focus();
    }
    if (remove) {
      if (list.children.length <= 2) {
        feedback.textContent = 'At least two stops are required.';
        return;
      }
      remove.closest('[data-route-stop]').remove();
    }
    if (apply) {
      try {
        const points = JSON.parse(form.querySelector('#advanced-route-json').value);
        if (
          !Array.isArray(points) ||
          points.length < 2 ||
          points.length > 32 ||
          points.some((p) => !p || typeof p !== 'object')
        )
          throw Error();
        list.innerHTML = points.map(stopFields).join('');
        feedback.textContent = 'Draft stops updated; nothing saved yet.';
      } catch (_) {
        feedback.textContent = 'Enter an array of 2–32 route points.';
      }
    }
  });
  function observation(title, result) {
    return (
      '<h2 id="dialog-title">' +
      esc(title) +
      '</h2>' +
      fields(
        Object.entries(result)
          .filter(([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v))
          .slice(0, 40)
          .map(([k, v]) => [k.replaceAll('_', ' '), v])
      ) +
      '<p>Connected peers and a recent tip do not establish global synchronization. Inspect the actual Core before any separately authorized operation.</p><details><summary>Advanced Raw Data</summary><pre>' +
      esc(JSON.stringify(result, null, 2)) +
      '</pre></details>'
    );
  }
  root.TrackiumServerView = {
    ...legacy,
    render,
    detail,
    deviceDiagnostics,
    deviceLabHistory,
    deviceHistory,
    statusOptions,
    createForm,
    route,
    observation
  };
})(window);
