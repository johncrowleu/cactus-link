import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readdirSync,readFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import worker from '../src/worker.mjs';import {ownerResetSql} from '../tools/owner-reset.mjs';
async function fixture(){const c=new DatabaseSync(':memory:');c.exec('PRAGMA foreign_keys=ON');c.exec(readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort().map(n=>readFileSync('migrations/'+n,'utf8')).join('\n'));const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(seed.status,0,seed.stderr);c.exec(seed.stdout);c.exec(ownerResetSql('Fixture-Owner-Only7'));
 const DB={prepare(query){function bind(...args){const exec=()=>c.prepare(query).all(...args);return{bind,exec,first:async()=>exec()[0]??null,all:async()=>({results:exec()}),run:async()=>({results:exec()})};}return bind()},async batch(stmts){c.exec('BEGIN');try{const out=stmts.map(x=>({results:x.exec()}));c.exec('COMMIT');return out;}catch(e){c.exec('ROLLBACK');throw e;}}};
 const objects=new Map(), FILES={async put(id,b){objects.set(id,new Uint8Array(b));},async get(id){const b=objects.get(id);return b?{body:b,size:b.length}:null;},async delete(id){objects.delete(id);}};
 const origin='https://cactus-link-v24-manual-test.example.workers.dev',env={APP_ENV:'test',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off',AUTH_PASSWORD_PEPPER:'a'.repeat(64),DB,FILES};
 const req=async(path,data,cookie)=>{const r=await worker.fetch(new Request(origin+'/api'+path,{method:data===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);return {status:r.status,body:r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer()),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const o=await req('/login',{email:'exampleowner',password:'Fixture-Owner-Only7'});assert.equal(o.status,200);const own=(path,data)=>req(path,data,o.cookie);async function as(login){const inv=await own('/directory/employees/demo-v24-'+login+'/invite',{});assert.equal(inv.status,201);assert.equal((await req('/activate',{code:inv.body.code,password:'5831'})).status,200);const a=await req('/login',{email:login,password:'5831'});assert.equal(a.status,200);return (path,data)=>req(path,data,a.cookie);}const upload=async (purpose,name,bytes,cookie=o.cookie)=>{const r=await worker.fetch(new Request(origin+'/api/storage/upload?'+new URLSearchParams({purpose,name}),{method:'POST',headers:{origin,cookie,'content-type':'application/octet-stream'},body:bytes}),env);return {status:r.status,body:await r.json()};};return {c,req,own,as,upload,env,objects,cookie:o.cookie};}

import {searchPattern} from '../src/search.mjs';
import {sweepStorage} from '../src/storage.mjs';
const reset=readFileSync('tools/start-work.sql','utf8');
function wipe(c){c.exec('BEGIN');try{c.exec(reset);c.exec('COMMIT');}catch(e){c.exec('ROLLBACK');throw e;}}
test('Global search finds case-insensitive Cyrillic substring, literal wildcards, all pages, and filters private task and file results',async()=>{
 const {c,own,as}=await fixture();
 let r=await own('/tasks',{title:'РасЧЁт движения',assigneeId:'demo-v24-owner'});assert.equal(r.status,201,JSON.stringify(r));const id=r.body.id;
 r=await own('/plus/library',{title:'РасЧЕТный файл',filename:'special.pdf',base64:Buffer.from('%PDF-1.4\nhello').toString('base64'),visibility:'private'}); // uses storage migration legacy path if allowed
 if(r.status!==201)r=await own('/admin/documents',{title:'РасЧЕТный файл',filename:'special.pdf',base64:Buffer.from('%PDF-1.4\nhello').toString('base64')});
 assert.equal(r.status,201,JSON.stringify(r));
 const x=await own('/search?q='+encodeURIComponent('счет'));assert.equal(x.status,200,JSON.stringify(x));assert.ok(x.body.items.some(t=>t.type==='task'&&t.id===id));assert.ok(x.body.items.some(t=>t.type==='document'));
 const emp=await as('picker');const y=await emp('/search?q='+encodeURIComponent('сче'));assert.equal(y.status,200,JSON.stringify(y));assert.ok(!y.body.items.some(t=>['task','document'].includes(t.type)));
 assert.equal(c.prepare("SELECT 'А*Б' GLOB ? yes,'АХБ' GLOB ? no").get(searchPattern('*'),searchPattern('*')).yes,1);
 assert.equal(c.prepare("SELECT 'А*Б' GLOB ? yes,'АХБ' GLOB ? no").get(searchPattern('*'),searchPattern('*')).no,0);
 for(let i=0;i<65;i++)c.prepare("INSERT INTO company_events(id,title,description,starts,ends,theme,font,author_id,updated,active) VALUES(?,?, '', '2026-11-21','2026-11-21','mint','system','demo-v24-owner','2026-11-21',1)").run('evt_'+i,'Метка '+i);
 const first=await own('/search?q='+encodeURIComponent('метка'));assert.equal(first.body.items.length,60);assert.equal(first.body.more,true);const next=await own('/search?q='+encodeURIComponent('метка')+'&offset=60');assert.equal(next.body.items.length,5);
});
test('One-time clean start preserves exact owner password and profile and blocks repeated reset; revokes old sessions and queues file deletion',async()=>{
 const {c,own,req,env,cookie,objects,upload}=await fixture();
 const p=c.prepare("SELECT * FROM password_records WHERE account_id='demo-v24-account-owner'").get();
 const r=await upload('document','test.pdf',Buffer.from('%PDF-1.4\nhello'));assert.equal(r.status,201,JSON.stringify(r));
 c.prepare("INSERT INTO app_meta VALUES('storage_backend','b2-native-v1')").run();
 c.prepare("INSERT INTO payroll_payments(employee_id,month,gross_cents,advance_cash,advance_bank,salary_cash,salary_bank,advance_at,salary_at,advance_by,salary_by,updated_by,updated_at,version) VALUES('demo-v24-owner','2026-11',200,100,0,100,0,1,2,'demo-v24-owner','demo-v24-owner','demo-v24-owner',3,1)").run();
 wipe(c);assert.equal(c.prepare('SELECT count(*) n FROM employees').get().n,1);assert.equal(c.prepare('SELECT count(*) n FROM accounts').get().n,1);assert.deepEqual(c.prepare("SELECT * FROM password_records").get(),p);assert.equal(c.prepare('SELECT count(*) n FROM salary_history').get().n,0);assert.equal(c.prepare('SELECT count(*) n FROM revisions').get().n,0);assert.deepEqual(c.prepare('PRAGMA foreign_key_check').all(),[]);assert.equal(c.prepare('SELECT count(*) n FROM audit_events').get().n,0);assert.equal(c.prepare('SELECT state FROM storage_objects').get().state,'deleting');assert.equal((await own('/bootstrap')).status,401);
 const login=await req('/login',{email:'exampleowner',password:'Fixture-Owner-Only7'});assert.equal(login.status,200);const o=(path,data)=>req(path,data,login.cookie);
 const e=await o('/directory/employees',{name:'Иван Иванов',email:'ivan@company.example',warehouse:'Склад'});assert.equal(e.status,200,JSON.stringify(e));
 assert.throws(()=>wipe(c));assert.equal(c.prepare('SELECT count(*) n FROM employees').get().n,2);
 const invite=await o('/directory/employees/'+e.body.id+'/invite',{});assert.equal(invite.status,201);assert.equal((await req('/activate',{code:invite.body.code,password:'123'})).status,422);const accepted=await req('/activate',{code:invite.body.code,password:'new-long-password-12'});assert.equal(accepted.status,200,JSON.stringify(accepted));assert.equal(accepted.body.login,'ivan@company.example');assert.equal((await req('/activate',{code:invite.body.code,password:'new-long-password-12'})).status,409);assert.equal((await req('/login',{email:'ivan@company.example',password:'new-long-password-12'})).status,200);
 assert.equal((await req('/api-does-not-exist')).status,404);
 const freshLogin=await req('/login',{email:'ivan@company.example',password:'new-long-password-12'});assert.equal((await req('/bootstrap',undefined,freshLogin.cookie)).status,200);
 assert.equal((await req('/health')).body.environment,'work');
 await sweepStorage(env);assert.equal(c.prepare('SELECT count(*) n FROM storage_objects').get().n,0);assert.equal(objects.size,0);
});
test('Personal revision cabinet opens when empty, shows own sheets only, and never exposes quantities or another crew',async()=>{
 const {c,own,as}=await fixture();
 const picker=await as('picker'),operator=await as('operator'),driver=await as('driver');
 const rev=c.prepare('SELECT id FROM revisions').get().id,section=c.prepare('SELECT id FROM sections').get().id;
 for(const [get,slot] of [[picker,'first'],[operator,'second']]){const d=await get('/revisions/cabinet');assert.equal(d.status,200,JSON.stringify(d));assert.equal(d.body.total,1);assert.equal(d.body.rows[0].id,section);assert.equal(d.body.rows[0].slot,slot);assert.equal(d.body.active[0].id,rev);assert.ok(!('expected' in d.body.rows[0]));assert.ok(!('worker_1' in d.body.rows[0]));}
 for(const get of [driver,own]){const d=await get('/revisions/cabinet');assert.equal(d.status,200,JSON.stringify(d));assert.equal(d.body.total,0);assert.deepEqual(d.body.rows,[]);assert.deepEqual(d.body.active,[]);}
 assert.equal((await driver('/sections/'+section)).status,404);
 c.prepare("UPDATE revisions SET state='closed' WHERE id=?").run(rev);assert.equal((await picker('/revisions/cabinet')).body.total,0);
});

test('Search survives a failing category without exposing private rows or inventing a complete result',async()=>{
 const {c,own,as,env}=await fixture();
 const r=await own('/tasks',{title:'Проверка поиска',assigneeId:'demo-v24-owner'});assert.equal(r.status,201);
 const who=await as('picker');const original=env.DB.prepare.bind(env.DB);
 env.DB.prepare=query=>{
  if(query.includes("SELECT 'groupMessage' AS type"))return{bind(){return{all:async()=>{throw Error('injected category failure');}}}};
  return original(query);
 };
 const x=await own('/search?q='+encodeURIComponent('провер'));assert.equal(x.status,200,JSON.stringify(x));assert.equal(x.body.partial,true);assert.equal(x.body.more,false);assert.ok(x.body.items.some(t=>t.type==='task'&&t.id===r.body.id));
 const y=await who('/search?q='+encodeURIComponent('провер'));assert.equal(y.status,200,JSON.stringify(y));assert.ok(!y.body.items.some(t=>t.type==='task'&&t.id===r.body.id));
});

const cleanV2=readFileSync('tools/clean-work.sql','utf8');
function cleanAgain(c){c.exec('BEGIN');try{c.exec(cleanV2);c.exec('COMMIT');}catch(e){c.exec('ROLLBACK');throw e;}}
function assertCleanV2(c){const kept=new Set(['employees','accounts','password_records','preferences','employee_personnel','employee_avatars','storage_objects','app_meta','document_templates','employee_department_periods']);for(const {name} of c.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()){if(!kept.has(name))assert.equal(c.prepare(`SELECT count(*) n FROM ${name}`).get().n,0,name);}assert.equal(c.prepare('SELECT count(*) n FROM document_templates').get().n,9);for(const table of ['employees','accounts','password_records','employee_department_periods'])assert.equal(c.prepare(`SELECT count(*) n FROM ${table}`).get().n,1,table);assert.equal(c.prepare("SELECT id FROM employees").get().id,'demo-v24-owner');assert.deepEqual({...c.prepare('SELECT employee_id,department_id,starts,ends FROM employee_department_periods').get()},{employee_id:'demo-v24-owner',department_id:null,starts:'2000-01-01',ends:null});assert.equal(c.prepare("SELECT value FROM app_meta WHERE key='workspace_clean_v2'").get().value,'done');assert.equal(c.prepare("SELECT value FROM app_meta WHERE key='workspace_release'").get().value,'0.1');assert.deepEqual(c.prepare('PRAGMA foreign_key_check').all(),[]);}
test('Explicit clean v2 handles an existing uncleaned workspace, preserves owner, empties every business table and refuses a repeat',async()=>{
 const {c,req,own}=await fixture();const password=c.prepare("SELECT * FROM password_records WHERE account_id='demo-v24-account-owner'").get();
 c.prepare("INSERT INTO preferences(user_id,theme) VALUES('demo-v24-owner','glass')").run();
 c.prepare("INSERT INTO employee_personnel(employee_id,first_name) VALUES('demo-v24-owner','Owner')").run();
 c.prepare("INSERT INTO employee_avatars(employee_id,mime,image,updated) VALUES('demo-v24-owner','image/png',x'01','2026-11-21')").run();
 c.prepare("INSERT INTO app_meta VALUES('storage_backend','b2-native-v1')").run();
 cleanAgain(c);assertCleanV2(c);assert.deepEqual(c.prepare('SELECT * FROM password_records').get(),password);assert.equal(c.prepare('SELECT first_name FROM employee_personnel').get().first_name,'Owner');assert.equal(c.prepare('SELECT theme FROM preferences').get().theme,'glass');assert.equal(c.prepare('SELECT count(*) n FROM employee_avatars').get().n,1);assert.equal((await own('/bootstrap')).status,401);
 const login=await req('/login',{email:'exampleowner',password:'Fixture-Owner-Only7'});assert.equal(login.status,200);
 const add=await req('/directory/employees',{name:'New employee',email:'new@company.example',warehouse:'New'},login.cookie);assert.equal(add.status,200,JSON.stringify(add));assert.throws(()=>cleanAgain(c));assert.equal(c.prepare('SELECT count(*) n FROM employees').get().n,2);
});
test('Explicit clean v2 also removes data created AFTER the first v0.1 reset',async()=>{
 const {c,req}=await fixture();wipe(c);const login=await req('/login',{email:'exampleowner',password:'Fixture-Owner-Only7'});assert.equal(login.status,200);
 const add=await req('/directory/employees',{name:'New employee',email:'new@company.example',warehouse:'New'},login.cookie);assert.equal(add.status,200,JSON.stringify(add));
 c.prepare("INSERT INTO departments(id,name,active) VALUES('department-1','Склад Владивосток',1)").run();
 c.prepare("INSERT INTO app_meta VALUES('storage_backend','b2-native-v1')").run();
 cleanAgain(c);assertCleanV2(c);assert.equal((await req('/login',{email:'exampleowner',password:'Fixture-Owner-Only7'})).status,200);
});

test('Onboarding API authenticates, stores only personal completion and survives a fresh bootstrap',async()=>{
 const {c,own,req,as}=await fixture();const worker=await as('picker');
 assert.equal((await req('/profile/onboarding',{version:1,status:'completed'})).status,401);
 assert.deepEqual((await own('/bootstrap')).body.onboarding,{version:1,status:'new'});
 assert.equal((await worker('/profile/onboarding',{version:1,status:'completed',employeeId:'demo-v24-owner'})).status,422);
 assert.deepEqual((await worker('/profile/onboarding',{version:1,status:'skipped'})).body,{version:1,status:'skipped'});
 assert.deepEqual((await worker('/bootstrap')).body.onboarding,{version:1,status:'skipped'});
 assert.equal((await own('/bootstrap')).body.onboarding.status,'new');
 assert.equal((await worker('/profile/onboarding',{version:1,status:'completed'})).body.status,'completed');
 assert.equal((await worker('/profile/onboarding',{version:1,status:'skipped'})).body.status,'completed');
 assert.equal(c.prepare('SELECT employee_id FROM onboarding_progress').get().employee_id,'demo-v24-picker');
});
