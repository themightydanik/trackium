const assert = require('node:assert/strict');
const { join } = require('node:path');
const { before, after, test } = require('node:test');
const { fixturePage, fixture, start, stop } = require('./fixture.cjs');

before(() => start());
after(() => stop());

const id = n => '11111111-1111-4111-8111-' + String(n).padStart(12,'0');
const shipment = (n,name,status,flags = {}) => ({...fixture.shipment,id:id(n),name,status,...flags});
const event = (n,shipmentId,eventType,eventTime) => ({...fixture.event,
  id:id(100+n),shipment_id:shipmentId,event_type:eventType,event_time:eventTime});
const earlier = '2026-11-28T12:00:00.000Z';
const latest = '2026-11-29T12:00:00.000Z';
const fleet = [
  shipment(5,'River transfer','completed',{route_violation:true}),
  shipment(4,'Depot return','draft',{route_violation:true}),
  shipment(3,'Northline delivery','delivered',{temperature_violation:true}),
  shipment(2,'Cold-chain delivery','active',{temperature_violation:true,route_violation:true}),
  shipment(1,'Open transit','active')
];
const cargoEvents = {
  [id(4)]:[event(4,id(4),'route_deviation',earlier)],
  [id(5)]:[event(5,id(5),'route_deviation',earlier)],
  [id(3)]:[event(3,id(3),'temperature_violation',latest)],
  [id(2)]:[event(2,id(2),'temperature_violation',earlier)],
  [id(1)]:[event(1,id(999),'status_changed',latest),event(6,id(1),'status_changed',earlier)]
};
const session = {customer:true, sessionId:'dispatch-session',accountId:'dispatch-account'};
const snapshot = page => page.locator('.dispatch-overview');
async function overview(page) {
  await page.evaluate(() => { location.hash = '#dashboard'; });
  await snapshot(page).waitFor();
}
async function capture(page,name) {
  const dir = process.env.TRACKIUM_DISPATCH_SCREENSHOTS;
  if (dir) await page.screenshot({path:join(dir,name+'.png'),fullPage:true});
}

test('Overview counts only its bounded snapshot and ranks explicit Cargo alerts deterministically', async () => {
  for (const [width,theme] of [[1440,'light'], [390,'dark'], [320,'light']]) {
    const pageOfShipments = [...fleet, ...Array.from({length:20},(_, index) => shipment(10+index,'Loaded draft '+index,'draft'))];
    const source = {...session, fleet:pageOfShipments, cargoEvents};
    const {page,context} = await fixturePage(width,theme,source);
    try {
      assert.equal(await page.locator('#breadcrumb').innerText(),'Fleet Map');
      await overview(page);
      assert.equal(await page.locator('#workspace-map, .dispatch-map, meter').count(),0);
      const metrics = await page.locator('.dispatch-metrics > div').evaluateAll(rows =>
        Object.fromEntries(rows.map(row => [row.querySelector('dt').textContent,Number(row.querySelector('dd').textContent)])));
      assert.deepEqual(metrics,{'Loaded shipments':25,'Active · loaded snapshot':2,'Delivered · loaded snapshot':1,
        'Cargo alerts · loaded snapshot':4,'Cargo events · loaded records':6});
      const rows = page.locator('.dispatch-record');
      assert.deepEqual(await rows.locator('h3').allTextContents(),
        ['Cold-chain delivery','Northline delivery','Depot return','River transfer']);
      assert.match(await rows.nth(0).innerText(),/Temperature outside Cargo limits · Route deviation/);
      assert.match(await rows.nth(1).innerText(),/Cargo · Delivered/);
      assert.match(await rows.nth(2).innerText(),/Cargo · Draft/);
      assert.match(await rows.nth(3).innerText(),/Cargo · Completed/);
      assert.equal(await rows.nth(1).locator('time').getAttribute('datetime'),latest);
      await snapshot(page).getByText(/Partial shipment page/).waitFor();
      await snapshot(page).getByText(/up to 25 shipments and up to 50 Cargo events/).waitFor();
      assert.ok(Number.isFinite(Date.parse(await page.locator('.dispatch-scope time').getAttribute('datetime'))));
      const recent = page.locator('.dispatch-feed li');
      assert.equal(await recent.count(),5);
      assert.match(await recent.first().innerText(),/Shipment unavailable in this snapshot/);
      assert.equal(await recent.first().getByRole('button').count(),0);
      assert.match(await recent.nth(1).innerText(),/Northline delivery[\s\S]*synthetic/i);
      assert.equal(await snapshot(page).getByRole('link',{name:'Open Events'}).getAttribute('href'),'#events');
      assert.doesNotMatch(await snapshot(page).innerText(),/Arrived|Planned|Operational issues|Pending reviews/);
      assert.ok(source.requests.every(path => !/operations|completion|evidence-timeline/.test(path)));
      await capture(page,'overview-'+width+'-'+theme);
      const action = rows.first().getByRole('button',{name:'Open on Fleet Map'});
      await action.focus();
      assert.ok(await action.evaluate(node=>node===document.activeElement));
      await page.evaluate(() => {document.documentElement.style.fontSize='200%';});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    } finally { await context.close(); }
  }
});

test('Viewer/demo scope, empty states, and snapshot freshness do not imply complete coverage', async () => {
  for (const options of [{role:'viewer',fleet:[fleet.at(-1)]},{pilot:true,empty:true}]) {
    const source = {...session,singlePage:true,...options};
    const {page,context} = await fixturePage(390,'dark',source);
    try {
      await overview(page);
      await snapshot(page).getByText(/No further shipment page reported/).waitFor();
      await snapshot(page).getByText('No Cargo attention flags in the loaded snapshot.',{exact:true}).waitFor();
      await snapshot(page).getByText('No Cargo events loaded in this snapshot.',{exact:true}).waitFor();
      if (options.empty) {
        await snapshot(page).getByText(/Demo workspace/).waitFor();
        await snapshot(page).getByText('No shipments loaded in this snapshot.',{exact:true}).waitFor();
      }
      assert.equal(await snapshot(page).getByRole('button',{name:/Edit|Review|Proof|Resolve/}).count(),0);
      const html = await page.evaluate(() => TrackiumServerView.render('dashboard',{
        session:{customer:true, role:'viewer'}, data:{workspaceRoute:'dashboard',shipments:[], events:[]},
        pages:{shipments:{next:null}}, updated:null
      }));
      assert.match(html,/Refresh time unavailable/);
      assert.doesNotMatch(html,/<time datetime=/);
    } finally { await context.close(); }
  }
});

test('Overview opens an authorized off-page Shipment and clears on organization change', async () => {
  const offPage = fleet[3];
  const source = {...session, fleet, cargoEvents,pinnedShipment:offPage,observePage:async page => {
    await page.route('**/v1/shipments?*', route => new URL(route.request().url()).searchParams.has('view')
      ? route.fulfill({json:{shipments:[fleet.at(-1)],next_cursor:'more'}}) : route.fallback());
  }};
  const {page,context} = await fixturePage(1440,'light',source);
  try {
    await overview(page);
    await page.locator('.dispatch-record').filter({hasText:offPage.name}).getByRole('button',{name:'Open on Fleet Map'}).click();
    await page.locator('#fleet-inspector-heading').getByText(offPage.name,{exact:true}).waitFor();
    await overview(page);
    source.tenant = 'different-company';
    source.sessionId = 'different-session';
    await page.evaluate(() => window.TrackiumResume());
    await page.locator('.connection-state').waitFor();
    assert.equal(await snapshot(page).count(),0);
    assert.equal(await page.getByText(offPage.name,{exact:true}).count(),0);
  } finally { await context.close(); }
});

test('Overview flags an old snapshot during refresh and clears unavailable data', async () => {
  const source = {...session, fleet:[fleet[0]], singlePage:true};
  const {page,context} = await fixturePage(1440,'light',source);
  let release;
  try {
    await overview(page);
    const timestamp = page.locator('.dispatch-scope time');
    const before = await timestamp.getAttribute('datetime');
    const delayed = new Promise(resolve => { release = resolve; });
    await page.route('**/v1/session', async route => {
      await delayed;
      await route.fallback();
    });
    await page.evaluate(() => {
      window.realNow = Date.now;
      Date.now = () => window.realNow() + 360000;
    });
    await page.getByRole('button',{name:'Refresh',exact:true}).click();
    await snapshot(page).getByText('Stale snapshot. Refresh to check for changes.',{exact:true}).waitFor();
    assert.equal(await timestamp.getAttribute('datetime'),before);
    await page.evaluate(() => { Date.now = window.realNow; });
    release();
    await page.locator('#dispatch-freshness').waitFor({state:'hidden'});
    source.phase = 503;
    await page.evaluate(() => window.TrackiumResume());
    await page.locator('.connection-state').getByText(/Unavailable · loaded data cleared/).waitFor();
    assert.equal(await snapshot(page).count(),0);
  } finally {
    release?.();
    await context.close();
  }
});
