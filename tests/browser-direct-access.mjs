// Real Chromium against the direct HTTPS/workerd server. No mocked application responses.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {get} from 'node:https';
import {chromium} from 'playwright-core';

const data=await mkdtemp(join(tmpdir(),'cactus-browser-direct-'));
const port=21000+Math.floor(Math.random()*1000),origin=`https://127.0.0.1:${port}`;
let child,browser;
const stop=async()=>{if(browser)await browser.close();if(child){const ended=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await Promise.race([ended,new Promise(r=>setTimeout(r,5000))]);if(child.exitCode===null)child.kill('SIGKILL');}await rm(data,{recursive:true,force:true});};
try{
 child=spawn(process.execPath,['tools/direct-server.mjs'],{env:{...process.env,PUBLIC_ORIGIN:origin,DIRECT_HOST:'127.0.0.1',DIRECT_PORT:String(port),DIRECT_HTTPS:'1',CACTUS_DATA_DIR:data},stdio:['ignore','pipe','pipe']});
 let logs='';child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);
 const health=()=>new Promise((resolve,reject)=>{const q=get(origin+'/api/health',{rejectUnauthorized:false},r=>{let text='';r.on('data',b=>text+=b);r.on('end',()=>{try{resolve({status:r.statusCode,body:JSON.parse(text)});}catch(e){reject(e);}});});q.on('error',reject);q.setTimeout(1500,()=>q.destroy(Error('health timeout')));});
 let ready=false;
 for(let i=0;i<180;i++){if(child.exitCode!==null)throw Error('Direct server exited: '+logs);try{const h=await health();if(h.status===200&&h.body.release==='26.12.21'){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,250));}
 assert.ok(ready,'Direct HTTPS server did not become ready: '+logs);
 const credentialText=await readFile(join(data,'TEST_LOGIN_DIRECT.txt'),'utf8');
 const password=credentialText.split(/\r?\n/).find(line=>line.startsWith('owner\t'))?.split('\t')[1];assert.ok(password);
 browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--ignore-certificate-errors']});
 const errors=[],failed=[],cloudflare=[],sockets=[];
 async function signIn(viewport){
  const context=await browser.newContext({ignoreHTTPSErrors:true,viewport});const page=await context.newPage();
  page.on('pageerror',e=>{errors.push(String(e));console.error('PAGEERROR',String(e));});page.on('requestfailed',r=>failed.push(r.url()+' '+(r.failure()?.errorText||'')));
  page.on('websocket',ws=>{sockets.push(ws);console.log('WEBSOCKET',ws.url());ws.on('socketerror',e=>console.error('WSERROR',e));});
  page.on('request',r=>{if(/workers\.dev|cloudflare\.com/i.test(r.url()))cloudflare.push(r.url());});
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  const passwordEntry=page.locator('#passwordLogin');if(await passwordEntry.isVisible())await passwordEntry.click();
  await page.locator('#login [name=email]').fill('owner');await page.locator('#login [name=password]').fill(password);await page.locator('#login button[type=submit]').click();
  await page.waitForSelector('#desktopNav',{state:'attached',timeout:30000});
  await page.waitForFunction(()=>document.querySelector('#link-main-style')?.media==='all');
  const serviceWorker=await page.evaluate(()=>Promise.race([navigator.serviceWorker.ready.then(r=>Boolean(r.active)),new Promise((_,reject)=>setTimeout(()=>reject(Error('Service worker activation timeout')),15000))]));assert.ok(serviceWorker);
  return {context,page};
 }
 const mobile=await signIn({width:390,height:844});
 const h=await mobile.page.evaluate(()=>fetch('/api/health').then(r=>r.json()));assert.equal(h.release,'26.12.21');
 await mobile.page.evaluate(()=>location.hash='#paperwork');await mobile.page.getByRole('heading',{name:'Документооборот',exact:true}).waitFor();
 await mobile.page.evaluate(()=>location.hash='#vacation-register?year=2027&view=year');await mobile.page.getByRole('heading',{name:'Годовой табель отпусков',exact:true}).waitFor();
 assert.ok(await mobile.page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'Mobile page overflow');
 const access=await mobile.page.evaluate(async()=>{const id='demo-v24-picker',r=await fetch('/api/directory/employees/'+id+'/access'),a=await r.json();if(!r.ok)throw Error(JSON.stringify(a));const body={version:a.version,role:'picker',active:true,permissions:['chat.use']};const save=await fetch('/api/directory/employees/'+id+'/access',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});if(!save.ok)throw Error(await save.text());return save.status;});assert.equal(access,200);
 await mobile.page.reload({waitUntil:'domcontentloaded'});await mobile.page.waitForSelector('#desktopNav',{state:'attached',timeout:30000});
 await mobile.page.evaluate(()=>location.hash='#messages/demo-v24-picker');
 try{await mobile.page.waitForFunction(()=>{const warning=document.querySelector('#chatConnection');return warning&&warning.hidden&&document.querySelector('#chatPresence');},null,{timeout:25000});}catch(e){console.error('CHAT STATE',await mobile.page.locator('#chatConnection').allTextContents(),await mobile.page.locator('body').innerText());console.error('BROWSER ERRORS',errors,'FAILED',failed);await mobile.page.screenshot({path:'/tmp/cactus-direct-chat-failure45.png',fullPage:true});throw e;}
 const socketDeadline=Date.now()+25000;while(!sockets.some(ws=>ws.url().includes('/api/chat/live')&&!ws.isClosed())){if(Date.now()>socketDeadline)throw Error('Active Durable Object WebSocket timeout: '+JSON.stringify({errors,failed}));await new Promise(r=>setTimeout(r,100));}
 await mobile.page.screenshot({path:'/tmp/cactus-direct-mobile45.png',fullPage:true});
 await mobile.context.close();
 const desktop=await signIn({width:1440,height:900});await desktop.page.evaluate(()=>location.hash='#paperwork');await desktop.page.getByRole('heading',{name:'Документооборот',exact:true}).waitFor();
 await desktop.page.screenshot({path:'/tmp/cactus-direct-desktop45.png',fullPage:true});await desktop.context.close();
 assert.deepEqual(errors,[],'Browser JavaScript errors');assert.deepEqual(cloudflare,[],'Cloudflare dependencies in direct mode');
 assert.deepEqual(failed.filter(x=>!x.includes('ERR_ABORTED')),[],'Failed browser requests');
 console.log('PASS: real Chromium direct HTTPS login, built CSS/JS, active service worker, mobile/desktop documents, annual vacation register, origin-bound API and Durable Object WebSocket; no Cloudflare requests.');
}finally{await stop();}
