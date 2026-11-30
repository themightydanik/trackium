const assert = require('node:assert/strict');
const { join } = require('node:path');
const { before, after, test } = require('node:test');
const { start, stop, fixturePage, fixture } = require('./fixture.cjs');

before(() => start());
after(() => stop());

const destinations = [
  ['dashboard', 'Overview'], ['map', 'Fleet Map'], ['shipments', 'Shipments'],
  ['events', 'Events'], ['proofs', 'Proofs'], ['devices', 'Devices'], ['settings', 'Settings']
];
const session = { customer:true, sessionId:'navigation-fixture', accountId:'navigation-account' };
async function navigate(page, route) {
  if (await page.locator('#menu-toggle').isVisible()) await page.locator('#menu-toggle').click();
  await page.locator('#navigation a[href="#' + route + '"]').click();
  await page.waitForFunction(value => document.querySelector('#navigation [aria-current="page"]')?.hash === '#' + value, route);
}
async function capture(page, name) {
  const folder = process.env.TRACKIUM_NAVIGATION_SCREENSHOTS;
  if (folder) await page.screenshot({path:join(folder, name + '.png')});
}

test('Lite landing, company context, all destinations, and Shipment entry points', async () => {
  const { page, context } = await fixturePage(1440, 'light', { ...session });
  try {
    assert.equal(await page.locator('#breadcrumb').innerText(), 'Fleet Map');
    assert.deepEqual(await page.locator('#navigation a span').allTextContents(), destinations.map(([, label]) => label));
    assert.equal(await page.locator('#lite-company-name').innerText(), 'Northline · browser fixture');
    assert.equal(await page.locator('#lite-company-role').innerText(), 'Owner · Customer workspace');
    for (const [route, label] of destinations) {
      await navigate(page, route);
      assert.equal(await page.locator('#breadcrumb').innerText(), label);
      assert.equal(await page.locator('#lite-company-name').innerText(), 'Northline · browser fixture');
    }
    await navigate(page, 'dashboard');
    await page.getByRole('link',{name:'Trackium Lite home'}).click();
    await page.waitForFunction(() => document.querySelector('#breadcrumb').textContent === 'Fleet Map');
    await navigate(page, 'dashboard');
    await page.locator('.dispatch-record').getByRole('button', {name:'Open on Fleet Map'}).click();
    await page.locator('#fleet-inspector-heading').getByText(fixture.shipment.name, {exact:true}).waitFor();
    await capture(page, 'fleet-1440-light');
    await navigate(page, 'shipments');
    await page.getByRole('button', {name:'Open on Fleet Map'}).first().click();
    await page.locator('#fleet-inspector-heading').getByText(fixture.shipment.name, {exact:true}).waitFor();
    await navigate(page, 'events');
    await navigate(page, 'map');
    await page.locator('#fleet-inspector-heading').getByText(fixture.shipment.name, {exact:true}).waitFor();
  } finally { await context.close(); }
});

test('mobile menu exposes active route and returns focus without horizontal overflow', async () => {
  for (const [width, theme] of [[390, 'dark'], [320, 'light']]) {
    const { page, context } = await fixturePage(width, theme, { ...session, pilot:true }, {reducedMotion:'reduce'});
    try {
      const toggle = page.getByRole('button', {name:'Open navigation'});
      await page.locator('#lite-company-role').getByText('Owner · Demo workspace').waitFor();
      assert.equal(await page.locator('#breadcrumb').innerText(), 'Fleet Map');
      await capture(page, 'fleet-' + width + '-' + theme);
      await toggle.focus();
      await page.keyboard.press('Enter');
      assert.equal(await page.locator('#navigation [aria-current="page"]').innerText(), 'Fleet Map');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'nav-close');
      assert.ok(await page.evaluate(() =>
        document.querySelector('#workspace-home [data-product-name]').getBoundingClientRect().right <=
        document.querySelector('#nav-close').getBoundingClientRect().left));
      assert.equal(await page.locator('#workspace-label').innerText(), 'Northline · browser fixture · Owner');
      await capture(page, 'menu-' + width + '-' + theme);
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'menu-toggle');
      await toggle.click();
      await page.locator('#navigation [aria-current="page"]').click();
      assert.equal(await page.evaluate(() => document.activeElement.id), 'menu-toggle');
      await page.evaluate(() => document.documentElement.style.fontSize = '200%');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await navigate(page, 'shipments');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    } finally { await context.close(); }
  }
});

test('role, company and expired sessions clear prior Shipment selection and private UI', async () => {
  const source = { ...session };
  const { page, context } = await fixturePage(1440, 'light', source);
  try {
    const row = page.locator('[data-fleet-shipment]').first();
    await row.click();
    await page.locator('#fleet-inspector-heading').getByText(fixture.shipment.name, {exact:true}).waitFor();
    source.role = 'viewer';
    await page.getByRole('button', { name:'Refresh', exact:true }).click();
    await page.locator('#lite-company-role').getByText('Viewer · Customer workspace').waitFor();
    await page.locator('#fleet-inspector-heading').getByText('Shipment Inspector', {exact:true}).waitFor();
    assert.equal(await page.getByRole('button', {name:'New shipment', exact:true}).count(), 0);
    assert.equal(await page.evaluate(() => Object.keys(sessionStorage).some(key => key.startsWith('trackium:fleet:'))), false);

    source.tenant = 'second-company';
    source.sessionId = 'second-session';
    source.companyName = 'Second company';
    await page.getByRole('button', {name:'Refresh', exact:true}).click();
    await page.locator('.connection-state').waitFor();
    assert.equal(await page.locator('#lite-company-context').isVisible(), false);
    assert.equal(await page.locator('#fleet-inspector').count(), 0);
    await page.evaluate(() => window.TrackiumResume());
    await page.locator('#lite-company-name').getByText('Second company', {exact:true}).waitFor();
    source.phase = 401;
    await page.getByRole('button', {name:'Refresh', exact:true}).click();
    await page.locator('.connection-state').getByText(/Session expired or revoked/).waitFor();
    assert.equal(await page.locator('#fleet-inspector').count(), 0);
  } finally { await context.close(); }
});

test('Registry opens authorized off-page Shipment and reports inaccessible target', async () => {
  const id = '55555555-5555-4555-8555-555555555555';
  const offPage = { ...fixture.shipment, id, name:'Synthetic second page' };
  let denied = false;
  const { page, context } = await fixturePage(1440, 'light', {
    ...session,
    observePage: async page => {
      await page.route('**/v1/shipments?*', route => page.url().endsWith('#shipments')
        ? route.fulfill({json:{shipments:[offPage],next_cursor:null}})
        : route.fallback());
      await page.route('**/v1/shipments/' + id, route => denied && page.url().endsWith('#map')
        ? route.fulfill({status:404,json:{error:'not found'}})
        : route.fallback());
    }
  });
  try {
    await navigate(page, 'shipments');
    const record = page.locator('.shipment-registry-record').filter({hasText:offPage.name});
    await record.getByRole('button',{name:'Open on Fleet Map'}).click();
    await page.locator('#fleet-inspector-heading').getByText(offPage.name,{exact:true}).waitFor();
    await navigate(page, 'events');
    await page.evaluate(() => window.TrackiumResume());
    await navigate(page, 'map');
    await page.locator('#fleet-inspector-heading').getByText(offPage.name,{exact:true}).waitFor();
    await navigate(page, 'shipments');
    await record.waitFor();
    denied = true;
    await record.getByRole('button',{name:'Open on Fleet Map'}).click();
    const notice = page.locator('#fleet-navigation-notice');
    await notice.getByText('Shipment unavailable or you no longer have access.').waitFor();
    assert.equal(await notice.getAttribute('role'), 'status');
    assert.equal(await page.locator('#fleet-inspector-heading').innerText(), 'Shipment Inspector');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'fleet-navigation-notice');
  } finally { await context.close(); }
});
