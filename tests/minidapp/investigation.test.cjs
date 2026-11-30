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
