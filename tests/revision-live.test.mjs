import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {ChatChannel,openLiveRevision,signalRevision} from '../src/chat-live.mjs';
import {watchRevisionLive} from '../public/revision-live.mjs';

const sql=readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort().map(x=>readFileSync(new URL('../migrations/'+x,import.meta.url),'utf8')).join('\n');
function database(){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(sql);
 sqlite.prepare("INSERT INTO employees(id,display_name,warehouse,active) VALUES ('manager','Manager','Склад',1),('employee','Employee','Склад',1)").run();
 const id='11111111-1111-4111-8111-111111111111';
 sqlite.prepare("INSERT INTO revisions VALUES (?,'Активная','Склад','manager','active',3,?)").run(id,new Date().toISOString());
 sqlite.prepare("INSERT INTO revision_preparation(revision_id,participant_roles_json) VALUES (?,'{}')").run(id);
 const db={prepare(query){const bind=(...args)=>({all:async()=>({results:sqlite.prepare(query).all(...args)}),first:async()=>sqlite.prepare(query).get(...args)??null,run:async()=>({results:sqlite.prepare(query).all(...args)})});return {bind};}};
 return {sqlite,db,id};
}
function socketFixture(){
 const doc=new EventTarget(),win=new EventTarget(),nav={onLine:true,serviceWorker:new EventTarget()};doc.hidden=false;
 Object.assign(win,{URL,URLSearchParams,location:{href:'https://cactus.test/#progress/1'}});
 let id=0;const jobs=new Map(),sockets=[];
 const clock={setTimeout(fn,delay){jobs.set(++id,{fn,delay});return id;},clearTimeout:key=>jobs.delete(key)};
 class Socket{constructor(url){this.url=String(url);this.closed=false;sockets.push(this);}close(){this.closed=true;this.onclose?.();}}
 win.WebSocket=Socket;
 return {doc,win,nav,clock,jobs,sockets,async fire(){const entry=jobs.entries().next().value;assert.ok(entry,'scheduled job');const [key,job]=entry;jobs.delete(key);await job.fn();}};
}

test('revision websocket requires same-origin manager access and returns a scoped subscription',async()=>{
 const {db,id,sqlite}=database(),calls=[];
 const env={DB:db,CHAT_ROOMS:{getByName(room){
  calls.push(room);
  return {fetch:async(url,init)=>({url:String(url),init,status:101})};
 }}};
 const manager={id:'manager',role:'manager',revisionWarehouses:['Склад'],sessionHash:'a'.repeat(64)};
 const employee={id:'employee',role:'employee',revisionWarehouses:[],sessionHash:'b'.repeat(64)};
 const request=new Request('https://cactus.test/api/revisions/live?revision='+id,{headers:{origin:'https://cactus.test',upgrade:'websocket'}});
 const result=await openLiveRevision(request,env,manager,new URL(request.url));
 assert.equal(result.status,101);assert.equal(result.url,'https://chat.internal/subscribe');
 assert.equal(result.init.headers['x-employee-id'],'manager');
 assert.equal(JSON.parse(calls[0])[0],'revision');
 await assert.rejects(()=>openLiveRevision(request,env,employee,new URL(request.url)),/Ревизия недоступна/);
 const foreign=new Request(request,{headers:{origin:'https://evil.test',upgrade:'websocket'}});
 await assert.rejects(()=>openLiveRevision(foreign,env,manager,new URL(request.url)),/Запрос отклонён/);
 const noSocket=new Request(request,{headers:{origin:'https://cactus.test'}});
 await assert.rejects(()=>openLiveRevision(noSocket,env,manager,new URL(request.url)),/Требуется WebSocket/);
 sqlite.close();
});

test('revision signal uses the existing durable channel and waits for completion',async()=>{
 const calls=[];let finished=false;
 const env={CHAT_ROOMS:{getByName:()=>({fetch:async(url,init)=>{calls.push([String(url),init]);await new Promise(r=>setTimeout(r,1));finished=true;return new Response(null,{status:204});}})}};
 const pending=[];signalRevision({waitUntil:p=>pending.push(p)},env);await Promise.all(pending);
 assert.equal(calls.length,1);assert.equal(calls[0][0],'https://chat.internal/signal');assert.equal(JSON.parse(calls[0][1].body)[0],'revision');assert.ok(finished);
});


test('durable revision channel validates the session before sending refresh',async()=>{
 const {db,sqlite}=database(),now=Date.now(),hash='c'.repeat(64);
 sqlite.prepare("INSERT INTO accounts(id,employee_id,email,active,role_key) VALUES ('manager-account','manager','manager@example.test',1,'manager')").run();
 sqlite.prepare("INSERT INTO sessions(token_hash,account_id,auth_version,issued_at,expires_at) VALUES (?,'manager-account',1,?,?)").run(hash,now,now+60000);
 const sent=[],closed=[];
 const socket={deserializeAttachment:()=>({employee:'manager',session:hash}),send:message=>sent.push(message),close:(...args)=>closed.push(args)};
 const state={getWebSockets:()=>[socket]};
 const channel=new ChatChannel(state,{DB:db});
 const response=await channel.fetch(new Request('https://chat.internal/signal',{method:'POST',body:'["revision","global"]'}));
 assert.equal(response.status,204);assert.deepEqual(sent,['refresh']);assert.deepEqual(closed,[]);
 sqlite.close();
});

test('revision live client refreshes on socket events and silently falls back when disconnected',async()=>{
 const f=socketFixture();let refreshes=0,alive=true;
 const watcher=watchRevisionLive('11111111-1111-4111-8111-111111111111',()=>{refreshes++;},{...f,alive:()=>alive});
 assert.equal(refreshes,0,'initial load is not duplicated');assert.equal(f.sockets.length,1);
 assert.match(f.sockets[0].url,/revision=11111111/);
 assert.ok([...f.jobs.values()].some(x=>x.delay===30000),'slow fallback poll');
 f.sockets[0].onmessage({data:'refresh'});assert.ok([...f.jobs.values()].some(x=>x.delay===150));await f.fire();assert.equal(refreshes,1);
 f.sockets[0].close();assert.ok([...f.jobs.values()].some(x=>x.delay===150));assert.ok([...f.jobs.values()].some(x=>x.delay===1000));
 watcher.dispose();const count=f.sockets.length;await Promise.resolve();assert.equal(f.sockets.length,count);assert.equal(f.jobs.size,0);
 alive=false;f.win.dispatchEvent(new Event('online'));assert.equal(f.sockets.length,count);
});
