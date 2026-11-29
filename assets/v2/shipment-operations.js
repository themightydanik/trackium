(() => {
  'use strict';
  const C = window.TrackiumComponents;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const types = {
    arrival:'Report arrival', departure:'Report departure', handoff:'Report handoff', issue:'Report issue',
    accept:'Accept report', reject:'Reject report', resolve:'Resolve issue', confirm_receipt:'Confirm receipt'
  };
  const reportKinds = ['arrival','departure','handoff','issue'];
  const labels = {arrival:'Arrival',departure:'Departure',handoff:'Handoff',issue:'Issue',
    review:'Review decision',confirm_receipt:'Receipt confirmation'};
  const outcomes = {pending_review:'Pending review',accepted:'Accepted',rejected:'Rejected',resolved:'Resolved'};
  const reasons = ['checkpoint_activity','handoff','delay','damage','access','discrepancy','correction','other'];
  const defaultReason = {arrival:'checkpoint_activity',departure:'checkpoint_activity',
    handoff:'handoff',issue:'delay',confirm_receipt:'handoff',accept:'checkpoint_activity',
    reject:'discrepancy',resolve:'discrepancy'};
  const flags = {wrong_checkpoint_kind:'Wrong checkpoint type',already_accepted:'Step already accepted',
    missing_prerequisite:'Missing prerequisite',occurrence_precedes_prerequisite:'Occurrence precedes prerequisite',
    late_report:'Late report'};
  const canRead = s => s?.customer === true && !s.demo &&
    ['owner','admin','dispatcher'].includes(s.role) && s.tenant_id;
  const canReview = s => ['owner','admin'].includes(s?.role);
  const active = view => view.shipment.status === 'active' && !view.shipment.archived_at;
  const button = (type, label, value) => '<button type="button" class="button secondary" id="operation-' +
    type + (value ? '-' + escape(value) : '') + '" data-operation="' + type + '"' + (value ? ' data-operation-value="' + escape(value) + '"' : '') + '>' + escape(label) + '</button>';
  const date = value => value && Number.isFinite(Date.parse(value)) ?
    '<time datetime="' + escape(value) + '">' + escape(new Date(value).toLocaleString()) + '</time>' : 'Unavailable';

  function actionsFor(view, report, decisions = null) {
    if (!canReview(view.session) || !active(view) || view.pending || view.next != null ||
      report.outcome !== 'pending_review' || (decisions ? decisions.has(report.id) : view.events.some(event => event.report_id === report.id))) return [];
    if (report.kind === 'issue') return ['resolve','reject'];
    const points = view.shipment.checkpoints || [];
    const index = points.findIndex(point => point.id === report.checkpoint?.id);
    if (index < 0) return ['reject'];
    const accepted = view.projection.checkpoints;
    const here = accepted[points[index].id] ?? {};
    const prior = report.kind === 'arrival' ?
      (index > 0 && accepted[points[index - 1].id]?.departure) : here.arrival;
    const requiresPrior = report.kind !== 'arrival' || index > 0;
    if (here[report.kind] || (requiresPrior && (!prior ||
        Date.parse(prior.occurred_at) > Date.parse(report.occurred_at)))) return ['reject'];
    const final = index === points.length - 1;
    if (report.kind === 'handoff' && final && view.session.account_id &&
        view.session.account_id !== report.actor_account_id) return ['confirm_receipt','reject'];
    if (report.kind === 'arrival' || (report.kind === 'departure' && !final)) return ['accept','reject'];
    return ['reject'];
  }

  function render(view, routeState) {
    if (!view) return '';
    const {shipment, phase, projection, events, message, pending} = view;
    const header = '<section class="fleet-operations" aria-labelledby="fleet-operations-heading"><h3 id="fleet-operations-heading">Operational Activity</h3>' +
      '<p class="fleet-operations-states"><span>Cargo · ' + escape(C.label(shipment.status)) +
      '</span><span>B3 road route · ' + escape(routeState) + '</span></p>';
    const feedback = '<p role="status" class="fleet-operation-message"' + (!message ? ' hidden' : '') + '>' + escape(message) + '</p>';
    const refresh = button('refresh','Refresh activity');
    const recovery = pending ? '<p>' + (view.sending ? 'Submitting operation…' :
      'A previous submission has an unknown outcome. You can retry the original command or refresh activity.') +
      '</p>' + (!view.sending ? button('retry','Retry original command') : '') : '';
    if (phase !== 'ready') {
      const state = {loading:'Loading operational activity…',unavailable:'Operational activity is unavailable for this shipment.',
        denied:'You do not have permission to view operational activity.',error:'Operational activity could not be loaded.'};
      return header + feedback + '<p role="status">' + state[phase] + '</p>' + (phase !== 'loading' ? refresh : '') + recovery + '</section>';
    }
    const points = shipment.checkpoints || [];
    const progress = points.map((point, index) => {
      const steps = projection.checkpoints[point.id] ?? {};
      const step = steps.handoff ? 'Receipt confirmed' : steps.departure ? 'Departure accepted' :
        steps.arrival ? 'Arrival accepted' : 'Awaiting accepted arrival';
      return '<li><span>' + (index + 1) + '. ' + escape(point.name) + '</span><small>' + step + '</small></li>';
    }).join('');
    const reports = active(view) && !pending && !view.loading ? reportKinds
      .filter(kind => kind === 'issue' || (kind === 'departure' ? points.length > 1 : points.length)).map(kind => button(kind,types[kind])).join('') : '';
    const eventVersions = new Map(events.map(event => [event.id,event.version]));
    const decisions = new Map(events.filter(event => event.report_id).map(event => [event.report_id,event]));
    const history = events.slice().reverse().map(event => {
      const status = decisions.get(event.id)?.outcome ?? event.outcome;
      const attention = status === 'pending_review' && event.review_flags?.length;
      return '<li data-view-key="operation:' + escape(event.id) + '"><div><strong>' + escape(labels[event.kind] || event.kind) +
        '</strong> · ' + escape(outcomes[status] || status) + (attention ? ' · Requires attention' : '') +
        '</div><small>' + (event.report_id ? 'Decision' : 'Reported') +
        ' · ' + (event.source === 'MANUAL_USER' ? 'Manual — User' : escape(event.source)) +
        (event.checkpoint ? ' · ' + escape(event.checkpoint.name) : '') + '</small>' +
        '<details><summary>Author and timestamps</summary><p><small>' + escape(C.label(event.actor_role)) +
        ' · <span class="fleet-operation-actor">' + escape(event.actor_account_id) + '</span></small></p>' +
        '<p><small>Occurred ' + date(event.occurred_at) + ' · Received ' + date(event.received_at) + '</small></p>' +
        '<p>' + escape(C.label(event.reason)) + (event.note ? ' · ' + escape(event.note) : '') + '</p>' +
        (attention ? '<p>' + event.review_flags.map(flag => escape(flags[flag] || flag)).join(' · ') + '</p>' : '') +
        (event.report_id ? '<small>Original report #' + (eventVersions.get(event.report_id) ?? '—') + '</small>' : '') + '</details>' +
        '<div class="fleet-operation-actions">' + (!view.loading ? actionsFor(view,event,decisions)
          .map(kind => button(kind,types[kind],event.id)).join('') : '') + '</div></li>';
    }).join('');
    return header + '<p>' + projection.pending_reports + ' pending reports · ' + projection.open_issues + ' open issues</p>' +
      feedback + (progress ? '<ul class="fleet-operation-progress" aria-label="Checkpoint operational progress">' + progress + '</ul>' : '') +
      '<div class="fleet-operation-actions">' + reports + (view.loading ? '<span role="status">Refreshing activity…</span>' : refresh) +
      '</div>' + recovery + (active(view) ? '' : '<p>Read-only shipment history.</p>') +
      (history ? '<ol class="fleet-operation-history" aria-label="Operational history">' + history + '</ol>' : '<p>No operational reports yet.</p>') +
      (view.next != null && !view.loading ? '<p>Load the remaining history to review reports.</p>' +
        button('more','Load more activity') : '') + '</section>';
  }

  function form(view, kind, id) {
    if (!view || !active(view) || view.pending || view.loading || view.phase !== 'ready' || !types[kind]) return '';
    const report = view.events.find(event => event.id === id);
    if (id ? !actionsFor(view,report ?? {}).includes(kind) : !reportKinds.includes(kind)) return '';
    const points = view.shipment.checkpoints || [];
    const choices = kind === 'handoff' ? points.slice(-1) : kind === 'departure' ? points.slice(0,-1) : points;
    return '<h2 id="dialog-title">' + types[kind] + '</h2>' +
      (report ? '<p>This decision will be recorded against report #' + report.version + '.</p>' :
        '<p>This records a manual report for review.</p>') +
      '<form id="fleet-operation-form" data-kind="' + kind + '" data-report="' + escape(id) +
      '" data-token="' + view.token + '" data-version="' + view.version + '">' +
      (!report && choices.length ? '<label>Checkpoint<select name="checkpoint" aria-label="Checkpoint" class="text-input"' +
        (kind !== 'issue' ? ' required' : '') + '><option value="">' + (kind === 'issue' ? 'Shipment-wide' : 'Choose checkpoint') + '</option>' +
        choices.map(point => '<option value="' + escape(point.id) + '">' + escape(point.name) + '</option>').join('') + '</select></label>' : '') +
      (!report ? '<label>Occurrence time (optional, local)<input class="text-input" type="datetime-local" name="occurred"></label>' : '') +
      '<label>Reason<select name="reason" aria-label="Reason" class="text-input">' +
      reasons.map(reason => '<option value="' + reason + '"' + (reason === defaultReason[kind] ? ' selected' : '') +
        '>' + escape(C.label(reason)) + '</option>').join('') + '</select></label>' +
      '<label>Note <small>(required for Other or Correction)</small><textarea name="note" class="text-input" maxlength="1000"></textarea></label>' +
      '<p role="alert" class="fleet-operation-form-error" hidden></p>' +
      '<button type="submit" class="button">' + (report ? types[kind] : 'Submit report') + '</button></form>';
  }

  function create(request, renderChange) {
    let scope, current, token = 0;
    const records = new Map();
    const path = view => '/v1/shipments/' + encodeURIComponent(view.shipment.id) + '/operations';
    const refreshView = view => { if (view === current) renderChange(); };
    const alive = view => records.get(view.shipment.id) === view;
    async function load(view, more = false) {
      if (view.loading || view.sending) return;
      view.loading = true;
      refreshView(view);
      try {
        const result = await request(path(view) + '?limit=50&after=' + (more ? view.next : 0),
          'GET', undefined, view.controller.signal);
        if (!alive(view)) return;
        if (!Number.isInteger(result?.version) || !result.projection?.checkpoints || !Array.isArray(result.events))
          throw new Error('Invalid operational activity');
        if (more && view.version !== result.version) {
          view.loading = false;
          view.message = 'Activity changed while loading history. Showing the refreshed activity.';
          return load(view);
        }
        Object.assign(view,{phase:'ready',version:result.version,projection:result.projection,
          events:more ? view.events.concat(result.events) : result.events,next:result.next_after});
      } catch (error) {
        if (alive(view)) view.phase = error.status === 404 ? 'unavailable' : error.status === 403 ? 'denied' : 'error';
      } finally {
        view.loading = false;
        refreshView(view);
      }
    }
    async function send(view) {
      if (!alive(view) || view.sending || !view.pending) return;
      view.sending = true;
      view.message = '';
      refreshView(view);
      let refresh = false;
      try {
        const result = await request(path(view),'POST',view.pending,view.controller.signal);
        if (!alive(view)) return;
        if (!result?.event?.id || !Object.hasOwn(outcomes,result.outcome))
          throw new Error('Invalid operational receipt');
        view.pending = null;
        view.message = result.outcome === 'pending_review' ? 'Report submitted. Pending review.' :
          'Operation ' + outcomes[result.outcome].toLowerCase() + '.';
        refresh = true;
      } catch (error) {
        if (!alive(view)) return;
        if (!error.status || error.status >= 500) {
          view.message = 'The Gateway did not confirm the operation.';
        } else {
          view.pending = null;
          view.message = error.status === 409 ? 'The activity or shipment changed. Review the refreshed activity before submitting again.' :
            error.status === 403 ? 'You do not have permission to complete this operation.' :
              error.status === 404 ? 'This operation is unavailable for the shipment.' : error.message;
          refresh = error.status === 409 || error.status === 404;
        }
      } finally {
        view.sending = false;
        refreshView(view);
      }
      if (refresh && alive(view)) await load(view);
    }

    return {
      get view() { return current; },
      sync(identity, shipment, session, temporary) {
        if (temporary) {
          current = null;
          return;
        }
        if (scope !== identity) {
          for (const view of records.values()) view.controller.abort();
          records.clear();
          scope = identity;
        }
        current = null;
        if (!shipment || !canRead(session)) return;
        current = records.get(shipment.id);
        if (!current) {
          const view = {shipment,session,token:++token,phase:'loading',controller:new AbortController()};
          records.set(shipment.id,view);
          current = view;
          queueMicrotask(() => { if (alive(view)) void load(view); });
        } else Object.assign(current,{shipment,session});
      },
      action(kind,id) {
        if (!current) return '';
        if (kind === 'refresh' || kind === 'more') {
          void load(current,kind === 'more');
          return '';
        }
        if (kind === 'retry') {
          void send(current);
          return '';
        }
        return form(current,kind,id);
      },
      submit(element) {
        const view = current;
        const {kind,report,token: formToken,version} = element.dataset;
        if (!view || !form(view,kind,report) || view.token !== Number(formToken) || view.version !== Number(version))
          return 'Activity changed. Close this dialog and review the current activity.';
        const data = new FormData(element);
        const note = data.get('note').trim();
        const reason = data.get('reason');
        if (['other','correction'].includes(reason) && !note) return 'Enter a note for this reason.';
        const occurred = data.get('occurred');
        const occurredAt = occurred ? new Date(occurred) : new Date();
        if (!Number.isFinite(occurredAt.getTime())) return 'Enter a valid occurrence time.';
        const checkpoint = data.get('checkpoint');
        view.pending = {request_id:crypto.randomUUID(),expected_version:view.version,
          kind: report && kind !== 'confirm_receipt' ? 'review' : kind, occurred_at:occurredAt.toISOString(),
          reason, ...(note && {note}), ...(checkpoint && {checkpoint_id:checkpoint}),
          ...(report && {report_id:report}), ...(report && kind !== 'confirm_receipt' && {decision:kind})};
        void send(view);
        return '';
      }
    };
  }
  window.TrackiumShipmentOperations = {create,render};
})();
