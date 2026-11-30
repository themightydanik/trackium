(() => {
  'use strict';
  const escape = value => String(value ?? '').replace(/[&<>"']/g,c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const labels = {
    shipment_created:'Shipment created',shipment_updated:'Shipment updated',status_changed:'Cargo status changed',
    operational_status_changed:'Cargo closure transition',shipment_closed:'Closure receipt',
    arrival:'Arrival report',departure:'Departure report',handoff:'Handoff report',issue:'Issue report',
    review:'Managerial decision',invalidate:'Accepted decision invalidated',confirm_receipt:'Receipt confirmation',
    telemetry_recorded:'Device observation recorded',checkpoint_reached:'Checkpoint observation linked'
  };
  const relations = {
    decision:'Managerial decision',decides:'Original report',invalidates:'Invalidated decision',
    invalidated_by:'Invalidation record',requires_review_due_to:'Reason this step requires review',
    accepted_report_at_closure:'Accepted report at closure',accepted_decision_at_closure:'Accepted decision at closure',
    closure_transition:'Cargo transition',completion_command:'Closure receipt',checkpoint_snapshot:'Checkpoint snapshot',
    references_observation:'Device observation',recorded_at_checkpoint:'Linked checkpoint',
    checkpoint_reached:'Checkpoint reached',integrity_record:'Integrity record'
  };
  const humanize = value => {
    const text = String(value ?? '').replaceAll('_',' ');
    return text ? text[0].toUpperCase()+text.slice(1) : 'Unavailable';
  };
  const when = value => value && Number.isFinite(Date.parse(value)) ?
    '<time datetime="' + escape(value) + '">' + escape(new Date(value).toLocaleString()) + '</time>' : 'Unavailable';
  const nodeId = id => 'evidence-' + id;
  const allowed = session => session?.customer === true && !session.demo && session.tenant_id &&
    ['owner','admin','dispatcher','viewer'].includes(session.role);
  const button = (key,text,target) => '<button class="button secondary" type="button" data-evidence="' + key +
    '"' + (target ? ' data-evidence-target="' + escape(target) + '"' : '') + '>' + escape(text) + '</button>';
  const provenance = item => {
    if (item.observation?.trust === 'synthetic') return 'Synthetic device observation';
    if (item.observation?.trust === 'unverified') return 'Unverified physical observation';
    if (item.category === 'telemetry_recorded' && !item.observation) return 'Cargo ledger · Observation link unavailable';
    if (item.trust === 'human_report') return 'Manual report';
    if (item.trust === 'human_decision' || item.category === 'shipment_closed') return 'Authorized human decision';
    return 'Cargo ledger event';
  };
  function publication(proof) {
    if (proof.mode === 'test') return 'Test-only · Publication not applicable';
    const state = proof.publication_state ?? proof.state;
    return ({
      pending:'Pending publication',submitting:'Publication in progress',submitted:'Submitted · Inclusion unconfirmed',
      included:'Included · Confirmation depth may change',confirmed:(proof.checked_at || proof.last_checked_at) ? 'Confirmed at last check' : 'Gateway reports confirmed',
      failed:'Publication failed',retryable_error:'Publication check unavailable',reorged:'Inclusion invalidated by reorganization',
      blocked:'Publication blocked',created:'Commitment created'
    })[state] || 'Publication state unavailable';
  }

  function itemMarkup(item, loaded, observations) {
    const data = item.data ?? {};
    const evidence = item.integrity ?? [];
    const observation = item.observation;
    const proofList = evidence.map(proof => '<li><strong>' +
      (proof.system === 'integritas' ? 'Integritas TEST_ONLY' : 'Minima commitment') +
      '</strong><p>' + escape(proof.system === 'integritas' ? 'Test state · ' + (proof.state === 'verified' ? 'Test evidence checked' : humanize(proof.state)) : publication(proof)) +
      '</p>' + (proof.system === 'minima' && proof.mode !== 'test' ?
        '<p>Commitment integrity · ' + (proof.integrity_status === 'confirmed_at_last_check' ?
          'Confirmed at last check' : 'No confirmation recorded') + '</p>' : '') +
      '<p>Updated ' + when(proof.updated_at) + ' · Checked ' + when(proof.checked_at) + '</p></li>').join('');
    const links = (item.related ?? []).filter(link =>
      !(link.source === 'telemetry' && link.id === observation?.id) &&
      !evidence.some(proof=>proof.id === link.id && proof.system === link.source)).map(link => {
      const key = link.source + ':' + link.id;
      const target = loaded.has(key) ? key : observations.get(key);
      const name = relations[link.relation] || humanize(link.relation);
      return '<li>' + (target && target !== item.id ? button('jump',name,target) :
        escape(name) + ' <small>' + (target ? '' : ['checkpoint','integritas','minima'].includes(link.source) ?
          'Reference only' : 'Target outside loaded history') + '</small>') + '</li>';
    }).join('');
    return '<li class="evidence-entry" data-view-key="' + escape(item.id) + '">' +
      '<h4 tabindex="-1" id="' + escape(nodeId(item.id)) + '">' + escape(labels[item.category] || humanize(item.category)) + '</h4>' +
      '<p class="evidence-provenance">' + escape(provenance(item)) + '</p>' +
      (item.operational_disposition ? '<p>Operational disposition · ' + escape(humanize(item.operational_disposition)) + '</p>' : '') +
      (data.checkpoint?.name ? '<p>Checkpoint · ' + escape(data.checkpoint.name) + '</p>' : '') +
      (data.from && data.to ? '<p>Cargo · ' + escape(humanize(data.from)) + ' → ' + escape(humanize(data.to)) + '</p>' : '') +
      (data.method ? '<p>' + escape(humanize(data.method)) + ' completion' +
        (data.exception_category ? ' · ' + escape(humanize(data.exception_category)) : '') + '</p>' : '') +
      (typeof data.telemetry_corroborated === 'boolean' ? '<p>' + (data.telemetry_corroborated ?
        'Independent telemetry corroboration recorded' : 'No independent telemetry corroboration recorded') + '</p>' : '') +
      '<p class="evidence-time">Occurred ' + when(item.occurred_at) + '</p>' +
      '<details class="evidence-details" data-view-key="details:' + escape(item.id) + '"><summary>Evidence details</summary>' +
      '<p>Recorded or received ' + when(item.received_at) + '</p>' +
      (item.actor ? '<p>Actor · ' + escape(humanize(item.actor.role)) + ' · ' + escape(item.actor.account_id) + '</p>' : '') +
      (item.recorded_outcome ? '<p>Recorded outcome · ' + escape(humanize(item.recorded_outcome)) + '</p>' : '') +
      (data.reason ? '<p>Reason · ' + escape(data.reason) + '</p>' : '') +
      (data.note ? '<p>Note · ' + escape(data.note) + '</p>' : '') +
      (observation ? '<p>Device · ' + escape(observation.device_id) + ' · ' + escape(humanize(observation.source)) +
        '</p><p>Observation occurred ' + when(observation.occurred_at) + ' · Received ' + when(observation.received_at) + '</p>' +
        (observation.event_time_basis ? '<p>Time basis · ' + escape(humanize(observation.event_time_basis)) + '</p>' : '') +
        '<p>' + (observation.position_recorded ? 'Position recorded' : 'No position recorded') + '</p>' +
        (Number.isFinite(observation.temperature_c) ? '<p>Temperature · ' + escape(observation.temperature_c) + ' °C</p>' : '') :
        item.associated_device_id ? '<p>Associated device · ' + escape(item.associated_device_id) + '</p>' : '') +
      (proofList ? '<h5>Commitment evidence</h5><ul>' + proofList + '</ul>' : '') +
      (links ? '<h5>Related records</h5><ul>' + links + '</ul>' : '') +
      '</details></li>';
  }

  function render(view) {
    if (!view) return '';
    const seen = new Set(view.items.map(item=>item.id));
    const observations = new Map(view.items.filter(item=>item.observation?.id)
      .map(item=>['telemetry:'+item.observation.id,item.id]));
    const state = ({
      idle:'',loading:'Loading shipment evidence…',ready:view.items.length ? '' : 'No timeline records are available.',
      unavailable:'Shipment evidence is unavailable.',denied:'You do not have permission to read shipment evidence.',
      error:'Could not load shipment evidence.',stale:'Shipment evidence changed. Refresh from page one to continue.'
    })[view.phase];
    return '<section class="fleet-operations fleet-evidence" aria-labelledby="fleet-evidence-heading">' +
      '<h3 id="fleet-evidence-heading" tabindex="-1">Unified Timeline</h3>' +
      (state ? '<p role="status">' + state + '</p>' : '') +
      (view.open && view.items.length ? '<ol class="fleet-evidence-list">' +
        view.items.map(item=>itemMarkup(item,seen,observations)).join('') + '</ol>' : '') +
      '<div class="fleet-operation-actions">' +
      (!view.open ? button('open','Open timeline') :
        (view.phase !== 'loading' ? button('refresh',view.phase === 'stale' ? 'Refresh from page one' : 'Refresh timeline') : '') +
        ((view.phase === 'ready' || view.phase === 'error') && view.cursor ? button('more','Load more evidence') : '')) +
      '</div></section>';
  }

  function create(request,notify) {
    let view = null, key = null;
    async function load(page, more) {
      if (page.phase === 'loading' || (more && !page.cursor)) return;
      page.open = true;
      page.phase = 'loading';
      notify();
      try {
        const result = await request('/v1/shipments/' + encodeURIComponent(page.id) + '/evidence-timeline?limit=20' +
          (more ? '&cursor=' + encodeURIComponent(page.cursor) : ''),'GET',undefined,page.abort.signal);
        if (page !== view) return;
        if (typeof result?.revision !== 'string' || !Array.isArray(result.items))
          throw new Error('Invalid evidence page');
        if (more && result.revision !== page.revision) {
          page.phase = 'stale';
          page.cursor = null;
          return;
        }
        const combined = new Map((more ? page.items : []).map(item=>[item.id,item]));
        for (const item of result.items) if (!combined.has(item.id)) combined.set(item.id,item);
        page.items = [...combined.values()];
        page.cursor = result.next_cursor;
        page.revision = result.revision;
        page.phase = 'ready';
      } catch (error) {
        if (page !== view) return;
        if (error.status === 409) {
          page.phase = 'stale';
          page.cursor = null;
        } else {
          page.phase = error.status === 404 ? 'unavailable' : error.status === 403 ? 'denied' : 'error';
          if (error.status === 404 || error.status === 403) {
            page.items = [];
            page.cursor = null;
          }
        }
      } finally {
        if (page === view) notify();
      }
    }
    return {
      get view() { return view; },
      sync(scope,shipment,session) {
        const next = shipment && allowed(session) ? JSON.stringify([scope,shipment.id]) : null;
        if (next === key) return;
        view?.abort.abort();
        key = next;
        view = next ? {id:shipment.id,phase:'idle',items:[],abort:new AbortController()} : null;
      },
      action(kind,target) {
        if (!view) return;
        if (kind === 'jump' && view.items.some(item=>item.id === target)) {
          document.getElementById(nodeId(target))?.focus();
        } else if (['open','refresh','more'].includes(kind)) {
          void load(view,kind === 'more');
          document.getElementById('fleet-evidence-heading')?.focus({preventScroll:true});
        }
      }
    };
  }
  window.TrackiumEvidenceTimeline = {allowed,create,render,publication,provenance};
})();
