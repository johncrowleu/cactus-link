import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import worker from '../src/worker.mjs';
import {ownerResetSql} from '../tools/owner-reset.mjs';
import {enqueueVacationReminders} from '../src/vacation-register.mjs';
import pdfLib from 'pdf-lib';
const {PDFDocument}=pdfLib;

const origin='https://cactus-link-v24-manual-test.example.workers.dev';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
async function fixture(t){
 const c=new DatabaseSync(':memory:');t.after(()=>c.close());c.exec('PRAGMA foreign_keys=ON');for(const n of readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort())c.exec(readFileSync('migrations/'+n,'utf8'));
 const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(seed.status,0,seed.stderr);c.exec(seed.stdout);c.exec(ownerResetSql('Fixture-Owner-Only7'));
 const DB={prepare(query){function bind(...args){const exec=()=>{const rows=c.prepare(query).all(...args);return{results:rows,meta:{changes:c.prepare('SELECT changes() n').get().n},success:true};};return{bind,exec,first:async()=>exec().results[0]??null,all:async()=>exec(),run:async()=>exec()};}return bind();},async batch(stmts){c.exec('BEGIN');try{const out=stmts.map(x=>x.exec());c.exec('COMMIT');return out;}catch(e){c.exec('ROLLBACK');throw e;}}};
 const objects=new Map(),FILES={async put(id,b){objects.set(id,new Uint8Array(await new Response(b).arrayBuffer()));},async get(id){const b=objects.get(id);return b?{body:b,size:b.length,arrayBuffer:async()=>b.slice().buffer}:null;},async delete(id){objects.delete(id);}};
 const env={APP_ENV:'test',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off',PORT_READY:'no',DB,FILES};
 const req=async(path,data,cookie)=>{const raw=data instanceof Uint8Array||Buffer.isBuffer(data),r=await worker.fetch(new Request(origin+'/api'+path,{method:data===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':raw?'application/octet-stream':'application/json'})},...(data===undefined?{}:{body:raw?data:JSON.stringify(data)})}),env,{waitUntil(p){p.catch(()=>{});}});const type=r.headers.get('content-type')||'';return{status:r.status,body:type.includes('json')?await r.json():Buffer.from(await r.arrayBuffer()),cookie:r.headers.get('set-cookie')?.split(';')[0],headers:r.headers};};
 const login=async(email,password)=>(await req('/login',{email,password})).cookie;
 const own=async(path,data)=>req(path,data,await login('exampleowner','Fixture-Owner-Only7'));
 const activate=async role=>{const inv=await own('/directory/employees/demo-v24-'+role+'/invite',{});assert.equal(inv.status,201,JSON.stringify(inv));assert.equal((await req('/activate',{code:inv.body.code,password:'Test-Pass-4831'})).status,200);return login(role,'Test-Pass-4831');};
 return{c,DB,req,own,login,activate,objects};
}
async function approvedVacation(own,employeeId='demo-v24-picker',starts='2027-03-10',ends='2027-03-16'){
 const r=await own('/hr/vacations',{employeeId,starts,ends,reason:'Годовой план'});assert.equal(r.status,201,JSON.stringify(r));const id=r.body.id;const d=await own('/hr/vacations/'+id,{status:'approved',note:'Согласовано'});assert.equal(d.status,200,JSON.stringify(d));return id;
}
async function scan(own,id,version,bytes=png,name='scan.png'){
 const up=await own('/storage/upload?purpose=document&name='+encodeURIComponent(name),bytes);assert.equal(up.status,201,JSON.stringify(up));const r=await own('/documents/cases/'+id+'/scan',{version,objectId:up.body.id});assert.equal(r.status,201,JSON.stringify(r));return r.body;
}

test('HR catalogue has nine ready forms and complete vacation document cycle with PDF scan, routing, comments, notifications and archive',async t=>{
 const {c,req,own,activate,objects}=await fixture(t),reqWith=(cookie,path,data)=>req(path,data,cookie),deputy=await activate('deputy'),vacationId=await approvedVacation(own);
 const managerId='demo-v24-operator';
 c.prepare("UPDATE accounts SET role_key='manager' WHERE employee_id=?").run(managerId);
 c.prepare("UPDATE departments SET leader_id=? WHERE id=(SELECT department_id FROM employees WHERE id='demo-v24-picker')").run(managerId);
 c.prepare("INSERT OR REPLACE INTO permission_overrides SELECT id,'documents.use',1 FROM accounts WHERE employee_id=?").run(managerId);
 const manager=await activate('operator');
 const catalogue=await own('/documents');assert.equal(catalogue.status,200);assert.equal(catalogue.body.templates.length,9);assert.equal(catalogue.body.canManage,true);
 const bodies=c.prepare("SELECT body_text FROM document_templates WHERE id LIKE 'hr-%'").all();assert.equal(bodies.length,9);for(const row of bodies){assert(!row.body_text.includes('\\n'),'Built-in forms must not expose literal newline escapes');assert(row.body_text.includes('\n'));}
 const pre=await own('/documents/prefill?employeeId=demo-v24-picker&kind=vacation&vacationId='+vacationId);assert.equal(pre.status,200,JSON.stringify(pre));assert.equal(pre.body.fields['ДНЕЙ'],'7');assert.equal(pre.body.remaining,29);
 const made=await own('/documents/cases',{templateId:'hr-vacation',employeeId:'demo-v24-picker',vacationId,fields:{}});assert.equal(made.status,201,JSON.stringify(made));const id=made.body.id;
 let card=await own('/documents/cases/'+id);assert.equal(card.status,200,JSON.stringify(card));assert.equal(card.body.document.status,'draft');assert(!('docx' in card.body.document));assert(!('pdf_base' in card.body.document));
 const printed=await own('/documents/cases/'+id+'/print?format=pdf');assert.equal(printed.status,200);assert.equal(printed.body.subarray(0,5).toString(),'%PDF-');const pdf=await PDFDocument.load(printed.body);assert.equal(pdf.getPageCount(),1);
 const scanned=await scan(own,id,1);assert.equal(scanned.version,2);assert.equal(c.prepare('SELECT count(*) n FROM hr_document_versions WHERE case_id=?').get(id).n,1);assert.equal(c.prepare('SELECT mime FROM hr_document_versions WHERE case_id=?').get(id).mime,'application/pdf');assert.equal(objects.size,2);
 const sent=await own('/documents/cases/'+id+'/send',{version:2,recipientId:'demo-v24-deputy',note:'Проверь подпись'});assert.equal(sent.status,200,JSON.stringify(sent));
 const list=await own('/documents/cases');assert.equal(list.body.counts.outgoing,1);assert.equal(list.body.counts.unchecked,1);
 const incoming=await reqWith(deputy,'/documents/cases');assert.equal(incoming.body.counts.incoming,1);assert.equal(incoming.body.documents[0].id,id);
 const comment=await reqWith(deputy,'/documents/cases/'+id+'/comment',{body:'Реквизиты совпадают'});assert.equal(comment.status,201,JSON.stringify(comment));
 const path='/documents/cases/'+id;
 assert.equal((await reqWith(deputy,path)).body.document.canApprove,false);
 const denied=await reqWith(deputy,path+'/action',{version:3,action:'sign'});assert.equal(denied.status,403,JSON.stringify(denied));
 const checked=await reqWith(deputy,path+'/action',{version:3,action:'check'});assert.equal(checked.status,200,JSON.stringify(checked));
 const handedOff=await reqWith(deputy,path+'/send',{version:checked.body.version,recipientId:managerId});assert.equal(handedOff.status,200,JSON.stringify(handedOff));
 assert.equal((await reqWith(manager,path)).body.document.canApprove,true);
 const approved=await reqWith(manager,path+'/action',{version:handedOff.body.version,action:'approve'});assert.equal(approved.status,200,JSON.stringify(approved));
 const signed=await reqWith(manager,path+'/action',{version:approved.body.version,action:'sign',note:'Подписано'});assert.equal(signed.status,200,JSON.stringify(signed));
 assert.equal(c.prepare('SELECT status FROM vacations WHERE id=?').get(vacationId).status,'approved');
 card=await reqWith(deputy,'/documents/cases/'+id);assert.equal(card.body.document.status,'signed');assert.ok(card.body.versions[0].id);assert.ok(card.body.comments.length);assert.ok(card.body.events.some(e=>e.action==='sent'));
 const file=await reqWith(deputy,'/documents/cases/'+id+'/versions/'+card.body.versions[0].id);assert.equal(file.status,200);assert.equal(file.body.subarray(0,5).toString(),'%PDF-');
 const notices=await reqWith(deputy,'/notifications?category=documents&state=all');assert.equal(notices.status,200,JSON.stringify(notices));assert.ok(notices.body.items.some(x=>x.destination==='paperwork/'+id));
 const archived=await own('/documents/cases/'+id+'/action',{version:signed.body.version,action:'archive'});assert.equal(archived.status,200,JSON.stringify(archived));assert.equal((await own('/documents/cases')).body.counts.archived,1);
 assert.deepEqual(c.prepare('PRAGMA foreign_key_check').all(),[]);

});

// The helpers above intentionally use the same request bridge for all roles.
function roleRequest(fixture,cookie){return(path,data)=>fixture.req(path,data,cookie);}

test('New scan is an immutable unchecked version; stale writes and unrelated employees cannot alter the case',async t=>{
 const f=await fixture(t),deputy=await f.activate('deputy'),driver=await f.activate('driver'); await approvedVacation(f.own);await f.c.prepare("INSERT INTO permission_overrides VALUES('demo-v24-account-driver','documents.use',1)").run();
 // Re-authenticate after the permission change.
 const driverCookie=await f.login('driver','Test-Pass-4831');
 const made=await f.own('/documents/cases',{templateId:'hr-vacation',employeeId:'demo-v24-picker',fields:{}}),id=made.body.id;await scan(f.own,id,1);
 const send=f.own('/documents/cases/'+id+'/send',{version:2,recipientId:'demo-v24-deputy'});assert.equal((await send).status,200);
 assert.equal((await roleRequest(f,driverCookie)('/documents/cases/'+id)).status,404);
 assert.equal((await roleRequest(f,deputy)('/documents/cases/'+id+'/action',{version:1,action:'check'})).status,409);
 assert.equal((await roleRequest(f,deputy)('/documents/cases/'+id+'/action',{version:3,action:'check'})).status,200);
 const second=await scan(f.own,id,4);assert.equal(second.version,5);assert.equal(second.ordinal,2);
 const card=await f.own('/documents/cases/'+id);assert.equal(card.body.document.status,'review');assert.equal(card.body.document.checked_at,null);assert.equal(card.body.versions.length,2);assert.notEqual(card.body.versions[0].id,card.body.versions[1].id);
});

test('Transfer document creates and atomically approves the linked move; closed months leave both records unchanged',async t=>{
 const f=await fixture(t),deputy=await f.activate('deputy'),source=await approvedVacation(f.own,'demo-v24-picker','2027-04-05','2027-04-11');
 const made=await f.own('/documents/cases',{templateId:'hr-transfer',employeeId:'demo-v24-picker',vacationId:source,fields:{'НОВАЯ_ДАТА_С':'2027-05-10','НОВАЯ_ДАТА_ПО':'2027-05-16','ДНЕЙ':'7','ОСНОВАНИЕ':'Производственная необходимость'}});assert.equal(made.status,201,JSON.stringify(made));const id=made.body.id;
 const requested=f.c.prepare('SELECT * FROM vacations WHERE id=?').get(made.body.vacationId);assert.equal(requested.status,'requested');assert.equal(requested.source_id,source);assert.equal(requested.planned_starts,'2027-04-05');
 await scan(f.own,id,1);assert.equal((await f.own('/documents/cases/'+id+'/send',{version:2,recipientId:'demo-v24-deputy'})).status,200);
 const result=await f.own('/documents/cases/'+id+'/action',{version:3,action:'approve',note:'Перенос подтверждён'});assert.equal(result.status,200,JSON.stringify(result));
 assert.equal(f.c.prepare('SELECT status FROM vacations WHERE id=?').get(source).status,'cancelled');assert.equal(f.c.prepare('SELECT status FROM vacations WHERE id=?').get(requested.id).status,'approved');assert.equal(f.c.prepare('SELECT status FROM hr_document_cases WHERE id=?').get(id).status,'approved');assert.ok(f.c.prepare('SELECT count(*) n FROM vacation_history WHERE vacation_id=?').get(source).n>=2);
 const source2=await approvedVacation(f.own,'demo-v24-picker','2027-07-05','2027-07-11');await f.own('/hr/lock',{month:'2027-08',locked:true});
 const moved=await f.own('/documents/cases',{templateId:'hr-transfer',employeeId:'demo-v24-picker',vacationId:source2,fields:{'НОВАЯ_ДАТА_С':'2027-08-10','НОВАЯ_ДАТА_ПО':'2027-08-16','ДНЕЙ':'7','ОСНОВАНИЕ':'Проверка закрытого месяца'}}),lockedId=moved.body.id;await scan(f.own,lockedId,1);await f.own('/documents/cases/'+lockedId+'/send',{version:2,recipientId:'demo-v24-deputy'});
 const denied=await f.own('/documents/cases/'+lockedId+'/action',{version:3,action:'approve'});assert.equal(denied.status,409,JSON.stringify(denied));assert.equal(f.c.prepare('SELECT status FROM vacations WHERE id=?').get(moved.body.vacationId).status,'requested');assert.equal(f.c.prepare('SELECT version FROM hr_document_cases WHERE id=?').get(lockedId).version,3);
});

test('Annual register clips cross-year days, preserves years and history, edits entitlement only as owner and sends reminders once',async t=>{
 const f=await fixture(t),employee='demo-v24-picker',vacationId=await approvedVacation(f.own,employee,'2026-12-28','2027-01-06');
 for(const [year,used] of [[2026,4],[2027,6]]){const r=await f.own('/hr/vacation-register?year='+year);assert.equal(r.status,200,JSON.stringify(r));const row=r.body.rows.find(x=>x.id===employee);assert.equal(row.entitled,36);assert.equal(row.used,used);assert.equal(row.remaining,36-used);assert.ok(r.body.availableYears.includes(2026)&&r.body.availableYears.includes(2027));assert.ok(r.body.history.some(x=>x.vacation_id===vacationId));}
 assert.equal((await f.own('/hr/vacation-entitlement',{employeeId:employee,year:2027,days:40})).status,200);assert.equal((await f.own('/hr/vacation-register?year=2027')).body.rows.find(x=>x.id===employee).remaining,34);
 const at=Date.parse('2026-12-12T01:00:00Z');assert.equal((await enqueueVacationReminders(f.DB,at)).created,0);
 const due=Date.parse('2026-12-13T20:00:00Z');assert.equal((await enqueueVacationReminders(f.DB,due)).created,2);assert.equal((await enqueueVacationReminders(f.DB,due)).created,0);assert.equal(f.c.prepare('SELECT count(*) n FROM vacation_reminders').get().n,2);assert.equal(f.c.prepare("SELECT count(*) n FROM push_queue WHERE id LIKE 'vac-reminder:%'").get().n,2);
 const picker=await f.activate('picker'),ownList=await roleRequest(f,picker)('/hr/vacation-register?year=2026');assert.equal(ownList.body.rows.length,1);assert.equal(ownList.body.rows[0].id,employee);assert.equal((await roleRequest(f,picker)('/hr/vacation-entitlement',{employeeId:employee,year:2027,days:1})).status,403);
});

test('Owner adds multiple custom templates, placeholders are validated and generated PDF is self-contained',async t=>{
 const f=await fixture(t),deputy=await f.activate('deputy');
 for(const title of ['Акт приёма','Согласие на обработку']){const r=await f.own('/documents/templates',{title,body:'Документ: '+title+'\nСотрудник: {ФИО}\nДата: {ДАТА_ДОКУМЕНТА}'});assert.equal(r.status,200,JSON.stringify(r));assert.equal((await f.own('/documents/templates/'+r.body.id)).body.title,title);}
 assert.equal((await f.own('/documents/templates',{title:'Ошибка',body:'{НЕИЗВЕСТНОЕ}'})).status,422);
 const made=await f.own('/documents/cases',{templateId:f.c.prepare("SELECT id FROM document_templates WHERE title='Акт приёма'").get().id,employeeId:'demo-v24-picker',fields:{}});assert.equal(made.status,201,JSON.stringify(made));const printed=await f.own('/documents/cases/'+made.body.id+'/print?format=pdf');assert.equal(printed.status,200);assert.equal(printed.body.subarray(0,5).toString(),'%PDF-');assert.equal((await PDFDocument.load(printed.body)).getPageCount(),1);
 assert.equal((await roleRequest(f,deputy)('/documents/templates',{title:'Нет права',body:'{ФИО}'})).status,403);
});
