// Real TCP transport + workerd + persistent D1/R2/Durable Objects. No Cloudflare account or network is used.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import WebSocket from 'ws';
import {startDirectServer} from '../tools/direct-server.mjs';
import {jpegPdf} from '../public/scan-core.mjs';
import {RELEASE,SCHEMA} from '../src/diagnostics.mjs';

const dataDir=mkdtempSync(join(tmpdir(),'cactus-direct-45-'));
const port=19000+Math.floor(Math.random()*1000),origin=`http://127.0.0.1:${port}`;
let runtime;
const credentials=()=>readFileSync(join(dataDir,'TEST_LOGIN_DIRECT.txt'),'utf8');
const password=()=>credentials().split(/\r?\n/).find(line=>line.startsWith('owner\t')).split('\t')[1];
async function call(path,{cookie,data,raw,originHeader=origin,method}={}){
  const body=raw??(data===undefined?undefined:JSON.stringify(data));
  return fetch(origin+'/api'+path,{method:method??(body===undefined?'GET':'POST'),headers:{origin:originHeader,...(cookie?{cookie}:{}),...(body===undefined?{}:{'content-type':raw?'application/octet-stream':'application/json'})},body});
}
async function expect(response,status){if(response.status!==status)throw Error(`Expected ${status}, got ${response.status}: ${await response.text()}`);return response;}
async function login(){
  const response=await call('/login',{data:{email:'owner',password:password()}});
  await expect(response,200);return response.headers.get('set-cookie').split(';')[0];
}
async function start(){runtime=await startDirectServer({origin,dataDir,host:'127.0.0.1',port,http:true});}
try{
  await start();
  let health=await (await call('/health')).json();assert.equal(health.release,RELEASE);assert.equal(health.schema,SCHEMA);
  const index=await fetch(origin+'/');assert.equal(index.status,200);assert.match(await index.text(),/CACTUS LINK/);
  const denied=await call('/login',{data:{email:'owner',password:'not-used'},originHeader:'https://attacker.invalid'});assert.equal(denied.status,403);
  let cookie=await login(),beforeCredentials=credentials();
  let access=await call('/directory/employees/demo-v24-picker/access',{cookie});assert.equal(access.status,200);access=await access.json();
  let response=await call('/directory/employees/demo-v24-picker/access',{cookie,data:{version:access.version,role:'picker',active:true,permissions:['chat.use']}});await expect(response,200);
  const push=await call('/push/config',{cookie});assert.equal(push.status,200);assert.equal((await push.json()).available,true);
  response=await call('/documents/cases',{cookie,data:{templateId:'hr-memo',employeeId:'demo-v24-picker',fields:{ТЕМА:'Прямой вход',ТЕКСТ:'Сохранение после перезапуска'}}});
  await expect(response,201);const {id:caseId}=await response.json();
  response=await call('/documents/cases/'+caseId,{cookie});const card=await response.json();
  const pdf=await jpegPdf([{bytes:Uint8Array.from([255,216,255,217]),width:20,height:30}]);
  response=await call('/storage/upload?purpose=document&name=direct.pdf',{cookie,raw:pdf});await expect(response,201);const object=await response.json();
  response=await call('/documents/cases/'+caseId+'/scan',{cookie,data:{objectId:object.id,version:card.document.version}});await expect(response,201);const version=await response.json();
  response=await call('/documents/cases/'+caseId+'/versions/'+version.id,{cookie});assert.equal(response.status,200);assert.deepEqual(new Uint8Array(await response.arrayBuffer()),new Uint8Array(await pdf.arrayBuffer()));
  response=await call('/storage/probe',{cookie,data:{}});await expect(response,200);

  const socket=new WebSocket(origin.replace('http:','ws:')+'/api/chat/live?peer=demo-v24-picker',{headers:{origin,cookie}});
  const opened=new Promise((resolve,reject)=>{socket.once('open',resolve);socket.once('error',reject);});
  await Promise.race([opened,new Promise((_,reject)=>setTimeout(()=>reject(Error('WebSocket open timeout')),10000))]);
  const message=once(socket,'message');
  response=await call('/chat',{cookie,data:{peer:'demo-v24-picker',message:'Прямой WebSocket',nonce:randomUUID()}});await expect(response,201);
  const [refresh]=await Promise.race([message,new Promise((_,reject)=>setTimeout(()=>reject(Error('WebSocket refresh timeout')),10000))]);assert.equal(String(refresh),'refresh');socket.close();
  const expectedMigrations=readdirSync('migrations').filter(name=>/^\d{4}_.+\.sql$/.test(name)).length;
  assert.equal(await runtime.db.prepare('SELECT count(*) AS count FROM direct_migrations').first('count'),expectedMigrations);
  await runtime.stop();runtime=null;

  await start();cookie=await login();assert.equal(credentials(),beforeCredentials);
  response=await call('/documents/cases/'+caseId,{cookie});assert.equal(response.status,200);const restored=await response.json();assert.equal(restored.document.id,caseId);
  response=await call('/documents/cases/'+caseId+'/versions/'+version.id,{cookie});assert.deepEqual(new Uint8Array(await response.arrayBuffer()),new Uint8Array(await pdf.arrayBuffer()));
  const migrations=await runtime.db.prepare('SELECT count(*) AS count FROM direct_migrations').first('count');assert.equal(migrations,expectedMigrations);
  health=await (await call('/health')).json();assert.equal(health.release,RELEASE);assert.equal(health.schema,SCHEMA);
  console.log('PASS: direct HTTP/HTTPS-ready origin guard, static assets, login, ACL, D1, R2 exact PDF bytes, storage probe, WebSocket refresh, VAPID configuration and full persistent restart.');
}catch(error){console.error(error);process.exitCode=1;}
finally{if(runtime)await runtime.stop();rmSync(dataDir,{recursive:true,force:true});}
