(() => {
  'use strict';
  const C = window.TrackiumComponents;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const types = {
    arrival:'Report arrival', departure:'Report departure', handoff:'Report handoff', issue:'Report issue',
    accept:'Accept report', reject:'Reject report', resolve:'Resolve issue', confirm_receipt:'Confirm receipt', invalidate:'Invalidate accepted decision'
  };
  const reportKinds = ['arrival','departure','handoff','issue'];
  const labels = {arrival:'Arrival',departure:'Departure',handoff:'Handoff',issue:'Issue',
    review:'Review decision',confirm_receipt:'Receipt confirmation',invalidate:'Accepted decision invalidation'};
  const outcomes = {pending_review:'Pending review',accepted:'Accepted',rejected:'Rejected',resolved:'Resolved',invalidated:'Invalidated'};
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
  const active = view => view.shipment.status === 'active' && !view.shipment.archived_at &&
    (!view.completion || view.completion.cargo_status === 'active');
  const button = (type, label, value) => '<button type="button" class="button secondary" id="operation-' +
    type + (value ? '-' + escape(value) : '') + '" data-operation="' + type + '"' + (value ? ' data-operation-value="' + escape(value) + '"' : '') + '>' + escape(label) + '</button>';
  const date = value => value && Number.isFinite(Date.parse(value)) ?
    '<time datetime="' + escape(value) + '">' + escape(new Date(value).toLocaleString()) + '</time>' : 'Unavailable';

  const methods = {standard:'Standard',manual:'Manual',exceptional:'Exceptional'};
  const categories = {checkpoint_visits_unconfirmed:'Cargo checkpoint visits unconfirmed',
    checkpoint_unconfirmed:'Accepted checkpoint step missing',handoff_unconfirmed:'Handoff receipt missing',
    unresolved_incident:'Pending report or open issue'};
  const terminal = view => ['delivered','completed','cancelled'].includes(view.completion?.cargo_status ?? view.shipment.status);
  const aligned = view => !view.completionLoading && view.completion?.operational_version === view.version &&
    typeof view.completion?.cargo_sequence === 'string';
  const corroboration = value => value === true ? 'Independently corroborated by telemetry' :
    value === false ? 'No independent telemetry corroboration recorded' : 'Telemetry corroboration unavailable';
  const pointName = (view,id) => view.shipment.checkpoints?.find(point => point.id === id)?.name ||
    view.events?.find(event => event.checkpoint?.id === id)?.checkpoint?.name || 'Historical checkpoint';
  function evidence(view, summary) {
    const accepted = (summary.accepted_evidence ?? []).map(step =>
      '<li>' + escape(pointName(view,step.checkpoint_id)) + ' · ' + escape(labels[step.step] || step.step) +
      ' · ' + date(step.occurred_at) + '</li>');
    const unmet = (summary.unmet_conditions ?? []).map(item => {
      const text = item.code === 'missing_accepted_step' ?
        pointName(view,item.checkpoint_id) + ' · Missing accepted ' + (labels[item.step] || item.step).toLowerCase() :
        item.code === 'pending_reports' ? item.count + ' pending reports' :
          item.code === 'open_issues' ? item.count + ' open issues' : 'No checkpoints recorded';
      return '<li>' + escape(text) + '</li>';
    });
    return '<h4>Accepted human reports and decisions</h4>' +
      (accepted.length ? '<ul>' + accepted.join('') + '</ul>' : '<p>No accepted operational evidence.</p>') +
      '<h4>Outstanding operational conditions</h4>' +
      (unmet.length ? '<ul>' + unmet.join('') + '</ul>' : '<p>No outstanding operational conditions.</p>');
  }

  function optionsFor(summary) {
    if (!summary?.unmet_conditions?.length) return [];
    const missing = summary.unmet_conditions.filter(item => item.code === 'missing_accepted_step');
    return Object.keys(categories).filter(key => ({
      checkpoint_visits_unconfirmed:summary.standard_prerequisites_met === false,
      checkpoint_unconfirmed:missing.some(item => item.step !== 'handoff'),
      handoff_unconfirmed:missing.some(item => item.step === 'handoff'),
      unresolved_incident:summary.unmet_conditions.some(item => ['pending_reports','open_issues'].includes(item.code))
    })[key]);
  }

  function availableMethods(view) {
    const s = view.completion;
    if (!s || view.completionLoading || view.loading || !canRead(view.session) || s.closure || s.archived ||
        view.shipment.archived_at || !['active','delivered'].includes(s.cargo_status) ||
        !['active','delivered'].includes(view.shipment.status) ||
        !Array.isArray(s.unmet_conditions) || typeof s.cargo_sequence !== 'string' ||
        (view.phase === 'ready' && s.operational_version !== view.version)) return [];
    return [
      ...(s.standard_prerequisites_met ? ['standard'] : []),
      ...(!s.unmet_conditions.length ? ['manual'] : []),
      ...(canReview(view.session) && optionsFor(s).length ? ['exceptional'] : [])
    ];
  }

  function completionPanel(view) {
    if (!view) return '';
    const {completion:s,completionPhase:phase} = view;
    const header = '<section class="fleet-operations fleet-completion" aria-labelledby="fleet-completion-heading">' +
      '<h3 id="fleet-completion-heading">Shipment completion</h3>';
    const feedback = '<p role="status">' + escape(view.completionMessage) + '</p>';
    const retry = view.pendingChannel === 'completion' && view.pending && !view.sending ?
      '<p>The Gateway did not confirm closure. Retry uses the original submission.</p>' +
      button('retry','Retry original completion') : '';
    const refresh = view.completionLoading ? '<p role="status">Refreshing completion…</p>' :
      button('completion-refresh','Refresh completion');
    if (phase !== 'ready') return header + '<p role="status">' + ({
      loading:'Loading completion summary…',unavailable:'Completion summary is unavailable for this shipment.',
      denied:'You do not have permission to view completion.',error:'Completion summary could not be loaded.'
    })[phase] + '</p>' + feedback + retry + (phase === 'loading' ? '' : refresh) + '</section>';
    const receipt = s.closure;
    const facts = Array.isArray(s.unmet_conditions) ?
      '<p>Cargo checkpoint visits · ' + (s.standard_prerequisites_met ?
        'Complete' + (s.checkpoint_visit_basis === 'synthetic' ? ' (synthetic)' :
          s.checkpoint_visit_basis === 'unverified' ? ' (unverified source)' : '') : 'Incomplete') +
      '</p><details><summary>Current operational evidence</summary>' + evidence(view,s) + '</details>' : '';
    const history = receipt ? '<details open data-view-key="completion-receipt"><summary>' +
      escape(methods[receipt.method] || receipt.method) + ' closure receipt</summary><p>Completed ' + date(receipt.completed_at) + '</p>' +
      '<p>' + corroboration(receipt.telemetry_corroborated) + '</p>' +
      (receipt.exception_category ? '<p>Exception · ' + escape(categories[receipt.exception_category]) + '</p>' : '') +
      (receipt.actor_account_id ? '<p>Closure authorized by ' + escape(C.label(receipt.actor_role)) +
        '</p><details><summary>Closure actor reference</summary><p>' +
        escape(receipt.actor_account_id) + '</p></details>' : '') +
      (receipt.reason ? '<p>Operator reason · ' + escape(receipt.reason) + '</p>' : '') +
      (Array.isArray(receipt.accepted_evidence) ? '<h4>Evidence at closure</h4>' + evidence(view,receipt) +
        '<details><summary>Cargo event references</summary><p>Audit references. Proof verification is separate.</p><ul>' +
        (receipt.cargo_event_ids || []).map(id => '<li>' + escape(id) + '</li>').join('') + '</ul></details>' : '') +
      '</details>' : '<p>No recorded closure receipt.</p>';
    return header + facts +
      (!receipt && Array.isArray(s.unmet_conditions) ? '<p>' + corroboration(s.telemetry_corroborated) + '</p>' : '') +
      history + feedback + '<div class="fleet-operation-actions">' +
      (!view.pending ? availableMethods(view).map(method => button('complete',methods[method] + ' completion',method)).join('') : '') +
      refresh + '</div>' + retry + '</section>';
  }

  function completionForm(view, method, draft) {
    const s = view.completion;
    if (view.pending || !availableMethods(view).includes(method)) return '';
    const heading = methods[method] + ' completion';
    const exceptional = method === 'exceptional';
    return '<h2 id="dialog-title">' + heading + '</h2><p><strong>' + escape(view.shipment.name) +
      '</strong></p><p>Cargo · ' + escape(C.label(s.cargo_status)) + ' → Completed</p>' +
      '<p>Final closure ends work on this shipment. Existing checkpoint observations and route history are retained.</p>' +
      '<p>' + corroboration(s.telemetry_corroborated) + '</p>' +
      (exceptional ? '<p class="fleet-warning">Exceptional closure records approval despite unmet conditions.</p>' : '') +
      evidence(view,s) +
      '<form id="fleet-operation-form" data-kind="' + (draft ? 'confirm-completion' : 'review-completion') +
      '" data-method="' + method + '" data-token="' + view.token + '" data-version="' + s.operational_version +
      '" data-cargo="' + escape(s.cargo_sequence) + '">' +
      (draft ? (draft.exception_category ? '<p>Exception · ' + escape(categories[draft.exception_category]) + '</p>' : '') +
        '<p>Operator reason · ' + escape(draft.reason ?? 'None supplied') + '</p>' +
        (exceptional ? '<label class="fleet-completion-ack"><input type="checkbox" name="ack" required> ' +
          'I understand this closure does not independently verify physical delivery.</label>' : '') :
        (exceptional ? '<label>Exception category<select name="category" aria-label="Exception category" required class="text-input">' +
          '<option value="">Choose an applicable category</option>' +
          optionsFor(s).map(key => '<option value="' + key + '">' + categories[key] + '</option>').join('') +
          '</select></label>' : '') +
        '<label>Operator reason<textarea name="reason" class="text-input" maxlength="1000"' +
        (method === 'standard' ? '' : ' required') + '></textarea></label>') +
      '<p role="alert" class="fleet-operation-form-error" hidden></p><button type="submit" class="button">' +
      (draft ? 'Confirm ' + method + ' completion' : 'Review ' + method + ' completion') + '</button></form>';
  }

  function actionsFor(view, report, decisions = null) {
    if (!canReview(view.session) || view.pending || view.next != null ||
      (decisions ? decisions.has(report.id) : view.events.some(event => event.report_id === report.id))) return [];
    if (report.outcome === 'accepted' && aligned(view) && active(view) &&
      view.completion.accepted_evidence?.some(step => step.decision_id === report.id)) return ['invalidate'];
    if (report.outcome !== 'pending_review') return [];
    if (!active(view)) return terminal(view) && aligned(view) ?
      (report.kind === 'issue' ? ['resolve','reject'] : ['reject']) : [];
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

  function reportAvailable(view, kind) {
    const count = view.shipment.checkpoints?.length ?? 0;
    return active(view) && !view.pending && !view.loading &&
      (kind === 'issue' || count > (kind === 'departure' ? 1 : 0));
  }

  function decisionIndex(events) {
    return new Map(events.filter(event => event.report_id).map(event => [event.report_id,event]));
  }

  function recommendations(view) {
    if (!view || !canRead(view.session)) return {};
    if (view.pending || view.loading || view.completionLoading) return {paused:true};
    if (view.phase === 'ready' && view.completionPhase === 'ready' && !aligned(view))
      return {paused:true,stale:true};
    const method = availableMethods(view).find(value => value !== 'exceptional');
    const completion = method && {id:'operation-complete-' + method,label:'Review ' + method + ' completion'};
    if (view.phase !== 'ready') return {completion};
    const decisions = decisionIndex(view.events);
    const attention = view.events.find(event => actionsFor(view,event,decisions).some(kind =>
      ['accept','confirm_receipt','resolve','reject'].includes(kind)));
    const decision = attention && actionsFor(view,attention,decisions)[0];
    // The projection identifies the next incomplete checkpoint. The existing
    // report form remains responsible for checkpoint selection and validation.
    const points = view.shipment.checkpoints ?? [];
    const reportLabels = {arrival:'Prepare arrival report', departure:'Prepare departure report',
      handoff:'Prepare handoff report'};
    let step;
    for (const [index, point] of points.entries()) {
      if (Object.keys(view.projection.requires_review?.[point.id] ?? {}).length) break;
      const accepted = view.projection.checkpoints[point.id] ?? {};
      if (!accepted.arrival) { step = 'arrival'; break; }
      if (index < points.length - 1 && !accepted.departure) { step = 'departure'; break; }
      if (index === points.length - 1 && !accepted.handoff &&
          !Object.values(view.projection.requires_review ?? {}).some(steps => Object.keys(steps).length))
        step = 'handoff';
    }
    return {
      attention: decision && {id:'operation-' + decision + '-' + attention.id,
        label:decision === 'resolve' ? 'Resolve open issue' : 'Review pending operational report'},
      report: !view.next && !view.projection.pending_reports && !view.projection.open_issues &&
        step && reportAvailable(view,step) && {id:'operation-' + step,label:reportLabels[step]},
      completion
    };
  }

  function progress(view) {
    if (view?.phase !== 'ready' || !canRead(view.session)) return '';
    const points = view.shipment.checkpoints || [];
    if (!points.length) return '';
    return '<h4>Accepted operational progress</h4><ul class="fleet-operation-progress" aria-label="Checkpoint operational progress">' +
      points.map((point, index) => {
        const steps = view.projection.checkpoints[point.id] ?? {};
        const step = Object.keys(view.projection.requires_review?.[point.id] ?? {}).length ? 'Requires review' :
          steps.handoff ? 'Receipt confirmed' : steps.departure ? 'Departure accepted' :
          steps.arrival ? 'Arrival accepted' : 'Awaiting accepted arrival';
        return '<li><span>' + (index + 1) + '. ' + escape(point.name) + '</span><small>' + step + '</small></li>';
      }).join('') + '</ul>';
  }

  function activity(view) {
    if (!view || !canRead(view.session)) return {};
    const {phase, projection, events, message, pending} = view;
    const header = '<section class="fleet-operations" aria-labelledby="fleet-operations-heading"><h4 id="fleet-operations-heading">Operational Activity</h4>';
    const feedback = '<p role="status" class="fleet-operation-message"' + (!message ? ' hidden' : '') + '>' + escape(message) + '</p>';
    const refresh = button('refresh','Refresh activity');
    const recovery = pending && view.pendingChannel !== 'completion' ? '<p>' + (view.sending ? 'Submitting operation…' :
      'A previous submission has an unknown outcome. You can retry the original command or refresh activity.') +
      '</p>' + (!view.sending ? button('retry','Retry original command') : '') : '';
    if (phase !== 'ready') {
      const state = {loading:'Loading operational activity…',unavailable:'Operational activity is unavailable for this shipment.',
        denied:'You do not have permission to view operational activity.',error:'Operational activity could not be loaded.'};
      return {panel:header + feedback + '<p role="status">' + state[phase] + '</p>' + (phase !== 'loading' ? refresh : '') + recovery + '</section>'};
    }
    const reports = reportKinds.filter(kind => reportAvailable(view,kind)).map(kind => button(kind,types[kind])).join('');
    const eventVersions = new Map(events.map(event => [event.id,event.version]));
    const decisions = decisionIndex(events);
    const reviewIds = new Set(Object.values(projection.requires_review ?? {}).flatMap(steps =>
      Object.values(steps).flatMap(step => [step.decision_id,step.report_id])));
    const history = [], queue = [];
    for (const event of events.slice().reverse()) {
      const status = decisions.get(event.id)?.outcome ?? event.outcome;
      const currentStatus = status === 'accepted' && reviewIds.has(event.id) ?
        'Previously accepted · Requires review' : outcomes[status] || status;
      const attention = status === 'pending_review' && event.review_flags?.length;
      const controls = !view.loading ? actionsFor(view,event,decisions) : [];
      const entry = '<li data-view-key="operation:' + escape(event.id) + '"><div><strong>' + escape(labels[event.kind] || event.kind) +
        '</strong> · ' + escape(currentStatus) + (attention ? ' · Requires attention' : '') +
        '</div><small>' + (event.expected_cargo_sequence != null && receiptPredates(view,event) ?
          'Historical disposition' : event.report_id ? 'Decision' : 'Reported') +
        ' · ' + (event.source === 'MANUAL_USER' ? 'Manual — User' : escape(event.source)) +
        (event.checkpoint ? ' · ' + escape(event.checkpoint.name) : '') + '</small>' +
        '<details><summary>Author and timestamps</summary><p><small>' + escape(C.label(event.actor_role)) +
        ' · <span class="fleet-operation-actor">' + escape(event.actor_account_id) + '</span></small></p>' +
        '<p><small>Occurred ' + date(event.occurred_at) + ' · Received ' + date(event.received_at) + '</small></p>' +
        '<p>' + escape(C.label(event.reason)) + (event.note ? ' · ' + escape(event.note) : '') + '</p>' +
        (attention ? '<p>' + event.review_flags.map(flag => escape(flags[flag] || flag)).join(' · ') + '</p>' : '') +
        (event.report_id ? '<small>' + (event.kind === 'invalidate' ? 'Accepted decision #' : 'Original report #') +
          (eventVersions.get(event.report_id) ?? '—') + '</small>' : '') + '</details>' +
        '<div class="fleet-operation-actions">' + controls
          .map(kind => button(kind,types[kind],event.id)).join('') + '</div></li>';
      (status === 'pending_review' || controls.length || reviewIds.has(event.id) ? queue : history).push(entry);
    }
    const panel = header + '<p>' + projection.pending_reports + ' pending reports · ' + projection.open_issues + ' open issues</p>' +
      feedback +
      '<div class="fleet-operation-actions">' + reports + (view.loading ? '<span role="status">Refreshing activity…</span>' : refresh) +
      '</div>' + recovery + (active(view) ? '' : '<p>Read-only shipment history.</p>') +
      (queue.length ? '<ol class="fleet-operation-history" aria-label="Operational work queue">' + queue.join('') + '</ol>' : '') +
      (!history.length && !queue.length ? '<p>No operational reports yet.</p>' : '') +
      (view.next != null && !view.loading ? '<p>Load the remaining history to review reports.</p>' +
        button('more','Load more activity') : '') + '</section>';
    return {panel, history:history.length ? '<details data-view-key="operation-history"><summary>Operational history</summary>' +
      '<ol class="fleet-operation-history" aria-label="Operational history">' + history.join('') + '</ol></details>' : ''};
  }

  function receiptPredates(view,event) {
    return event.kind === 'review' && (view.completion?.closure ?
      event.version > view.completion.closure.expected_operational_version :
      terminal(view));
  }

  function form(view, kind, id) {
    if (!view || view.pending || view.loading || view.phase !== 'ready' || !types[kind]) return '';
    const report = view.events.find(event => event.id === id);
    if (id ? !actionsFor(view,report ?? {}).includes(kind) : !active(view) || !reportKinds.includes(kind)) return '';
    const points = view.shipment.checkpoints || [];
    const choices = kind === 'handoff' ? points.slice(-1) : kind === 'departure' ? points.slice(0,-1) : points;
    return '<h2 id="dialog-title">' + types[kind] + '</h2>' +
      (kind === 'invalidate' ? '<p>Invalidate accepted decision #' + report.version + ' for ' +
        escape(report.checkpoint?.name) + '. Dependent accepted steps will require review.</p>' :
        report ? '<p>This decision will be recorded against report #' + report.version + '.</p>' :
        '<p>This records a manual report for review.</p>') +
      '<form id="fleet-operation-form" data-kind="' + kind + '" data-report="' + escape(id) +
      '" data-token="' + view.token + '" data-version="' + view.version + '"' +
      (kind === 'invalidate' || (!active(view) && report) ? ' data-cargo="' + escape(view.completion.cargo_sequence) + '"' : '') + '>' +
      (!report && choices.length ? '<label>Checkpoint<select name="checkpoint" aria-label="Checkpoint" class="text-input"' +
        (kind !== 'issue' ? ' required' : '') + '><option value="">' + (kind === 'issue' ? 'Shipment-wide' : 'Choose checkpoint') + '</option>' +
        choices.map(point => '<option value="' + escape(point.id) + '">' + escape(point.name) + '</option>').join('') + '</select></label>' : '') +
      (!report ? '<label>Occurrence time (optional, local)<input class="text-input" type="datetime-local" name="occurred"></label>' : '') +
      (kind === 'invalidate' ? '<input type="hidden" name="reason" value="correction"><p>Reason · Correction</p>' :
      '<label>Reason<select name="reason" aria-label="Reason" class="text-input">' +
      reasons.map(reason => '<option value="' + reason + '"' + (reason === defaultReason[kind] ? ' selected' : '') +
        '>' + escape(C.label(reason)) + '</option>').join('') + '</select></label>') +
      '<label>Note <small>(required for Other or Correction)</small><textarea name="note" class="text-input" maxlength="1000"' +
      (kind === 'invalidate' ? ' required' : '') + '></textarea></label>' +
      '<p role="alert" class="fleet-operation-form-error" hidden></p>' +
      '<button type="submit" class="button">' + (report ? types[kind] : 'Submit report') + '</button></form>';
  }

  function create(request, renderChange, refreshShipment) {
    let scope, current, token = 0;
    const records = new Map();
    const path = (view,channel = 'operations') => '/v1/shipments/' + encodeURIComponent(view.shipment.id) + '/' + channel;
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
    async function loadCompletion(view, force = false) {
      if ((!force && view.completionLoading) || view.sending) return;
      const serial = (view.completionSerial ?? 0) + 1;
      view.completionSerial = serial;
      view.completionLoading = true;
      refreshView(view);
      const valid = () => alive(view) && serial === view.completionSerial;
      try {
        const summary = await request(path(view,'completion'),'GET',undefined,view.controller.signal);
        if (!valid()) return;
        if (typeof summary?.cargo_status !== 'string') throw new Error('Invalid completion summary');
        view.completion = summary;
        view.completionPhase = 'ready';
      } catch (error) {
        if (valid()) {
          view.completion = null;
          view.completionPhase = error.status === 404 ? 'unavailable' : error.status === 403 ? 'denied' : 'error';
        }
      } finally {
        if (valid()) {
          view.completionLoading = false;
          refreshView(view);
        }
      }
    }

    async function send(view) {
      if (!alive(view) || view.sending || !view.pending) return;
      const channel = view.pendingChannel ?? 'operations';
      const completing = channel === 'completion';
      const message = completing ? 'completionMessage' : 'message';
      view.sending = true;
      view[message] = completing ? 'Submitting completion…' : '';
      refreshView(view);
      let refresh = false, closed = false;
      try {
        const result = await request(path(view,channel),'POST',view.pending,view.controller.signal);
        if (!alive(view)) return;
        if (completing) {
          if (result?.closure?.request_id !== view.pending.request_id || result.closure.cargo_status !== 'completed')
            throw new Error('Invalid closure receipt');
          const closure = result.closure;
          view.completion = {...view.completion,closure,cargo_status:closure.cargo_status,cargo_sequence:closure.cargo_sequence};
          closed = true;
        } else if (!result?.event?.id || !Object.hasOwn(outcomes,result.outcome)) {
          throw new Error('Invalid operational receipt');
        }
        view.pending = null;
        view[message] = completing ? 'Shipment completion confirmed by the Gateway.' :
          result.outcome === 'pending_review' ? 'Report submitted. Pending review.' :
            'Operation ' + outcomes[result.outcome].toLowerCase() + '.';
        refresh = true;
      } catch (error) {
        if (!alive(view)) return;
        if (!error.status || error.status >= 500) {
          view[message] = completing ? 'Completion outcome is unknown.' : 'The Gateway did not confirm the operation.';
        } else {
          view.pending = null;
          view[message] = error.status === 409 ? (completing ?
            'Cargo state, operational activity, or completion eligibility changed. Review the refreshed summary before submitting again.' :
            'The activity or shipment changed. Review the refreshed activity before submitting again.') :
            error.status === 403 ? 'You do not have permission to complete this operation.' :
              error.status === 404 ? 'This operation is unavailable for the shipment.' : error.message;
          refresh = error.status === 409 || error.status === 404;
        }
      } finally {
        view.sending = false;
        refreshView(view);
      }
      if (refresh && alive(view)) {
        const updates = [loadCompletion(view,true)];
        if (canRead(view.session)) updates.push(load(view));
        if (closed) updates.push(refreshShipment());
        await Promise.all(updates);
      }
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
        if (!shipment || !(canRead(session) || (session?.customer && !session.demo && session.role === 'viewer' && session.tenant_id))) return;
        current = records.get(shipment.id);
        if (!current) {
          for (const previous of records.values()) previous.controller.abort();
          records.clear();
          const view = {shipment,session,token:++token,phase:'loading',completionPhase:'loading',controller:new AbortController()};
          records.set(shipment.id,view);
          current = view;
          queueMicrotask(() => {
            if (!alive(view)) return;
            void loadCompletion(view);
            if (canRead(view.session)) void load(view);
          });
        } else Object.assign(current,{shipment,session});
      },
      action(kind,id) {
        if (!current) return '';
        if (kind === 'complete') {
          current.completionDraft = null;
          return completionForm(current,id);
        }
        if (kind === 'completion-refresh') {
          void loadCompletion(current);
          if (canRead(current.session)) void load(current);
          return '';
        }
        if (kind === 'refresh' || kind === 'more') {
          void load(current,kind === 'more');
          if (kind === 'refresh' && current.completionPhase === 'ready') void loadCompletion(current);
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
        const {kind,report,token: formToken,version,cargo,method} = element.dataset;
        if (kind === 'review-completion' || kind === 'confirm-completion') {
          const summary = view?.completion;
          if (!view || view.pending || !availableMethods(view).includes(method) || view.token !== Number(formToken) ||
              summary.operational_version !== Number(version) || summary.cargo_sequence !== cargo)
            return 'Completion changed. Close this dialog and review the current summary.';
          const data = new FormData(element);
          if (kind === 'review-completion') {
            const reason = data.get('reason').trim();
            const category = data.get('category');
            if (method !== 'standard' && !reason) return 'Enter an operator reason.';
            if (method === 'exceptional' && !optionsFor(summary).includes(category))
              return 'Choose an applicable exception category.';
            view.completionDraft = {method,expected_operational_version:Number(version),expected_cargo_sequence:cargo,
              ...(reason && {reason}), ...(category && {exception_category:category})};
            return {dialog:completionForm(view,method,view.completionDraft)};
          }
          const draft = view.completionDraft;
          if (draft?.method !== method || draft.expected_cargo_sequence !== cargo ||
              draft.expected_operational_version !== Number(version)) return 'Review the completion first.';
          if (method === 'exceptional' && (!data.has('ack') || !optionsFor(summary).includes(draft.exception_category)))
            return 'Acknowledge the exception and review its classification.';
          view.pending = {...draft,request_id:crypto.randomUUID()};
          view.pendingChannel = 'completion';
          view.completionDraft = null;
          void send(view);
          return '';
        }
        if (!view || !form(view,kind,report) || view.token !== Number(formToken) || view.version !== Number(version) ||
            ((kind === 'invalidate' || (!active(view) && report)) && cargo !== view.completion?.cargo_sequence))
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
          kind: report && !['confirm_receipt','invalidate'].includes(kind) ? 'review' : kind, occurred_at:occurredAt.toISOString(),
          reason, ...(note && {note}), ...(checkpoint && {checkpoint_id:checkpoint}),
          ...(report && {report_id:report}), ...(report && !['confirm_receipt','invalidate'].includes(kind) && {decision:kind}),
          ...(cargo !== undefined && {expected_cargo_sequence:cargo})};
        view.pendingChannel = 'operations';
        void send(view);
        return '';
      }
    };
  }
  window.TrackiumShipmentOperations = {create,activity,completionPanel,progress,recommendations};
})();
