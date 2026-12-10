// Local failover emulation with real Chromium, two workerd runtimes and shared D1/R2.
// This is not an external Gcore, Quick Tunnel, Russian ISP or real Cloudflare account test.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {generateKeyPairSync,randomBytes} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {createServer} from 'node:https';
import {connect} from 'node:net';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {chromium} from 'playwright-core';

const data=mkdtempSync(join(tmpdir(),'cactus-hybrid-browser-'));
const shared=join(data,'shared-d1-r2'),registry=join(data,'dev-registry');
const publicPort=23000+Math.floor(Math.random()*1000),publicOrigin=`https://127.0.0.1:${publicPort}`;
const cdnKey=randomBytes(32).toString('base64url');
const runtimes={home:null,backup:null};
let homeOnline=false,browser,proxy;
const sockets=new Set();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

function sqlStatements(){
  const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8',maxBuffer:16*1024*1024});
  assert.equal(seed.status,0,seed.stderr);
  const split=spawnSync('python',['-c',`
from pathlib import Path
import json, sqlite3, sys
sql='\\n'.join(p.read_text(encoding='utf-8') for p in sorted(Path('migrations').glob('*.sql')))+'\\n'+sys.stdin.read()
sql='\\n'.join(line for line in sql.splitlines() if not line.lstrip().startswith('--'))
statements=[];buf=[]
for ch in sql:
    buf.append(ch)
    if ch==';' and sqlite3.complete_statement(''.join(buf)):
        statements.append(''.join(buf).strip());buf.clear()
assert not ''.join(buf).strip()
print(json.dumps(statements))
`],{input:seed.stdout,encoding:'utf8',maxBuffer:16*1024*1024});
  assert.equal(split.status,0,split.stderr);return JSON.parse(split.stdout);
}
function pushKeys(){
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=privateKey.export({format:'jwk'}),pub=publicKey.export({format:'jwk'});
  return {VAPID_PRIVATE:JSON.stringify(jwk),VAPID_PUBLIC:Buffer.concat([Buffer.from([4]),Buffer.from(pub.x,'base64url'),Buffer.from(pub.y,'base64url')]).toString('base64url')};
}
const vapid=pushKeys();
async function startRuntime(which){
  assert.equal(runtimes[which],null);
  const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
  const converted=convertV4MiniflareOptions({
    name:'cactus-hybrid-'+which,modules:true,scriptPath:resolve('dist/worker.js'),compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
    assets:{...config.assets,directory:resolve('public'),routerConfig:{has_user_worker:true},assetConfig:{html_handling:'none'}},
    stripCfConnectingIp:false,resourcePersistencePath:shared,isolatedResourcePersistencePath:join(data,which+'-isolated'),unsafeDevRegistryPath:registry,
    d1Databases:['DB'],r2Buckets:['FILES'],durableObjects:{CHAT_ROOMS:{className:'ChatChannel',useSQLite:true}},
    bindings:{APP_ENV:'test',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off',PORT_READY:'no',CDN_ACCESS:'on',CDN_ORIGIN_KEY:cdnKey,CDN_PUBLIC_ORIGIN:publicOrigin,...vapid},
    host:'127.0.0.1',port:0,https:false,unsafeLocalExplorer:false,unsafeInspectorProxy:false
  });
  // The V4 adapter does not currently forward this opt-in; the V5 constructor does.
  const mf=new Miniflare({...converted,unsafeEnableSharedStorage:true});
  await mf.ready;runtimes[which]={mf,origin:(await mf.ready).origin};
  return runtimes[which];
}
async function stopRuntime(which){
  if(which==='home')homeOnline=false;
  const runtime=runtimes[which];if(!runtime)return;
  runtimes[which]=null;await runtime.mf.dispose();
}
async function seedRuntime(which){
  const db=await runtimes[which].mf.getD1Database('DB'),statements=sqlStatements();
  for(let i=0;i<statements.length;i+=20)await db.batch(statements.slice(i,i+20).map(s=>db.prepare(s)));
  const password=randomBytes(24).toString('hex'),salt=randomBytes(18).toString('hex');
  const {pbkdf2Sync}=await import('node:crypto'),hash=pbkdf2Sync(password,salt,16000,32,'sha256').toString('hex');
  await db.prepare("UPDATE password_records SET hash=?,salt=? WHERE account_id IN('demo-v24-account-owner','demo-v24-account-driver')").bind(hash,salt).run();
  return password;
}
function certificate(){
  const key=join(data,'key.pem'),cert=join(data,'cert.pem');
  const result=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});
  assert.equal(result.status,0,'Test TLS certificate generation failed');return {key:readFileSync(key),cert:readFileSync(cert)};
}
function requestOrder(){return homeOnline&&runtimes.home?['home','backup']:['backup'];}
async function proxyRequest(req,res){
  const body=['GET','HEAD'].includes(req.method)?undefined:await new Promise((resolveBody,reject)=>{const chunks=[];req.on('data',c=>chunks.push(c));req.on('end',()=>resolveBody(Buffer.concat(chunks)));req.on('error',reject);});
  for(const which of requestOrder()){
    const runtime=runtimes[which];if(!runtime)continue;
    try{
      const headers={...req.headers,host:new URL(publicOrigin).host,'x-cactus-cdn-key':cdnKey};delete headers['content-length'];
      const response=await fetch(runtime.origin+req.url,{method:req.method,headers,body,redirect:'manual',...(body?{duplex:'half'}:{})});
      const bytes=Buffer.from(await response.arrayBuffer());
      if(which==='home'&&[500,502,503,504].includes(response.status))continue;
      res.statusCode=response.status;
      response.headers.forEach((value,key)=>{if(!['content-length','content-encoding','transfer-encoding','connection'].includes(key.toLowerCase()))res.setHeader(key,value);});
      const cookies=response.headers.getSetCookie?.();if(cookies?.length)res.setHeader('set-cookie',cookies);
      res.setHeader('x-test-origin',which);res.end(req.method==='HEAD'?undefined:bytes);return;
    }catch{if(which==='backup')break;}
  }
  if(!res.headersSent){res.statusCode=502;res.setHeader('content-type','application/json');}res.end(JSON.stringify({error:'No test origin available'}));
}
function rawUpgrade(which,req,socket,head){
  return new Promise(resolveUpgrade=>{
    const runtime=runtimes[which];if(!runtime){resolveUpgrade(false);return;}
    const target=new URL(runtime.origin),upstream=connect(Number(target.port),target.hostname);
    const timer=setTimeout(()=>upstream.destroy(),5000);
    const fail=()=>{clearTimeout(timer);upstream.destroy();resolveUpgrade(false);};
    upstream.once('error',fail);upstream.once('timeout',fail);
    upstream.once('connect',()=>{
      clearTimeout(timer);upstream.removeListener('error',fail);upstream.removeListener('timeout',fail);
      const lines=[`${req.method} ${req.url} HTTP/1.1`];
      for(const [key,value] of Object.entries(req.headers)){
        if(['host','connection','content-length','x-cactus-cdn-key'].includes(key)||value===undefined)continue;
        lines.push(`${key}: ${Array.isArray(value)?value.join(', '):value}`);
      }
      lines.push(`host: ${new URL(publicOrigin).host}`,`x-cactus-cdn-key: ${cdnKey}`,'connection: Upgrade','','');
      upstream.write(lines.join('\r\n'));if(head?.length)upstream.write(head);
      upstream.pipe(socket);socket.pipe(upstream);sockets.add(upstream);
      upstream.on('close',()=>{sockets.delete(upstream);socket.destroy();});socket.on('close',()=>upstream.destroy());
      upstream.on('error',()=>socket.destroy());resolveUpgrade(true);
    });
  });
}
async function startProxy(){
  proxy=createServer(certificate(),proxyRequest);proxy.on('upgrade',async(req,socket,head)=>{
    sockets.add(socket);socket.on('close',()=>sockets.delete(socket));
    for(const which of requestOrder())if(await rawUpgrade(which,req,socket,head))return;
    socket.destroy();
  });
  await new Promise((resolveListen,reject)=>{proxy.once('error',reject);proxy.listen(publicPort,'127.0.0.1',resolveListen);});
}
async function stopProxy(){
  if(!proxy)return;for(const socket of sockets)socket.destroy();sockets.clear();
  await new Promise(r=>proxy.close(r));proxy=null;
}

let password;
const errors=[],consoleErrors=[],failed=[],httpErrors=[],directCloud=[],webSockets=[];
try{
  // The backup owns the emulated remote D1/R2 throughout, as Cloudflare does in production.
  await startRuntime('backup');password=await seedRuntime('backup');
  await startRuntime('home');homeOnline=true;await startProxy();
  browser=await chromium.launch({executablePath:process.env.CACTUS_CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--ignore-certificate-errors','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  async function signIn(viewport){
    const context=await browser.newContext({ignoreHTTPSErrors:true,viewport,permissions:['camera']}),page=await context.newPage();let authenticated=false;
    page.setDefaultTimeout(30000);
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('console',m=>{if(authenticated&&m.type()==='error')consoleErrors.push(m.text());});
    page.on('requestfailed',r=>failed.push(r.url()+' '+(r.failure()?.errorText||'')));
    page.on('response',r=>{const preLoginProbe=!authenticated&&r.status()===401&&new URL(r.url()).pathname==='/api/bootstrap';if(r.status()>=400&&!preLoginProbe)httpErrors.push(r.status()+' '+r.url());});
    page.on('request',r=>{if(/workers\.dev|trycloudflare\.com|cloudflare\.com/i.test(r.url()))directCloud.push(r.url());});
    page.on('websocket',ws=>webSockets.push(ws));
    await page.goto(publicOrigin,{waitUntil:'domcontentloaded'});
    const passwordEntry=page.locator('#passwordLogin');if(await passwordEntry.isVisible())await passwordEntry.click();
    await page.locator('#login [name=email]').fill('owner');await page.locator('#login [name=password]').fill(password);await page.locator('#login button[type=submit]').click();
    await page.waitForSelector('#desktopNav',{state:'attached'});authenticated=true;await page.waitForFunction(()=>document.querySelector('#link-main-style')?.media==='all');
    const state=await page.evaluate(async()=>({secure:isSecureContext,camera:typeof navigator.mediaDevices?.getUserMedia==='function',worker:await Promise.race([navigator.serviceWorker.ready.then(r=>Boolean(r.active)),new Promise((_,reject)=>setTimeout(()=>reject(Error('Service worker activation timeout')),15000))])}));
    assert.deepEqual(state,{secure:true,camera:true,worker:true});return {context,page};
  }
  async function route(page,value,selector){await page.evaluate(r=>location.hash=r,'#'+value);await page.waitForSelector(selector,{state:'attached'});}
  async function waitForSocket(after=0,timeout=45000){const deadline=Date.now()+timeout;while(!webSockets.slice(after).some(ws=>ws.url().includes('/api/chat/live')&&!ws.isClosed())){if(Date.now()>deadline)throw Error('WebSocket recovery timeout: '+JSON.stringify({errors,failed,httpErrors,sockets:webSockets.map(ws=>({url:ws.url(),closed:ws.isClosed()}))}));await sleep(100);}}
  async function originHealth(page){
    return page.evaluate(async()=>{const r=await fetch('/api/health',{cache:'no-store'}),body=await r.json();return {status:r.status,origin:r.headers.get('x-test-origin'),body};});
  }
  async function pdfProbe(page,caseId,version,expectedOrigin){
    const result=await page.evaluate(async path=>{const r=await fetch(path,{cache:'no-store'});return {status:r.status,origin:r.headers.get('x-test-origin'),magic:Array.from(new Uint8Array(await r.arrayBuffer()).slice(0,5))};},`/api/documents/cases/${caseId}/versions/${version}`);
    assert.equal(result.status,200);assert.equal(Buffer.from(result.magic).toString(),'%PDF-');if(expectedOrigin)assert.equal(result.origin,expectedOrigin);return result;
  }
  const desktop=await signIn({width:1440,height:960}),page=desktop.page;
  assert.equal((await originHealth(page)).origin,'home');
  await route(page,'documents/hr-memo','#hrCompose');
  await page.locator('[name=ТЕМА]').fill('Гибрид: документ до отказа');
  await page.locator('[name=ТЕКСТ]').fill('Одна сессия, одна D1 и один R2 на домашнем и резервном origin.');
  await page.locator('#hrCompose button[type=submit]').click();await page.waitForSelector('#openScanner');
  const caseId=page.url().split('/').pop();assert.ok(caseId);
  await page.locator('#openScanner').click();
  try{await page.waitForFunction(()=>document.querySelector('.hr-scan-dialog video')?.readyState>=2);}
  catch(error){console.error('CAMERA DEBUG',errors,consoleErrors,httpErrors,await page.locator('body').innerText(),await page.evaluate(()=>({secure:isSecureContext,media:Boolean(navigator.mediaDevices)})));await page.screenshot({path:'/tmp/cactus-hybrid-camera-failure46.png',fullPage:true});throw error;}
  await page.locator('[data-capture]').click();await page.waitForSelector('[data-add]');await page.locator('[data-filter=mono]').click();await page.locator('[data-add]').click();await page.locator('[data-save]').click();
  await page.waitForSelector('.hr-version-tabs button');const version=await page.locator('[data-version]').first().getAttribute('data-version');assert.ok(version);
  await pdfProbe(page,caseId,version,'home');await page.screenshot({path:'/tmp/cactus-hybrid-home-desktop46.png',fullPage:true});
  const access=await page.evaluate(async()=>{const id='demo-v24-picker',r=await fetch('/api/directory/employees/'+id+'/access'),a=await r.json();if(!r.ok)throw Error(JSON.stringify(a));const save=await fetch('/api/directory/employees/'+id+'/access',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({version:a.version,role:'picker',active:true,permissions:['chat.use']})});return save.status;});assert.equal(access,200);
  await route(page,'messages/demo-v24-picker','#chatConnection');await waitForSocket();
  assert.ok(webSockets.some(ws=>ws.url().startsWith(publicOrigin.replace('https:','wss:'))));

  // The established socket is allowed to break. New connections must use the backup.
  const homeSocketCount=webSockets.length;await stopRuntime('home');
  await waitForSocket(homeSocketCount);
  const backupHealth=await originHealth(page);assert.equal(backupHealth.status,200);assert.equal(backupHealth.origin,'backup');assert.equal(backupHealth.body.release,'26.12.21');
  const me=await page.evaluate(()=>fetch('/api/me').then(r=>r.status));assert.equal(me,200,'The existing public-origin session did not survive failover');
  await route(page,'paperwork/'+caseId,'#openScanner');
  const backupCard=await page.evaluate(async id=>{const r=await fetch('/api/documents/cases/'+id);return {status:r.status,origin:r.headers.get('x-test-origin'),body:await r.json()};},caseId);
  assert.equal(backupCard.status,200);assert.equal(backupCard.origin,'backup');assert.equal(backupCard.body.document.id,caseId);assert.match(JSON.stringify(backupCard.body),/Гибрид: документ до отказа/);
  await pdfProbe(page,caseId,version,'backup');
  await page.screenshot({path:'/tmp/cactus-hybrid-backup-desktop46.png',fullPage:true});

  await startRuntime('home');homeOnline=true;
  for(let i=0;i<40;i++){if((await originHealth(page)).origin==='home')break;await sleep(250);}
  assert.equal((await originHealth(page)).origin,'home','Home origin did not resume as primary');
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForSelector('#desktopNav',{state:'attached'});
  await route(page,'paperwork/'+caseId,'#openScanner');await pdfProbe(page,caseId,version,'home');
  const recoverySocketCount=webSockets.length;await route(page,'messages/demo-v24-picker','#chatConnection');await waitForSocket(recoverySocketCount);
  await desktop.context.close();

  const mobile=await signIn({width:390,height:844});
  await route(mobile.page,'paperwork/'+caseId,'#openScanner');await pdfProbe(mobile.page,caseId,version,'home');
  await route(mobile.page,'vacation-register?year=2027&view=year','#vacationGrid');
  assert.ok(await mobile.page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'Mobile horizontal overflow');
  await mobile.page.screenshot({path:'/tmp/cactus-hybrid-mobile46.png',fullPage:true});await mobile.context.close();

  assert.deepEqual(errors,[],'Browser JavaScript errors');assert.deepEqual(consoleErrors,[],'Browser console errors; HTTP: '+JSON.stringify(httpErrors));assert.deepEqual(httpErrors,[],'Browser HTTP errors');assert.deepEqual(directCloud,[],'Browser bypassed the permanent CDN origin');
  assert.deepEqual(failed.filter(x=>!x.includes('ERR_ABORTED')),[],'Failed browser requests');assert.ok(webSockets.length>=3,'Expected home, backup and recovered-home WebSockets');
  console.log('PASS local hybrid emulation: real Chromium, two workerd runtimes, shared D1/R2, login, camera/mono PDF, same session/document/bytes after home outage, WebSocket reconnect, home recovery, service worker and mobile; no direct Cloudflare/tunnel browser requests.');
  console.log('LIMIT: no real Gcore account/CDN, Quick Tunnel, external TLS, Cloudflare remote bindings or Russian ISP availability was exercised.');
}finally{
  if(browser)await browser.close();await stopProxy();await stopRuntime('home');await stopRuntime('backup');rmSync(data,{recursive:true,force:true});
}
