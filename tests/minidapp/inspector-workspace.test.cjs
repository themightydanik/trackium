const assert = require('node:assert/strict');
const { join } = require('node:path');
const { before, after, test } = require('node:test');
const { fixturePage, fixture, start, stop, openFleetExplorer } = require('./fixture.cjs');

before(() => start());
after(() => stop());

const stamp = '2026-11-29T08:20:00.000Z';
const points = fixture.shipment.route.map((point,index) => ({ ...point, id:'checkpoint-' + index }));
const shipment = { ...fixture.shipment, name:'Dnieper delivery · test shipment', checkpoints:points };
const arrival = {id:'report-arrival',kind:'arrival',outcome:'pending_review',version:1,source:'MANUAL_USER',
  actor_account_id:'fixture-reporter',actor_role:'dispatcher',reason:'checkpoint_activity',occurred_at:stamp,
  received_at:stamp,review_flags:[],checkpoint:points[0]};
const issue = {...arrival,id:'report-issue',kind:'issue',version:2,checkpoint:null,reason:'delay'};
const proposal = {id:'route-proposal',state:'proposed',version:1,stops:points};
const snapshot = (events = [],checkpoints = {}) => ({version:events.length,events,next_after:null,projection:{
  checkpoints,pending_reports:events.length,open_issues:events.filter(event => event.kind === 'issue').length}});
const completion = (ops, overrides) => ({operational_version:ops.version,cargo_sequence:'7',cargo_status:'active',
  standard_prerequisites_met:false,archived:false,accepted_evidence:[],
  unmet_conditions:[{code:'missing_accepted_step',checkpoint_id:points[1].id,step:'handoff'}],...overrides});
function source(options = {}) {
  const ops = options.ops ?? snapshot();
  return {customer:true,role:'owner',sessionId:'inspector-fixture',accountId:'fixture-owner',
    fleet:[shipment],operations:() => ({body:ops}),completion:() => ({body:completion(ops,options.facts)}),
    ...(options.proposal ? {lifecycle:path => ({body:{generation:1,active_revision_id:null,
      revisions:[proposal],revision:path.endsWith('/active') ? null : proposal}})} : {}), ...options};
}
async function select(page) {
  await openFleetExplorer(page);
  await page.locator('[data-fleet-shipment]').first().click();
  await page.locator('#fleet-inspector-heading').getByText(shipment.name,{exact:true}).waitFor();
}
async function capture(page,name) {
  if (!process.env.TRACKIUM_INSPECTOR_SCREENSHOTS) return;
  await page.evaluate(() => scrollTo(0,0));
  await page.screenshot({path:join(process.env.TRACKIUM_INSPECTOR_SCREENSHOTS,name+'.png')});
}

test('Inspector gives one recommendation and routes to an existing authorized control', async () => {
  for (const [label, target, options] of [
    ['Review pending operational report','operation-accept-'+arrival.id,{ops:snapshot([arrival,issue]),proposal:true}],
    ['Resolve open issue','operation-resolve-'+issue.id,{ops:snapshot([issue])}],
    ['Prepare arrival report','operation-arrival',{proposal:true}],
    ['Review road route proposal','fleet-route-decision',{proposal:true,ops:snapshot([],{
      [points[0].id]:{arrival:{},departure:{}},[points[1].id]:{arrival:{},handoff:{}}
    })}],
    ['Review standard completion','operation-complete-standard',{fleet:[{...shipment,status:'delivered'}],
      facts:{cargo_status:'delivered',standard_prerequisites_met:true,unmet_conditions:[]}}],
    ['Review manual completion','operation-complete-manual',{fleet:[{...shipment,status:'delivered'}],
      facts:{cargo_status:'delivered',unmet_conditions:[]}}],
    [null,null,{fleet:[{...shipment,status:'delivered'}],facts:{cargo_status:'delivered'}}]
  ]) {
    const fixtureSource = source(options);
    const {page,context} = await fixturePage(1440,'light',fixtureSource);
    try {
      await select(page);
      await page.locator('#fleet-completion-heading').waitFor();
      await page.getByText(/Cargo checkpoint visits ·/).waitFor();
      const next = page.locator('[data-inspector-next]');
      if (label) {
        await next.getByText(label,{exact:true}).waitFor();
        assert.equal(await next.count(),1);
        assert.equal(await next.getAttribute('data-inspector-next'),target);
        await next.press('Enter');
        assert.ok(await page.evaluate(id => document.getElementById(id).contains(document.activeElement),target));
        assert.equal(await page.locator('dialog[open]').count(),0);
        if (target === 'operation-accept-'+arrival.id) {
          await capture(page,'review-1440-light');
          assert.equal(await page.getByRole('button',{name:'Resolve issue',exact:true}).count(),1);
        }
      } else {
        assert.equal(await next.count(),0);
        await page.getByRole('button',{name:'Exceptional completion',exact:true}).waitFor();
      }
      assert.ok(fixtureSource.requests.every(path => !path.includes('evidence-timeline')));
    } finally { await context.close(); }
  }
});

test('Mobile sections keep selection and camera and dialogs restore control focus', async () => {
  for (const [width,theme] of [[390,'dark'],[320,'light']]) {
    const {page,context} = await fixturePage(width,theme,source({ops:snapshot([arrival,issue])}));
    try {
      const map = page.locator('#workspace-map');
      await map.getByRole('button',{name:'Zoom in'}).click();
      await map.locator('.leaflet-map-pane').evaluate(el => { window.savedPane = [el,el.style.transform]; });
      await openFleetExplorer(page);
      if (width === 390) await capture(page,'explorer-390-dark');
      await select(page);
      assert.equal(await page.locator('#fleet-explorer').isVisible(),false);
      assert.equal(await map.isVisible(),false);
      await page.getByRole('button',{name:'Review pending operational report'}).click();
      const accept = page.getByRole('button',{name:'Accept report',exact:true});
      await accept.press('Enter');
      await page.getByRole('dialog',{name:'Accept report'}).waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => document.activeElement.id),'operation-accept-'+arrival.id);
      await capture(page,'inspector-'+width+'-'+theme);
      await page.getByRole('button',{name:'Map',exact:true}).click();
      assert.equal(await page.locator('#fleet-inspector').isVisible(),false);
      await map.waitFor();
      assert.ok(await map.locator('.leaflet-map-pane').evaluate(el => el === window.savedPane[0] &&
        el.style.transform === window.savedPane[1]));
      assert.match(await page.locator('.fleet-canvas-selection').innerText(),/Dnieper delivery/);
      await capture(page,'map-'+width+'-'+theme);
      await page.getByRole('button',{name:'Inspector',exact:true}).click();
      assert.match(await page.locator('#fleet-inspector-heading').innerText(),/Dnieper delivery/);
      await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.keyboard.press('Escape');
      assert.equal(await page.getByRole('button',{name:'Map',exact:true}).getAttribute('aria-pressed'),'true');
    } finally { await context.close(); }
  }
});

test('Phone Fleet dock stays reachable after scrolling and keeps Map focus', async () => {
  for (const [width,theme] of [[360,'light'],[390,'dark']]) {
    const {page,context} = await fixturePage(width,theme,source({role:'viewer',scopes:['read'],touch:true}),
      {viewport:{width,height:800}});
    try {
      const dock = page.getByRole('group',{name:'Fleet workspace'});
      const map = dock.getByRole('button',{name:'Map',exact:true});
      const inspector = dock.getByRole('button',{name:'Inspector',exact:true});
      assert.equal(await map.getAttribute('aria-pressed'),'true');
      await dock.getByRole('button',{name:'Explorer',exact:true}).tap();
      await page.locator('[data-fleet-shipment]').first().tap();
      assert.equal(await inspector.getAttribute('aria-pressed'),'true');
      for (const size of ['100%','200%']) {
        await page.evaluate(value => {
          document.documentElement.style.fontSize = value;
          window.scrollTo(0,document.documentElement.scrollHeight);
        },size);
        const box = await dock.boundingBox();
        assert.ok(box.y + box.height >= 799 && box.y + box.height <= 801);
        assert.ok((await map.boundingBox()).height >= 44);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await map.press('Enter');
      assert.equal(await map.getAttribute('aria-pressed'),'true');
      assert.equal(await page.evaluate(() => document.activeElement.id),'fleet-section-map');
      assert.equal(await page.evaluate(() => scrollY),0);
      assert.match(await page.locator('.fleet-canvas-selection').innerText(),/Dnieper delivery/);
      await page.locator('#fleet-toggle-map-canvas').tap();
      assert.equal(await dock.isVisible(),false);
      await page.keyboard.press('Escape');
      assert.equal(await dock.isVisible(),true);
      assert.equal(await page.evaluate(() => document.activeElement.id),'fleet-toggle-map-canvas');
    } finally { await context.close(); }
  }
});

test('Missing operational endpoints and scoped roles never produce an operational action', async () => {
  for (const role of ['owner','viewer','driver','warehouse']) {
    const missing = () => ({status:404,body:{error:'not found'}});
    const fixtureSource = source({role,operations:missing,completion:missing,scopes:role === 'owner' ? undefined : ['read']});
    const {page,context} = await fixturePage(1440,'dark',fixtureSource);
    try {
      await select(page);
      if (role === 'owner') await page.getByText('Operational activity is unavailable for this shipment.').waitFor();
      assert.equal(await page.locator('[data-inspector-next]').count(),0);
      assert.equal(await page.getByRole('button',{name:/Report arrival|Exceptional completion/}).count(),0);
      if (role !== 'owner') assert.ok(fixtureSource.requests.every(path => !path.includes('/operations')));
    } finally { await context.close(); }
  }
});

test('Version mismatch leaves existing refresh feedback in place of a recommendation', async () => {
  const ops = snapshot([arrival,issue]);
  const {page,context} = await fixturePage(1440,'light',source({
    ops,proposal:true,facts:{operational_version:ops.version + 1}
  }));
  try {
    await select(page);
    await page.getByText(/Cargo checkpoint visits ·/).waitFor();
    await page.getByRole('button',{name:'Refresh completion',exact:true}).waitFor();
    assert.equal(await page.locator('[data-inspector-next]').count(),0);
    assert.equal(await page.getByRole('button',{name:'Manual completion',exact:true}).count(),0);
  } finally { await context.close(); }
});

test('Road history stays open when a refresh pauses the suggested task', async () => {
  let ops = snapshot([arrival]);
  const {page,context} = await fixturePage(1440,'light',source({
    proposal:true,
    operations:() => ({body:ops}),
    completion:() => ({body:completion(snapshot([arrival]))})
  }));
  try {
    await select(page);
    await page.getByRole('button',{name:'Review pending operational report'}).waitFor();
    await page.getByText('Route history',{exact:true}).click();
    const history = page.getByRole('region',{name:'Road route history'});
    await history.getByText('v1 · Proposed',{exact:true}).waitFor();
    ops = snapshot([arrival,issue]);
    await page.getByRole('button',{name:'Refresh activity',exact:true}).click();
    await page.getByText(/Activity and completion are out of sync/).waitFor();
    assert.equal(await history.isVisible(),true);
    assert.equal(await page.locator('[data-inspector-next]').count(),0);
  } finally { await context.close(); }
});

test('Final handoff recommendation follows effective checkpoint progress and focuses the report control', async () => {
  const [origin,destination] = points;
  const intermediate = {...origin,id:'checkpoint-intermediate',name:'Transfer stop'};
  const fleet = [{...shipment,checkpoints:[origin,intermediate,destination]}];
  const accepted = {occurred_at:stamp};
  const ready = {
    [origin.id]:{arrival:accepted,departure:accepted},
    [intermediate.id]:{arrival:accepted,departure:accepted},
    [destination.id]:{arrival:accepted}
  };
  const handoff = {...arrival,id:'report-handoff',kind:'handoff',checkpoint:destination};
  const handoffLabel = 'Prepare handoff report';
  const cases = [
    ['effective destination arrival', ready, {}, handoffLabel],
    ['missing destination arrival', {...ready,[destination.id]:{}}, {}, 'Prepare arrival report'],
    ['missing intermediate departure', {...ready,[intermediate.id]:{arrival:accepted}}, {}, 'Prepare departure report'],
    ['pending report', ready, {pending_reports:1}, null],
    ['open issue', ready, {open_issues:1}, null],
    ['step requiring review', ready, {requires_review:{[intermediate.id]:{departure:accepted}}}, null],
    ['accepted handoff', {...ready,[destination.id]:{arrival:accepted,handoff:accepted}}, {}, null],
    ['submitted handoff', ready, {pending_reports:1}, 'Review pending operational report', [handoff], 'owner'],
    ['viewer', ready, {}, null, [], 'viewer']
  ];
  for (const [name,checkpoints,projection,label,events = [],role = 'dispatcher'] of cases) {
    const ops = snapshot(events,checkpoints);
    Object.assign(ops.projection,projection);
    let writes = 0;
    const {page,context} = await fixturePage(390,'light',source({fleet,role,ops,
      operations:(_path,method) => {
        if (method === 'POST') writes++;
        return {body:ops};
      }
    }));
    try {
      await select(page);
      await page.getByRole('button',{name:'Refresh completion',exact:true}).waitFor();
      if (role !== 'viewer')
        await page.getByRole('button',{name:'Refresh activity',exact:true}).waitFor();
      const next = page.locator('[data-inspector-next]');
      if (label) await next.getByText(label,{exact:true}).waitFor();
      else assert.equal(await next.count(),0,name);
      if (label === handoffLabel) {
        await next.click();
        assert.equal(await page.evaluate(() => document.activeElement.id),'operation-handoff');
        assert.equal(await page.locator('dialog[open]').count(),0);
      } else {
        assert.equal(await next.getByText(handoffLabel,{exact:true}).count(),0,name);
      }
      assert.equal(writes,0,name);
    } finally { await context.close(); }
  }
});

test('Phone Inspector shortcuts preserve selection and focus existing sections', async () => {
  const {page,context} = await fixturePage(360,'dark',source({ops:snapshot([arrival])}));
  try {
    await select(page);
    const shortcuts = page.getByRole('group',{name:'Shipment sections'});
    for (const [label,id] of [
      ['Route','fleet-route-heading'],
      ['Operations','fleet-issues-heading'],
      ['History','fleet-history-heading']
    ]) {
      await shortcuts.getByRole('button',{name:label,exact:true}).press('Enter');
      assert.equal(await page.evaluate(() => document.activeElement.id),id);
    }
    for (const [width,height] of [[320,700],[390,844],[430,932],[844,390],[1440,900]]) {
      await page.setViewportSize({width,height});
      await page.locator('#fleet-inspector-heading').getByText(shipment.name,{exact:true}).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true,
        'No horizontal overflow at ' + width + ' × ' + height);
    }
    assert.equal(await shortcuts.isVisible(),false);
  } finally { await context.close(); }
});
