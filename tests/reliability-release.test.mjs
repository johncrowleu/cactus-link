import {createHash} from 'node:crypto';import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readdirSync,readFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import worker from '../src/worker.mjs';import {ownerResetSql} from '../tools/owner-reset.mjs';
async function fixture(){const c=new DatabaseSync(':memory:');c.exec('PRAGMA foreign_keys=ON');c.exec(readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort().map(n=>readFileSync('migrations/'+n,'utf8')).join('\n'));const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(seed.status,0,seed.stderr);c.exec(seed.stdout);c.exec(ownerResetSql('Fixture-Owner-Only7'));
 const stats={calls:0,roundTrips:0};const DB={prepare(query){function bind(...args){const exec=()=>{stats.calls++;return c.prepare(query).all(...args);};const single=()=>{stats.roundTrips++;return exec();};return{bind,exec,first:async()=>single()[0]??null,all:async()=>({results:single()}),run:async()=>({results:single()})};}return bind()},async batch(stmts){stats.roundTrips++;c.exec('BEGIN');try{const out=stmts.map(x=>({results:x.exec()}));c.exec('COMMIT');return out;}catch(e){c.exec('ROLLBACK');throw e;}}};
 const objects=new Map(), FILES={async put(id,b){objects.set(id,new Uint8Array(b));},async get(id){const b=objects.get(id);return b?{body:b,size:b.length}:null;},async delete(id){objects.delete(id);}};
 const origin='https://cactus-link-v24-manual-test.example.workers.dev',env={APP_ENV:'test',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off',DB,FILES};
 const req=async(path,data,cookie,extra={})=>{const r=await worker.fetch(new Request(origin+'/api'+path,{method:data===undefined?'GET':'POST',headers:{origin,...extra,...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);return {status:r.status,cache:r.headers.get('cache-control'),body:r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer()),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const o=await req('/login',{email:'exampleowner',password:'Fixture-Owner-Only7'});assert.equal(o.status,200);const own=(path,data)=>req(path,data,o.cookie);async function as(login){const inv=await own('/directory/employees/demo-v24-'+login+'/invite',{});assert.equal(inv.status,201);assert.equal((await req('/activate',{code:inv.body.code,password:'5831'})).status,200);const a=await req('/login',{email:login,password:'5831'});assert.equal(a.status,200);return (path,data)=>req(path,data,a.cookie);}const upload=async (purpose,name,bytes,cookie=o.cookie)=>{const r=await worker.fetch(new Request(origin+'/api/storage/upload?'+new URLSearchParams({purpose,name}),{method:'POST',headers:{origin,cookie,'content-type':'application/octet-stream'},body:bytes}),env);return {status:r.status,cache:r.headers.get('cache-control'),body:await r.json()};};return {c,req,own,as,upload,env,objects,stats,cookie:o.cookie};}

const emp=k=>'demo-v24-'+k;
const month='2026-12',day=month+'-10',id=emp('picker');
const versionOf=(c,d=day)=>c.prepare('SELECT version FROM time_cell_versions WHERE employee_id=? AND day=?').get(id,d)?.version??0;
const valueOf=(c,d=day)=>c.prepare('SELECT minutes,mark,note FROM time_entries WHERE employee_id=? AND day=?').get(id,d);
const cell=(own,version,minutes,extra={})=>own('/plus/time',{month,rows:[{id,day,minutes,mark:'',version,...extra}]});
test('Timesheet guarded save/retry, stale concurrent writes, and deletion tombstone prevent ABA',async t=>{
 const {c,own}=await fixture();t.after(()=>c.close());assert.equal(versionOf(c),0);
 let a=await cell(own,0,480);assert.equal(a.status,200,JSON.stringify(a.body));assert.equal(a.body.version,1);assert.equal(versionOf(c),1);
 a=await cell(own,0,480);assert.equal(a.status,200);assert.equal(a.body.version,1);assert.equal(versionOf(c),1);
 assert.equal((await cell(own,0,360)).status,409);assert.equal(valueOf(c).minutes,480);
 assert.equal((await cell(own,1,360)).body.version,2);assert.equal((await cell(own,2,0,{remove:true})).body.version,3);assert.equal(valueOf(c),undefined);
 assert.equal((await cell(own,2,0,{remove:true})).status,200);assert.equal(versionOf(c),3);
 assert.equal((await cell(own,0,480)).status,409);assert.equal((await cell(own,3,480)).body.version,4);
 assert.equal((await cell(own,1,480)).status,409);assert.equal(versionOf(c),4);
 const r=await own('/hr?month='+month);assert.equal(r.status,200);assert.equal(r.body.timeVersions.find(x=>x.employee_id===id&&x.day===day).version,4);
});
test('Calendar and old bulk writer share versions; guarded writes respect note, access, locks and vacation',async t=>{
 const {c,own,as}=await fixture();t.after(()=>c.close());const p=await as('picker');
 const cal={employeeId:id,day,minutes:420,note:'Проверка заметки',mark:'',version:0};
 assert.equal((await own('/hr/time',cal)).body.version,1);assert.equal((await own('/hr/time',cal)).body.version,1);
 assert.equal((await cell(own,1,480)).body.version,2);assert.equal(valueOf(c).note,'Проверка заметки');
 assert.equal((await own('/hr/time',{...cal,note:'Старое окно'})).status,409);
 assert.equal((await own('/plus/time',{month,rows:[{id,day,minutes:300}]})).status,200);assert.equal(versionOf(c),3);
 assert.equal((await cell(p,3,480)).status,403);assert.equal((await p('/hr?month='+month)).body.timeVersions.length,0);
 assert.equal((await own('/hr/lock',{month,locked:true})).status,200);assert.equal((await cell(own,3,480)).status,409);assert.equal(versionOf(c),3);
 assert.equal((await own('/hr/lock',{month,locked:false})).status,200);
 c.prepare(`INSERT INTO vacations(id,employee_id,starts,ends,status,created_at) VALUES(?,?,?,?, 'approved',0)`).run('reliability-vac',id,day,day);
 assert.equal((await cell(own,3,480)).status,409);assert.equal(versionOf(c),3);
 assert.equal((await cell(own,-1,480)).status,422);assert.deepEqual(c.prepare('PRAGMA foreign_key_check').all(),[]);
});
test('Task creation receipt is atomic, canonical, per creator and survives soft deletion',async t=>{
 const {c,own,as}=await fixture();t.after(()=>c.close());assert.equal((await own('/directory/employees/'+id+'/access',{role:'employee',active:true,permissions:['tasks.read','tasks.write']})).status,200);const nonce=crypto.randomUUID(),payload={title:'Задача с повторной отправкой',assigneeId:id,description:'Тест',checklist:['Один'],requestNonce:nonce};
 const [a,b]=await Promise.all([own('/tasks',payload),own('/tasks',{requestNonce:nonce,checklist:['Один'],description:'Тест',assigneeId:id,title:payload.title})]);
 assert.equal(a.status,201,JSON.stringify(a.body));assert.equal(b.status,201,JSON.stringify(b.body));assert.equal(a.body.id,b.body.id);
 const task=a.body.id;assert.equal(c.prepare('SELECT count(*) n FROM company_tasks WHERE request_nonce=?').get(nonce).n,1);assert.equal(c.prepare('SELECT count(*) n FROM task_checklist WHERE task_id=?').get(task).n,1);assert.equal(c.prepare('SELECT count(*) n FROM push_queue WHERE target_task=?').get(task).n,1);
 assert.equal((await own('/tasks',{...payload,title:'Другой текст'})).status,409);
 const p=await as('picker');const other=await p('/tasks',payload);assert.equal(other.status,201,JSON.stringify(other.body));assert.notEqual(other.body.id,task);assert.equal((await p('/tasks',payload)).body.id,other.body.id);
 assert.equal((await own('/tasks/'+task+'/delete',{version:1})).status,200);assert.equal((await own('/tasks',payload)).status,409);
 assert.equal((await own('/tasks',{...payload,requestNonce:'bad'})).status,422);
});
test('Migration 37 → 38 backfills revisions, preserves original values and existing tasks',()=>{
 const c=new DatabaseSync(':memory:');try{c.exec('PRAGMA foreign_keys=ON');const paths=readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort();c.exec(paths.filter(n=>n<'0038').map(n=>readFileSync('migrations/'+n,'utf8')).join('\n'));const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(seed.status,0);c.exec(seed.stdout);const old=c.prepare('SELECT * FROM time_entries ORDER BY employee_id,day').all();assert(old.length>0);c.exec(readFileSync('migrations/'+paths.find(n=>n.startsWith('0038')),'utf8'));assert.deepEqual(c.prepare('SELECT * FROM time_entries ORDER BY employee_id,day').all(),old);assert.equal(c.prepare('SELECT count(*) n FROM time_cell_versions WHERE version=1').get().n,old.length);assert.equal(c.prepare("SELECT value FROM app_meta WHERE key='schema_version'").get().value,'38');assert.deepEqual(c.prepare('PRAGMA foreign_key_check').all(),[]);}finally{c.close();}
});
test('Recovery journal survives reload, isolates user/month and cannot repopulate after session reset',async()=>{
 const {timeJournal,clearTimeJournals}=await import('../public/time-journal.mjs');const m=new Map();const store={get length(){return m.size;},key:i=>[...m.keys()][i],getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
 const entry={id,day,minutes:480,mark:'',version:5};const j=timeJournal(store,'owner',month);assert.equal(j.put(entry),true);assert.equal(timeJournal(store,'owner',month).rows.get(id+'|'+day).version,5);assert.equal(timeJournal(store,'other',month).rows.size,0);assert.equal(timeJournal(store,'owner','2026-11').rows.size,0);j.close();clearTimeJournals(store);assert.equal(j.put(entry),false);assert.equal(m.size,0);
 const failed=timeJournal(null,'owner',month);assert.equal(failed.put(entry),false);assert.equal(failed.rows.size,1);assert.equal(failed.durable,false);
});
