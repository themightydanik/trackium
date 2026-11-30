const assert = require('node:assert/strict');
const { join } = require('node:path');
const test = require('node:test');
const { fixture,fixturePage,start,stop,openFleetExplorer } = require('./fixture.cjs');

const stamp = '2026-11-30T10:02:03.123Z';
const first = {...fixture.shipment,name:'Northline depot delivery'};
const other = {...first,id:'01234567-1111-4222-8333-222222222222',name:'Other shipment'};
const source = options=>({customer:true,sessionId:'evidence-fixture-session',...options});
const record = (kind,id,category,extra = {})=>({id:kind+':'+id,source:kind,source_id:id,category,
  occurred_at:stamp,received_at:stamp,provenance:'cargo_ledger',data:{},...extra});
const related = (source,id,relation)=>({source,id,relation});
const report = record('operational','arrival','arrival',{provenance:'manual_user',trust:'human_report',
  actor:{role:'dispatcher',account_id:'operator-private-id'},recorded_outcome:'pending_review',operational_disposition:'requires_review',
  data:{checkpoint:{name:'Northline depot'},note:'Private arrival note'},related:[related('operational','decision','decision')]});
const decision = record('operational','decision','review',{provenance:'manual_user',trust:'human_decision',
  recorded_outcome:'accepted',operational_disposition:'invalidated',related:[related('operational','arrival','decides')]});
const closure = record('closure','receipt','shipment_closed',{provenance:'manual_user',trust:'human_decision',
  data:{method:'exceptional',exception_category:'checkpoint_visits_unconfirmed',telemetry_corroborated:false},
  related:[related('cargo','transition','closure_transition'),related('operational','decision','accepted_decision_at_closure')]});
const transition = record('cargo','transition','operational_status_changed',{trust:'human_decision',data:{from:'delivered',to:'completed'},integrity:[
  {id:'test-proof',system:'integritas',mode:'test',state:'verified',updated_at:stamp},
  {id:'live-proof',system:'minima',mode:'live',state:'confirmed',publication_state:'confirmed',
    integrity_status:'confirmed_at_last_check',checked_at:stamp,updated_at:stamp}
]});
const synthetic = record('cargo','sim','telemetry_recorded',{observation:{id:'sim-sample',device_id:'test-device',
  trust:'synthetic',source:'fixture_v1',occurred_at:stamp,received_at:stamp}});
const physical = record('cargo','physical','telemetry_recorded',{observation:{id:'physical-sample',device_id:'sample-device',
  trust:'unverified',source:'aovx_gal_v1',occurred_at:stamp,received_at:stamp}});
const pageOf = (items,next_cursor = null,revision = 'revision-one')=>({body:{items,next_cursor,revision}});
async function select(page,id=first.id) {
  await openFleetExplorer(page);
  await page.locator('[data-fleet-shipment="'+id+'"]').click();
}
const panel = page=>page.getByRole('region',{name:'Unified Timeline',exact:true});
const open = page=>panel(page).getByRole('button',{name:'Open timeline'}).press('Enter');

test('timeline merges pages without duplicates, follows loaded relationships and waits for refresh on conflict',async () => {
  await start();
  try {
    let changed = false;
    const cursors = [];
    const {page,context} = await fixturePage(1440,'light',source({fleet:[first],evidence:(_path,query)=>{
      const cursor = query.get('cursor');
      cursors.push(cursor);
      if (cursor === 'page-three') return {status:409,body:{error:'Evidence changed'}};
      if (cursor === 'page-two') return pageOf([closure,decision,synthetic,physical],'page-three');
      return changed ? pageOf([transition],'never-used','revision-two') : pageOf([closure,report,transition],'page-two');
    }}));
    try {
      await select(page);
      assert.deepEqual(cursors,[]);
      const map = page.locator('#workspace-map .leaflet-map-pane');
      await map.evaluate(el=>{window.mapState=[el,el.style.transform]});
      await open(page);
      const list = panel(page);
      await list.getByText('Manual report',{exact:true}).waitFor();
      assert.equal(await list.getByRole('button',{name:'Managerial decision'}).count(),0);
      await list.getByRole('button',{name:'Load more evidence'}).click();
      await list.getByText('Unverified physical observation',{exact:true}).waitFor();
      assert.equal(await list.getByRole('heading',{name:'Closure receipt'}).count(),1);
      await list.getByText('Synthetic device observation',{exact:true}).waitFor();
      await list.getByText('Operational disposition · Invalidated').waitFor();
      const closureRow = list.locator('[data-view-key="closure:receipt"]');
      await closureRow.locator('summary').click();
      await closureRow.getByRole('button',{name:'Cargo transition',exact:true}).click();
      assert.equal(await page.evaluate(()=>document.activeElement.id),'evidence-cargo:transition');
      const cargo = list.locator('[data-view-key="cargo:transition"]');
      await cargo.locator('summary').click();
      await cargo.getByText('Integritas TEST_ONLY',{exact:true}).waitFor();
      await cargo.getByText('Commitment integrity · Confirmed at last check').waitFor();
      await list.getByRole('button',{name:'Load more evidence'}).click();
      await list.getByText('Shipment evidence changed. Refresh from page one to continue.').waitFor();
      assert.deepEqual(cursors,[null,'page-two','page-three']);
      changed = true;
      await list.getByRole('button',{name:'Refresh from page one'}).click();
      await list.getByRole('heading',{name:'Closure receipt'}).waitFor({state:'detached'});
      assert.deepEqual(cursors,[null,'page-two','page-three',null]);
      assert.ok(await map.evaluate(el=>el===window.mapState[0] && el.style.transform===window.mapState[1]));
    } finally { await context.close(); }
  } finally { await stop(); }
});

test('timeline respects redaction, unavailable feature and narrow themes',async () => {
  await start();
  try {
    for (const [role,width,theme] of [['owner',1440,'light'],['owner',1440,'dark'],
      ['owner',390,'light'],['owner',320,'dark'],['viewer',390,'dark'],['driver',320,'light'],
      ['warehouse',320,'dark'],['disabled',390,'light']]) {
      const shipment = {...first,status:'completed',archived_at:stamp};
      const fixtureSource = source({fleet:[shipment],role:role === 'disabled' ? 'owner' : role,
        evidence:()=>role === 'disabled' ? {status:404,body:{error:'Not found'}} : role === 'viewer' ?
          pageOf([record('closure','viewer-receipt','shipment_closed',{data:{method:'manual',telemetry_corroborated:false}})]) :
          pageOf([closure,report,decision,transition,synthetic,physical])});
      const {page,context} = await fixturePage(width,theme,fixtureSource);
      try {
        await openFleetExplorer(page);
        await page.locator('#fleet-filter').selectOption('archived');
        await page.locator('[data-fleet-shipment="'+first.id+'"]').click();
        if (['driver','warehouse'].includes(role)) {
          assert.equal(await panel(page).count(),0);
          assert.equal(fixtureSource.requests.some(path=>path.includes('evidence-timeline')),false);
          continue;
        }
        await open(page);
        if (role === 'disabled') {
          await panel(page).getByText('Shipment evidence is unavailable.').waitFor();
          continue;
        }
        await panel(page).getByRole('heading',{name:'Closure receipt'}).waitFor();
        if (role === 'viewer') {
          assert.equal(await panel(page).getByText(/operator-private-id|Integritas|Private arrival note/).count(),0);
          continue;
        }
        await panel(page).locator('[data-view-key="cargo:transition"] summary').click();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        if (process.env.TRACKIUM_EVIDENCE_SCREENSHOTS) {
          await page.evaluate(()=>scrollTo(0,0));
          await page.screenshot({path:join(process.env.TRACKIUM_EVIDENCE_SCREENSHOTS,'timeline-'+width+'-'+theme+'.png'),fullPage:true});
        }
      } finally { await context.close(); }
    }
  } finally { await stop(); }
});

test('Events and Proofs open authorized shipment context without changing their APIs',async () => {
  await start();
  try {
    const {page,context} = await fixturePage(1440,'light',source({integritas:true,visual:true,
      evidence:()=>pageOf([transition])}));
    try {
      for (const screen of ['Events','Proofs']) {
        await page.getByRole('link',{name:screen,exact:true}).click();
        await page.getByRole('heading',{name:screen === 'Events' ? 'Cargo event register' : 'Integritas proofs',exact:true}).waitFor();
        if (screen === 'Events') await page.getByText(/Shipment · Synthetic browser fixture/).first().waitFor();
        else await page.getByText('Integritas · TEST_ONLY',{exact:true}).waitFor();
        if (process.env.TRACKIUM_EVIDENCE_SCREENSHOTS) await page.screenshot({
          path:join(process.env.TRACKIUM_EVIDENCE_SCREENSHOTS,screen.toLowerCase()+'-1440-light.png'),fullPage:true
        });
        await page.getByRole('button',{name:'Open shipment timeline',exact:true}).first().click();
        await panel(page).getByRole('heading',{name:'Cargo closure transition'}).waitFor();
        assert.equal(await page.evaluate(()=>document.activeElement.id),'fleet-evidence-heading');
      }
    } finally { await context.close(); }
  } finally { await stop(); }
});

test('timeline discards obsolete requests after shipment, tenant and session changes',async () => {
  await start();
  try {
    let completeFirst, started, expire = false;
    const pending = new Promise(resolve=>{completeFirst=resolve});
    const startedFirst = new Promise(resolve=>{started=resolve});
    const fixtureSource = source({fleet:[first,other],evidence:async path=>{
      if (path.includes(first.id)) { started(); return pending; }
      if (expire) return {status:401,body:{error:'Session expired'}};
      return pageOf([physical]);
    }});
    const {page,context} = await fixturePage(1440,'dark',fixtureSource);
    try {
      await select(page);
      await open(page);
      await startedFirst;
      await select(page,other.id);
      await open(page);
      await panel(page).getByText('Unverified physical observation').waitFor();
      completeFirst(pageOf([report]));
      assert.equal(await panel(page).getByText('Manual report',{exact:true}).count(),0);
      fixtureSource.role = 'viewer';
      fixtureSource.evidence = () => pageOf([record('closure','redacted','shipment_closed',{data:{method:'manual'}})]);
      await page.evaluate(()=>window.TrackiumResume());
      assert.equal(await panel(page).getByText('Unverified physical observation').count(),0);
      assert.equal(await page.locator('#fleet-inspector-heading').innerText(),'Shipment Inspector');
      await select(page,other.id);
      await open(page);
      await panel(page).getByRole('heading',{name:'Closure receipt'}).waitFor();
      fixtureSource.tenant = 'another-tenant';
      fixtureSource.sessionId = 'new-session';
      await page.evaluate(()=>window.TrackiumResume());
      await page.getByText(/Browser session changed/).first().waitFor();
      assert.equal(await panel(page).count(),0);
    } finally { completeFirst(pageOf([])); await context.close(); }
    expire = true;
    const expired = await fixturePage(390,'light',source({fleet:[other],evidence:()=>expire ? {status:401,body:{error:'Session expired'}} : pageOf([])}));
    try {
      await select(expired.page,other.id);
      await open(expired.page);
      await expired.page.getByText(/Session expired or revoked/).first().waitFor();
      assert.equal(await panel(expired.page).count(),0);
    } finally { await expired.context.close(); }
  } finally { await stop(); }
});
