const assert = require('node:assert/strict');
const {join} = require('node:path');
const test = require('node:test');
const {start,stop,fixturePage,openFleetExplorer} = require('./fixture.cjs');

test('address search failure and unconfigured modes preserve map picking at desktop and mobile widths', async () => {
  await start();
  try {
    for (const [width,theme,status] of [[1440,'light',503],[1440,'dark',429],[390,'dark',200],[320,'light',0]]) {
      const requests = [];
      const source = {customer:true, ...(status && {geocode(input) {
        requests.push(input);
        return {status,body:status===200 ? {results:[]} : {error:'Test failure'}};
      }})};
      const {page,context} = await fixturePage(width,theme,source);
      try {
        await openFleetExplorer(page);
        await page.getByRole('button',{name:'+ New shipment',exact:true}).click();
        const origin = page.getByRole('group',{name:'Origin'});
        if (status) {
          const input = origin.getByRole('textbox',{name:'Enter address or place'});
          await input.fill('Київ, Хрещатик, 22');
          await input.press('Enter');
          await origin.getByText(status===429 ? /Search limit reached/ : status===503 ? /temporarily unavailable/ : /No matching addresses/).waitFor();
          assert.deepEqual(requests,[{query:'Київ, Хрещатик, 22'}]);
        } else {
          await page.getByText(/Address search is unavailable/).waitFor();
        }
        if (process.env.TRACKIUM_GEOCODING_SCREENSHOTS)
          await page.screenshot({path:join(process.env.TRACKIUM_GEOCODING_SCREENSHOTS,'address-'+width+'-'+theme+'.png'),fullPage:true});
        await origin.getByRole('button',{name:'Pick on map'}).click();
        await page.locator('#workspace-map').press('Enter');
        await origin.getByText(status ? 'Marker moved. Previous address cleared.' : 'Location set',
          {exact:true}).waitFor();
        // The pin has coordinates, and the unresolved address no longer identifies it.
        for (const axis of ['latitude','longitude'])
          assert.match(await origin.locator('[data-planner-coordinate="' + axis + '"]').inputValue(), /^-?\d+\.\d{6}$/);
        assert.equal(await origin.locator('[data-planner-name]').inputValue(),'');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
        assert.deepEqual(source.errors || [],[]);
      } finally { await context.close(); }
    }
  } finally { await stop(); }
});
