import {mock as b2Mock} from './b2-mock.mjs';import {B2_PREFIX} from '../src/b2-storage.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readdirSync,readFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import worker from '../src/worker.mjs';import {ownerResetSql} from '../tools/owner-reset.mjs';import {pushEndpoint,vapidHeader,drainPush} from '../src/push.mjs';
async function fixture(){const c=new DatabaseSync(':memory:');c.exec('PRAGMA foreign_keys=ON');c.exec(readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort().map(n=>readFileSync('migrations/'+n,'utf8')).join('\n'));const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(seed.status,0,seed.stderr);c.exec(seed.stdout);c.exec(ownerResetSql('Fixture-Owner-Only7'));
 const DB={prepare(query){function bind(...args){const exec=()=>c.prepare(query).all(...args);return{bind,exec,first:async()=>exec()[0]??null,all:async()=>({results:exec()}),run:async()=>({results:exec()})};}return bind()},async batch(stmts){c.exec('BEGIN');try{const out=stmts.map(x=>({results:x.exec()}));c.exec('COMMIT');return out;}catch(e){c.exec('ROLLBACK');throw e;}}};
 const objects=new Map(), FILES={async put(id,b){objects.set(id,new Uint8Array(b));},async get(id){const b=objects.get(id);return b?{body:b,size:b.length}:null;},async delete(id){objects.delete(id);}};
 const origin='https://cactus-link-v24-manual-test.example.workers.dev',env={APP_ENV:'test',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off',DB,FILES};
 const req=async(path,data,cookie)=>{const r=await worker.fetch(new Request(origin+'/api'+path,{method:data===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);return {status:r.status,body:r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer()),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const o=await req('/login',{email:'exampleowner',password:'Fixture-Owner-Only7'});assert.equal(o.status,200);const own=(path,data)=>req(path,data,o.cookie);async function as(login){const inv=await own('/directory/employees/demo-v24-'+login+'/invite',{});assert.equal(inv.status,201);assert.equal((await req('/activate',{code:inv.body.code,password:'5831'})).status,200);const a=await req('/login',{email:login,password:'5831'});assert.equal(a.status,200);return (path,data)=>req(path,data,a.cookie);}const upload=async (purpose,name,bytes,cookie=o.cookie)=>{const r=await worker.fetch(new Request(origin+'/api/storage/upload?'+new URLSearchParams({purpose,name}),{method:'POST',headers:{origin,cookie,'content-type':'application/octet-stream'},body:bytes}),env);return {status:r.status,body:await r.json()};};return {c,req,own,as,upload,env,objects,cookie:o.cookie};}
import {scopedKeys,switchKeys} from '../src/access-policy.mjs';
import {currentMonth} from '../src/hr.mjs';
const person=k=>'demo-v24-'+k,month=currentMonth(),cfg={mode:'fixed',base:50000,normHours:0,metrics:[]};
const policy=(scopes)=>({scopes:{...Object.fromEntries(scopedKeys.map(k=>[k,'none'])),...scopes},switches:Object.fromEntries(switchKeys.map(k=>[k,false])),departmentScopes:{}});
const grant=(own,k,scopes,role='employee',permissions=[])=>own('/directory/employees/'+person(k)+'/access',{role,active:true,permissions,policy:policy(scopes)});
test('Payments: advance before accrual, scope, salary issuance, immutable history, admin reopen, audit',async()=>{
 const {own,as,c}=await fixture();const id=person('driver');assert.equal((await grant(own,'operator',{'payments.read':'all','payments.write':'all','payroll.manage':'all','time.write':'all'})).status,200);const acc=await as('operator'),driver=await as('driver');assert.equal((await driver('/plus/payments')).status,403);
 const change=async(data,who=acc)=>who('/plus/payments',{id,month,...data});let r=await change({action:'save',version:null,advanceCash:500000,advanceBank:500000,salaryCash:0,salaryBank:0});assert.equal(r.status,200,JSON.stringify(r));let v=r.body.version;r=await change({action:'advance',version:v});assert.equal(r.status,200,JSON.stringify(r));v=r.body.version;
 assert.equal((await change({action:'save',version:v,advanceCash:0,advanceBank:0,salaryCash:0,salaryBank:0})).status,409);assert.equal((await change({action:'salary',version:v})).status,409);
 assert.equal((await acc('/plus/motivations',{rows:[{id,config:cfg}]})).status,200);assert.equal((await own('/hr/lock',{month,locked:true})).status,200);r=await acc('/plus/payroll',{id,month,actual:[],advance:0,save:true});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.advance,1000000);assert.equal(r.body.gross,5000000);
 assert.equal((await change({action:'save',version:v,advanceCash:500000,advanceBank:500000,salaryCash:0,salaryBank:1})).status,422);
 r=await change({action:'save',version:v,advanceCash:500000,advanceBank:500000,salaryCash:1000000,salaryBank:3000000});assert.equal(r.status,200,JSON.stringify(r));v=r.body.version;r=await change({action:'salary',version:v});assert.equal(r.status,200,JSON.stringify(r));v=r.body.version;
 r=await acc('/plus/payments?month='+month);assert.equal(r.status,200);const paid=r.body.rows.find(x=>x.id===id);assert.ok(paid.salary_at&&paid.advance_at);assert.equal(paid.accrued,5000000);
 assert.equal((await acc('/plus/payroll',{id,month,actual:[],save:true})).status,409);assert.equal((await change({action:'save',version:v,advanceCash:500000,advanceBank:500000,salaryCash:0,salaryBank:4000000})).status,409);assert.equal((await change({action:'reopen',version:v,reason:'Коррекция'})).status,403);
 await own('/hr/lock',{month,locked:false});assert.equal((await acc('/hr/time',{employeeId:id,day:month+'-15',note:'',mark:'',minutes:60})).status,409);assert.throws(()=>c.prepare('UPDATE salary_history SET cents=1 WHERE employee_id=? AND month=?').run(id,month),/paid_salary_locked/);
 r=await change({action:'reopen',version:v,reason:'Исправление'},own);assert.equal(r.status,200,JSON.stringify(r));assert.equal((await acc('/hr/time',{employeeId:id,day:month+'-15',note:'',mark:'',minutes:60})).status,200);assert.ok(c.prepare("SELECT count(*) n FROM audit_events WHERE event_type='payroll.payment.reopen'").get().n);
});
test('Accountable: manager own ledger, accountant sees all permitted, employee denied, reversal keeps history',async()=>{
 const {own,as,c}=await fixture(),id=person('deputy');assert.equal((await grant(own,'operator',{'accountable.read':'all'})).status,200);const acc=await as('operator'),employee=await as('picker');const senior=await as('deputy');assert.equal((await senior('/plus/accountable')).status,403);assert.equal((await grant(own,'deputy',{'accountable.read':'self','accountable.write':'self'},'deputy')).status,200);const manager=await as('deputy');assert.equal((await employee('/plus/accountable')).status,403);assert.equal((await manager('/plus/accountable')).body.people.length,1);
 const input={employeeId:id,id:crypto.randomUUID(),day:month+'-01',kind:'income',cents:1000000,comment:'Выдано на расходы'};let r=await manager('/plus/accountable',input);assert.equal(r.status,200,JSON.stringify(r));r=await manager('/plus/accountable',{...input,id:crypto.randomUUID(),kind:'expense',cents:250000,comment:'Покупка'});assert.equal(r.status,200,JSON.stringify(r));const expense=r.body.id;
 assert.equal((await acc('/plus/accountable?id='+id)).body.people.find(x=>x.id===id).balance,750000);assert.equal((await manager('/plus/accountable?id='+person('owner'))).status,403);assert.equal((await acc('/plus/accountable',{...input,id:crypto.randomUUID()})).status,403);
 r=await manager('/plus/accountable',{employeeId:id,id:crypto.randomUUID(),day:month+'-02',comment:'Возврат',reversalOf:expense});assert.equal(r.status,200,JSON.stringify(r));assert.equal((await manager('/plus/accountable')).body.people[0].balance,1000000);assert.equal((await manager('/plus/accountable')).body.rows.length,3);assert.equal((await manager('/plus/accountable',{employeeId:id,id:crypto.randomUUID(),day:month+'-02',comment:'Повтор',reversalOf:expense})).status,409);
 assert.equal(c.prepare("SELECT count(*) n FROM audit_events WHERE event_type LIKE 'accountable.%'").get().n,3);
});
test('Messenger: group creation, quote, shared pin, cross-chat forwarding with media, copy via text, member-only access, deletion',async()=>{
 const {own,as,upload,objects}=await fixture();for(const k of ['picker','driver','operator'])assert.equal((await own('/directory/employees/'+person(k)+'/access',{role:'employee',active:true,permissions:['chat.use']})).status,200);const picker=await as('picker'),driver=await as('driver'),outsider=await as('operator');
 const g=await own('/chat/groups',{title:'Склад',members:[person('picker'),person('driver')]});assert.equal(g.status,201,JSON.stringify(g));const group=g.body.id,prefix='/chat/groups/'+group;
 const bytes=Buffer.concat([Buffer.from([0,0,0,20]),Buffer.from('ftypisom'),Buffer.alloc(1024)]),file=await upload('chat','sample.mp4',bytes);assert.equal(file.status,201,JSON.stringify(file));
 const m=await own(prefix+'/messages',{nonce:crypto.randomUUID(),content:'Видео склада',file:{objectId:file.body.id}});assert.equal(m.status,201,JSON.stringify(m));const id=m.body.id;assert.equal((await outsider(prefix)).status,404);assert.equal((await outsider('/chat/action',{group,id,action:'pin'})).status,404);
 let r=await picker(prefix+'/messages',{nonce:crypto.randomUUID(),content:'Ответ',quote:id});assert.equal(r.status,201,JSON.stringify(r));assert.equal((await picker(prefix)).body.messages.at(-1).reply,'Видео склада');
 assert.equal((await picker('/chat/action',{group,id,action:'pin'})).status,200);assert.equal((await driver(prefix)).body.pin.id,id);
 r=await picker('/chat/action',{group,id,action:'forward',destination:{peer:person('driver')},nonce:crypto.randomUUID()});assert.equal(r.status,200,JSON.stringify(r));let forwarded=r.body.id;assert.deepEqual((await driver('/chat/files/'+forwarded)).body,bytes);assert.equal((await outsider('/chat/files/'+forwarded)).status,404);assert.equal(objects.size,1);
 r=await driver('/chat/action',{peer:person('picker'),id:forwarded,action:'forward',destination:{group},nonce:crypto.randomUUID()});assert.equal(r.status,200,JSON.stringify(r));assert.equal((await picker(prefix)).body.messages.at(-1).forwarded,1);assert.deepEqual((await picker(prefix+'/files/'+r.body.id)).body,bytes);
 assert.equal((await picker('/chat/action',{group,id,action:'delete'})).status,403);assert.equal((await own('/chat/action',{group,id,action:'delete'})).status,200);assert.equal((await driver(prefix)).body.pin,null);assert.equal((await driver(prefix+'/files/'+id)).status,404);assert.deepEqual((await driver('/chat/files/'+forwarded)).body,bytes);
 assert.equal((await driver('/chat/action',{peer:person('picker'),id:forwarded,action:'pin'})).status,200);assert.equal((await picker('/chat/thread?peer='+person('driver'))).body.pin.id,forwarded);assert.equal((await driver('/chat/action',{peer:person('picker'),id:forwarded,action:'unpin'})).status,200);assert.equal((await picker('/chat/thread?peer='+person('driver'))).body.pin,null);
});

test('Salary cannot be issued after working minutes changed until recalculation, or while month is open',async()=>{
 const {own}=await fixture(),id=person('driver');
 const motivation=await own('/plus/motivations',{rows:[{id,config:{mode:'hourly',base:100,normHours:0,metrics:[]}}]});
 assert.equal(motivation.status,200);
 const change=data=>own('/plus/payments',{id,month,...data});
 assert.equal((await own('/hr/time',{employeeId:id,day:month+'-15',note:'',mark:'',minutes:120})).status,200);
 assert.equal((await own('/hr/lock',{month,locked:true})).status,200);
 let r=await own('/plus/payroll',{id,month,actual:[],save:true});assert.equal(r.status,200,JSON.stringify(r));
 const gross=r.body.gross;
 r=await change({action:'save',version:null,advanceCash:0,advanceBank:0,salaryCash:0,salaryBank:gross});assert.equal(r.status,200,JSON.stringify(r));
 r=await change({action:'advance',version:r.body.version});assert.equal(r.status,200);const version=r.body.version;
 assert.equal((await own('/hr/lock',{month,locked:false})).status,200);
 assert.equal((await change({action:'salary',version})).status,409);
 assert.equal((await own('/hr/time',{employeeId:id,day:month+'-15',note:'',mark:'',minutes:180})).status,200);
 assert.equal((await own('/hr/lock',{month,locked:true})).status,200);
 assert.equal((await change({action:'salary',version})).status,409);
 const state=await own('/plus/payments?month='+month);assert.equal(state.body.rows.find(x=>x.id===id).calculation_current,0);
 r=await own('/plus/payroll',{id,month,actual:[],save:true});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.gross,gross+10000);
 r=await change({action:'save',version,advanceCash:0,advanceBank:0,salaryCash:0,salaryBank:r.body.gross});assert.equal(r.status,200,JSON.stringify(r));
 assert.equal((await change({action:'salary',version:r.body.version})).status,200);
});


test('Workday payroll credits weekday leave and business trips and prevents stale payouts',async()=>{
 const {own}=await fixture(),id=person('driver'),month='2026-02';
 const config={mode:'workdays',base:40000,metrics:[{name:'Сборка',mode:'unit',bonus:10.25}]};
 const setMotivation=base=>own('/plus/motivations',{rows:[{id,config:{...config,base}}]});
 assert.equal((await setMotivation(40000)).status,200);
 const time=(day,minutes,mark)=>own('/hr/time',{employeeId:id,day:month+'-'+day,minutes,mark,note:''});
 assert.equal((await time('02',240,'')).status,200);
 assert.equal((await time('03',0,'К')).status,200);
 assert.equal((await time('07',0,'К')).status,200);
 const lock=locked=>own('/hr/lock',{month,locked});
 assert.equal((await lock(true)).status,200);
 const pay=options=>own('/plus/payroll',{id,month,actual:[2.5],...options});
 let r=await pay({});
 assert.equal(r.status,200,JSON.stringify(r));
 assert.deepEqual(r.body.workdays,{plannedDays:19,creditedDays:1,plannedMinutes:9120,creditedMinutes:480,verified:true});
 assert.equal(r.body.base,315789);
 assert.equal(r.body.gross,318352);
 const preview=r.body;
 assert.equal((await pay({save:true,preview:{...preview,gross:1}})).status,409);
 assert.equal((await pay({save:true,preview})).status,200);
 const payment=d=>own('/plus/payments',{...d,id,month});
 r=await payment({action:'save',version:null,advanceCash:0,advanceBank:0,salaryCash:0,salaryBank:preview.gross});
 assert.equal(r.status,200,JSON.stringify(r));
 r=await payment({action:'advance',version:r.body.version});
 assert.equal(r.status,200);
 const version=r.body.version;
 assert.equal((await lock(false)).status,200);
 assert.equal((await time('03',0,'Б')).status,200);
 assert.equal((await lock(true)).status,200);
 assert.equal((await payment({action:'salary',version})).status,409);
 assert.equal((await setMotivation(42000)).status,200);
 const listed=await own('/plus/payments?month='+month);
 assert.equal(listed.body.rows.find(x=>x.id===id).calculation_current,0);
 assert.equal((await pay({save:true,preview})).status,409);
 r=await pay({save:true});
 assert.equal(r.status,200,JSON.stringify(r));
 assert.equal(r.body.base,110526);
 assert.equal(r.body.gross,113089);
 r=await payment({action:'save',version,advanceCash:0,advanceBank:0,salaryCash:0,salaryBank:r.body.gross});
 assert.equal(r.status,200);
 assert.equal((await payment({action:'salary',version:r.body.version})).status,200);
});

test('Approved vacation replaces old hours in timesheet and payroll, incl. transfer and closed months',async()=>{
 const {own}=await fixture(),id=person('driver'),month='2026-02';
 const day=value=>month+'-'+value;
 const request=async(value,sourceId)=>{
   const r=await own('/hr/vacations',{employeeId:id,starts:day(value),ends:day(value),sourceId});
   assert.equal(r.status,201,JSON.stringify(r));return r.body.id;
 };
 const approve=id=>own('/hr/vacations/'+id,{status:'approved'});
 const set=(date,minutes,mark='')=>own('/hr/time',{employeeId:id,day:day(date),minutes,mark,note:''});
 const lock=locked=>own('/hr/lock',{month,locked});
 const pay=save=>own('/plus/payroll',{id,month,actual:[],save});
 const read=async()=>(await own('/hr?month='+month)).body.time.filter(x=>x.employee_id===id).map(({day,minutes,mark})=>[day,minutes,mark]);
 assert.equal((await own('/plus/motivations',{rows:[{id,config:{mode:'workdays',base:40000,metrics:[]}}]})).status,200);
 assert.equal((await set('02',240)).status,200);
 assert.equal((await set('03',0,'К')).status,200);
 const first=await request('02');
 assert.equal((await approve(first)).status,200);
 assert.deepEqual(await read(),[[day('02'),0,'ОТ'],[day('03'),0,'К']]);
 let preview=await pay(false);
 assert.equal(preview.body.minutes,0);
 assert.deepEqual(preview.body.workdays,{plannedDays:19,creditedDays:2,plannedMinutes:9120,creditedMinutes:960,verified:true});
 assert.equal(preview.body.gross,421053);
 const move=await request('07',first);
 assert.equal((await lock(true)).status,200);
 assert.equal((await approve(move)).status,409);
 assert.equal((await lock(false)).status,200);
 assert.equal((await approve(move)).status,200);
 assert.deepEqual(await read(),[[day('02'),240,''],[day('03'),0,'К'],[day('07'),0,'ОТ']]);
 preview=await pay(false);
 assert.equal(preview.body.gross,315789);
 const report=await own('/plus/reports',{month,type:'time',fields:['days','hours'],employeeId:id});
 assert.deepEqual(report.body.rows,[[1,4]]);
 assert.equal((await lock(true)).status,200);
 assert.equal((await pay(true)).status,200);
 const payment=d=>own('/plus/payments',{id,month,...d});
 let p=await payment({action:'save',version:null,advanceCash:0,advanceBank:0,salaryCash:0,salaryBank:315789});
 assert.equal(p.status,200);
 p=await payment({action:'advance',version:p.body.version});assert.equal(p.status,200);
 p=await payment({action:'salary',version:p.body.version});assert.equal(p.status,200);
 const pending=await request('05');
 assert.equal((await lock(false)).status,200);
 assert.equal((await approve(pending)).status,409);
});

test('Invalid individual rows leave motivation, hours and stock batches unchanged',async()=>{
 const {own,c}=await fixture(),id=person('driver'),month='2026-02';
 const inputs=[
  ['/plus/motivations',{rows:[{id,config:{mode:'fixed',base:10,metrics:[]}},null]},'payroll_motivations'],
  ['/plus/time',{month,rows:[{id,day:month+'-02',minutes:15},null]},'time_entries'],
  ['/plus/inventory',{warehouse:'Склад',version:null,rows:[{section:1,sku:'A',name:'Товар',expected:'1'},null]},'inventory_books']
 ];
 for(const [path,body,table] of inputs){
   const count=()=>c.prepare('SELECT count(*) n FROM '+table).get().n,before=count();
   const result=await own(path,body);
   assert.equal(result.status,422,JSON.stringify(result));
   assert.equal(count(),before);
 }
});

test('Month closing follows motivation, locked timesheet, recalc, split, advance and salary within scope',async()=>{
 const {own,as}=await fixture(),id=person('driver'),month='2026-02',path='/plus/month-closing?month='+month;
 const status=async(call=own)=>{
   const result=await call(path);
   assert.equal(result.status,200,JSON.stringify(result));
   return result.body.rows.find(row=>row.id===id);
 };
 assert.equal((await status()).status,'motivation');
 const saveMotivation=base=>own('/plus/motivations',{rows:[{id,config:{...cfg,base}}]});
 assert.equal((await saveMotivation(50000)).status,200);
 assert.equal((await status()).status,'time'); // Empty cells are not treated as an error.
 assert.equal((await own('/hr/lock',{month,locked:true})).status,200);
 assert.equal((await status()).status,'calculate');
 const calculate=()=>own('/plus/payroll',{id,month,actual:[],save:true});
 assert.equal((await calculate()).status,200);
 assert.equal((await status()).status,'distribution');
 assert.equal((await saveMotivation(60000)).status,200);
 const stale=await status();
 assert.equal(stale.status,'recalculate');
 assert.equal(stale.reason,'motivation');
 assert.equal((await calculate()).status,200);
 const pay=data=>own('/plus/payments',{id,month,...data});
 let r=await pay({action:'save',version:null,advanceCash:0,advanceBank:0,salaryCash:0,salaryBank:6000000});
 assert.equal(r.status,200,JSON.stringify(r));
 assert.equal((await status()).status,'advance');
 r=await pay({action:'advance',version:r.body.version});
 assert.equal(r.status,200);
 assert.equal((await status()).status,'payment');
 assert.equal((await pay({action:'salary',version:r.body.version})).status,200);
 assert.equal((await status()).status,'paid');
 assert.equal((await status()).needsAction,false);

 const picker=await as('picker');
 assert.equal((await picker(path)).status,403);
 assert.equal((await grant(own,'operator',{'time.write':'self'})).status,200);
 const operator=await as('operator');
 const scoped=await operator(path);
 assert.equal(scoped.status,200,JSON.stringify(scoped));
 assert.deepEqual(scoped.body.rows.map(row=>[row.id,row.status,row.access.payroll,row.access.payments]),
   [[person('operator'),'time_locked',false,false]]);
 assert.equal((await own('/plus/month-closing?month=2026-13')).status,422);
});

test('Payroll history, actual corrections, prior month and scoped personal statement',async()=>{
 const {own,as,c}=await fixture(),id=person('driver'),m='2026-11';
 const driver=await as('driver'),other=await as('picker');
 const motivation=(base,version)=>own('/plus/motivations',{rows:[{id,config:{mode:'fixed',base,metrics:[]},...(version!==undefined?{version}:{})}]});
 assert.equal((await motivation(40000,null)).status,200);
 let state=(await own('/plus/payroll?month='+m)).body;
 const version=state.motivations.find(x=>x.employee_id===id).updated_at;
 assert.equal((await motivation(50000,version)).status,200);
 assert.equal((await motivation(60000,version)).status,409);
 assert.equal((await own('/hr/lock',{month:m,locked:true})).status,200);
 const pay=options=>own('/plus/payroll',{id,month:m,actual:[],...options});
 assert.equal((await pay({save:true,calculationVersion:null,bonus:1.005})).status,200);
 assert.equal((await pay({save:true,calculationVersion:null})).status,409);
 state=(await own('/plus/payroll?month='+m)).body;
 const calcVersion=state.calculations.find(x=>x.employee_id===id).updated_at;
 assert.equal((await pay({save:true,calculationVersion:calcVersion,bonus:100})).status,200);
 const prev='2026-10';assert.equal((await own('/hr/lock',{month:prev,locked:true})).status,200);
 assert.equal((await own('/plus/payroll',{id,month:prev,actual:[],save:true})).status,200);
 const path='/plus/payroll-statement?id='+id+'&month='+m;
 let row=await driver(path);assert.equal(row.status,200,JSON.stringify(row));assert.equal(row.body.final,5010000);assert.equal(row.body.previous,5000000);assert.equal(row.body.transferred,0);
 assert.equal((await other(path)).status,403);
 assert.equal((await driver('/plus/payroll-history?id='+id+'&month='+m)).status,403);
 const payment=data=>own('/plus/payments',{id,month:m,...data});
 let p=await payment({action:'save',version:null,advanceCash:0,advanceBank:1000000,salaryCash:0,salaryBank:4010000});assert.equal(p.status,200);
 p=await payment({action:'advance',version:p.body.version});assert.equal(p.status,200);
 row=await driver(path);assert.equal(row.body.transferred,1000000);
 const adj={id:crypto.randomUUID(),employeeId:id,month:m,cents:150000,method:'bank',reason:'Доплата за переработку'};
 assert.equal((await own('/plus/payroll-adjustment',adj)).status,409);
 p=await payment({action:'salary',version:p.body.version});assert.equal(p.status,200);
 assert.equal((await driver('/plus/payroll-adjustment',adj)).status,403);
 assert.equal((await own('/plus/payroll-adjustment',adj)).status,200);
 assert.equal((await own('/plus/payroll-adjustment',adj)).status,200); // idempotent retry
 assert.equal((await own('/plus/payroll-adjustment',{...adj,cents:150001})).status,409);
 assert.equal((await own('/plus/payroll-adjustment',{...adj,id:crypto.randomUUID(),cents:-50000,method:'cash',reason:'Возврат переплаты'})).status,200);
 assert.equal((await own('/plus/payroll-adjustment',{...adj,id:crypto.randomUUID(),cents:-999999999})).status,409);
 row=await driver(path);assert.equal(row.body.earnings.cents,5010000);assert.equal(row.body.final,5110000);assert.equal(row.body.transferred,5110000);assert.equal(row.body.delta,100000);assert.equal(row.body.adjustments.length,2);assert.equal(row.body.canAdjust,false);
 assert.equal((await own(path)).body.canAdjust,true);
 const history=(await own('/plus/payroll-history?id='+id+'&month='+m)).body.rows;
 assert.ok(history.some(x=>x.event_type==='payroll.motivation.change'&&x.detail.before.baseCents===4000000&&x.detail.after.baseCents===5000000));
 assert.ok(history.some(x=>x.event_type==='payroll.calculation.change'&&x.detail.before.bonusCents===101));
 assert.equal(history.filter(x=>x.event_type==='payroll.adjustment').length,2);
 assert.equal((await payment({action:'reopen',version:p.body.version,reason:'Проверка'})).status,409);
 assert.equal(c.prepare('SELECT cents FROM salary_history WHERE employee_id=? AND month=?').get(id,m).cents,5010000);
 const report=await own('/plus/reports',{month:m,type:'salary',employeeId:id,fields:['gross','advance','payout']});assert.deepEqual(report.body.rows,[[51100,10000,41100]]);
});

test('Unverified workday calendar allows preview but prevents final salary save',async()=>{
 const {own}=await fixture(),id=person('driver'),month='2028-01';
 assert.equal((await own('/plus/motivations',{rows:[{id,config:{mode:'workdays',base:40000,metrics:[]}}]})).status,200);
 assert.equal((await own('/hr/lock',{month,locked:true})).status,200);
 const preview=await own('/plus/payroll',{id,month,actual:[]});assert.equal(preview.status,200);assert.equal(preview.body.workdays.verified,false);
 assert.equal((await own('/plus/payroll',{id,month,actual:[],save:true})).status,422);
});

test('CACTUS eight-hour norm: November preview, credited trip, stale accrual, and paid history',async t=>{
 const {own,c}=await fixture();t.after(()=>c.close());const id=person('driver'),month='2026-11';
 c.prepare('DELETE FROM time_entries WHERE employee_id=? AND substr(day,1,7)=?').run(id,month);
 assert.equal((await own('/plus/motivations',{rows:[{id,config:{mode:'workdays',base:50000,metrics:[]}}]})).status,200);
 const time=(day,minutes,mark)=>own('/hr/time',{employeeId:id,day,minutes,mark,note:''});
 assert.equal((await time('2026-11-02',60,'')).status,200);
 const pay=opts=>own('/plus/payroll',{id,month,actual:[],...opts});
 let r=await pay({});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.base,31250);
 assert.equal((await time('2026-11-03',0,'К')).status,200);
 assert.equal((await time('2026-11-04',0,'К')).status,200);
 const hr=await own('/hr?month='+month);assert.equal(hr.body.calendar.plannedMinutes,9600);
 assert.equal((await own('/hr/lock',{month,locked:true})).status,200);
 r=await pay({save:true});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.gross,281250);assert.deepEqual(r.body.workdays,{plannedDays:20,creditedDays:1,plannedMinutes:9600,creditedMinutes:480,verified:true});
 const current=c.prepare('SELECT calculation FROM payroll_calculations WHERE employee_id=? AND month=?').get(id,month).calculation;
 const prior=JSON.parse(current);prior.workdays.plannedMinutes=9540;prior.workdays.creditedMinutes=420;
 c.prepare('UPDATE payroll_calculations SET calculation=? WHERE employee_id=? AND month=?').run(JSON.stringify(prior),id,month);
 const payment=opts=>own('/plus/payments',{id,month,...opts});
 r=await payment({action:'save',version:null,advanceCash:0,advanceBank:0,salaryCash:281250,salaryBank:0});assert.equal(r.status,200,JSON.stringify(r));
 r=await payment({action:'advance',version:r.body.version});assert.equal(r.status,200,JSON.stringify(r));
 const version=r.body.version;
 assert.equal((await own('/plus/payments?month='+month)).body.rows.find(x=>x.id===id).calculation_current,0);
 assert.equal((await payment({action:'salary',version})).status,409);
 assert.equal((await pay({save:true})).status,200);
 r=await payment({action:'salary',version});assert.equal(r.status,200,JSON.stringify(r));
 const stored=c.prepare('SELECT cents FROM salary_history WHERE employee_id=? AND month=?').get(id,month).cents;
 assert.equal((await pay({save:true})).status,409);assert.equal(c.prepare('SELECT cents FROM salary_history WHERE employee_id=? AND month=?').get(id,month).cents,stored);
});


test('Messenger stickers: built-in and private packs, nonce, forwarding, archive history, avatars and storage retention',async()=>{
 const {own,as,upload,objects,env,c,cookie}=await fixture();
 for(const k of ['picker','driver','operator'])assert.equal((await own('/directory/employees/'+person(k)+'/access',{role:'employee',active:true,permissions:['chat.use']})).status,200);
 const picker=await as('picker'),driver=await as('driver'),outsider=await as('operator');
 let catalog=await own('/chat/stickers');assert.equal(catalog.status,200);assert.equal(catalog.body.packs[0].stickers.length,9);
 const nonce=crypto.randomUUID(),input={peer:person('picker'),message:'',sticker:'cactus:hello',nonce};
 let result=await own('/chat',input);assert.equal(result.status,201,JSON.stringify(result));const builtInId=result.body.id;
 result=await own('/chat',input);assert.equal(result.body.duplicate,true);assert.equal((await own('/chat',{...input,sticker:'cactus:like'})).status,409);
 let thread=await picker('/chat/thread?peer='+person('owner'));assert.equal(thread.body.messages.at(-1).sticker_id,'cactus:hello');assert.equal((await own('/chat/edit',{id:builtInId,message:'Нельзя'})).status,422);
 assert.equal((await picker('/chat/action',{peer:person('owner'),id:builtInId,action:'pin'})).status,200);assert.equal((await picker('/chat/thread?peer='+person('owner'))).body.pin.sticker_id,'cactus:hello');
 const group=(await own('/chat/groups',{title:'Стикеры',members:[person('picker'),person('driver')]})).body.id,groupPath='/chat/groups/'+group;
 result=await picker('/chat/action',{peer:person('owner'),id:builtInId,action:'forward',destination:{group},nonce:crypto.randomUUID()});assert.equal(result.status,200,JSON.stringify(result));assert.equal((await driver(groupPath)).body.messages.at(-1).sticker_id,'cactus:hello');
 const pack=(await own('/chat/stickers/packs',{title:'Наша бригада'})).body;assert.ok(pack.id.startsWith('pack_'));
 const bytes=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0,82,71,66]),file=await upload('chat','team.png',bytes);assert.equal(file.status,201);
 const sticker=(await own(`/chat/stickers/packs/${pack.id}/items`,{objectId:file.body.id,label:'Молодцы'})).body;assert.ok(sticker.id.startsWith('stk_'));
 assert.equal((await picker(`/chat/stickers/packs/${pack.id}/items`,{objectId:file.body.id,label:'Чужой'})).status,404);
 assert.equal((await picker('/chat/stickers')).body.packs.some(item=>item.id===pack.id),false);
 assert.equal((await picker('/chat',{peer:person('owner'),message:'',sticker:sticker.id,nonce:crypto.randomUUID()})).status,404);
 assert.equal((await outsider('/chat/stickers/image/'+sticker.id)).status,404);assert.deepEqual((await own('/chat/stickers/image/'+sticker.id)).body,bytes);
 const customNonce=crypto.randomUUID(),customInput={peer:person('picker'),message:'',sticker:sticker.id,nonce:customNonce};
 result=await own('/chat',customInput);assert.equal(result.status,201,JSON.stringify(result));const customMessage=result.body.id;
 assert.equal((await own('/chat',customInput)).body.duplicate,true);assert.deepEqual((await picker('/chat/stickers/image/'+sticker.id)).body,bytes);assert.equal((await outsider('/chat/stickers/image/'+sticker.id)).status,404);
 const groupNonce=crypto.randomUUID(),groupInput={content:'',sticker:sticker.id,nonce:groupNonce};result=await own(groupPath+'/messages',groupInput);assert.equal(result.status,201,JSON.stringify(result));assert.equal((await own(groupPath+'/messages',groupInput)).body.duplicate,true);assert.deepEqual((await driver('/chat/stickers/image/'+sticker.id)).body,bytes);
 result=await picker('/chat/action',{peer:person('owner'),id:customMessage,action:'forward',destination:{peer:person('driver')},nonce:crypto.randomUUID()});assert.equal(result.status,200,JSON.stringify(result));assert.equal((await driver('/chat/thread?peer='+person('picker'))).body.messages.at(-1).sticker_id,sticker.id);
 assert.equal((await own(`/chat/stickers/packs/${pack.id}/archive`,{archived:true})).status,200);assert.equal((await own('/chat/stickers')).body.packs.some(item=>item.id===pack.id),false);
 assert.equal((await own('/chat',{peer:person('picker'),message:'',sticker:sticker.id,nonce:crypto.randomUUID()})).status,404);assert.deepEqual((await picker('/chat/stickers/image/'+sticker.id)).body,bytes);assert.equal((await picker('/chat/thread?peer='+person('owner'))).body.messages.at(-1).sticker_id,sticker.id);
 c.prepare('UPDATE storage_objects SET created_at=? WHERE id=?').run(Date.now()-90000000,file.body.id);const {sweepStorage}=await import('../src/storage.mjs');await sweepStorage(env);assert.equal(objects.has(file.body.id),true);
 const avatarBytes=Buffer.from([137,80,78,71,13,10,26,10,65,66]),avatar=await upload('avatar','owner.png',avatarBytes,cookie);assert.equal(avatar.status,201);assert.equal((await own('/profile/avatar',{objectId:avatar.body.id})).status,200);assert.deepEqual((await picker('/chat/people/'+person('owner')+'/avatar')).body,avatarBytes);assert.equal((await picker('/chat/people/missing/avatar')).status,404);
});
