const assert = require('node:assert/strict');
const test = require('node:test');
const {join} = require('node:path');
const {readFileSync} = require('node:fs');
const {fixturePage,fixture,start,stop,openFleetExplorer} = require('./fixture.cjs');

test('pilot workspace keeps observations separate and supports test verification and revocation', async () => {
  await start();
  try {
    const regional = process.env.TRACKIUM_B4_ROUTES &&
      JSON.parse(readFileSync(process.env.TRACKIUM_B4_ROUTES,'utf8'));
    const route = regional?.routes.find(r=>r.from==='Kyiv' && r.to==='Zhytomyr' && r.profile==='auto');
    const points = [{latitude:50.4504,longitude:30.5236,name:'Kyiv'},
      {latitude:50.2547,longitude:28.6587,name:'Zhytomyr'}];
    for (const [width,theme] of [[1440,'light'],[1440,'dark'],[390,'dark'],[320,'light']]) {
      const source = {customer:true,role:'owner',pilot:true,integritas:true,visual:true,bindingActive:true,
        registry:{...fixture.registry,identity_kind:'physical',mode:'real',label:'Isolated pilot tracker'},
        physicalLocation:null,physicalHistory:[],
        ...(route && {fleet:[{...fixture.shipment,name:'Kyiv to Zhytomyr · local fixture',route:points,checkpoints:points}],
          road:{id:'local-b4-road',state:'active',version:1,stops:points,
            calculation:{profile:'auto',graph:{id:regional.graph_id,engine_version:regional.engine,osm_snapshot:'2026-11-24'},
              route:{geometry_format:'polyline6',distance_m:Math.round(route.distance_km*1000),
                estimated_duration_s:route.duration_s,legs:[{shape:route.shape}]}}}})};
      const {page,context} = await fixturePage(width,theme,source);
      const capture = name => process.env.TRACKIUM_B4_SCREENSHOTS && page.screenshot({
        path:join(process.env.TRACKIUM_B4_SCREENSHOTS,name+'-'+width+'-'+theme+'.png'),fullPage:true
      });
      try {
        await openFleetExplorer(page);
        await page.locator('.fleet-manifest-list button').first().click();
        if (width <= 390 && await page.locator('#fleet-toggle-inspector').getAttribute('aria-expanded') === 'false')
          await page.locator('#fleet-toggle-inspector').click();
        await page.getByText('No verified physical GPS observations yet',{exact:true}).waitFor();
        assert.equal(await page.locator('.ux-device-position').count(),0);
        if (route) {
          await page.locator('.fleet-road-line').waitFor({state:'attached'});
          await capture('regional-route');
        }
        await page.evaluate(()=>location.hash='devices');
        await page.getByText('Physical tracker access',{exact:true}).waitFor();
        await capture('devices');
        page.once('dialog',dialog=>dialog.accept());
        await page.getByRole('button',{name:'Revoke tracker binding'}).click();
        await page.getByRole('heading',{name:'Tracker binding revoked'}).waitFor();
        await page.keyboard.press('Escape');
        await page.getByText('No active tracker binding.',{exact:true}).waitFor();
        await page.evaluate(()=>location.hash='proofs');
        await page.getByRole('heading',{name:'Integritas · TEST_ONLY'}).waitFor();
        await capture('proof');
        await page.getByRole('button',{name:'Recheck test evidence'}).click();
        await page.getByText('Local test evidence checked',{exact:true}).waitFor();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      } finally { await context.close(); }
    }
  } finally { await stop(); }
});
