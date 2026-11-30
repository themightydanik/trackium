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
function source(options = {}) {
  return {customer:true,sessionId:'ops-fixture-session',accountId,fleet:[shipment],...options};
}

const evidence = [
  {checkpoint_id:checkpoints[0].id,step:'arrival',decision_id:accept.id,report_id:arrival.id,occurred_at:stamp},
  {checkpoint_id:checkpoints[0].id,step:'departure',decision_id:randomUUID(),report_id:randomUUID(),occurred_at:stamp},
  {checkpoint_id:checkpoints[1].id,step:'arrival',decision_id:randomUUID(),report_id:randomUUID(),occurred_at:stamp},
  {checkpoint_id:checkpoints[1].id,step:'handoff',decision_id:randomUUID(),report_id:randomUUID(),occurred_at:stamp}
];
const summary = {...{cargo_status:'active',cargo_sequence:'7',operational_version:4,archived:false,closure:null},
  accepted_evidence:evidence,unmet_conditions:[],standard_prerequisites_met:false,
  checkpoint_visit_basis:'incomplete',telemetry_corroborated:false};
const missingHandoff = {code:'missing_accepted_step',checkpoint_id:checkpoints[1].id,step:'handoff'};
const closureFor = (body, facts) => ({...facts,...body,cargo_status:'completed',cargo_sequence:'9',
  actor_account_id:accountId,actor_role:'owner',completed_at:stamp,cargo_event_ids:[randomUUID(),randomUUID()]});
const panelFor = page => page.getByRole('region',{name:'Shipment completion',exact:true});
async function openShipment(page, filter) {
  await openFleetExplorer(page);
  if (filter) await page.locator('#fleet-filter').selectOption(filter);
  await page.locator('[data-fleet-shipment="'+shipment.id+'"]').click();
  const panel = panelFor(page);
  await panel.waitFor();
  return panel;
}
async function prepare(page, method, reason, category) {
  const panel = panelFor(page);
  const title = method.charAt(0).toUpperCase()+method.slice(1)+' completion';
  await panel.getByRole('button',{name:title,exact:true}).press('Enter');
  const dialog = page.getByRole('dialog',{name:title});
  if (category) await dialog.getByLabel('Exception category').selectOption(category);
  if (reason) await dialog.getByLabel('Operator reason').fill(reason);
  await dialog.getByRole('button',{name:'Review '+method+' completion'}).click();
  return dialog;
}

test('completion submits both versions, refreshes conflicts, and retries an uncertain request exactly',async () => {
  await start();
  try {
    const writes = [];
    let current = summary, receipt, activityReads = 0;
    const fixtureSource = source({operations:()=>{ activityReads++;return {body:history}; },
      completion:(_path,method,body) => {
        if (method === 'GET') return {body:current};
        writes.push(body);
        if (writes.length === 1) {
          current = {...summary,cargo_sequence:'8'};
          return {status:409,body:{error:'Shipment or operational version changed'}};
        }
        if (writes.length === 2) return {abort:true};
        receipt = closureFor(body,current);
        current = {...current,cargo_status:'completed',cargo_sequence:'9',closure:receipt};
        return {body:{closure:receipt,replayed:true}};
      }});
    const {page,context} = await fixturePage(1440,'light',fixtureSource);
    try {
      const panel = await openShipment(page);
      const map = page.locator('#workspace-map .leaflet-map-pane');
      await map.evaluate(el=>{window.completionMap=[el,el.style.transform]});
      let dialog = await prepare(page,'manual','Warehouse staff confirmed the handoff.');
      await dialog.getByText('Operator reason · Warehouse staff confirmed the handoff.').waitFor();
      await dialog.getByRole('button',{name:'Confirm manual completion'}).click();
      await panel.getByText(/completion eligibility changed/).waitFor();
      assert.equal(writes.length,1);
      assert.equal(writes[0].expected_cargo_sequence,'7');
      assert.equal(writes[0].expected_operational_version,4);
      await panel.getByRole('button',{name:'Manual completion',exact:true}).waitFor();
      assert.ok(activityReads > 1);
      assert.equal(await panel.getByRole('button',{name:'Retry original completion'}).count(),0);
      dialog = await prepare(page,'manual','Confirmed again after review.');
      await dialog.getByRole('button',{name:'Confirm manual completion'}).click();
      await panel.getByText('Completion outcome is unknown.').waitFor();
      assert.equal(await panel.getByText('Manual closure receipt').count(),0);
      await panel.getByRole('button',{name:'Retry original completion'}).click();
      await panel.getByText('Manual closure receipt').waitFor();
      await panel.getByText('Shipment completion confirmed by the Gateway.').waitFor();
      assert.notEqual(writes[0].request_id,writes[1].request_id);
      assert.deepEqual(writes[1],writes[2]);
      assert.equal(writes[2].expected_cargo_sequence,'8');
      await panel.getByText('No independent telemetry corroboration recorded').waitFor();
      assert.ok(await map.evaluate(el=>el===window.completionMap[0] && el.style.transform===window.completionMap[1]));
      if (process.env.TRACKIUM_COMPLETION_SCREENSHOTS) {
        await page.evaluate(()=>scrollTo(0,0));
        await page.screenshot({path:join(process.env.TRACKIUM_COMPLETION_SCREENSHOTS,'manual-receipt-1440-light.png'),fullPage:true});
      }
    } finally { await context.close(); }
  } finally { await stop(); }
});

test('readiness, exception categories, role boundaries and narrow layouts',async () => {
  await start();
  try {
    for (const [role,width,theme,conditions] of [
      ['owner',1440,'light',[missingHandoff,{code:'open_issues',count:1}]],
      ['owner',1440,'dark',[missingHandoff,{code:'open_issues',count:1}]],
      ['admin',390,'dark',[{code:'pending_reports',count:1}]],
      ['dispatcher',320,'light',[missingHandoff]],
      ['viewer',390,'light',[]],
      ['disabled',320,'dark',[]]
    ]) {
      const viewer = role === 'viewer', disabled = role === 'disabled';
      const projection = {...summary,standard_prerequisites_met:role === 'dispatcher',
        checkpoint_visit_basis:role === 'dispatcher' ? 'synthetic' : 'incomplete',
        unmet_conditions:conditions,accepted_evidence:conditions.includes(missingHandoff) ? evidence.slice(0,3) : evidence};
      const receipt = {method:'exceptional',completed_at:stamp,exception_category:'unresolved_incident',telemetry_corroborated:false};
      const writes = [];
      let confirmed;
      const {page,context} = await fixturePage(width,theme,source({role:disabled ? 'owner' : role,
        operations:()=>({body:history}),completion:(_path,method,body)=>{
          if (method === 'POST') {
            writes.push(body);
            confirmed = closureFor(body,projection);
            return {status:201,body:{closure:confirmed,replayed:false}};
          }
          return disabled ? {status:404,body:{error:'not found'}} : viewer ?
            {body:{cargo_status:'completed',archived:true,closure:receipt}} :
            {body:confirmed ? {...projection,cargo_status:'completed',cargo_sequence:'9',closure:confirmed} : projection};
        }}));
      try {
        const panel = await openShipment(page);
        if (disabled) {
          await panel.getByText(/Completion summary is unavailable/).waitFor();
          assert.equal(await panel.getByRole('button',{name:'Manual completion'}).count(),0);
        } else if (viewer) {
          await panel.getByText('Exceptional closure receipt').waitFor();
          assert.equal(await panel.getByText('Current operational evidence').count(),0);
          assert.equal(await page.getByRole('region',{name:'Operational Activity'}).count(),0);
        } else {
          await panel.getByText(/Cargo checkpoint visits ·/).waitFor();
          assert.equal(await panel.getByRole('button',{name:'Manual completion'}).count(),0);
          assert.equal(await panel.getByRole('button',{name:'Standard completion',exact:true}).count(),role === 'dispatcher' ? 1 : 0);
          assert.equal(await panel.getByRole('button',{name:'Exceptional completion',exact:true}).count(),role === 'dispatcher' ? 0 : 1);
          if (role === 'dispatcher') {
            const dialog = await prepare(page,'standard');
            await dialog.getByRole('button',{name:'Confirm standard completion'}).waitFor();
          } else {
            await panel.getByRole('button',{name:'Exceptional completion'}).press('Enter');
            const dialog = page.getByRole('dialog',{name:'Exceptional completion'});
            const options = await dialog.getByLabel('Exception category').locator('option').evaluateAll(items=>items.map(o=>o.value));
            assert.deepEqual(options,['','checkpoint_visits_unconfirmed',...(role === 'owner' ? ['handoff_unconfirmed'] : []),'unresolved_incident']);
            await dialog.getByLabel('Exception category').selectOption('unresolved_incident');
            await dialog.getByRole('button',{name:'Review exceptional completion'}).click();
            assert.equal(await dialog.getByRole('button',{name:'Confirm exceptional completion'}).count(),0);
            await dialog.getByLabel('Operator reason').fill('Authorized closure with outstanding issues.');
            await dialog.getByRole('button',{name:'Review exceptional completion'}).click();
            await dialog.getByRole('checkbox',{name:/does not independently verify/}).waitFor();
          }
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
          if (process.env.TRACKIUM_COMPLETION_SCREENSHOTS)
            await page.locator('#detail-dialog').screenshot({path:join(process.env.TRACKIUM_COMPLETION_SCREENSHOTS,'completion-'+width+'-'+theme+'.png')});
          if (role !== 'dispatcher') {
            await page.getByRole('dialog',{name:'Exceptional completion'})
              .getByRole('button',{name:'Confirm exceptional completion'}).click();
            assert.equal(writes.length,0);
          }
          await page.keyboard.press('Escape');
          await panel.getByRole('button',{name:role === 'dispatcher' ? 'Standard completion' : 'Exceptional completion'}).evaluate(el=>{
            if (document.activeElement !== el) throw Error('Completion dialog did not restore focus');
          });
        }
        assert.equal(writes.length,0);
        if (role === 'admin') {
          const dialog = await prepare(page,'exceptional','Manager approved closure after review.','unresolved_incident');
          await dialog.getByRole('checkbox',{name:/does not independently verify/}).check();
          await dialog.getByRole('button',{name:'Confirm exceptional completion'}).click();
          await panel.getByText('Exceptional closure receipt').waitFor();
          assert.equal(writes.length,1);
          assert.equal(writes[0].exception_category,'unresolved_incident');
          assert.equal(writes[0].reason,'Manager approved closure after review.');
        }
      } finally { await context.close(); }
    }
  } finally { await stop(); }
});

test('accepted decision invalidation and terminal disposition use both versions',async () => {
  await start();
  try {
    for (const archived of [false,true]) {
      const status = archived ? 'completed' : 'active';
      const currentReceipt = archived ? closureFor({method:'exceptional',exception_category:'unresolved_incident',
        expected_operational_version:4,reason:'Approved before incident review'},summary) : null;
      let facts = {...summary,cargo_status:status,closure:currentReceipt,archived};
      let opsState = history;
      let command;
      const {page,context} = await fixturePage(390,'light',source({
        fleet:[{...shipment,status,archived_at:archived ? stamp : null}],
        completion:()=>({body:facts}),operations:(_path,method,body)=>{
          if (method === 'GET') return {body:opsState};
          command = body;
          const added = sample(body.kind,archived ? 'resolved' : 'invalidated',5,
            {report_id:body.report_id,expected_cargo_sequence:body.expected_cargo_sequence});
          facts = {...facts,operational_version:5,...(!archived && {accepted_evidence:[],unmet_conditions:[missingHandoff]})};
          opsState = {version:5,next_after:null,events:[...history.events,added],projection:archived ?
            {...projection,open_issues:0} : {...projection,checkpoints:{},requires_review:{[checkpoints[0].id]:{arrival:evidence[0]}}}};
          return {body:{event:added,version:5,outcome:added.outcome,projection:opsState.projection,replayed:false}};
        }}));
      try {
        const panel = await openShipment(page,archived ? 'archived' : undefined);
        const activity = page.getByRole('region',{name:'Operational Activity'});
        const action = archived ? 'Resolve issue' : 'Invalidate accepted decision';
        await activity.getByRole('button',{name:action,exact:true}).click();
        const dialog = page.getByRole('dialog',{name:action});
        if (!archived) {
          await dialog.getByText(/Dependent accepted steps will require review/).waitFor();
          await dialog.getByLabel('Note',{exact:false}).fill('Corrected checkpoint identity.');
        }
        await dialog.getByRole('button',{name:action,exact:true}).click();
        if (archived) {
          await page.getByText('Operational history',{exact:true}).click();
          await page.getByText('Historical disposition').first().waitFor();
        } else {
          await page.getByRole('list',{name:'Checkpoint operational progress'}).getByText('Requires review',{exact:true}).waitFor();
        }
        assert.equal(command.expected_version,4);
        assert.equal(command.expected_cargo_sequence,'7');
        assert.equal(command.report_id,archived ? issue.id : accept.id);
        assert.equal(command.kind,archived ? 'review' : 'invalidate');
        assert.equal(command.decision,archived ? 'resolve' : undefined);
        if (archived) {
          await panel.getByText('Operator reason · Approved before incident review').waitFor();
          assert.equal(await activity.getByRole('button',{name:'Accept report'}).count(),0);
        } else assert.equal(await panel.getByRole('button',{name:'Manual completion'}).count(),0);
      } finally { await context.close(); }
    }
  } finally { await stop(); }
});


test('completion discards tenant context and closes an expired session',async () => {
  await start();
  try {
    for (const expire of [false,true]) {
      let writes = 0;
      const fixtureSource = source({operations:()=>({body:history}),
        completion:(_path,method)=>{
          if (method === 'POST') {
            writes++;
            return {status:401,body:{error:'Session expired'}};
          }
          return {body:summary};
        }});
      const {page,context} = await fixturePage(390,'dark',fixtureSource);
      try {
        const panel = await openShipment(page);
        const dialog = await prepare(page,'manual','Reviewed receipt.');
        if (expire) {
          await dialog.getByRole('button',{name:'Confirm manual completion'}).click();
          await page.getByText(/Session expired or revoked/).first().waitFor();
        } else {
          fixtureSource.tenant = 'another-company';
          fixtureSource.sessionId = 'another-session';
          await page.evaluate(()=>window.TrackiumResume());
          await page.getByText(/Browser session changed/).first().waitFor();
        }
        assert.equal(await dialog.isVisible(),false);
        assert.equal(await panel.count(),0);
        assert.equal(writes,expire ? 1 : 0);
      } finally { await context.close(); }
    }
  } finally { await stop(); }
});
