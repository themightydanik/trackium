(function (root) {
  'use strict';
  const enabled = (root.location.pathname || '').startsWith('/app/');
  const nativeWorkspace = root.location.pathname === '/app/core';
  const customerAccounts = document.documentElement.dataset.customerAccounts === 'true';
  function sessionScope(session) {
    if (!session) return 'unpaired';
    return JSON.stringify([session.id, session.tenant_id, session.account_id, session.role,
      session.kind, session.audience, session.expires_at, session.customer, session.demo, session.pilot,
      [...(session.scopes || [])].sort()]);
  }
  function create(onChange) {
    const state = {
      enabled,
      nativeWorkspace,
      customerAccounts,
      customerDemo: document.documentElement.dataset.customerDemo === 'true',
      account: null,
      phase: enabled ? 'checking' : 'unpaired',
      pages: {
        shipments: { cursor: null, previous: [], next: null },
        devices: { cursor: null, previous: [], next: null }
      },
      verifications: {},
      history: null,
      connected: false,
      loading: false,
      session: null,
      challenge: null,
      error: '',
      data: null,
      updated: null
    };
    let roadRequest, roadCheckedAt = 0;
    let nextSnapshotAt = 0;
    function clearRoadRoute() {
      roadRequest?.abort();
      roadRequest = null;
      roadCheckedAt = 0;
      state.roadRoute = null;
    }
    let specialized = false;
    const shipmentViews = {};
    let loadedShipmentView = '', revealedShipment = null;
    let csrf = '',
      generation = 0,
      refreshSerial = 0,
      foreground = false,
      timer;
    const quiet = enabled && !nativeWorkspace;
    function change(reason) {
      onChange(state, reason);
    }
    function clear(message = '', phase = 'unpaired') {
      if (!['offline', 'unavailable', 'reconnecting'].includes(phase)) fleetSelection(null);
      clearRoadRoute();
      state.lastRoadRoute = null;
      nextSnapshotAt = 0;
      state.phase = phase;
      state.pages = {
        shipments: { cursor: null, previous: [], next: null },
        devices: { cursor: null, previous: [], next: null }
      };
      state.verifications = {};
      state.history = null;
      state.loading = false;
      foreground = false;
      state.connected = false;
      state.session = null;
      state.account = null;
      state.challenge = null;
      state.data = null;
      state.updated = null;
      state.error = message;
      csrf = '';
      loadedShipmentView = '';
      revealedShipment = null;
      for (const key of Object.keys(shipmentViews)) delete shipmentViews[key];
      clearTimeout(timer);
    }
    async function request(path, method = 'GET', input, signal) {
      if (!enabled) throw new Error('Open the authenticated Gateway workspace first.');
      if (!path.startsWith('/v1/') || path.includes('#')) throw new Error('Invalid API path.');
      const requestVersion = generation;
      if (navigator.onLine === false) throw new Error('Offline. Reconnect to the Gateway.');
      const headers = { 'X-Trackium-Client': 'cargo-v2' };
      if (nativeWorkspace || specialized) headers['X-Trackium-Workspace'] = 'pairing';
      if (method !== 'GET' && csrf) headers['X-CSRF-Token'] = csrf;
      if (input !== undefined) headers['Content-Type'] = 'application/json';
      const controller = new AbortController();
      const abort = () => controller.abort();
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, method === 'POST' && (path === '/v1/routes/calculate' || /\/road-routes$/.test(path)) ? 12000 : 8000);
      let res, data;
      try {
        res = await fetch(path, {
          method,
          headers,
          credentials: 'same-origin',
          redirect: 'error',
          cache: 'no-store',
          signal: controller.signal,
          body: input === undefined ? undefined : JSON.stringify(input)
        });
        data = await res.json();
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
      }
      if (generation !== requestVersion || signal?.aborted)
        throw new DOMException('Workspace changed', 'AbortError');
      if (!res.ok) {
        if (res.status === 401 && !path.startsWith('/v1/account/') && requestVersion === generation) {
          generation++;
          clear(
            'Session expired or revoked. Reconnect to continue.',
            state.connected ? 'expired' : 'unpaired'
          );
          change();
        }
        const error = new Error(data.error || 'Gateway request failed');
        error.status = res.status;
        error.code = data.code;
        throw error;
      }
      return data;
    }
    async function readBatches(rows, read, current) {
      if (!quiet) return Promise.all(rows.map(read));
      const results = [];
      for (let i = 0; i < rows.length; i += 6) {
        if (!current()) throw new DOMException('Workspace changed', 'AbortError');
        results.push(...await Promise.all(rows.slice(i, i + 6).map(read)));
      }
      return results;
    }
    function schedulePoll() {
      if (state.connected && (!quiet || !document.hidden))
        timer = setTimeout(() => refresh(quiet), 3000);
    }
    if (quiet) document.addEventListener('visibilitychange', () => {
      clearTimeout(timer);
      if (!document.hidden && state.connected && !state.loading) {
        nextSnapshotAt = 0;
        void refresh(true);
      }
    });
    async function refresh(background = false) {
      if (!state.connected || (background && (document.hidden || state.loading))) return;
      clearTimeout(timer);
      let version = generation;
      const serial = ++refreshSerial;
      state.loading = true;
      foreground = !background;
      if (!background) change(quiet && state.data ? 'status' : undefined);
      try {
        const session = await request('/v1/session');
        if (version !== generation || serial !== refreshSerial) return;
        if (state.session.tenant_id !== session.tenant_id || state.session.id !== session.id) {
          generation++;
          clear('Browser session changed. Check the new session to continue.', 'expired');
          change();
          return;
        }
        if (sessionScope(state.session) !== sessionScope(session)) {
          const account = state.account?.account_id === session.account_id && state.account
            ? { ...state.account, ...session } : null;
          version = ++generation;
          clear('', 'checking');
          state.connected = true;
          state.account = account;
          state.session = session;
          state.loading = true;
          foreground = !background;
          csrf = session.csrf;
          change();
        }
        // Fleet Map can reuse the previous full manifest while authorization is checked.
        // Other views retain their existing cadence for events, device history and proofs.
        const fleetMap = session.customer && (!root.location.hash || root.location.hash === '#map');
        if (quiet && fleetMap && background && state.session.role === session.role && Date.now() < nextSnapshotAt) {
          csrf = session.csrf;
          state.loading = false;
          schedulePoll();
          return;
        }
        const route = root.location.hash.slice(1) || (session.customer ? 'map' : '');
        const shipmentView = !nativeWorkspace && session.customer && ['map','shipments'].includes(route)
          ? shipmentViews[route] || 'working' : '';
        const shipmentPage = shipmentView ? route + ':' + shipmentView : '';
        if (loadedShipmentView !== shipmentPage) {
          loadedShipmentView = shipmentPage;
          state.pages.shipments = {cursor:null,previous:[],next:null};
        }
        const [shipments, devices, simulations, publisher, notifications, integritas] = await Promise.all([
          request(
            '/v1/shipments?limit=25' + (shipmentView ? '&view=' + encodeURIComponent(shipmentView) : '') +
              (state.pages.shipments.cursor
                ? '&cursor=' + encodeURIComponent(state.pages.shipments.cursor)
                : '')
          ),
          request(
            '/v1/devices?limit=25' +
              (state.pages.devices.cursor
                ? '&cursor=' + encodeURIComponent(state.pages.devices.cursor)
                : '')
          ),
          request('/v1/simulations'),
          nativeWorkspace ? request('/v1/proof-publisher') : null,
          session.local_notifications ? request('/v1/notifications') : null,
          !nativeWorkspace && session.integritas_proofs ? request('/v1/integritas/proofs') : null
        ]);
        const current = () => version === generation && serial === refreshSerial;
        const pinnedId = route === 'map' ? (revealedShipment || fleetSelection()) :
          route === 'events' && session.customer && sessionScope(session) === sessionScope(state.session) ? fleetSelection() : null;
        async function readShipment(id) {
          try {
            return await request('/v1/shipments/' + encodeURIComponent(id));
          } catch (error) {
            if ([403,404].includes(error.status)) return null;
            throw error;
          }
        }
        const details = (await readBatches(shipments.shipments, row => readShipment(row.id), current)).filter(Boolean);
        if (pinnedId && !shipments.shipments.some(item => item.id === pinnedId)) {
          const pinned = await readShipment(pinnedId);
          if (pinned) details.unshift(pinned);
        }
        if (pinnedId && current() && !details.some(item => item.id === pinnedId) && pinnedId === fleetSelection())
          fleetSelection(null);
        const deviceDetails = await readBatches(
          devices.devices, async (d) => ({
            registry: d,
            suppressUnverifiedMap: session.pilot === true,
            status: await request('/v1/devices/' + d.id + '/status'),
            location: await request('/v1/devices/' + d.id + '/location'),
            history: await request('/v1/devices/' + d.id + '/events?limit=20')
          }), current
        );
        const events = await readBatches(
          details, (s) => request('/v1/shipments/' + s.id + '/events?limit=50'), current
        );
        const proofs = session.demo ? [] : await readBatches(
          details, (s) => request('/v1/shipments/' + s.id + '/proofs?limit=50'), current
        );
        if (version !== generation || serial !== refreshSerial) return;
        state.session = session;
        if (state.account && session.customer) state.account = { ...state.account, ...session };
        state.phase = 'available';
        state.pages.shipments.next = shipments.next_cursor || null;
        state.pages.devices.next = devices.next_cursor || null;
        csrf = session.csrf;
        state.data = {
          nativeWorkspace,
          workspaceRoute: route,
          shipments: details,
          devices: deviceDetails,
          simulations: simulations.simulations,
          events: events.flatMap((e) => e.events),
          proofs: proofs.flatMap((e) => e.proofs),
          proofMode: proofs[0]?.engine_mode ?? 'disabled',
          publisher,
          notifications,
          integritas
        };
        state.loading = false;
        foreground = false;
        state.updated = new Date().toISOString();
        nextSnapshotAt = Date.now() + 15000;
        state.error = '';
        change(quiet ? 'snapshot' : undefined);
      } catch (e) {
        if (version !== generation || serial !== refreshSerial) return;
        generation++;
        clear(
          e.status === 403
            ? 'This session is not authorized for the workspace. Ask the owner to review its scopes.'
            : 'Gateway unavailable. Loaded data cleared; nothing is shown as live.',
          e.status === 403 ? 'forbidden' : 'unavailable'
        );
        change();
      }
      schedulePoll();
      return state.data;
    }
    function fleetSelection(id) {
      const key = 'trackium:fleet:selection';
      const session = state.session;
      try {
        if (id === null) {
          sessionStorage.removeItem(key);
        } else if (session?.id && session.tenant_id) {
          const scope = sessionScope(session);
          if (id !== undefined) sessionStorage.setItem(key, JSON.stringify({scope,id}));
          else {
            const selection = JSON.parse(sessionStorage.getItem(key));
            if (selection?.scope === scope) return selection.id;
            if (selection) sessionStorage.removeItem(key);
          }
        }
      } catch { /* Storage may be disabled in a WebView. */ }
      return null;
    }
    return {
      state,
      request,
      fleetSelection,
      sessionScope: () => sessionScope(state.session),
      watchRoadRoute(id, retry = false) {
        if (!id || !state.connected || !state.session?.customer || nativeWorkspace) {
          clearRoadRoute();
          return;
        }
        if (state.roadRoute?.id !== id) {
          clearRoadRoute();
          state.roadRoute = {id, status:'loading'};
        }
        if (retry && roadRequest) {
          roadRequest.abort();
          roadRequest = null;
        }
        if (roadRequest || document.hidden || (!retry && Date.now() - roadCheckedAt < 15000)) return;
        const controller = new AbortController();
        roadRequest = controller;
        const path = '/v1/shipments/' + encodeURIComponent(id) + '/road-routes';
        const previous = state.roadRoute;
        void (async () => {
          let result;
          try {
            const [active, history] = await Promise.all([
              request(path + '/active', 'GET', undefined, controller.signal),
              request(path, 'GET', undefined, controller.signal)
            ]);
            if (history.generation !== active.generation ||
                (history.active_revision_id ?? null) !== (active.revision?.id ?? null)) {
              result = {id, status:'changed'};
            } else {
              const revision = active.revision?.id && active.revision.id === previous.revision?.id ?
                previous.revision : active.revision;
              const pending = history.revisions.reduce((latest,row) =>
                ['approved','proposed'].includes(row.state) && (!latest || row.version > latest.version) ? row : latest,null);
              let displayRevision = revision;
              if (!revision && pending?.id) {
                const detail = await request(path + '/' + encodeURIComponent(pending.id),'GET',undefined,controller.signal)
                  .catch(() => null);
                if (detail?.generation === history.generation && detail.revision?.id === pending.id &&
                    detail.revision.state === pending.state) displayRevision = detail.revision;
              }
              result = {id,history,revision,displayRevision,status:revision ? 'active' : pending ? 'pending' : 'none'};
            }
          } catch (_) {
            result = {id, status:'unavailable'};
          } finally {
            if (roadRequest === controller && !controller.signal.aborted) {
              controller.abort();
              roadRequest = null;
              roadCheckedAt = Date.now();
              state.roadRoute = result;
              state.lastRoadRoute = result;
              change('snapshot');
            }
          }
        })();
      },
      async restore() {
        if (!enabled) return;
        if (navigator.onLine === false) return this.offline();
        const version = ++generation;
        if (quiet && ['offline', 'unavailable'].includes(state.phase)) {
          state.phase = 'reconnecting';
          change();
        }
        try {
          let account;
          if (customerAccounts && !specialized) {
            try { account = await request('/v1/account/session'); }
            catch (error) { if (error.status !== 401) throw error; }
            if (version !== generation) return;
            if (!account) {
              clear('', 'unpaired');
              change();
              return;
            }
          }
          if (version !== generation) return;
          if (account && !account.role) {
            clear('', 'onboarding');
            state.account = account;
            csrf = account.csrf;
            change();
            return;
          }
          const session = account || await request('/v1/session');
          if (version !== generation) return;
          if (state.session && sessionScope(state.session) !== sessionScope(session))
            clear();
          state.connected = true;
          state.account = account || null;
          state.session = session;
          fleetSelection();
          csrf = session.csrf;
          await refresh();
        } catch (e) {
          if (version !== generation) return;
          clear(
            e.status === 401
              ? 'Pair this browser with your tenant to load Gateway data.'
              : e.status === 403
                ? 'This session is not authorized for the workspace. Ask the owner to review its scopes.'
                : 'Gateway unavailable. Check the connection and try again.',
            e.status === 401 ? 'unpaired' : e.status === 403 ? 'forbidden' : 'unavailable'
          );
          change();
        }
      },
      customerConnection(usePairing) {
        if (specialized === usePairing) return;
        specialized = usePairing;
        generation++;
        clear('', 'unpaired');
        change();
      },
      async customerAction(action, input) {
        const result = await request('/v1/account/' + action, 'POST', input);
        if (result.signed_in) {
          generation++;
          clear('', 'checking');
          change();
          await this.restore();
        }
        return result;
      },
      async challenge(tenant) {
        if (state.connected) await this.disconnect();
        const version = ++generation;
        const result = await request('/v1/pairing/challenges', 'POST', {
          tenant_id: tenant
        });
        if (version !== generation) return;
        state.phase = 'pairing';
        state.challenge = result;
        state.error = '';
        change();
      },
      async claim() {
        const version = ++generation;
        try {
          const session = await request('/v1/pairing/session', 'POST');
          if (version !== generation) return;
          csrf = session.csrf;
          state.session = session;
          state.connected = true;
          state.challenge = null;
          state.error = '';
          await refresh();
        } catch (e) {
          if (version !== generation) return;
          state.error = e.message;
          change();
        }
      },
      async disconnect() {
        generation++;
        const revoke = state.connected || state.account ? request('/v1/session', 'DELETE') : null;
        clear();
        change();
        await revoke;
      },
      offline() {
        if (!enabled) return;
        generation++;
        clear('Offline. Reconnect to load your company data.', 'offline');
        change();
      },
      openHistory(device) {
        state.history = {
          device, cursor: null, previous: [], page: device.history
        };
        return state.history;
      },
      closeHistory() {
        state.history = null;
      },
      async stepHistory(direction) {
        const history = state.history;
        if (!history || history.loading || !state.connected) return null;
        const newer = direction === 'newer';
        const cursor = newer ? history.previous.at(-1) : history.page?.next_cursor;
        if (cursor === undefined || (!newer && !cursor)) return null;
        const version = generation;
        history.loading = true;
        try {
          const page = await request('/v1/devices/' + encodeURIComponent(history.device.registry.id) +
            '/events?limit=20' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
          if (version !== generation || state.history !== history) return null;
          if (newer) history.previous.pop();
          else history.previous.push(history.cursor);
          history.cursor = cursor;
          history.page = page;
          return history;
        } catch (error) {
          if (version === generation && state.history === history) throw error;
          return null;
        } finally {
          history.loading = false;
        }
      },
      async mutate(path, input = {}, method = 'POST') {
        await request(path, method, input);
        await refresh();
      },
      revealShipment(id) { revealedShipment = id; },
      async setShipmentView(page, view) {
        shipmentViews[page] = view;
        await refresh();
      },
      async turnPage(kind, direction) {
        if (!['shipments', 'devices'].includes(kind) || foreground) return;
        const p = state.pages[kind];
        if (direction === 'next' && p.next) {
          p.previous.push(p.cursor);
          p.cursor = p.next;
        } else if (direction === 'previous' && p.previous.length) p.cursor = p.previous.pop();
        else return;
        await refresh();
      },
      refresh
    };
  }
  root.TrackiumServer = { create, enabled };
})(window);
