/* global window, document */
window.TrackiumCoreCompany = (() => {
  const mounted = new WeakSet();
  const states = {
    open: 'Waiting for scan',
    pending: 'Awaiting your approval',
    approved: 'Waiting for Core to connect',
    claimed: 'Connected',
    revoked: 'Revoked'
  };

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function mount(panel, session, request) {
    if (!panel || mounted.has(panel)) return;
    mounted.add(panel);
    const heading = element('h2', 'Connected Core devices');
    const connect = element('button', 'Connect Trackium Core', 'button primary');
    const refresh = element('button', 'Refresh connections', 'button secondary');
    const actions = element('div', null, 'form-actions');
    actions.append(connect, refresh);
    const status = element('p');
    status.setAttribute('role', 'status');
    const invitation = element('div',null,'core-company-invitation');
    const rows = element('div',null,'core-company-connections');
    panel.append(heading, actions, status, invitation, rows);
    let busy = false;
    let lastList;
    let qr;
    let nextRefresh = 0;

    const send = (operation, input = {}) => request(operation, {tenant_id:session.tenant_id,...input});

    function countdown() {
      if (!qr) return;
      const seconds = Math.max(0,Math.ceil((Date.parse(qr.expires_at) - Date.now()) / 1000));
      if (!seconds) {
        qr = null;
        invitation.replaceChildren(element('p','Invitation expired. Generate a new QR to try again.'));
        return;
      }
      const minutes = Math.floor(seconds / 60);
      qr.time.textContent = 'Expires in ' + minutes + ':' + String(seconds % 60).padStart(2,'0');
    }

    function showInvitation(result) {
      const image = element('img');
      image.alt = 'Core pairing invitation QR code';
      image.src = result.qr_image;
      image.width = 245;
      const time = element('p');
      qr = {id:result.id, expires_at:result.expires_at, time};
      invitation.replaceChildren(
        element('h3','Scan with Trackium Core'),
        element('p','Share this QR privately with the person connecting their Core app.'),
        image, time);
      countdown();
    }

    async function act(operation, row) {
      if (busy || !panel.isConnected) return;
      if (operation === 'approve' &&
          !window.confirm('Approve this device only if its fingerprint matches the one shown in Core.')) return;
      if (operation === 'revoke' && !window.confirm('Remove this device’s company access?')) return;
      busy = true;
      connect.disabled = refresh.disabled = true;
      try {
        if (operation !== 'list') {
          const input = row ? {id:row.id} : {};
          if (operation === 'approve' || operation === 'reject') input.fingerprint = row.fingerprint;
          const result = await send(operation,input);
          if (!panel.isConnected) return;
          if (operation === 'create') showInvitation(result);
          status.textContent = ({
            create:'Invitation created.', cancel:'Invitation cancelled.', reject:'Request rejected.',
            approve:'Device approved.', revoke:'Company access revoked.'
          })[operation];
        }
        const result = await send('list');
        if (!panel.isConnected) return;
        if (qr && !result.installations.some(row => row.id === qr.id && row.state === 'open')) {
          qr = null;
          invitation.replaceChildren();
        }
        const snapshot = JSON.stringify(result.installations);
        if (snapshot !== lastList) {
          rows.replaceChildren(...result.installations.map(card));
          if (!result.installations.length) rows.append(element('p','No invitations or connected devices.'));
          lastList = snapshot;
        }
      } catch (error) {
        if (!panel.isConnected) return;
        qr = null;
        invitation.replaceChildren();
        rows.replaceChildren();
        lastList = undefined;
        status.textContent = error.message || 'Could not load Core connections.';
      } finally {
        busy = false;
        connect.disabled = refresh.disabled = false;
        nextRefresh = Date.now() + 8000;
      }
    }

    function card(row) {
      const item = element('article',null,'core-company-device');
      item.append(element('h3',row.label || 'Core invitation'), element('p',states[row.state]));
      if (row.fingerprint) {
        const fingerprint = element('code',row.fingerprint);
        const identity = element('p','Device fingerprint','core-company-fingerprint');
        identity.append(fingerprint);
        item.append(identity,element('p','Access · View company shipments and events'));
      }
      const controls = element('div',null,'form-actions');
      const buttons = {
        open:[['cancel','Cancel invitation']],
        pending:[['approve','Approve device'],['reject','Reject request']],
        approved:[['cancel','Cancel invitation']],
        claimed:[['revoke','Revoke access']]
      };
      for (const [operation,label] of buttons[row.state] || []) {
        const button = element('button',label,'button secondary');
        button.addEventListener('click',() => void act(operation,row));
        controls.append(button);
      }
      if (controls.childElementCount) item.append(controls);
      return item;
    }

    connect.addEventListener('click',() => void act('create'));
    refresh.addEventListener('click',() => void act('list'));
    const timer = window.setInterval(() => {
      if (!panel.isConnected) return window.clearInterval(timer);
      countdown();
      if (Date.now() >= nextRefresh && !document.hidden) void act('list');
    },1000);
    void act('list');
  }

  return {mount};
})();
