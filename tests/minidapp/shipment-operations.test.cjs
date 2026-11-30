const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const test = require('node:test');
const { fixturePage,fixture,start,stop,openFleetExplorer } = require('./fixture.cjs');

const accountId = 'a1111111-1111-4111-8111-111111111111';
const otherAccount = 'a2222222-2222-4222-8222-222222222222';
const checkpoints = fixture.shipment.route.map((point,index)=>({...point,id:
  'e1111111-1111-4111-8111-' + String(index+1).padStart(12,'0')}));
const shipment = {...fixture.shipment,name:'Dnieper delivery · test shipment',checkpoints};
const stamp = '2026-11-29T08:20:00.000Z';
function sample(kind, outcome, version, extra = {}) {
  return {id:randomUUID(),kind,outcome,version,source:'MANUAL_USER',actor_account_id:otherAccount,
    actor_role:'dispatcher',reason:'checkpoint_activity',occurred_at:stamp,received_at:stamp,review_flags:[],...extra};
}
const arrival = sample('arrival','pending_review',1,{checkpoint:checkpoints[0]});
const issue = sample('issue','pending_review',2,{reason:'delay',note:'Receiving dock is occupied.'});
const accept = sample('review','accepted',3,{actor_account_id:accountId,actor_role:'owner',report_id:arrival.id,checkpoint:checkpoints[0]});
const unresolved = sample('departure','pending_review',4,{checkpoint:checkpoints[0],review_flags:['late_report']});
const projection = {checkpoints:{[checkpoints[0].id]:{arrival:{occurred_at:stamp,report_id:arrival.id,decision_id:accept.id}}},
  pending_reports:2,open_issues:1};
const history = {version:4,projection,events:[arrival,issue,accept,unresolved],next_after:null};
async function select(page, archived = false) {
  await openFleetExplorer(page);
  if (archived) await page.locator('#fleet-filter').selectOption('archived');
  await page.locator('[data-fleet-shipment="'+shipment.id+'"]').click();
  const panel = page.getByRole('region',{name:'Operational Activity'});
  await panel.waitFor();
  return panel;
}
function source(options = {}) {
  return {customer:true,sessionId:'ops-fixture-session',accountId,fleet:[shipment],...options};
}

test('Fleet Inspector submits exact operational retries, refreshes a conflict and expires the session',async () => {
  await start();
  try {
    const payloads = [];
    let historyState = {version:0,projection:{checkpoints:{},pending_reports:0,open_issues:0},events:[],next_after:null};
    const fixtureSource = source({operations:(_path,method,command) => {
      if (method === 'GET') return {body:historyState};
      payloads.push(command);
      if (payloads.length === 1) return {abort:true};
      if (payloads.length === 2) {
        historyState = {version:1,projection:{checkpoints:{},pending_reports:1,open_issues:0},events:[arrival],next_after:null};
        return {body:{event:arrival,version:1,outcome:'pending_review',projection:historyState.projection,replayed:true}};
      }
      if (payloads.length === 3) {
        historyState = {version:3,projection:{...projection,pending_reports:1},events:[arrival,issue,accept],next_after:null};
        return {status:409,body:{error:'Operational version changed'}};
      }
      return {status:401,body:{error:'Session expired'}};
    }});
    const {page,context} = await fixturePage(1440,'light',fixtureSource);
    try {
      const panel = await select(page);
      await panel.getByText('No operational reports yet.').waitFor();
      const map = page.locator('#workspace-map .leaflet-map-pane');
      await map.evaluate(el => { window.opsMap = [el,el.style.transform]; });
      await panel.getByRole('button',{name:'Report arrival'}).press('Enter');
      const dialog = page.getByRole('dialog',{name:'Report arrival'});
      await dialog.getByLabel('Checkpoint',{exact:true}).selectOption(checkpoints[0].id);
      await dialog.getByRole('button',{name:'Submit report'}).click();
      await panel.getByText(/unknown outcome/).waitFor();
      assert.equal(await panel.getByRole('button',{name:'Report arrival'}).count(),0);
      await panel.getByRole('button',{name:'Retry original command'}).click();
      await panel.getByText('Report submitted. Pending review.').waitFor();
      await panel.getByText('Arrival · Pending review',{exact:false}).waitFor();
      assert.deepEqual(payloads[0],payloads[1]);
      assert.deepEqual(Object.keys(payloads[0]).sort(),
        ['checkpoint_id','expected_version','kind','occurred_at','reason','request_id']);
      assert.equal(payloads[0].checkpoint_id,checkpoints[0].id);
      assert.equal(payloads[0].expected_version,0);
      await panel.getByRole('button',{name:'Accept report'}).click();
      await page.getByRole('dialog',{name:'Accept report'}).getByRole('button',{name:'Accept report'}).click();
      await panel.getByText(/Review the refreshed activity/).waitFor();
      await page.getByRole('list',{name:'Checkpoint operational progress'}).getByText('Arrival accepted',{exact:true}).waitFor();
      assert.equal(payloads.length,3);
      assert.equal(payloads[2].kind,'review');
      assert.equal(payloads[2].decision,'accept');
      assert.equal(payloads[2].report_id,arrival.id);
      assert.equal(payloads[2].expected_version,1);
      assert.equal(await panel.getByRole('button',{name:'Retry original command'}).count(),0);
      assert.ok(await map.evaluate(el=>el===window.opsMap[0] && el.style.transform===window.opsMap[1]));
      await page.getByText('Operational history',{exact:true}).click();
      assert.equal(await page.getByText('Manual — User',{exact:false}).count(),3);
      assert.equal(await panel.getByText(/GPS|verified|proof/i).count(),0);
      await panel.getByRole('button',{name:'Report issue'}).click();
      await page.getByRole('dialog',{name:'Report issue'}).getByRole('button',{name:'Submit report'}).click();
      await page.getByText(/Session expired or revoked/).first().waitFor();
      assert.equal(await panel.count(),0);
      assert.equal(payloads.length,4);
    } finally { await context.close(); }
  } finally { await stop(); }
});

test('Fleet Inspector operational history respects roles, archive and tenant switching',async () => {
  await start();
  try {
    for (const [role,status,width,theme] of [
      ['owner','active',1440,'light'],['admin','active',1440,'dark'],
      ['owner','active',390,'light'],['admin','active',320,'dark'],
      ['dispatcher','active',390,'dark'],['owner','archived',390,'light'],
      ['viewer','active',390,'light'],['owner','disabled',390,'dark']
    ]) {
      const archived = status === 'archived';
      let writes = 0;
      const fixtureSource = source({role,fleet:[archived ? {...shipment,status:'cancelled',archived_at:stamp} : shipment],
        operations:(_path,method) => {
          if (method === 'POST') writes++;
          return status === 'disabled' ? {status:404,body:{error:'not found'}} : {body:history};
        }});
      const {page,context} = await fixturePage(width,theme,fixtureSource);
      try {
        if (role === 'viewer') {
          await openFleetExplorer(page);
          await page.locator('[data-fleet-shipment]').first().click();
          assert.equal(await page.getByRole('region',{name:'Operational Activity'}).count(),0);
          assert.equal(fixtureSource.requests.filter(p=>p.includes('/operations')).length,0);
          continue;
        }
        const panel = await select(page,archived);
        if (status === 'disabled') {
          await panel.getByText('Operational activity is unavailable for this shipment.').waitFor();
          assert.equal(await panel.getByRole('button',{name:'Report issue'}).count(),0);
          continue;
        }
        await panel.getByText('2 pending reports · 1 open issues').waitFor();
        await panel.getByText('Departure · Pending review · Requires attention',{exact:true}).waitFor();
        await page.getByRole('list',{name:'Checkpoint operational progress'}).getByText('Arrival accepted',{exact:true}).waitFor();
        assert.equal(await panel.getByRole('button',{name:'Report arrival'}).count(),archived ? 0 : 1);
        assert.equal(await panel.getByRole('button',{name:'Resolve issue'}).count(),archived || role === 'dispatcher' ? 0 : 1);
        assert.equal(await panel.getByRole('button',{name:'Confirm receipt'}).count(),0);
        await panel.scrollIntoViewIfNeeded();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
        if (process.env.TRACKIUM_OPERATIONS_SCREENSHOTS && !archived && role !== 'dispatcher') {
          await panel.locator('summary').first().click();
          await page.evaluate(()=>window.scrollTo(0,0));
          await page.screenshot({path:join(process.env.TRACKIUM_OPERATIONS_SCREENSHOTS,'workspace-'+width+'-'+theme+'.png'),fullPage:true});
        }
        assert.equal(writes,0);
        if (width === 1440 && theme === 'light') {
          fixtureSource.tenant = 'second-test-company';
          fixtureSource.sessionId = 'other-session';
          await panel.waitFor({state:'detached',timeout:25000});
          assert.equal(await page.getByText('Receiving dock is occupied.',{exact:false}).count(),0);
        }
      } finally { await context.close(); }
    }
  } finally { await stop(); }
});

test('Fleet Inspector confirms eligible receipts and resolves issues explicitly',async () => {
  await start();
  try {
    const claimed = sample('handoff','pending_review',1,{checkpoint:checkpoints[1]});
    const pendingIssue = sample('issue','pending_review',2,{reason:'delay'});
    const acceptedSteps = {[checkpoints[1].id]:{arrival:{occurred_at:stamp}}};
    let state = {version:2,projection:{checkpoints:acceptedSteps,open_issues:1,pending_reports:2},
      events:[claimed,pendingIssue],next_after:null};
    const commands = [];
    const {page,context} = await fixturePage(390,'dark',source({operations:(_path,method,input)=>{
      if (method === 'GET') return {body:state};
      commands.push(input);
      const isReceipt = input.kind === 'confirm_receipt';
      const event = sample(input.kind,isReceipt ? 'accepted' : 'resolved',state.version+1,
        {report_id:input.report_id,actor_account_id:accountId,actor_role:'owner'});
      state = {version:event.version,projection:{checkpoints:isReceipt ?
        {[checkpoints[1].id]:{...acceptedSteps[checkpoints[1].id],handoff:{occurred_at:stamp}}} :
        state.projection.checkpoints,open_issues:isReceipt ? 1 : 0,pending_reports:isReceipt ? 1 : 0},
      events:[...state.events,event],next_after:null};
      return {status:201,body:{event,version:event.version,projection:state.projection,outcome:event.outcome,replayed:false}};
    }}));
    try {
      const panel = await select(page);
      await panel.getByRole('button',{name:'Confirm receipt'}).click();
      await page.getByRole('dialog',{name:'Confirm receipt'}).getByRole('button',{name:'Confirm receipt'}).click();
      await page.getByRole('list',{name:'Checkpoint operational progress'}).getByText('Receipt confirmed',{exact:true}).waitFor();
      await panel.getByRole('button',{name:'Resolve issue'}).click();
      await page.getByRole('dialog',{name:'Resolve issue'}).getByRole('button',{name:'Resolve issue'}).click();
      await panel.getByText('0 pending reports · 0 open issues').waitFor();
      assert.deepEqual(commands.map(({kind,decision,report_id,expected_version})=>({kind,decision,report_id,expected_version})),[
        {kind:'confirm_receipt',decision:undefined,report_id:claimed.id,expected_version:2},
        {kind:'review',decision:'resolve',report_id:pendingIssue.id,expected_version:3}
      ]);
      assert.equal(await panel.getByRole('button',{name:'Confirm receipt'}).count(),0);
      assert.equal(await panel.getByRole('button',{name:'Resolve issue'}).count(),0);
    } finally { await context.close(); }
  } finally { await stop(); }
});
