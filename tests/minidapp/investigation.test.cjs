const assert = require('node:assert/strict');
const { join } = require('node:path');
const { before, after, test } = require('node:test');
const { fixture,fixturePage,start,stop } = require('./fixture.cjs');

before(() => start());
after(() => stop());

const time = '2026-11-30T10:02:03.000Z';
const foreign = '99999999-1111-4111-8111-999999999999';
const shipment = fixture.shipment;
const event = {...fixture.event,event_type:'temperature_violation',event_time:time,severity:'warning'};
const scope = {customer:true,sessionId:'investigation-session',accountId:'investigation-owner',
  visual:true,integritas:true};
async function navigate(page,destination,heading) {
  if (await page.locator('#menu-toggle').isVisible()) await page.locator('#menu-toggle').click();
  await page.locator('#navigation a[href="#'+destination+'"]').click();
  await page.getByRole('heading',{name:heading,exact:true}).waitFor();
}
async function capture(page,name) {
  if (process.env.TRACKIUM_INVESTIGATION_SCREENSHOTS)
    await page.screenshot({path:join(process.env.TRACKIUM_INVESTIGATION_SCREENSHOTS,name+'.png'),fullPage:true});
}

test('Events and Proofs preserve investigation context on return from Inspector or Timeline',async () => {
  const {page,context} = await fixturePage(1440,'light',{...scope,cargoEvents:{[shipment.id]:[event]},
    evidence:()=>({body:{revision:'investigation-one',items:[],next_cursor:null}})});
  try {
    for (const [destination,heading,row,filter,sort] of [
      ['events','Cargo event register','.event-register li','temperature_violation','event_type'],
      ['proofs','Integritas proofs','.ops-proof','verified','state'],
      ['proofs','Native Minima proof history · read-only','.minima-record','submitted','created_at']
    ]) {
      await navigate(page,destination,heading);
      if (row === '.ops-proof') await capture(page,'proofs-1440-light');
      await page.locator('#server-search').fill(shipment.name);
      await page.locator('#server-filter').selectOption(filter);
      await page.locator('#server-sort').selectOption(sort);
      await page.locator('#server-order').selectOption('desc');
      await page.getByText(/Loaded snapshot · 1 shipment/).waitFor();
      const item = page.locator(row).first();
      await item.getByText('Shipment · '+shipment.name,{exact:true}).waitFor();
      if (destination === 'events') await capture(page,'events-1440-light');
      for (const action of ['Open on Fleet Map','Open shipment timeline']) {
        const button = item.getByRole('button',{name:action,exact:true});
        await button.press('Enter');
        await page.locator('#fleet-inspector-heading').getByText(shipment.name,{exact:true}).waitFor();
        if (action.includes('timeline')) await page.getByText('No timeline records are available.',{exact:true}).waitFor();
        await page.getByRole('link',{name:destination === 'events' ? 'Return to Events' : 'Return to Proofs',exact:true}).click();
        await page.getByRole('heading',{name:heading,exact:true}).waitFor();
        await page.waitForFunction(label => document.activeElement.textContent.trim() === label,action);
        assert.equal(await page.locator('#server-search').inputValue(),shipment.name);
        assert.equal(await page.locator('#server-filter').inputValue(),filter);
        assert.equal(await page.locator('#server-sort').inputValue(),sort);
        assert.equal(await page.locator('#server-order').inputValue(),'desc');
      }
    }
  } finally { await context.close(); }
});

test('Proof cards keep publication, independent node checks and exports distinct at mobile widths',async () => {
  const payload = {verified:true,status:'confirmed',reason:'matching_commitment',confirmations:4,source_trust:'unverified'};
  const records = ['created','pending','submitted','included','confirmed','retryable_error'].map((state,index) => ({
    ...fixture.proof,id:'proof-'+index,sequence:index+1,mode:'live',state,
    created_at:time,last_checked_at:state === 'confirmed' ? time : null,txpow_id:'a'.repeat(128),
    commitment:{event_type:'temperature_violation',source_trust:'unverified'}
  }));
  for (const [width,theme] of [[390,'dark'],[320,'light']]) {
    const {page,context} = await fixturePage(width,theme,{...scope,proofRecords:records,observePage:async page => {
      await page.route('**/v1/proofs/proof-4/verify',route => route.fulfill({json:payload}));
      await page.route('**/v1/proofs/proof-4/bundle',route => route.fulfill({json:{proof:records[4]}}));
    }});
    try {
      await navigate(page,'proofs','Integritas proofs');
      for (const label of ['Commitment created','Pending publication','Submitted · Inclusion unconfirmed',
        'Included · Confirmation depth may change','Confirmed at last check','Publication check unavailable'])
        await page.getByRole('heading',{name:label,exact:true}).waitFor();
      await page.getByRole('heading',{name:'Integritas · TEST_ONLY'}).waitFor();
      await capture(page,'proofs-'+width+'-'+theme);
      const card = page.locator('[data-view-key="minima:proof-4"]');
      await card.getByText('Source trust · unverified',{exact:true}).waitFor();
      await card.getByText('Publication',{exact:true}).waitFor();
      await card.getByText('Independent integrity check',{exact:true}).waitFor();
      await card.getByText('Technical identifiers',{exact:true}).click();
      await card.getByText('a'.repeat(128),{exact:true}).waitFor();
      await page.evaluate(() => { document.documentElement.style.fontSize='200%'; });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await card.getByRole('button',{name:'Verify',exact:true}).click();
      await page.getByRole('dialog',{name:'Fresh node verification'}).getByText(/Commitment integrity matched/).waitFor();
      await page.keyboard.press('Escape');
      await card.getByText(/Integrity check against configured node: passed/).waitFor();
      await card.getByRole('heading',{name:'Confirmed at last check',exact:true}).waitFor();
      const download = page.waitForEvent('download');
      await card.getByRole('button',{name:'Export bundle',exact:true}).click();
      assert.equal((await download).suggestedFilename(),'trackium-proof-proof-4.json');
    } finally { await context.close(); }
  }
});

test('Viewer sees a denied Shipment and unavailable Timeline without crossing the session boundary',async () => {
  const missing = {...event,id:'linked-missing',shipment_id:foreign};
  const privateEvent = {...event,canonical_payload:JSON.stringify({
    data:{completion:{actor_account_id:'private-fixture-actor',reason:'private-fixture-note'}}
  })};
  const source = {...scope,role:'viewer',cargoEvents:{[shipment.id]:[privateEvent,missing]},observePage:async page => {
    await page.route('**/v1/shipments/'+foreign,route=>route.fulfill({status:404,json:{error:'not found'}}));
  }};
  const {page,context} = await fixturePage(390,'dark',source);
  try {
    await navigate(page,'events','Cargo event register');
    await capture(page,'events-390-dark');
    await page.locator('[data-view-key="event:'+event.id+'"]').getByRole('button',{name:'Event details'}).click();
    assert.doesNotMatch(await page.locator('#detail-dialog').textContent(),/private-fixture|Advanced Raw Data/);
    await page.keyboard.press('Escape');
    await page.locator('[data-view-key="event:linked-missing"]').getByRole('button',{name:'Open on Fleet Map'}).click();
    await page.getByText('Shipment unavailable or you no longer have access.',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Return to Events'}).click();
    await page.locator('#server-search').fill(shipment.name);
    await page.getByRole('button',{name:'Open shipment timeline',exact:true}).click();
    await page.getByText('Shipment evidence is unavailable.',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Return to Events'}).click();
    await page.locator('#server-search').waitFor();
    assert.equal(await page.locator('#server-search').inputValue(),shipment.name);
    source.role = 'dispatcher';
    await page.evaluate(() => window.TrackiumResume());
    await page.locator('#server-search').waitFor();
    assert.equal(await page.locator('#server-search').inputValue(),'');
    source.phase = 401;
    await page.evaluate(() => window.TrackiumResume());
    await page.locator('.connection-state').waitFor();
    assert.equal(await page.locator('#server-search, .event-register, .minima-record').count(),0);
  } finally { await context.close(); }
});

test('Phone investigation returns to the same authorized shipment and separates radio estimates from GNSS',async () => {
  const stop = {...shipment.checkpoints[0],id:'test-stop'};
  const selected = {...shipment,checkpoints:[stop]};
  const checkpointEvent = {...event,event_type:'checkpoint_reached',recorded_at:time};
  const lastCell = {status:'resolved',fresh:false,measured_at:time,received_at:time,resolved_at:time,
    position:{latitude:51,longitude:17,accuracy_m:120,source:'cell',trust:'unverified'}};
  for (const [role,width,theme] of [['viewer',360,'light'],['dispatcher',390,'dark'],['owner',390,'light']]) {
    const viewer = role === 'viewer';
    const source = {...scope,role,touch:true,tenant:'phone-company',fleet:[selected],
      scopes:viewer ? ['read'] : ['read','shipments'],
      cargoEvents:{[shipment.id]:[viewer ? checkpointEvent : {...checkpointEvent,
        canonical_payload:JSON.stringify({data:{checkpoint_id:stop.id}})}]},
      physicalLocation:null,registry:{...fixture.registry,mode:'real',identity_kind:'physical'},
      physicalHistory:[],radioPositions:[{status:'unresolved',failure:'provider_no_matches'},lastCell],
      observePage:async page=>page.route('**/v1/devices/'+fixture.registry.id+'/diagnostics',route=>route.fulfill({json:{
        binding:'active',packet_recency:'recent',trust:'unverified',
        packet:{failure_stage:'custody_ineligible',received_at:time},
        observation:{received_at:time,gnss:'unfix'},position:{reason:'no_gnss_fix'},
        last_accepted_f0:{received_at:time,cell_count:4},
        radio_positions:[{status:'unresolved',failure:'provider_no_matches'}]
      }}))};
    const {page,context} = await fixturePage(width,theme,source,{viewport:{width,height:860}});
    try {
      await page.getByRole('button',{name:'Explorer',exact:true}).tap();
      await page.locator('[data-fleet-shipment]').first().tap();
      const inspector = page.locator('#fleet-inspector');
      await inspector.getByRole('heading',{name:shipment.name,exact:true}).waitFor();
      await inspector.getByText(/Last known · Cell\/LBS · Unverified · accuracy radius 120 m/).waitFor();
      assert.equal(await inspector.getByRole('button',{name:'Edit route',exact:true}).count(),viewer ? 0 : 1);
      await inspector.getByRole('button',{name:'Assigned device details'}).tap();
      const dialog = page.locator('#detail-dialog');
      await dialog.getByText('Last known · Cell/LBS · Unverified',{exact:true}).waitFor();
      await dialog.getByText('Radio resolution (UTC)',{exact:true}).waitFor();
      await dialog.getByText('Current GNSS position',{exact:true}).waitFor();
      await dialog.getByRole('button',{name:'Observation history',exact:true}).press('Enter');
      assert.equal(await page.evaluate(() => document.activeElement.id),'device-history-title');
      await dialog.getByRole('button',{name:'GNSS and radio diagnostics',exact:true}).press('Enter');
      assert.equal(await page.evaluate(() => document.activeElement.id),'physical-device-lab');
      if (viewer) {
        await dialog.getByRole('button',{name:'Read now',exact:true}).tap();
        await dialog.getByText('Outside the authorized custody window',{exact:true}).waitFor();
        await dialog.getByText(/No matching cells \(provider_no_matches\)/).first().waitFor();
        await dialog.getByText('Cells in last accepted F0',{exact:true}).waitFor();
        assert.equal(await dialog.locator('.ux-lab-last-known').count(),0);
        assert.ok(await dialog.evaluate(el=>el.scrollWidth <= el.clientWidth));
      }
      await page.keyboard.press('Escape');
      await page.waitForFunction(()=>document.activeElement.textContent.trim()==='Assigned device details');
      await inspector.getByRole('button',{name:'Shipment events',exact:true}).press('Enter');
      await page.locator('.shipment-event-scope').getByText(shipment.name,{exact:true}).waitFor();
      const row = page.locator('.event-register li').first();
      await row.getByText('Shipment · '+shipment.name,{exact:true}).waitFor();
      await row.getByText(/Recorded ·/).waitFor();
      const link = row.getByRole('button',{name:'Open checkpoint · '+stop.name});
      assert.equal(await link.count(),viewer ? 0 : 1);
      if (viewer) await page.getByRole('button',{name:'Back to shipment',exact:true}).tap();
      else {
        await link.tap();
        await page.waitForFunction(id=>document.activeElement.dataset.checkpointEntry===id,stop.id);
      }
      await inspector.getByRole('heading',{name:shipment.name,exact:true}).waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      if (viewer) {
        await page.reload();
        await inspector.getByRole('heading',{name:shipment.name,exact:true}).waitFor();
        await inspector.getByRole('button',{name:'Shipment events',exact:true}).tap();
        await page.locator('.shipment-event-scope').waitFor();
        source.tenant = 'other-company';
        await page.evaluate(()=>window.TrackiumResume());
        await page.locator('.shipment-event-scope').waitFor({state:'detached'});
      }
    } finally { await context.close(); }
  }
});

test('Phone registers expose focused filters and preserve a selected shipment across investigation', async () => {
  const second = {...shipment,id:foreign,name:'Second shipment · browser fixture'};
  const observation = {...event,id:'test-observation',shipment_id:foreign,event_type:'telemetry_recorded'};
  const decision = {...event,id:'test-decision',shipment_id:foreign,event_type:'operational_status_changed'};
  const first = {...shipment,route_violation:true,updated_at:time};
  const {page,context} = await fixturePage(360,'light',{...scope,touch:true,fleet:[first,second],
    cargoEvents:{[first.id]:[event],[second.id]:[observation,decision]}});
  try {
    const overflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    for (const [width,theme] of [[320,'light'],[360,'light'],[390,'dark'],[430,'dark']]) {
      await page.setViewportSize({width,height:844});
      await page.emulateMedia({colorScheme:theme});
      for (const [route,heading] of [['dashboard','Overview'],['map','Fleet Map'],['shipments','Shipments'],
        ['events','Event history'],['proofs','Proof records'],['devices','Devices'],['settings','Company settings']]) {
        await navigate(page,route,heading);
        await overflow();
        if (route === 'devices') {
          const reading = page.locator('.ux-device-table .fleet-reading').first();
          await reading.waitFor();
          assert.match(await reading.evaluate(cell => getComputedStyle(cell).gridTemplateColumns), /^\d+(?:\.\d+)?px$/);
        }
        if (['shipments','events','proofs','devices'].includes(route)) {
          const filters = page.getByRole('button',{name:/^Filters & sort/});
          await filters.press('Enter');
          assert.equal(await filters.getAttribute('aria-expanded'),'true');
          assert.ok(await filters.evaluate(button => button === document.activeElement));
          await overflow();
          await filters.press('Enter');
          assert.equal(await filters.getAttribute('aria-expanded'),'false');
        }
      }
    }

    await navigate(page,'events','Event history');
    const rows = page.locator('.event-register li');
    await rows.first().waitFor();
    assert.equal(await rows.count(),3);
    const warning = rows.filter({hasText:'Warnings'});
    await warning.getByText('Shipment · '+first.name,{exact:true}).waitFor();
    await warning.getByText('Linked Integritas · TEST_ONLY',{exact:true}).waitFor();
    await rows.filter({hasText:'Device observations'}).getByText('Shipment · '+second.name,{exact:true}).waitFor();
    await page.getByRole('button',{name:/^Filters & sort/}).press('Enter');
    await page.getByLabel('Event category').selectOption('decision');
    assert.equal(await rows.count(),1);
    await rows.getByText('Shipment · '+second.name,{exact:true}).waitFor();
    await rows.getByRole('button',{name:'Open on Fleet Map'}).press('Enter');
    await page.locator('#fleet-inspector-heading').getByText(second.name,{exact:true}).waitFor();
    await page.getByRole('link',{name:'Return to Events',exact:true}).first().click();
    assert.equal(await page.getByLabel('Event category').inputValue(),'decision');
    await page.waitForFunction(() => document.activeElement.textContent.trim() === 'Open on Fleet Map');
    await page.locator('#server-search').fill('absent text');
    await page.getByText('No matching events',{exact:true}).waitFor();
    await page.locator('#server-search').clear();
    await page.getByRole('button',{name:/^Filters & sort/}).press('Enter');

    await navigate(page,'shipments','Shipments');
    await page.locator('.shipment-registry-record').filter({hasText:first.name})
      .getByRole('button',{name:'Open on Fleet Map'}).press('Enter');
    await page.locator('#fleet-inspector-heading').getByText(first.name,{exact:true}).waitFor();
    await page.getByRole('button',{name:'Route',exact:true}).press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id),'fleet-route-heading');
    await page.getByRole('button',{name:'Edit route',exact:true}).press('Enter');
    await page.getByRole('button',{name:'Review route actions'}).press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id),'planner-review');
    await overflow();
  } finally { await context.close(); }
});
