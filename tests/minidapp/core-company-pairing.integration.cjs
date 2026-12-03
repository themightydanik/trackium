const assert = require('node:assert/strict');
const test = require('node:test');
const { once } = require('node:events');
const { createServer } = require('node:https');
const { request } = require('node:http');
const { mkdtempSync, readFileSync, rmSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { execFileSync } = require('node:child_process');
const { createHash, X509Certificate } = require('node:crypto');
const { chromium } = require('playwright');

test('Lite owner pairs and revokes Core in Chromium at 360, 390 and 1440 px', { timeout: 75000 }, async t => {
  const { coreCompanyFixture, keyPair } = await import('../../services/gateway/test/helpers/core-company-fixture.js');
  const hostname = 'gateway.example.test';
  const directory = mkdtempSync(join(tmpdir(),'trackium-qr-'));
  t.after(() => rmSync(directory,{recursive:true,force:true}));
  const certPath = join(directory,'cert.pem'), keyPath = join(directory,'key.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN='+hostname,'-addext','subjectAltName=DNS:'+hostname,'-out',certPath,'-keyout',keyPath],
  {stdio:'ignore'});
  const cert = readFileSync(certPath);
  const pin = createHash('sha256')
    .update(new X509Certificate(cert).publicKey.export({format:'der',type:'spki'})).digest('base64');
  let fixture;
  const proxy = createServer({cert,key:readFileSync(keyPath)}, (req,res) => {
    const upstream = request({host:'127.0.0.1',port:fixture.port,path:req.url,method:req.method,
      headers:req.headers},response => {
      res.writeHead(response.statusCode,response.headers);
      response.pipe(res);
    });
    upstream.on('error', () => res.destroy());
    req.pipe(upstream);
  });
  proxy.listen(0,'127.0.0.1');
  await once(proxy,'listening');
  t.after(() => proxy.close());
  const origin = 'https://' + hostname + ':' + proxy.address().port;
  fixture = await coreCompanyFixture(t,origin);
  const tenant = await fixture.company('Northline Logistics');
  const owner = await fixture.customer(tenant,'owner');
  const otherTenant = await fixture.company('Southline Logistics');
  await fixture.customer(otherTenant,'owner',owner.account);
  const browser = await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args:['--no-sandbox','--no-proxy-server',
      '--host-resolver-rules=MAP ' + hostname + ' 127.0.0.1',
      '--ignore-certificate-errors-spki-list=' + pin]
  });
  t.after(() => browser.close());
  const screenshots = process.env.CORE_PAIRING_SCREENSHOTS;
  if (screenshots) mkdirSync(screenshots,{recursive:true});
  for (const width of [360,390,1440]) {
    const context = await browser.newContext({viewport:{width,height:width === 1440 ? 960 : 844}});
    await context.addCookies([{name:'trk_account',value:owner.raw,domain:hostname,path:'/v1/',
      secure:true,httpOnly:true,sameSite:'Strict'}]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog',dialog => dialog.accept());
    await page.goto(origin+'/app/#settings');
    const panel = page.getByRole('region',{name:'Connected Core devices'});
    const connect = panel.getByRole('button',{name:'Connect Trackium Core'});
    try {
      await connect.waitFor({timeout:8000});
    } catch (error) {
      throw new Error('Core settings unavailable: ' + errors.join('; ') + '\n' + await page.locator('#main').innerText(),
        {cause:error});
    }
    // An unclaimed invitation is cancelled after capture, in this disposable Gateway.
    const createdResponse = page.waitForResponse(r => r.url().endsWith('/v1/account/core-company-create'));
    await connect.click();
    const created = await (await createdResponse).json();
    assert.equal(created.qr_payload.origin,origin);
    const qr = panel.getByRole('img',{name:'Core pairing invitation QR code'});
    await qr.waitFor();
    await qr.evaluate(img => img.decode());
    assert.ok(await panel.getByText(/Expires in \d+:\d\d/).isVisible());
    if (screenshots && width !== 1440) {
      await panel.scrollIntoViewIfNeeded();
      await page.screenshot({path:join(screenshots,'core-pairing-'+width+'.png'),animations:'disabled'});
    }
    if (width === 360) {
      await panel.getByRole('button',{name:'Cancel invitation'}).click();
      await qr.waitFor({state:'hidden'});
      const cancelled = await fixture.core('inspect',{invitation:created.qr_payload.invitation});
      assert.equal(cancelled.status,409);
      assert.deepEqual(errors,[]);
      await context.close();
      continue;
    }
    const invitation = created.qr_payload.invitation;
    const inspected = await fixture.core('inspect',{invitation});
    assert.equal(inspected.status,200);
    const binding = {id:inspected.id,tenant_id:tenant,invitation};
    const key = keyPair();
    const send = (operation,input) => fixture.core(operation,fixture.signed(operation,input,key));
    const pending = await send('register',{...binding,label:'Core dispatch tablet'});
    assert.equal(pending.status,201);
    await panel.getByRole('button',{name:'Refresh connections'}).click();
    await panel.getByText(pending.fingerprint,{exact:true}).waitFor();
    await qr.waitFor({state:'hidden'});
    assert.ok(await panel.getByRole('article').filter({hasText:pending.fingerprint}).getByText('Access · View company shipments and events').isVisible());
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth),width);
    if (screenshots && width === 1440) {
      await panel.scrollIntoViewIfNeeded();
      await page.screenshot({path:join(screenshots,'core-pairing-'+width+'.png'),animations:'disabled'});
    }
    await panel.getByRole('button',{name:'Approve device'}).click();
    await panel.getByText('Waiting for Core to connect',{exact:true}).waitFor();
    const claimed = await send('claim',binding);
    assert.equal(claimed.status,201);
    await panel.getByRole('button',{name:'Refresh connections'}).click();
    const device = panel.getByRole('article').filter({hasText:pending.fingerprint});
    await device.getByText('Connected',{exact:true}).waitFor();
    await device.getByRole('button',{name:'Revoke access'}).click();
    await device.getByText('Revoked',{exact:true}).waitFor();
    const read = await send('read',{id:claimed.id,tenant_id:tenant,session:claimed.session,resource:'shipments'});
    assert.equal(read.status,401);
    if (width === 1440) {
      await page.locator('select[name="company"]').selectOption(otherTenant);
      await page.getByRole('button',{name:/switch company/i}).click();
      await page.waitForURL('**/#map');
      await page.getByRole('link',{name:'Settings',exact:true}).click();
      await panel.getByText('No invitations or connected devices.').waitFor();
      assert.equal(await panel.getByText(pending.fingerprint,{exact:true}).count(),0);
    }
    assert.deepEqual(errors,[]);
    await context.close();
  }
});
