import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {pbkdf2Sync} from 'node:crypto';
import test from 'node:test';
import worker from '../src/worker.mjs';
import {openInventoryWorkbook} from '../public/inventory-import.mjs';
import {quantity,revisionReportData} from '../src/operations.js';
import {priceKey} from '../src/revision-analytics.mjs';
import {deriveLegacy as passwordHash} from '../src/legacy-password.mjs';
import {readdirSync} from 'node:fs';

const origin='http://localhost';
const migrationPath=new URL('../migrations/',import.meta.url);
const sql=readdirSync(migrationPath).filter(name=>name.endsWith('.sql')).sort().map(name=>readFileSync(new URL(name,migrationPath),'utf8')).join('\n');
function database() {
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(sql);
  const db={
    prepare(query){
      function bind(...values){
        const execute=()=>sqlite.prepare(query).all(...values);
        return {bind,execute,all:async()=>({results:execute()}),run:async()=>({results:execute()}),first:async()=>execute()[0]??null};
      }
      return bind();
    },
    async batch(statements){
      sqlite.exec('BEGIN');
      try{const rows=statements.map(s=>({results:s.execute()}));sqlite.exec('COMMIT');return rows;}
      catch(e){sqlite.exec('ROLLBACK');throw e;}
    },
  };
  put(sqlite,'test-manager','Руководитель','Учебный склад','manager');
  put(sqlite,'test-worker-a','Сотрудник А');
  put(sqlite,'test-worker-b','Сотрудник Б');
  return {db,sqlite};
}
async function call(db,path,data,as,identity=false) {
  const headers={origin};
  if (as) headers.cookie=as;
  if(identity)headers['cf-connecting-ip']='127.0.0.1';
  if(data!==undefined)headers['content-type']='application/json';
  const response=await worker.fetch(new Request(origin+'/api'+path,{method:data===undefined?'GET':'POST',headers,body:data===undefined?undefined:JSON.stringify(data)}),{DB:db,APP_ENV:'test',LOCAL_PREVIEW:'on'});
  const type=response.headers.get('content-type');
  return {status:response.status,cookie:response.headers.get('set-cookie')?.split(';')[0],result:type.includes('json')?await response.json():new Uint8Array(await response.arrayBuffer())};
}
async function good(db,path,data,as,identity=false) {
  if(data&&path.endsWith('/prep/rows')&&data.version===undefined){const fresh=await call(db,path.replace(/\/rows$/,''),undefined,as,identity);data={...data,version:fresh.result.version};}
  const r=await call(db,path,data,as,identity);
  assert.ok(r.status<300,JSON.stringify(r.result));
  return r;
}
function put(sqlite,id,name,warehouse='Учебный склад',role='employee') {
  const salt='соль-123', hash=pbkdf2Sync('Весна 42',salt,16000,32,'sha256').toString('hex');
  sqlite.prepare('INSERT INTO employees(id,display_name,warehouse,active) VALUES (?,?,?,1)').run(id,name,warehouse);
  // The current policy derives a warehouse head's scope from the department hierarchy.
  const departmentId='fixture-'+warehouse;
  sqlite.prepare('INSERT OR IGNORE INTO departments(id,name,active) VALUES(?,?,1)').run(departmentId,warehouse);
  sqlite.prepare('UPDATE employees SET department_id=?,department=? WHERE id=?').run(departmentId,warehouse,id);
  if(role==='manager')sqlite.prepare('UPDATE departments SET leader_id=? WHERE id=?').run(id,departmentId);
  sqlite.prepare('INSERT INTO accounts(id,employee_id,email,username,role_key,active) VALUES (?,?,?,?,?,1)').run(id+'-account',id,id+'@example.com',id,role);
  sqlite.prepare("INSERT INTO password_records VALUES (?,'cl21-pbkdf2',?,16000,?)").run(id+'-account',salt,hash);
  const permissions=['chat.use','quiz.use'];
  if(role==='manager') permissions.push('revision.manage','quiz.manage');
  for(const value of permissions) sqlite.prepare('INSERT INTO permission_overrides VALUES (?,?,1)').run(id+'-account',value);
}
const input=(slot,form,vals,extras=[])=>({slot,version:form.version,draftToken:form.draftToken,counts:Object.fromEntries(form.items.map((p,i)=>[p.id,vals[i]])),extras});

test('Legacy PBKDF2, zero, exact decimal addition and expression range',async()=>{
  const salt='соль-123', password='  весна 42 ';
  assert.equal(await passwordHash(password,salt,16000),pbkdf2Sync(password,salt,16000,32,'sha256').toString('hex'));
  assert.equal(quantity('56−87+4485'),4454000);
  assert.equal(quantity('0,1+0,2'),300);
  assert.equal(quantity('0'),0);
  for(const value of ['2*4','1++2','=1+1','1-3','1,0001',''])assert.throws(()=>quantity(value));
});
test('One link and end-to-end revision: boundaries, handover, automatic check and arb, idempotency, Excel',async()=>{
  const {db,sqlite}=database();
  assert.equal((await call(db,'/demo',{role:'manager'})).status,404);
  const admin=(await good(db,'/login',{email:'test-manager',password:'Весна 42'})).cookie;
  const a=(await good(db,'/login',{email:'test-worker-a',password:'Весна 42'})).cookie;
  const b=(await good(db,'/login',{email:'test-worker-b',password:'Весна 42'})).cookie;
  put(sqlite,'replacement','Новая бригада');
  put(sqlite,'other','Чужой склад','Владивосток');
  const replacement=(await good(db,'/login',{email:'replacement@example.com',password:'Весна 42'})).cookie;
  const other=(await good(db,'/login',{email:'other@example.com',password:'Весна 42'})).cookie;
  assert.equal((await call(db,'/revisions')).status,401);
  assert.equal((await call(db,'/revisions',{title:'чужая'},a)).status,403);
  const posted=await good(db,'/revisions',{title:'Складской тест',rows:[
    {section:1,sku:'А',name:'Футболка',variant:'XL',address:'1',expected:'100'},
    {section:1,sku:'Б',name:'Чехол',expected:'0'},
    {section:2,sku:'В',name:'Пакет',expected:'5'},
  ]},admin);
  const id=posted.result.id, base='/revisions/'+id;
  assert.equal((await good(db,'/revisions',undefined,a)).result.length,0);
  assert.equal((await call(db,base+'/start',{},admin)).status,409);
  const init=(await good(db,base,undefined,admin)).result;
  for(const s of init.sections){
    await good(db,'/sections/'+s.id+'/assign',{slot:'first',user:'test-worker-a'},admin);
    assert.equal((await call(db,'/sections/'+s.id+'/assign',{slot:'second',user:'test-worker-a'},admin)).status,409);
    assert.equal((await call(db,'/sections/'+s.id+'/assign',{slot:'second',user:'other'},admin)).status,422);
    await good(db,'/sections/'+s.id+'/assign',{slot:'second',user:'test-worker-b'},admin);
  }
  await good(db,base+'/start',{},admin);
  assert.equal((await call(db,base,undefined,other)).status,404);
  const [s1,s2]=init.sections.map(s=>'/sections/'+s.id);
  const formA=(await good(db,s1,undefined,a)).result;
  assert.equal(formA.items[0].expected,undefined);
  await good(db,s1+'/draft',input('first',formA,['43+76','0']),a);
  const beforeHandover=(await good(db,base+'/progress',undefined,admin)).result;
  assert.equal(beforeHandover.totals.entered,2);
  assert.equal(beforeHandover.totals.remaining,4);
  assert.equal((await call(db,base+'/progress',undefined,a)).status,403);
  await good(db,s1+'/assign',{slot:'first',user:'replacement'},admin);
  const progress=(await good(db,base+'/progress',undefined,admin)).result;
  assert.equal(progress.rows[0].employee,'replacement');
  assert.equal(progress.rows[0].entered,2);
  assert.equal((await call(db,s1+'/submit',input('first',formA,['43+76','0']),a)).status,404);
  const formR=(await good(db,s1,undefined,replacement)).result;
  assert.equal(formR.draft.counts[formR.items[0].id].raw,'43+76');
  const formB=(await good(db,s1,undefined,b)).result;
  const firstData=input('first',formR,['43+76','0'],[{name:'Найденное',variant:'красный',qty:'2+3'}]);
  const secondData=input('second',formB,['100','0']);
  const outcomes=await Promise.all([good(db,s1+'/submit',firstData,replacement),good(db,s1+'/submit',secondData,b)]);
  assert.ok(outcomes.some(r=>r.result.stage==='check'));
  assert.equal((await good(db,s1+'/submit',firstData,replacement)).result.duplicate,true);
  assert.equal((await call(db,s1+'/submit',input('first',formR,['20','0']),replacement)).status,409);
  const check=(await good(db,s1,undefined,admin)).result;
  assert.equal(check.slot,'check');assert.equal(check.items.length,2);
  assert.equal(check.items[1].first,5000);
  assert.equal(check.items[1].second,0);
  assert.equal(check.items[0].first,119000);assert.equal(check.items[0].second,100000);
  assert.equal((await call(db,s1+'/submit',input('check',check,['118','5']),b)).status,403);
  assert.equal((await good(db,s1+'/submit',input('check',check,['118','5']),admin)).result.stage,'arb');
  const listings=(await good(db,base+'/arbitration',undefined,a)).result;
  assert.deepEqual(listings.sections,[1]);
  const overview=(await good(db,base+'/arbitration?section=1',undefined,a)).result;
  assert.equal(overview.sectionId,null);
  assert.deepEqual(overview.items.map(x=>[x.first,x.second,x.checked]),[[119000,100000,118000],[5000,0,5000]]);
  assert.equal((await call(db,base+'/arbitration',undefined,other)).status,404);
  const arb=(await good(db,s1,undefined,admin)).result;
  assert.equal(arb.items[0].checked,118000);
  assert.equal((await good(db,s1+'/submit',input('arb',arb,['117','4']),admin)).result.stage,'done');
  for(const [slot,cookie] of [['first',a],['second',b]]) {
    const f=(await good(db,s2,undefined,cookie)).result;
    await good(db,s2+'/submit',input(slot,f,['5']),cookie);
  }
  assert.equal((await good(db,s2,undefined,admin)).result.stage,'done');
  await good(db,base+'/close',{},admin);
  assert.equal((await call(db,base+'/report',undefined,b)).status,403);
  const xlsx=(await good(db,base+'/report',undefined,admin)).result;
  assert.equal(Buffer.from(xlsx.slice(0,4)).toString('hex'),'504b0304');
  if (process.env.CACTUS_TEST_XLSX)writeFileSync(process.env.CACTUS_TEST_XLSX,xlsx);
  sqlite.close();
});

test('Unreceived workflow: silent empty receipt, automatic control, exact permissions and status totals',async()=>{
  const {db,sqlite}=database();
  const mgr=(await good(db,'/login',{email:'test-manager',password:'Весна 42'})).cookie;
  const a=(await good(db,'/login',{email:'test-worker-a',password:'Весна 42'})).cookie;
  const b=(await good(db,'/login',{email:'test-worker-b',password:'Весна 42'})).cookie;
  const created=await good(db,'/revisions',{title:'Сбор',stock:{reasons:['Приёмка','Возврат'],statuses:['Брак','Продажа']}, rows:[{section:12,sku:'A',name:'Обычная',expected:1}]},mgr);
  const base='/revisions/'+created.result.id;
  const sid='/sections/'+(await good(db,base,undefined,mgr)).result.sections[0].id;
  await good(db,sid+'/assign',{slot:'first',user:'test-worker-a'},mgr);
  await good(db,sid+'/assign',{slot:'second',user:'test-worker-b'},mgr);
  await good(db,base+'/start',{},mgr);
  assert.equal((await call(db,base+'/stock',{rows:[]},b)).status,403);
  for(const [slot,who] of [['first',a],['second',b]]){
    const f=(await good(db,sid,undefined,who)).result;
    await good(db,sid+'/submit',input(slot,f,['1']),who);
  }
  assert.equal((await call(db,base+'/close',{},mgr)).status,409);
  const item={name:'Возвращённый товар',variant:'XL',reason:'Возврат',status:'Продажа'};
  assert.equal((await call(db,base+'/stock',{rows:[{...item,status:'Неизвестный статус',qty:4}]},a)).status,422);
  await good(db,base+'/stock',{rows:[{...item,qty:'4'}]},a);
  await good(db,base+'/stock',{rows:[]},b);
  await good(db,base+'/stock',{rows:[]},b);
  assert.equal((await good(db,base,undefined,b)).result.stock.groups.length,0);
  const get=async()=> (await good(db,base,undefined,mgr)).result.stock;
  const c=(await get()).groups[0];
  assert.equal(c.number,13);assert.equal(c.stage,'check');
  assert.equal((await call(db,base+'/stock-control',{number:13,stage:'check',rows:[{...item,qty:'2'}]},b)).status,403);
  const checked={number:13,stage:'check',rows:[{...item,qty:'2'}]};
  await good(db,base+'/stock-control',checked,mgr);
  assert.equal((await get()).groups[0].stage,'arb');
  const verdict={number:13,stage:'arb',rows:[{...item,qty:'3' }]};
  await good(db,base+'/stock-control',verdict,mgr);
  assert.equal((await good(db,base+'/stock-control',verdict,mgr)).result.duplicate,true);
  assert.equal((await get()).done,true);
  await good(db,base+'/close',{},mgr);
  sqlite.prepare('INSERT INTO inventory_price_values(type_key,type_name,product_key,name,variant,cents,updated_at) VALUES (?,?,?,?,?,?,?)').run('закупочная','Закупочная',priceKey(item.name,item.variant),item.name,item.variant,1250,1);
  const summary=(await good(db,base+'/unreceived-report',undefined,mgr)).result;
  assert.ok(summary.total.items>0);
  assert.equal(summary.byReason.find(x=>x.reason==='Приёмка').total,0);
  assert.equal(summary.priceTypeName,'Закупочная');
  assert.equal(summary.rows[0].reason,'Возврат');
  assert.equal(summary.rows[0].cents,1250);
  assert.equal(summary.rows[0].amount,'3750');
  assert.equal(summary.amount,'3750');
  assert.equal((await call(db,base+'/unreceived-report',undefined,a)).status,403);
  assert.equal((await call(db,base+'/unreceived-excel',undefined,b)).status,403);
  const excel=(await good(db,base+'/unreceived-excel',undefined,mgr)).result;
  assert.equal(Buffer.from(excel.slice(0,4)).toString('hex'),'504b0304');
  const {read,utils}=await import('xlsx'),workbook=read(excel,{type:'array'});
  const stockRows=utils.sheet_to_json(workbook.Sheets['Неоприходованный товар'],{header:1});
  assert.deepEqual(stockRows[0].slice(-2),['Цена','Сумма']);
  const stockLine=stockRows.find(row=>row[1]===item.name);
  assert.equal(stockLine.at(-2),12.5);
  assert.equal(stockLine.at(-1),37.5);
  const stockTotalsRows=utils.sheet_to_json(workbook.Sheets['Итоги по статусам'],{header:1});
  assert.deepEqual(stockTotalsRows.at(-1),['Сумма · Закупочная','Всего','',37.5]);

  const report=(await good(db,base+'/report',undefined,mgr)).result;
  if(process.env.CACTUS_STOCK_XLSX)writeFileSync(process.env.CACTUS_STOCK_XLSX,report);
  sqlite.close();
});

test('Shared theme and native messenger privacy',async()=>{
  const {db}=database();
  const a=(await good(db,'/login',{email:'test-worker-a',password:'Весна 42'})).cookie;
  const b=(await good(db,'/login',{email:'test-worker-b',password:'Весна 42'})).cookie;
  const m=(await good(db,'/login',{email:'test-manager',password:'Весна 42'})).cookie;
  const at=async(path,data,who=a)=>good(db,path,data,who);
  assert.equal((await at('/me')).result.user.theme,null);
  await at('/preferences',{theme:'glass'});
  assert.equal((await at('/me')).result.user.theme,'glass');
  assert.equal((await at('/me',undefined,b)).result.user.theme,null);
  assert.equal((await call(db,'/preferences',{theme:'unrecognized'},a)).status,422);
  const send={peer:'test-worker-b',message:'Сообщение\nВторая строка',nonce:'create-synthetic-0001'};
  const sent=(await at('/chat',send)).result;
  assert.equal((await at('/chat',send)).result.duplicate,true);
  assert.equal((await call(db,'/chat',{...send,message:'Несовместимый повтор'},a)).status,409);
  let thread=(await at('/chat/thread?peer=test-worker-a',undefined,b)).result.messages;
  assert.equal(thread[0].body,send.message);
  assert.equal((await at('/chat',undefined,b)).result.find(x=>x.id==='test-worker-a').unread,1);
  await at('/chat/read',{peer:'test-worker-a',through:thread[0].seq},b);
  assert.equal((await at('/chat',undefined,b)).result.find(x=>x.id==='test-worker-a').unread,0);
  assert.equal((await call(db,'/chat/edit',{id:sent.id,message:'Чужая правка'},b)).status,404);
  assert.equal((await call(db,'/chat',{peer:'test-worker-b',forward:true,quote:sent.id,nonce:'forbidden-copy-0001'},m)).status,404);
  await at('/chat',{peer:'test-worker-a',message:'Ответ',quote:sent.id,nonce:'reply-synthetic-0001'},b);
  await at('/chat/edit',{id:sent.id,message:'Исправление'});
  thread=(await at('/chat/thread?peer=test-worker-b')).result.messages;
  assert.equal(thread[1].reply,'Исправление');
  const forward=(await at('/chat',{peer:'test-manager',forward:true,quote:sent.id,nonce:'forward-synthetic-001'})).result;
  assert.equal((await at('/chat/thread?peer=test-worker-a',undefined,m)).result.messages[0].id,forward.id);
  await at('/chat/delete',{id:sent.id});
  thread=(await at('/chat/thread?peer=test-worker-b')).result.messages;
  assert.equal(thread[0].body,'');
  assert.equal(thread[1].reply,null);
});

test('Legacy tests: single, multiple and sequence, snapshot scoring and private answers',async()=>{
  const {db}=database();
  const m=(await good(db,'/login',{email:'test-manager',password:'Весна 42'})).cookie;
  const a=(await good(db,'/login',{email:'test-worker-a',password:'Весна 42'})).cookie;
  const b=(await good(db,'/login',{email:'test-worker-b',password:'Весна 42'})).cookie;
  const example={title:'Проверка знаний',description:'Учебное задание',questions:[
    {type:'single',title:'Один',points:1,options:['Нет','Да'],correct:[1]},
    {type:'multi',title:'Два ответа',points:2,options:['А','Б','В'],correct:[0,2]},
    {type:'order',title:'Порядок',points:3,options:['Первый','Второй','Третий'],correct:[0,1,2]}
  ]};
  assert.equal((await call(db,'/quizzes',example,a)).status,403);
  const quiz=(await good(db,'/quizzes',example,m)).result.id;
  const enroll='/quizzes/'+quiz+'/assign';
  await good(db,enroll,{employee:'test-worker-a'},m);
  assert.equal((await good(db,enroll,{employee:'test-worker-a'},m)).result.duplicate,true);
  const job=(await good(db,'/quizzes',undefined,a)).result.assigned[0];
  const p='/quizzes/'+job.id;
  assert.equal((await call(db,p+'/play',undefined,b)).status,404);
  assert.ok(!JSON.stringify(job).includes('correct'));
  let current=job;
  async function step(action,option){
    current=(await good(db,p+'/answer',{version:current.version,index:current.index,action,option},a)).result;
  }
  await step('pick',1);assert.equal(current.index,1);
  await step('pick',2);await step('pick',0);await step('confirm');
  assert.equal(current.index,2);
  assert.notDeepEqual(current.question.order,[0,1,2]);
  await step('pick',0);await step('pick',1);await step('pick',2);
  assert.equal(current.max,6);assert.equal(current.score,6);
  assert.equal((await call(db,p+'/answer',{version:1,index:0,action:'pick',option:1},a)).status,409);
  assert.equal((await good(db,'/quizzes',undefined,m)).result.tests[0].done,1);
});

test('V24 bootstrap enforces per-employee HR scope, owner-only approval, and revocation',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'owner','Учебный владелец','Учебный склад','owner');
  put(sqlite,'deputy','Учебный старший','Учебный склад','deputy');
  sqlite.exec("INSERT INTO salary_history(employee_id,month,cents) VALUES ('test-worker-a','2026-11',1234567),('test-worker-b','2026-11',7654321)");
  const login=async email=>(await good(db,'/login',{email,password:'Весна 42'})).cookie;
  const owner=await login('owner'), deputy=await login('deputy'), ordinary=await login('test-worker-a');
  const month='/hr?month=2026-11';
  const privateReport=(await good(db,month,undefined,ordinary)).result;
  assert.deepEqual(privateReport.employees.map(row=>row.id),['test-worker-a']);
  assert.deepEqual(privateReport.salary.map(row=>row.cents),[1234567]);
  assert.equal((await good(db,month,undefined,deputy)).result.salary.length,0); // senior sees own salary only
  assert.equal((await call(db,'/hr/time',{employeeId:'test-worker-b',day:'2026-11-30',minutes:480,note:''},deputy)).status,403);
  await good(db,'/hr/time',{employeeId:'test-worker-b',day:'2026-11-30',minutes:480,note:''},owner);
  assert.equal((await good(db,month,undefined,ordinary)).result.time.length,0);
  assert.equal((await good(db,month,undefined,owner)).result.time[0].minutes,480);
  const draft=await good(db,'/hr/vacations',{employeeId:'test-worker-a',starts:'2026-11-29',ends:'2026-12-02'},owner);
  assert.equal((await call(db,'/hr/vacations/'+draft.result.id,{status:'approved'},deputy)).status,403);
  await good(db,'/hr/vacations/'+draft.result.id,{status:'approved'},owner);
  const december=(await good(db,'/hr?month=2026-12',undefined,ordinary)).result;
  assert.equal(december.vacations[0].status,'approved');
  assert.deepEqual(december.time.map(({day,mark,minutes})=>[day,mark,minutes]),
    [['2026-12-01','ОТ',0],['2026-12-02','ОТ',0]]);
  assert.equal((await good(db,'/bootstrap',undefined,ordinary)).result.user.id,'test-worker-a');
  sqlite.exec("UPDATE accounts SET auth_version=auth_version+1 WHERE employee_id='test-worker-a'");
  assert.equal((await call(db,'/bootstrap',undefined,ordinary)).status,401);
});

test('anonymous writes, hostile origins and repeated passwords fail closed',async()=>{
  const {db}=database();
  const change=new Request(origin+'/api/preferences',{method:'POST',headers:{origin:'https://wrong.example','content-type':'application/json'},body:'{}'});
  assert.equal((await worker.fetch(change,{DB:db,APP_ENV:'test',LOCAL_PREVIEW:'on'})).status,403);
  for(let i=0;i<2;i++) assert.equal((await call(db,'/login',{email:'test-worker-a',password:'ошибка'})).status,401);
  assert.equal((await call(db,'/login',{email:'test-worker-a',password:'ошибка'})).status,423);
  assert.equal((await call(db,'/login',{email:'test-worker-a',password:'Весна 42'})).status,423);
  const state=await worker.fetch(new Request('https://example.test/api/bootstrap'),{DB:db,APP_ENV:'test',LOCAL_PREVIEW:'on'});
  assert.equal(state.status,503);
});

test('V23 tasks and company events use server-side participation, owner and deputy rules',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'owner','Владелец','Учебный склад','owner');
  put(sqlite,'deputy','Старший','Учебный склад','deputy');
  sqlite.exec(`INSERT INTO permission_overrides VALUES
    ('test-worker-a-account','tasks.write',1),('test-worker-a-account','events.read',1),
    ('test-worker-b-account','tasks.read',1),('test-manager-account','tasks.write',1);`);
  const login=async email=>(await good(db,'/login',{email,password:'Весна 42'})).cookie;
  const [owner,deputy,a,b,unrelated]=await Promise.all(['owner','deputy','test-worker-a','test-worker-b','test-manager'].map(login));
  const {id}=(await good(db,'/tasks',{title:'Проверить остатки',assigneeId:'test-worker-a',priority:'Срочно',due:'2026-11-30'},owner)).result;
  assert.equal((await call(db,'/tasks/'+id,undefined,unrelated)).status,404);
  assert.equal((await good(db,'/tasks',undefined,b)).result.tasks.length,0);
  assert.equal((await good(db,'/tasks',undefined,deputy)).result.tasks.length,0);
  assert.equal((await call(db,'/tasks/'+id,{status:'Отменена',version:1},a)).status,403);
  assert.equal((await call(db,'/tasks/'+id+'/comments',{text:'Не допускается'},deputy)).status,404);
  await good(db,'/tasks/'+id+'/comments',{text:'Остатки проверены'},a);
  await good(db,'/tasks/'+id,{status:'Готово',result:'42',version:1},a);
  assert.equal((await call(db,'/tasks/'+id,{status:'Новая',version:1},owner)).status,409);
  assert.equal((await good(db,'/tasks/'+id,undefined,owner)).result.comments[0].text,'Остатки проверены');
  const event={title:'Инвентаризация',description:'Тест',start:'2026-11-25',end:'2026-11-26',theme:'mint',font:'serif',active:false};
  const saved=(await good(db,'/events',event,owner)).result;
  assert.equal((await good(db,'/events',undefined,a)).result.events.length,0);
  assert.equal((await call(db,'/events',undefined,b)).status,403);
  assert.equal((await call(db,'/events',event,deputy)).status,403);
  await good(db,'/events',{...event,...saved,active:true},owner);
  assert.equal((await good(db,'/events',undefined,a)).result.events[0].title,event.title);
  assert.equal((await call(db,'/events',{...event,...saved},owner)).status,409);
  const view=(await good(db,'/bootstrap',undefined,a)).result;
  assert.equal(view.tasks.tasks.length,1);
  assert.equal(view.events.events.length,1);
});

test('document files require access and a verified employee identity',async()=>{
  const {db,sqlite}=database();
  const simpleDocx=await import('fflate');
  const docx=simpleDocx.zipSync({'word/document.xml':simpleDocx.strToU8('<w:t>{ФИО}</w:t><w:t>{ДОЛЖНОСТЬ}</w:t>')});
  put(sqlite,'owner','Автор Тест Тестович','Учебный','owner');
  sqlite.exec("UPDATE employees SET position_genitive='оператора'; INSERT INTO permission_overrides VALUES ('test-worker-a-account','documents.use',1)");
  sqlite.prepare('INSERT INTO document_templates(id,title,kind,active,fields_json,layout_json,docx,pdf_base) VALUES(?, ?, ?, 1, ?, ?, ?, ?)').run('sample','Тест','vacation','["ФИО","ДОЛЖНОСТЬ"]','[]',docx,Uint8Array.of(0));
  const login=async email=>(await good(db,'/login',{email,password:'Весна 42'})).cookie;
  const [owner,a,b]=await Promise.all(['owner','test-worker-a','test-worker-b'].map(login));
  const catalogue=(await good(db,'/documents',undefined,a)).result;
  assert.deepEqual(catalogue.employees.map(e=>e.id),['test-worker-a']);
  assert.equal((await call(db,'/documents',undefined,b)).status,403);
  assert.equal((await call(db,'/documents/sample/generate',{format:'docx',employeeId:'test-worker-b'},a)).status,403);
  const response=await good(db,'/documents/sample/generate',{format:'docx',employeeId:'test-worker-b',fields:{ФИО:'Подмена'}},owner);
  const xml=simpleDocx.strFromU8(simpleDocx.unzipSync(response.result)['word/document.xml']);
  assert.ok(xml.includes('Сотрудник Б'));
  assert.ok(!xml.includes('Подмена'));
});

test('group messages and attachments enforce membership and deduplicate retries',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'other','Вне группы');
  const login=async email=>(await good(db,'/login',{email,password:'Весна 42'})).cookie;
  const [manager,a,b,other]=await Promise.all(['test-manager','test-worker-a','test-worker-b','other'].map(login));
  const {id}=(await good(db,'/chat/groups',{title:'Ревизия',members:['test-worker-a','test-worker-b']},manager)).result;
  const base='/chat/groups/'+id, nonce=crypto.randomUUID();
  const bytes=Buffer.from('%PDF-1.7\n%%EOF\n');
  const payload={nonce,content:'Вложения',file:{name:'Бланк.pdf',base64:bytes.toString('base64')}};
  const original=(await good(db,base+'/messages',payload,a)).result;
  const duplicate=(await good(db,base+'/messages',payload,a)).result;
  assert.equal(duplicate.id,original.id);
  assert.equal(duplicate.duplicate,true);
  assert.equal((await call(db,base+'/messages',{...payload,content:'другая версия'},a)).status,409);
  assert.equal((await good(db,base,undefined,b)).result.messages[0].content,'Вложения');
  assert.equal((await call(db,base,undefined,other)).status,404);
  assert.equal((await call(db,base+'/files/'+original.id,undefined,other)).status,404);
  assert.deepEqual(Buffer.from((await good(db,base+'/files/'+original.id,undefined,b)).result),bytes);
  assert.equal((await good(db,'/chat/groups',undefined,b)).result[0].unread,1);
  await good(db,base+'/members',{operation:'read',through:original.seq},b);
  assert.equal((await good(db,'/chat/groups',undefined,b)).result[0].unread,0);
  await good(db,base+'/members',{operation:'remove',employeeId:'test-worker-b'},manager);
  assert.equal((await call(db,base+'/files/'+original.id,undefined,b)).status,404);
  assert.equal((await call(db,base+'/messages',{nonce:crypto.randomUUID(),content:'После исключения'},b)).status,404);
});

test('profile photo and usernames remain scoped, and notifications cannot be acknowledged by others',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'owner','Владелец','Учебный склад','owner');
  sqlite.exec("INSERT INTO permission_overrides VALUES ('test-worker-a-account','tasks.write',1),('test-worker-b-account','tasks.write',1);");
  const sign=async email=>(await good(db,'/login',{email,password:'Весна 42'})).cookie;
  const [owner,a,b]=await Promise.all(['owner','test-worker-a','test-worker-b'].map(sign));
  const own=(await good(db,'/profile',undefined,a)).result;
  assert.equal(own.id,'test-worker-a');
  assert.equal((await call(db,'/profile',{username:'root'},a)).status,422);
  assert.equal((await good(db,'/profile',{username:'@Demo_User',employeeId:'test-worker-b'},a)).result.username,'demo_user');
  assert.equal((await good(db,'/profile',undefined,b)).result.username,'test-worker-b');
  assert.equal((await call(db,'/profile',{username:'demo_user'},b)).status,409);
  const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+W1S0AAAAASUVORK5CYII=','base64');
  await good(db,'/profile/avatar',{base64:image.toString('base64')},a);
  const avatar=(await good(db,'/profile/avatar',undefined,a)).result;
  assert.deepEqual(Buffer.from(avatar),image);
  assert.equal((await call(db,'/profile/avatar?employeeId=test-worker-a',undefined,b)).status,404);
  const task=(await good(db,'/tasks',{title:'Личное задание',assigneeId:'test-worker-a'},owner)).result;
  const id='task:'+task.id;
  assert.ok((await good(db,'/notifications',undefined,a)).result.items.some(row=>row.key===id));
  assert.equal((await good(db,'/notifications',undefined,b)).result.items.length,0);
  assert.equal((await call(db,'/notifications/read',{key:id},b)).status,404);
  await good(db,'/notifications/read',{key:id},a);
  assert.equal((await good(db,'/notifications',undefined,a)).result.unread,0);
});

test('vacation transfer is applied only by owner and preserves the previous record',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'owner','Владелец','Учебный склад','owner');
  put(sqlite,'deputy','Заместитель','Учебный склад','deputy');
  sqlite.exec("INSERT INTO permission_overrides VALUES ('test-worker-a-account','vacation.request_change',1);");
  const sign=async email=>(await good(db,'/login',{email,password:'Весна 42'})).cookie;
  const [owner,deputy,a,b]=await Promise.all(['owner','deputy','test-worker-a','test-worker-b'].map(sign));
  const req={starts:'2026-11-20',ends:'2026-11-24',reason:'График'};
  assert.equal((await call(db,'/hr/vacations',req,b)).status,201); // employee may request own leave
  assert.equal((await call(db,'/hr/vacations',{...req,employeeId:'test-worker-a'},b)).status,403);
  assert.equal((await call(db,'/hr/vacations',{...req,employeeId:'test-worker-b'},a)).status,403);
  const original=(await good(db,'/hr/vacations',req,a)).result.id;
  await good(db,'/hr/vacations/'+original,{status:'approved'},owner);
  const change={starts:'2026-11-23',ends:'2026-11-28',sourceId:original,reason:'Перенос'};
  const replacement=(await good(db,'/hr/vacations',change,a)).result.id;
  assert.equal((await call(db,'/hr/vacations',change,a)).status,409);
  assert.equal((await call(db,'/hr/vacations/'+replacement,{status:'approved'},deputy)).status,403);
  await good(db,'/hr/vacations/'+replacement,{status:'approved',note:'Согласовано'},owner);
  const rows=(await good(db,'/hr?month=2026-11',undefined,a)).result.vacations;
  assert.equal(rows.find(row=>row.id===original).status,'cancelled');
  assert.equal(rows.find(row=>row.id===replacement).status,'approved');
  assert.equal(rows.find(row=>row.id===replacement).decision_note,'Согласовано');
  assert.ok((await good(db,'/hr?month=2026-11',undefined,b)).result.vacations.every(row=>row.employee_id==='test-worker-b'));
  assert.ok((await good(db,'/notifications',undefined,a)).result.items.some(row=>row.key==='decision:'+replacement+':approved'));
});

test('employee enrollment, one-time reset, role management and session revocation',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'owner','Владелец','Учебный склад','owner');
  put(sqlite,'deputy','Заместитель','Учебный склад','deputy');
  const cookie=async(email,password='Весна 42')=>(await good(db,'/login',{email,password})).cookie;
  const owner=await cookie('owner'),deputy=await cookie('deputy'),ordinary=await cookie('test-worker-a');
  assert.equal((await call(db,'/directory',undefined,ordinary)).status,403);
  const dept=(await good(db,'/directory/departments',{name:'Распределительный центр'},owner)).result.id;
  const child=(await good(db,'/directory/departments',{name:'Участок',parentId:dept},owner)).result.id;
  assert.equal((await call(db,'/directory/departments',{id:dept,name:'РЦ',parentId:child},owner)).status,422);
  assert.equal((await call(db,'/directory/employees',{name:'Недоступный'},deputy)).status,403);
  const person=(await good(db,'/directory/employees',{
    name:'Новый тестовый сотрудник',email:'new-worker@example.invalid',warehouse:'Учебный склад',departmentId:child
  },owner)).result.id;
  assert.equal((await call(db,'/directory',undefined,deputy)).status,403);
  const path='/directory/employees/'+person;
  assert.equal((await call(db,path+'/access',{role:'owner',active:true,permissions:[]},owner)).status,422);
  await good(db,path+'/access',{role:'operator',active:true,permissions:['tasks.read']},owner);
  assert.equal((await call(db,path+'/invite',{},deputy)).status,403);
  const invite=(await good(db,path+'/invite',{},owner)).result.code;
  assert.match(invite,/^[a-f0-9]{64}$/);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM account_invites WHERE token_hash=?').get(invite).n,0);
  const pass='Длинный учебный пароль 14!';
  await good(db,'/activate',{code:invite,password:pass});
  assert.equal((await call(db,'/activate',{code:invite,password:pass})).status,409);
  let session=await cookie('new-worker@example.invalid',pass);
  const reset=(await good(db,path+'/invite',{},owner)).result.code;
  const after='Другой пароль для теста 15!';
  await good(db,'/activate',{code:reset,password:after});
  assert.equal((await call(db,'/bootstrap',undefined,session)).status,401);
  session=await cookie('new-worker@example.invalid',after);
  await good(db,path+'/access',{role:'operator',active:false,permissions:[]},owner);
  assert.equal((await call(db,'/bootstrap',undefined,session)).status,401);
});

test('Revision registry hides and restores only in scope, preserving worksheet IDs and accounting balances',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'admin','Владелец','Учебный склад','owner');
  put(sqlite,'another-manager','Другой руководитель','Другой склад','manager');
  const login=async username=>(await good(db,'/login',{email:username,password:'Весна 42'})).cookie;
  const [admin,manager,other,employee]=await Promise.all(['admin','test-manager','another-manager','test-worker-a'].map(login));
  const rows=Array.from({length:520},(_,i)=>({section:Math.floor(i/100)+1,sku:'J'+i,name:'Позиция '+i,expected:i===0?'-3,25':i}));
  const {result:{id}}=await good(db,'/revisions',{title:'Архивная ревизия',rows},manager);
  const base='/revisions/'+id;
  const {result:before}=await good(db,base,undefined,manager);
  assert.equal(before.sections.length,6);
  const sheet='/sections/'+before.sections[0].id;
  const {result:original}=await good(db,sheet,undefined,manager);
  assert.equal(original.items[0].expected,-3250);
  assert.deepEqual((await good(db,'/revisions/archive',undefined,employee)).result.current,[]);
  assert.equal((await call(db,base+'/registry',{operation:'archive'},other)).status,404);
  assert.equal((await call(db,base+'/registry',{operation:'trash'},manager)).status,403);
  assert.equal((await good(db,base+'/registry',{operation:'archive'},manager)).result.visibility,'archived');
  assert.equal((await call(db,sheet,undefined,manager)).status,404);
  assert.equal((await good(db,'/revisions/archive?visibility=archived',undefined,manager)).result.current[0].id,id);
  assert.deepEqual((await good(db,'/revisions/archive',undefined,other)).result.current,[]);
  assert.ok((await good(db,base+'/report',undefined,manager)).result.length>200);
  await good(db,base+'/registry',{operation:'trash'},admin);
  assert.equal((await call(db,base+'/registry',{operation:'restore'},manager)).status,403);
  await good(db,base+'/registry',{operation:'restore'},admin);
  const {result:restored}=await good(db,sheet,undefined,manager);
  assert.deepEqual(restored,original);
  assert.equal(sqlite.prepare("SELECT count(*) AS count FROM revision_events WHERE action LIKE 'registry:%'").get().count,3);
  sqlite.close();
});

test('Shelf discoveries trigger control even with perfect planned counts, survive retries, and reconcile to Excel',async()=>{
  const {db,sqlite}=database();
  const login=async username=>(await good(db,'/login',{email:username,password:'Весна 42'})).cookie;
  const [manager,a,b]=await Promise.all(['test-manager','test-worker-a','test-worker-b'].map(login));
  const {result:{id}}=await good(db,'/revisions',{title:'На полке',rows:[{section:1,sku:'A',name:'Плановая',expected:'10'}]},manager);
  const base='/revisions/'+id,{result:{sections}}=await good(db,base,undefined,manager);
  const section='/sections/'+sections[0].id;
  await good(db,section+'/assign',{slot:'first',user:'test-worker-a'},manager);
  await good(db,section+'/assign',{slot:'second',user:'test-worker-b'},manager);
  await good(db,base+'/start',{},manager);
  const form=async cookie=>(await good(db,section,undefined,cookie)).result;
  const aView=await form(a);
  await good(db,section+'/draft',input('first',aView,['10'],[{name:'Только название',qty:''}]),a);
  assert.deepEqual((await form(a)).draft.extras[0],{name:'Только название',variant:'',raw:'',total:null});
  await good(db,section+'/submit',input('first',await form(a),['10'],[{name:'Найденный',qty:'2'},{name:'Найденный',qty:'3'}]),a);
  assert.equal((await good(db,section+'/submit',input('second',await form(b),['10']),b)).result.stage,'check');
  const check=await form(manager);
  assert.deepEqual(check.items.map(x=>[x.name,x.first,x.second]),[['Найденный',5000,0]]);
  const checkData=input('check',check,['0'],[{name:'Нашёл проверяющий',qty:'4'}]);
  assert.equal((await good(db,section+'/submit',checkData,manager)).result.stage,'arb');
  assert.equal((await good(db,section+'/submit',checkData,manager)).result.duplicate,true);
  const arb=await form(manager);
  assert.deepEqual(arb.items.map(x=>[x.name,x.checked]),[['Нашёл проверяющий',4000]]);
  await good(db,section+'/submit',input('arb',arb,['3']),manager);
  await good(db,base+'/close',{},manager);
  const {read,utils}=await import('xlsx');
  const {result:excel}=await good(db,base+'/report',undefined,manager);
  const workbook=read(excel,{type:'array'});
  const archive=utils.sheet_to_json(workbook.Sheets['Вне списка'],{header:1});
  assert.deepEqual(archive.filter(row=>row[1]==='Итог'),[[1,'Итог','Нашёл проверяющий','',3]]);
  sqlite.close();
});

test('A started revision generates one scoped notification and links directly to the employee’s assigned worksheet',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'outside','Сотрудник другого склада','Другой склад');
  const login=async username=>(await good(db,'/login',{email:username,password:'Весна 42'})).cookie;
  const [manager,a,b,outside]=await Promise.all(['test-manager','test-worker-a','test-worker-b','outside'].map(login));
  const {result:{id}}=await good(db,'/revisions',{title:'Начало',rows:[{section:7,sku:'A',name:'Образец',expected:10}]},manager);
  const base='/revisions/'+id,{result:{sections}}=await good(db,base,undefined,manager);
  const [{id:sectionId}]=sections;
  const box=async cookie=>(await good(db,'/notifications',undefined,cookie)).result.items;
  await good(db,'/sections/'+sectionId+'/assign',{slot:'first',user:'test-worker-a'},manager);
  await good(db,'/sections/'+sectionId+'/assign',{slot:'second',user:'test-worker-b'},manager);
  assert.equal((await box(a)).length,0);
  await good(db,base+'/start',{},manager);
  const key='revision:'+id;
  assert.deepEqual((await box(a)).map(x=>[x.key,x.destination]),[[key,'s/'+sectionId]]);
  assert.deepEqual((await box(manager)).map(x=>x.destination),['r/'+id]);
  assert.equal((await box(outside)).length,0);
  assert.equal((await call(db,'/notifications/read',{key},outside)).status,404);
  await good(db,'/notifications/read',{key},a);
  assert.ok((await box(a))[0].read_at);
  assert.equal((await box(b))[0].read_at,null);
  sqlite.close();
});

test('Revision managers can manage led child warehouses while other departments keep separate revisions',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'governor','Директор','Офис','manager');
  put(sqlite,'governed-a','Бригада А','Владивосток');
  put(sqlite,'governed-b','Бригада Б','Владивосток');
  put(sqlite,'governed-c','Бригада В','Хабаровск');
  put(sqlite,'independent','Другой руководитель','Другой склад','manager');
  sqlite.exec(`INSERT INTO departments VALUES ('logistics','Логистика',NULL,'governor',1);
    INSERT INTO departments VALUES ('vdk','Склад Владивосток','logistics',NULL,1), ('khab','Склад Хабаровск','logistics',NULL,1);
    UPDATE employees SET department_id='logistics' WHERE id='governor';
    UPDATE employees SET department_id='vdk' WHERE id IN ('governed-a','governed-b');
    UPDATE employees SET department_id='khab' WHERE id='governed-c';`);
  const login=async username=>(await good(db,'/login',{email:username,password:'Весна 42'})).cookie;
  const [manager,a,b,outside]=await Promise.all(['governor','governed-a','governed-b','independent'].map(login));
  const me=(await good(db,'/me',undefined,manager)).result.user;
  assert.deepEqual(new Set(me.revisionWarehouses),new Set(['Офис','Владивосток','Хабаровск']));
  const rows=[{section:1,sku:'A',name:'Позиция',expected:'10'}];
  const {result:{id}}=await good(db,'/revisions',{title:'Ведомость',warehouse:'Владивосток',rows},manager);
  const endpoint='/revisions/'+id;
  assert.equal((await call(db,endpoint,undefined,outside)).status,404);
  assert.equal((await call(db,'/revisions',{title:'Чужая',warehouse:'Другой склад',rows},manager)).status,403);
  const {result:{sections:[{id:sectionId}]}}=await good(db,endpoint,undefined,manager);
  const section='/sections/'+sectionId;
  await good(db,section+'/assign',{slot:'first',user:'governed-a'},manager);
  await good(db,section+'/assign',{slot:'second',user:'governed-b'},manager);
  await good(db,endpoint+'/start',{},manager);
  const get=async auth=>(await good(db,section,undefined,auth)).result;
  await good(db,section+'/submit',input('first',await get(a),['9']),a);
  await good(db,section+'/submit',input('second',await get(b),['10']),b);
  assert.equal((await good(db,section+'/submit',input('check',await get(manager),['10']),manager)).result.stage,'done');
  sqlite.exec("UPDATE departments SET active=0 WHERE id='vdk'");
  assert.equal((await call(db,endpoint,undefined,manager)).status,404);
  sqlite.close();
});

test('Calendar preserves marks and monthly salary components, with scoped deputy access and locked edits',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'owner','Владелец','Учебный склад','owner');
  put(sqlite,'deputy','Старший','Учебный склад','deputy');
  put(sqlite,'other-warehouse','Сотрудник другого склада','Другой склад');
  const login=async email=>(await good(db,'/login',{email,password:'Весна 42'})).cookie;
  const [owner,deputy]=await Promise.all(['owner','deputy'].map(login));
  const date='/hr?month=2028-02', day='2028-02-29';
  const data={day,employeeId:'test-worker-a',minutes:0,mark:'Б',note:'Больничный'};
  const lock=locked=>({month:'2028-02',locked});
  sqlite.exec("INSERT INTO salary_history VALUES ('other-warehouse','2028-02',77777,20000,57777), ('test-worker-a','2028-02',55000,45000,10000)");
  await good(db,'/hr/time',data,owner);
  const local=(await good(db,date,undefined,deputy)).result;
  assert.deepEqual(local.time,[]);
  assert.equal(local.salary.length,0);
  const all=(await good(db,date,undefined,owner)).result;
  assert.equal(all.time.find(x=>x.employee_id==='test-worker-a').mark,'Б');
  assert.equal(all.salary.find(x=>x.employee_id==='test-worker-a').payout_cents,10000);
  assert.equal((await call(db,'/hr/lock',lock(true),deputy)).status,403);
  await good(db,'/hr/lock',lock(true),owner);
  assert.equal((await call(db,'/hr/time',{...data,remove:true},owner)).status,409);
  assert.equal((await good(db,date,undefined,owner)).result.canWriteTime,false);
  await good(db,'/hr/lock',lock(false),owner);
  await good(db,'/hr/time',{...data,remove:true},owner);
  assert.deepEqual((await good(db,date,undefined,owner)).result.time,[]);
  sqlite.close();
});

test('Direct attachments remain private, preserve bytes on forwarding, and deduplicate retries',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'outsider','Вне беседы');
  const login=async email=>(await good(db,'/login',{email,password:'Весна 42'})).cookie;
  const [a,b,outsider]=await Promise.all(['test-worker-a','test-worker-b','outsider'].map(login));
  const bytes=Buffer.from('%PDF-1.7\n%%EOF\n');
  const file={name:'Файл.pdf',base64:bytes.toString('base64')};
  const input={file,peer:'test-worker-b',nonce:'direct-file-test-1'};
  const {result:{id}}=await good(db,'/chat',input,a);
  assert.equal((await good(db,'/chat',input,a)).result.duplicate,true);
  assert.equal((await call(db,'/chat',{...input,file:{...file,name:'Другой.pdf'}},a)).status,409);
  assert.deepEqual((await good(db,'/chat/files/'+id,undefined,b)).result,new Uint8Array(bytes));
  assert.equal((await call(db,'/chat/files/'+id,undefined,outsider)).status,404);
  const {result:{id:forward}}=await good(db,'/chat',{peer:'outsider',nonce:'direct-file-test-2',forward:true,quote:id},b);
  assert.deepEqual((await good(db,'/chat/files/'+forward,undefined,outsider)).result,new Uint8Array(bytes));
  await good(db,'/chat/delete',{id},a);
  assert.equal((await call(db,'/chat/files/'+id,undefined,b)).status,404);
  assert.equal((await good(db,'/chat/thread?peer=test-worker-b',undefined,a)).result.messages[0].file_name,null);
  sqlite.close();
});

test('Bulk allocation balances work and preserves manual assignments on repeated calls',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'staff-c','Вторая бригада');
  const manager=(await good(db,'/login',{email:'test-manager',password:'Весна 42'})).cookie;
  const rows=Array.from({length:8},(_,i)=>({section:i+1,sku:'Q'+i,name:'Позиция '+i,expected:1}));
  const {result:{id}}=await good(db,'/revisions',{title:'Назначения',rows},manager);
  const base='/revisions/'+id, initial=(await good(db,base,undefined,manager)).result.sections;
  await good(db,'/sections/'+initial[0].id+'/assign',{slot:'first',user:'staff-c'},manager);
  const payload={employees:['test-worker-a','test-worker-b','staff-c']};
  assert.equal((await good(db,base+'/assign-crews',payload,manager)).result.assigned,8);
  assert.equal((await good(db,base+'/assign-crews',payload,manager)).result.assigned,0);
  const after=(await good(db,base,undefined,manager)).result.sections;
  assert.equal(after[0].worker_1,'staff-c');
  assert.ok(after.every(s=>s.worker_1&&s.worker_2&&s.worker_1!==s.worker_2));
  const loads=payload.employees.map(person=>after.filter(s=>s.worker_1===person||s.worker_2===person).length);
  assert.equal(Math.max(...loads)-Math.min(...loads),1);
  await good(db,base+'/start',{},manager);
  assert.equal((await call(db,base+'/assign-crews',payload,manager)).status,409);
  sqlite.close();
});

test('Delegated reviewers see the assigned worksheet and crew counts, while arbitration stays with control',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'reviewer','Проверяющий','Учебный склад','controller');
  put(sqlite,'unassigned-reviewer','Другой проверяющий','Учебный склад','controller');
  const login=async email=>(await good(db,'/login',{email,password:'Весна 42'})).cookie;
  const [manager,a,b,reviewer,other]=await Promise.all(['test-manager','test-worker-a','test-worker-b','reviewer','unassigned-reviewer'].map(login));
  const {result:{id}}=await good(db,'/revisions',{title:'Ревизия со сверкой',rows:[{section:9,sku:'R',name:'Позиция',expected:10}]},manager);
  const base='/revisions/'+id, {result:{sections}}=await good(db,base,undefined,manager);
  const section='/sections/'+sections[0].id;
  await good(db,section+'/assign',{slot:'first',user:'test-worker-a'},manager);
  await good(db,section+'/assign',{slot:'second',user:'test-worker-b'},manager);
  const beforeAssignment=(await good(db,base,undefined,manager)).result.sections[0].version;
  await good(db,section+'/assign-checker',{employee:'reviewer',version:beforeAssignment},manager);
  assert.equal((await call(db,section+'/assign-checker',{employee:'unassigned-reviewer',version:beforeAssignment},manager)).status,409);
  const journal=(await good(db,base+'/assignment-history',undefined,manager)).result;
  assert.equal(journal.rows.length,3);assert.equal(journal.rows[0].slot,'check');assert.equal(journal.rows[0].employee,'Проверяющий');
  assert.equal((await good(db,base+'/assignment-history?before='+journal.rows[0].seq,undefined,manager)).result.rows.length,2);
  await good(db,base+'/start',{},manager);
  assert.equal((await call(db,section,undefined,reviewer)).status,404);
  const read=async cookie=>(await good(db,section,undefined,cookie)).result;
  await good(db,section+'/submit',input('first',await read(a),['7']),a);
  await good(db,section+'/submit',input('second',await read(b),['10']),b);
  const check=await read(reviewer);
  assert.equal(check.slot,'check');assert.equal(check.canWrite,true);
  assert.equal(check.items[0].first,7000);assert.equal(check.items[0].second,10000);
  assert.equal((await call(db,section,undefined,other)).status,404);
  assert.equal((await good(db,'/notifications',undefined,reviewer)).result.items[0].destination,'s/'+sections[0].id);
  assert.equal((await good(db,section+'/submit',input('check',check,['9']),reviewer)).result.stage,'arb');
  const arb=await read(manager);
  assert.equal((await call(db,section+'/submit',input('arb',arb,['8']),reviewer)).status,403);
  assert.equal((await good(db,section+'/submit',input('arb',arb,['8']),manager)).result.stage,'done');
  sqlite.close();
});

test('Position monitor paginates 500 rows and continues into confirmed outside items without duplicates',async()=>{
 const {db,sqlite}=database();
 const manager=(await good(db,'/login',{email:'test-manager',password:'Весна 42'})).cookie;
 const {result:{id}}=await good(db,'/revisions/native',{title:'Граница страницы мониторинга'},manager),base='/revisions/'+id,prep=base+'/prep';
 const warehouse=(await good(db,prep+'/warehouse',{name:'Склад пагинации'},manager)).result.id;
 const stockRows=Array.from({length:501},(_,i)=>({no:i+1,name:'Позиция '+(i+1),expected:String(i+1)}));
 for(let offset=0;offset<stockRows.length;offset+=250)await good(db,prep+'/rows',{warehouse,rows:stockRows.slice(offset,offset+250)},manager);
 await good(db,prep+'/begin',{roster:['test-manager','test-worker-a','test-worker-b'],weights:[1,1,1]},manager);
 await good(db,prep+'/generate',{},manager);
 const section=(await good(db,base,undefined,manager)).result.sections.at(-1);
 sqlite.prepare("INSERT INTO revision_final_rows(section_id,item_key,name,variant,expected,first,second,fact,outside,family) VALUES (?,'outside-page','Товар после 500','',0,0,2000,2000,1,'outside-page')").run(section.id);
 await good(db,base+'/start',{},manager);
 const firstPage=(await good(db,base+'/native-stats',undefined,manager)).result.positionGrid;
 assert.equal(firstPage.rows.length,500);assert.ok(firstPage.next);assert.equal(firstPage.rows.at(-1).outside,0);
 const secondPage=(await good(db,base+'/native-stats?gridAfter='+encodeURIComponent(firstPage.next),undefined,manager)).result.positionGrid;
 assert.equal(secondPage.rows.length,2);assert.equal(secondPage.next,null);assert.equal(secondPage.rows[0].outside,0);assert.equal(secondPage.rows[1].outside,1);assert.equal(secondPage.rows[1].name,'Товар после 500');assert.equal(secondPage.rows[1].fact,2000);
 const keys=[...firstPage.rows,...secondPage.rows].map(x=>x.section_id+':'+x.item_key);assert.equal(new Set(keys).size,502);
 const differences=(await good(db,base+'/native-stats?gridDifferences=1',undefined,manager)).result.positionGrid;
 assert.equal(differences.rows.length,1);assert.equal(differences.rows[0].item_key,'outside-page');
 assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);sqlite.close();
});

test('Native role exchange preserves drafts, numbers several reviewers, exposes live shortages and records executors',async()=>{
 const {db,sqlite}=database();
 put(sqlite,'reviewer-a','Первый проверяющий','Учебный склад','controller');
 put(sqlite,'reviewer-b','Второй проверяющий','Учебный склад','controller');
 put(sqlite,'reviewer-c','Третий проверяющий','Учебный склад','controller');
 const login=async email=>(await good(db,'/login',{email,password:'Весна 42'})).cookie;
 const [manager,a,b,reviewerA,reviewerB,reviewerC]=await Promise.all(['test-manager','test-worker-a','test-worker-b','reviewer-a','reviewer-b','reviewer-c'].map(login));
 const {result:{id}}=await good(db,'/revisions/native',{title:'Смена ролей и контроль'},manager),base='/revisions/'+id,prep=base+'/prep';
 const warehouse=(await good(db,prep+'/warehouse',{name:'Склад А'},manager)).result.id;
 await good(db,prep+'/rows',{warehouse,rows:Array.from({length:41},(_,i)=>({no:i+1,name:'Позиция '+i,expected:'5'}))},manager);
 await good(db,prep+'/begin',{roster:['test-manager','test-worker-a','test-worker-b'],weights:[1,1,1]},manager);
 await good(db,prep+'/generate',{},manager);
 const get=async(path,cookie=manager)=>(await good(db,path,undefined,cookie)).result;
 const setCrew=async(sectionId,first,second)=>{
  const path='/sections/'+sectionId+'/assign',current=(await get(base)).sections.find(x=>x.id===sectionId);
  if(current.worker_2===first)await good(db,path,{slot:'second',user:second},manager);
  if(current.worker_1!==first)await good(db,path,{slot:'first',user:first},manager);
  const fresh=(await get(base)).sections.find(x=>x.id===sectionId);
  if(fresh.worker_2!==second)await good(db,path,{slot:'second',user:second},manager);
 };
 let sections=(await get(base)).sections;
 await setCrew(sections[0].id,'test-manager','test-worker-a');
 await setCrew(sections[1].id,'test-worker-a','test-worker-b');
 await good(db,base+'/start',{},manager);
 const firstPath='/sections/'+sections[0].id,secondPath='/sections/'+sections[1].id;
 const managerCount=await get(firstPath,manager);
 assert.equal(managerCount.slot,'first');assert.equal(managerCount.crew,1);assert.equal(managerCount.executor_name,'Руководитель');assert.equal(managerCount.group_name,'Склад А');
 await good(db,firstPath+'/draft',input('first',managerCount,managerCount.items.map(()=>4)),manager);
 const partialCount=await get(firstPath,manager);
 await good(db,firstPath+'/draft',{...input('first',partialCount,partialCount.items.map((x,i)=>i<2?4:'')),cursor:partialCount.items[1].id},manager);
 let monitor=await get(base+'/native-stats?stage=count');
 const partialSheet=monitor.worksheets.rows.find(x=>x.id===sections[0].id);
 assert.equal(monitor.worksheets.total,2);assert.equal(partialSheet.first_entered,2);assert.equal(partialSheet.first_total,40);assert.equal(partialSheet.first_current.index,2);assert.equal(partialSheet.first_current.name,'Позиция 1');
 assert.equal(monitor.positionGrid.rows.length,41);assert.equal(monitor.positionGrid.rows[0].first_draft,'4');assert.equal(monitor.positionGrid.rows[2].first_draft,null);assert.equal(monitor.positionGrid.rows[0].first_saved,0);assert.equal(monitor.positionGrid.rows[0].fact,null);assert.ok(monitor.timing.started);assert.equal(monitor.timing.finished,null);
 await good(db,firstPath+'/assign',{slot:'first',user:'test-worker-b'},manager);
 const transferred=await get(firstPath,b);
 assert.equal(transferred.crew,3);assert.equal(transferred.executor_name,'Сотрудник Б');assert.equal(transferred.draft.counts[transferred.items[0].id].raw,'4');
 await good(db,firstPath+'/submit',input('first',transferred,transferred.items.map(()=>4)),b);
 const secondRound=await get(firstPath,a);
 await good(db,firstPath+'/submit',input('second',secondRound,secondRound.items.map(()=>6),[{name:'Найденный товар',variant:'',qty:'1'}]),a);
 const secondFirst=await get(secondPath,a);await good(db,secondPath+'/submit',input('first',secondFirst,secondFirst.items.map(()=>5)),a);
 const secondSecond=await get(secondPath,b);await good(db,secondPath+'/submit',input('second',secondSecond,secondSecond.items.map(()=>7)),b);
 const live=await get(base+'/native-results?live=1&differences=1');
 assert.equal(live.live,true);assert.equal(live.rows.length,42);assert.ok(live.rows.every(x=>x.difference!==0));assert.ok(live.rows.some(x=>x.outside&&x.first===0&&x.second===1000));
 const gridDifferences=await get(base+'/native-stats?gridDifferences=1');assert.equal(gridDifferences.positionGrid.rows.length,41);assert.ok(gridDifferences.positionGrid.rows.every(x=>x.difference!=null));
 sections=(await get(base)).sections;
 await good(db,firstPath+'/assign-checker',{employee:'reviewer-a',version:sections[0].version},manager);
 await good(db,secondPath+'/assign-checker',{employee:'reviewer-b',version:sections[1].version},manager);
 const checkA=await get(firstPath,reviewerA),checkB=await get(secondPath,reviewerB);
 assert.equal(checkA.slot,'check');assert.equal(checkB.slot,'check');assert.equal(checkA.crew,4);assert.equal(checkB.crew,5);
 assert.equal(checkA.executor_name,'Первый проверяющий');assert.equal(checkB.executor_name,'Второй проверяющий');
 const checkValues=checkA.items.map(x=>x.outside?1:5);
 await good(db,firstPath+'/draft',{...input('check',checkA,checkValues),cursor:checkA.items[1].id},reviewerA);
 monitor=await get(base+'/native-stats?stage=check');
 const checkingSheet=monitor.worksheets.rows.find(x=>x.id===sections[0].id);
 assert.equal(monitor.worksheets.total,2);assert.equal(checkingSheet.check_entered,41);assert.equal(checkingSheet.check_total,41);assert.equal(checkingSheet.check_current.index,2);assert.equal(checkingSheet.check_current.name,checkA.items[1].name);assert.ok(monitor.worksheets.rows.every(x=>x.round_discrepancies>0));
 await good(db,firstPath+'/assign-checker',{employee:'reviewer-c'},manager);
 const transferredCheck=await get(firstPath,reviewerC);
 assert.equal(transferredCheck.crew,6);assert.equal(transferredCheck.executor_name,'Третий проверяющий');assert.equal(transferredCheck.draft.counts[transferredCheck.items[0].id].raw,'5');
 assert.equal((await call(db,firstPath,undefined,reviewerA)).status,404);
 await good(db,firstPath+'/submit',input('check',transferredCheck,checkValues),reviewerC);
 await good(db,secondPath+'/submit',input('check',checkB,checkB.items.map(()=>7)),reviewerB);
 const firstArb=await get(firstPath,manager),secondArb=await get(secondPath,manager);
 assert.equal(firstArb.slot,'arb');assert.equal(secondArb.slot,'arb');assert.equal(firstArb.crew,1);assert.equal(firstArb.executor_name,'Руководитель');
 await good(db,firstPath+'/submit',input('arb',firstArb,firstArb.items.map(x=>x.outside?1:5)),manager);
 await good(db,secondPath+'/submit',input('arb',secondArb,secondArb.items.map(()=>3)),manager);
 monitor=await get(base+'/native-stats?stage=done');
 assert.equal(monitor.totalDone,2);assert.equal(monitor.metrics.minus_units,2000);assert.equal(monitor.worksheets.total,2);
 await good(db,base+'/close',{},manager);
 const final=await get(base+'/native-stats');assert.ok(final.timing.started&&final.timing.finished);assert.equal(final.positionGrid.rows.length,42);assert.ok(final.positionGrid.rows.every(x=>x.fact!=null));assert.ok(final.positionGrid.rows.some(x=>x.outside&&x.name==='Найденный товар'&&x.expected===0&&x.fact===1000));
 const finalDifferences=await get(base+'/native-stats?gridDifferences=1');assert.equal(finalDifferences.positionGrid.rows.length,2);assert.ok(finalDifferences.positionGrid.rows.every(x=>x.difference!==0));assert.ok(finalDifferences.positionGrid.rows.some(x=>x.outside));
 const book=openInventoryWorkbook((await good(db,base+'/report',undefined,manager)).result);
 const history=book.Sheets['Ход ревизии']['!data'],actors=book.Sheets['Исполнители']['!data'];
 assert.ok(history[1][2].v&&history[1][3].v);assert.ok(actors.some(row=>row[4]?.v==='Третий проверяющий'&&row[3]?.v===6));assert.ok(actors.some(row=>row[4]?.v==='Сотрудник Б'&&row[2]?.v==='Первый круг'));
 assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('Personal fields survive storage and can only be read by owner or the employee',async()=>{
  const {db,sqlite}=database();
  put(sqlite,'owner','Владелец','Учебный склад','owner');
  put(sqlite,'deputy','Старший','Учебный склад','deputy');
  const login=async email=>(await good(db,'/login',{email,password:'Весна 42'})).cookie;
  const [owner,deputy,worker,peer]=await Promise.all(['owner','deputy','test-worker-a','test-worker-b'].map(login));
  const core={id:'test-worker-a',name:'Сотрудник А',email:'test-worker-a@example.com',warehouse:'Учебный склад'};
  const personnel={first_name:'А',surname:'Учебный',phone:'0000000',birthday:'2000-02-29',
    hired:'2024-06-07',position_title:'Оператор',probation_months:3,probation_ends:'2024-09-07'};
  assert.equal((await call(db,'/directory/employees',{...core,personnel},deputy)).status,403);
  assert.equal((await call(db,'/directory/employees',{...core,personnel:{...personnel,birthday:'2001-02-29'}},owner)).status,422);
  await good(db,'/directory/employees',{...core,personnel},owner);
  const profile=(await good(db,'/profile',undefined,worker)).result;
  assert.equal(profile.phone,personnel.phone);
  assert.equal(profile.birthday,personnel.birthday);
  assert.equal(profile.position_title,personnel.position_title);
  assert.equal((await good(db,'/profile',undefined,peer)).result.phone,null);
  assert.equal((await call(db,'/directory',undefined,deputy)).status,403);
  assert.equal((await good(db,'/directory',undefined,owner)).result.employees.find(x=>x.id===core.id).probation_months,3);
  sqlite.close();
});

test('Native revisions: shared stocks, worksheet size, independent rounds, global arbitration, history and permissions',async()=>{
 const {db,sqlite}=database();const admin=(await good(db,'/login',{email:'test-manager',password:'Весна 42'})).cookie,a=(await good(db,'/login',{email:'test-worker-a',password:'Весна 42'})).cookie,b=(await good(db,'/login',{email:'test-worker-b',password:'Весна 42'})).cookie;
 put(sqlite,'outsider','Посторонний','Другой склад');const other=(await good(db,'/login',{email:'outsider',password:'Весна 42'})).cookie;
 const created=(await good(db,'/revisions/native',{title:'Новая ревизия'},admin)).result,base='/revisions/'+created.id,prep=base+'/prep';
 const w=(await good(db,prep+'/warehouse',{name:'Основной'},admin)).result.id,w2=(await good(db,prep+'/warehouse',{name:'Резерв',group:w},admin)).result.id;
 assert.equal((await call(db,prep,undefined,a)).status,404);assert.equal((await call(db,prep+'/rows',{warehouse:w,rows:[]},a)).status,404);
 assert.equal((await call(db,base+'/start',{},admin)).status,409);
 await good(db,prep+'/rows',{warehouse:w,rows:[{no:1,name:'Товар',variant:'белый',expected:'50'},...Array.from({length:40},(_,i)=>({no:i+2,name:'Товар '+String(i).padStart(3,'0'),variant:'',expected:'1'}))]},admin);
 await good(db,prep+'/rows',{warehouse:w2,rows:[{no:1,name:'товар',variant:'белый',expected:'50'}]},admin);
 await good(db,prep+'/begin',{roster:['test-worker-a','test-worker-b'],weights:[1,1,1]},admin);
 assert.equal((await call(db,prep+'/rows',{warehouse:w,rows:[{no:1,name:'Товар',variant:'белый',expected:'99'}]},admin)).status,409);
 assert.equal((await good(db,prep+'/generate',{},admin)).result.done,true);
 const again=(await good(db,prep+'/generate',{},admin)).result;assert.equal(again.sections,2);
 const details=(await good(db,base,undefined,admin)).result;assert.equal(details.pageInfo.total,2);const assignments=(await good(db,base+'/assignment-history',undefined,admin)).result.rows;assert.equal(assignments.filter(x=>x.number===details.sections[0].number).length,2);assert.ok(details.sections.every(x=>x.worker_1!==x.worker_2&&x.group_name.includes('Основной')&&x.group_name.includes('Резерв')));
 assert.deepEqual(sqlite.prepare('SELECT count(*) n FROM positions GROUP BY section_id ORDER BY n').all().map(x=>x.n),[1,40]);
 assert.equal(sqlite.prepare("SELECT expected FROM positions WHERE variant='белый'").get().expected,100000);
 await good(db,base+'/start',{},admin);assert.equal((await call(db,base,undefined,other)).status,404);
 const session={'test-worker-a':a,'test-worker-b':b},s0=details.sections[0],s1=details.sections[1];
 for(const s of [s0,s1]){const path='/sections/'+s.id,ac=session[s.worker_1],bc=session[s.worker_2],before=(await good(db,path,undefined,bc)).result;assert.equal(before.canWrite,false);assert.equal(before.waiting,true);assert.equal((await call(db,path+'/submit',input('second',before,before.items.map(()=>1)),bc)).status,409);
  const first=(await good(db,path,undefined,ac)).result;assert.ok(first.items.every(x=>x.expected===undefined));
  const result=input('first',first,first.items.map(x=>x.variant==='белый'?'40*2':'1'));
  await good(db,path+'/submit',result,ac);assert.equal((await good(db,path+'/submit',result,ac)).result.duplicate,true);
  const second=(await good(db,path,undefined,bc)).result;assert.equal(second.canWrite,true);const secondResult=input('second',second,second.items.map(x=>x.variant==='белый'?'50+50':'1'));await good(db,path+'/submit',secondResult,bc);
 }
 const issue=sqlite.prepare("SELECT id FROM sections WHERE stage='check'").get();assert.ok(issue);
 const cpath='/sections/'+issue.id,check=(await good(db,cpath,undefined,admin)).result;assert.equal(check.slot,'check');assert.equal(check.items.length,1);assert.equal(check.items[0].first,80000);assert.equal(check.items[0].second,100000);
 await good(db,cpath+'/submit',input('check',check,['45*2']),admin);const arb=(await good(db,cpath,undefined,admin)).result;assert.equal(arb.slot,'arb');assert.equal((await good(db,base+'/arbitration',undefined,a)).result.sections.length,1);assert.equal((await call(db,cpath+'/submit',input('arb',arb,['90']),session[s0.worker_1])).status,403);
 await good(db,cpath+'/submit',input('arb',arb,['90']),admin);
 const stats=(await good(db,base+'/native-stats',undefined,admin)).result;assert.equal(stats.totalDone,2);assert.equal(stats.metrics.minus_units,10000);assert.equal(stats.staff.reduce((n,x)=>n+x.wrong_units,0),20000);assert.equal((await call(db,base+'/native-stats',undefined,a)).status,403);
 await good(db,base+'/close',{},admin);const final=(await good(db,base+'/native-stats',undefined,a)).result;assert.equal(final.state,'closed');assert.equal(final.sourcePositions,41);const rows=(await good(db,base+'/native-results',undefined,a)).result;assert.equal(rows.rows.length,41);assert.equal(rows.rows.find(x=>x.variant==='белый').fact,90000);assert.equal((await call(db,base+'/native-stats',undefined,other)).status,404);
 const diffs=(await good(db,base+'/native-results?differences=1',undefined,a)).result;
 assert.equal(diffs.rows.length,1);
 assert.equal(diffs.rows[0].difference,-10000);
 assert.equal(diffs.next,null);
 const book=openInventoryWorkbook((await good(db,base+'/report',undefined,admin)).result);
 const sheet=book.Sheets['Результаты'];
 const grid=sheet['!data'];
 assert.equal(grid[0][11].v,'Склад / группа остатков');
 assert.ok(grid.slice(1).some(row=>row[12]?.t==='n'&&row[12].v===-10));
 assert.equal(sqlite.prepare("SELECT count(*) n FROM revision_notices WHERE key LIKE 'rv-arb:%'").get().n,3);
 assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);
});


test('Native revisions keep identical products separate when warehouses are not pooled',async()=>{
 const {db,sqlite}=database();
 const admin=(await good(db,'/login',{email:'test-manager',password:'Весна 42'})).cookie;
 const a=(await good(db,'/login',{email:'test-worker-a',password:'Весна 42'})).cookie,b=(await good(db,'/login',{email:'test-worker-b',password:'Весна 42'})).cookie;
 const {result:{id}}=await good(db,'/revisions/native',{title:'Раздельные склады'},admin),base='/revisions/'+id,prep=base+'/prep';
 const firstWarehouse=(await good(db,prep+'/warehouse',{name:'Основной'},admin)).result.id;
 const secondWarehouse=(await good(db,prep+'/warehouse',{name:'Резерв'},admin)).result.id;
 await good(db,prep+'/rows',{warehouse:firstWarehouse,rows:[{no:1,name:'Товар',variant:'S',expected:'50'}]},admin);
 await good(db,prep+'/rows',{warehouse:secondWarehouse,rows:[{no:1,name:'товар',variant:'s',expected:'70'}]},admin);
 await good(db,prep+'/begin',{roster:['test-worker-a','test-worker-b']},admin);
 let generation;do{generation=(await good(db,prep+'/generate',{},admin)).result;}while(!generation.done);
 const sections=(await good(db,base,undefined,admin)).result.sections;
 assert.equal(sections.length,2);assert.ok(sections.every(x=>x.group_name==='Основной'||x.group_name==='Резерв'));
 assert.deepEqual(sqlite.prepare('SELECT expected FROM positions ORDER BY expected').all().map(x=>x.expected),[50000,70000]);
 await good(db,base+'/start',{},admin);
 const session={'test-worker-a':a,'test-worker-b':b},paths=[];
 for(const section of sections){
  const path='/sections/'+section.id;paths.push(path);
  const first=(await good(db,path,undefined,session[section.worker_1])).result;
  await good(db,path+'/submit',input('first',first,['50']),session[section.worker_1]);
  const second=(await good(db,path,undefined,session[section.worker_2])).result;await good(db,path+'/submit',input('second',second,['50']),session[section.worker_2]);
  const control=(await good(db,path,undefined,admin)).result;
  if(control.slot==='check')await good(db,path+'/submit',input('check',control,['50']),admin);
 }
 for(const path of paths){
  const arbitration=(await good(db,path,undefined,admin)).result;
  if(arbitration.slot==='arb')await good(db,path+'/submit',input('arb',arbitration,['50']),admin);
 }
 const progress=(await good(db,base+'/native-stats',undefined,admin)).result;assert.equal(progress.totalDone,2);
 await good(db,base+'/close',{},admin);
 const rows=(await good(db,base+'/native-results',undefined,admin)).result.rows;
 assert.equal(rows.length,2);assert.deepEqual(rows.map(x=>[x.warehouse,x.expected,x.fact]).sort(),[['Основной',50000,50000],['Резерв',70000,50000]]);
 assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);sqlite.close();
});


test('Native preparation of 100000 positions: resumable batches, no truncated rows, balanced independent crews',async()=>{
 const {db,sqlite}=database();put(sqlite,'test-worker-c','Сотрудник В');put(sqlite,'test-worker-d','Сотрудник Г');const {nativeRoute}=await import('../src/revision-native.mjs');const u={id:'test-manager',role:'manager',warehouse:'Учебный склад',revisionWarehouses:['Учебный склад']};const go=async(path,data)=>{if(data&&path.endsWith('/rows')&&data.version===undefined){const current=await go(path.replace(/\/rows$/,''));data={...data,version:current.version};}const url=new URL(origin+'/api'+path);const r=await nativeRoute(new Request(url,{method:data===undefined?'GET':'POST',headers:{'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)}),db,u,url);return r.json();};const start=performance.now();const {id}=await go('/revisions/native',{title:'Нагрузка 100000'}),base='/revisions/'+id+'/prep';const {id:w}=await go(base+'/warehouse',{name:'Склад'});
 for(let n=0;n<100000;n+=250)await go(base+'/rows',{warehouse:w,rows:Array.from({length:250},(_,i)=>({no:n+i+1,name:'Товар '+String(n+i+1).padStart(6,'0'),variant:'Стандарт',expected:String((n+i)%80+1)}))});
 const tail=await go(base+'/rows?warehouse='+w+'&start=99901');assert.equal(tail.count,100000);assert.equal(tail.rows.at(-1).no,100000);
 const roster=['test-worker-a','test-worker-b','test-worker-c','test-worker-d'];await go(base+'/begin',{roster,weights:[1,1,1]});let r;do{r=await go(base+'/generate',{});}while(!r.done);assert.equal(r.sections,2500);assert.equal((await go(base+'/generate',{})).sections,2500);assert.equal(sqlite.prepare('SELECT count(*) n FROM positions').get().n,100000);assert.equal(sqlite.prepare('SELECT count(*) n FROM sections WHERE worker_1=worker_2').get().n,0);assert.equal(sqlite.prepare('SELECT max(n) n FROM (SELECT count(*) n FROM positions GROUP BY section_id)').get().n,40);
 const loads=sqlite.prepare('SELECT worker_1 employee,count(*) n FROM sections GROUP BY worker_1 UNION ALL SELECT worker_2,count(*) FROM sections GROUP BY worker_2').all();assert.ok(loads.every(x=>Math.abs(x.n-625)<=2),JSON.stringify(loads));console.log('100000 positions prepared locally in '+Math.round(performance.now()-start)+' ms, '+r.sections+' sheets per round');sqlite.close();
});

test('Address mode uses department IDs, separate physical cells, address-aware extra items and final fact',async()=>{
 const {db,sqlite}=database();sqlite.exec("UPDATE departments SET name='Исходное подразделение' WHERE id='fixture-Учебный склад'; INSERT INTO departments(id,name,active) VALUES ('dept-a','Учебный склад',1),('dept-b','Другой отдел',1),('dept-old','Архив',0); UPDATE employees SET department_id='dept-a'; UPDATE departments SET leader_id='test-manager' WHERE id='dept-a'; UPDATE departments SET leader_id=NULL WHERE id='fixture-Учебный склад'");put(sqlite,'wrong-dept','Чужой отдел');sqlite.exec("UPDATE employees SET department_id='dept-b' WHERE id='wrong-dept'");
 const admin=(await good(db,'/login',{email:'test-manager',password:'Весна 42'})).cookie,a=(await good(db,'/login',{email:'test-worker-a',password:'Весна 42'})).cookie,b=(await good(db,'/login',{email:'test-worker-b',password:'Весна 42'})).cookie;
 assert.deepEqual((await good(db,'/revisions/departments',undefined,admin)).result.map(x=>x.id),['dept-a']);assert.equal((await call(db,'/revisions/native',{title:'x',departmentId:'dept-b'},admin)).status,403);assert.equal((await call(db,'/revisions/native',{title:'x',departmentId:'dept-old'},admin)).status,422);
 const {id}=(await good(db,'/revisions/native',{title:'Ячейки',departmentId:'dept-a',addressEnabled:true},admin)).result,base='/revisions/'+id,prep=base+'/prep';const w=(await good(db,prep+'/warehouse',{name:'Основной'},admin)).result.id;
 const info=(await good(db,prep,undefined,admin)).result;assert.equal(info.addressEnabled,true);assert.deepEqual(info.staff.map(x=>x.id).sort(),['test-manager','test-worker-a','test-worker-b']);
 await good(db,prep+'/rows',{warehouse:w,rows:[{no:1,name:'Товар'}]},admin);
 let draft=(await good(db,prep+'/rows?warehouse='+w,undefined,admin)).result;assert.equal(draft.incomplete,1);assert.equal(draft.rows[0].expected,'');
 assert.equal((await call(db,prep+'/begin',{roster:['test-worker-a','test-worker-b']},admin)).status,422);
 await good(db,prep+'/rows',{warehouse:w,rows:[{no:1,expected:'12'}]},admin);
 draft=(await good(db,prep+'/rows?warehouse='+w,undefined,admin)).result;assert.equal(draft.rows[0].name,'Товар');assert.equal(draft.rows[0].expected,12);assert.equal(draft.incomplete,1);
 await good(db,prep+'/rows',{warehouse:w,rows:[{no:1,address:'А-01'},{no:2,expected:'0'}]},admin);
 draft=(await good(db,prep+'/rows?warehouse='+w,undefined,admin)).result;assert.equal(draft.rows[1].expected,0);assert.equal(draft.incomplete,1);
 await good(db,prep+'/rows',{warehouse:w,rows:[{no:1,name:'Товар',variant:'S',expected:'12',address:'А-01'},{no:2,name:'товар',variant:'S',expected:'3',address:'а-01'},{no:3,name:'Товар',variant:'S',expected:'7',address:'Б-02'}]},admin);
 assert.equal((await good(db,prep+'/rows?warehouse='+w+'&search='+encodeURIComponent('Б-02'),undefined,admin)).result.match,3);
 await good(db,prep+'/begin',{roster:['test-worker-a','test-worker-b']},admin);await good(db,prep+'/generate',{},admin);const section=sqlite.prepare('SELECT * FROM sections').get();assert.equal(sqlite.prepare('SELECT count(*) n FROM positions').get().n,2);assert.equal(sqlite.prepare("SELECT expected FROM positions WHERE address='А-01'").get()?.expected||sqlite.prepare("SELECT expected FROM positions WHERE address='а-01'").get().expected,15000);
 await good(db,base+'/start',{},admin);const sess={'test-worker-a':a,'test-worker-b':b},path='/sections/'+section.id;const first=(await good(db,path,undefined,sess[section.worker_1])).result;assert.equal(first.addressEnabled,true);assert.equal(first.items.length,2);assert.ok(first.items.every(x=>x.address&&x.expected===undefined));const num=x=>x.address.toLowerCase()==='а-01'?'15':'7';
 await good(db,path+'/submit',input('first',first,first.items.map(num),[{name:'Товар',variant:'S',address:'В-03',qty:'2'}]),sess[section.worker_1]);const second=(await good(db,path,undefined,sess[section.worker_2])).result;await good(db,path+'/submit',input('second',second,second.items.map(num),[{name:'Товар',variant:'S',address:'В-03',qty:'2'}]),sess[section.worker_2]);
 const check=(await good(db,path,undefined,admin)).result;assert.equal(check.items[0].address,'В-03');await good(db,path+'/submit',input('check',check,['2']),admin);const arb=(await good(db,path,undefined,admin)).result;assert.equal(arb.items[0].address,'В-03');await good(db,path+'/submit',input('arb',arb,['2']),admin);await good(db,base+'/close',{},admin);
 const final=(await good(db,base+'/native-results',undefined,admin)).result.rows;assert.equal(final.length,3);assert.equal(final.find(x=>x.address==='В-03').fact,2000);assert.equal(final.reduce((n,x)=>n+x.fact,0),24000);
 const report=await revisionReportData(db,{id:'test-manager',role:'admin'},id);
 assert.equal(report.sheets[0][1].slice(1).reduce((total,row)=>total+row[10],0),22);
 const extras=report.sheets[1][1].slice(1);
 assert.deepEqual(extras.map(row=>[row[1],row[4],row[5]]),[['Бригада 1',2,'В-03'],['Бригада 2',2,'В-03'],['Проверка',2,'В-03'],['Арбитраж',2,'В-03'],['Итог',2,'В-03']]);
 sqlite.close();
});

test('Unified revision cabinet: scoped control queue, independent personal sheets, gated arbitration and empty state',async()=>{
 const {db,sqlite}=database();
 put(sqlite,'other-manager','Другой руководитель','Чужой склад','manager');
 const login=async id=>(await good(db,'/login',{email:id,password:'Весна 42'})).cookie;
 const manager=await login('test-manager'),other=await login('other-manager'),a=await login('test-worker-a'),b=await login('test-worker-b');
 const control=(cookie,stage='check')=>good(db,'/revisions/control-cabinet?stage='+stage,undefined,cookie).then(x=>x.result);
 assert.equal((await control(manager)).check,0);assert.equal((await call(db,'/revisions/control-cabinet',undefined,a)).status,403);
 assert.equal((await good(db,'/revisions/cabinet',undefined,a)).result.total,0);
 const {id}= (await good(db,'/revisions/native',{title:'Кабинет'},manager)).result,base='/revisions/'+id,prep=base+'/prep';
 const w=(await good(db,prep+'/warehouse',{name:'Склад'},manager)).result.id;
 await good(db,prep+'/rows',{warehouse:w,rows:Array.from({length:41},(_,i)=>({no:i+1,name:'Позиция '+i,expected:'1'}))},manager);
 await good(db,prep+'/begin',{roster:['test-worker-a','test-worker-b'],weights:[1,1,1]},manager);await good(db,prep+'/generate',{},manager);await good(db,base+'/start',{},manager);
 const sections=(await good(db,base,undefined,manager)).result.sections,session={'test-worker-a':a,'test-worker-b':b};
 const count=async s=>{const path='/sections/'+s.id;for(const [slot,who] of [['first',s.worker_1],['second',s.worker_2]]){const form=(await good(db,path,undefined,session[who])).result;await good(db,path+'/submit',input(slot,form,form.items.map(()=>2)),session[who]);}return path;};
 const path=await count(sections[0]);const queue=await control(manager);assert.equal(queue.check,1);assert.equal(queue.rows[0].id,sections[0].id);assert.equal((await control(other)).check,0);
 const check=(await good(db,path,undefined,manager)).result;await good(db,path+'/submit',input('check',check,check.items.map(()=>2)),manager);
 const blocked=await control(manager,'arb');assert.equal(blocked.arb,0);assert.equal(blocked.waitingArb,1);assert.deepEqual(blocked.rows,[]);
 const path2=await count(sections[1]);const check2=(await good(db,path2,undefined,manager)).result;await good(db,path2+'/submit',input('check',check2,check2.items.map(()=>1)),manager);
 const ready=await control(manager,'arb');assert.equal(ready.arb,1);assert.equal(ready.rows[0].id,sections[0].id);assert.equal((await control(other,'arb')).arb,0);
 const mine=(await good(db,'/revisions/cabinet',undefined,a)).result;assert.equal(mine.active[0].arbitration,1);assert.ok(mine.rows.every(x=>!('expected' in x)));
 const arb=(await good(db,path,undefined,manager)).result;assert.equal(arb.canWrite,true);assert.equal(arb.slot,'arb');assert.equal((await call(db,path+'/submit',input('arb',arb,arb.items.map(()=>2)),a)).status,403);
 await good(db,path+'/submit',input('arb',arb,arb.items.map(()=>2)),manager);assert.equal((await control(manager,'arb')).arb,0);
 await good(db,base+'/close',{},manager);assert.equal((await good(db,'/revisions/cabinet',undefined,a)).result.total,0);
});

test('Worksheet dashboard counts each crew by round and transfers work and its notification',async()=>{
 const {db,sqlite}=database();
 put(sqlite,'test-worker-c','Третья бригада');
 const admin=(await good(db,'/login',{email:'test-manager',password:'Весна 42'})).cookie;
 const roster=['test-worker-a','test-worker-b','test-worker-c'];
 const sessions=new Map();
 for(const id of roster)sessions.set(id,(await good(db,'/login',{email:id,password:'Весна 42'})).cookie);
 const created=(await good(db,'/revisions/native',{title:'Смена бригады'},admin)).result;
 const base='/revisions/'+created.id,prep=base+'/prep',dashboard=base+'/worksheets';
 const warehouse=(await good(db,prep+'/warehouse',{name:'Основной'},admin)).result.id;
 assert.equal((await call(db,prep+'/rows',{warehouse,rows:[null]},admin)).status,422);
 await good(db,prep+'/rows',{warehouse,rows:[{no:1,name:'Товар',expected:'5'}]},admin);
 await good(db,prep+'/begin',{roster},admin);
 await good(db,prep+'/generate',{},admin);
 await good(db,base+'/start',{},admin);
 const get=(path,cookie=admin)=>good(db,path,undefined,cookie).then(r=>r.result);
 const firstPage=await get(dashboard);
 assert.equal(firstPage.total,2);
 assert.equal(firstPage.crews.length,3);
 const row1=firstPage.rows.find(x=>x.slot==='first'),row2=firstPage.rows.find(x=>x.slot==='second');
 const a=row1.employee,b=row2.employee,c=roster.find(id=>id!==a&&id!==b);
 const sheet='/sections/'+row1.id;
 assert.equal((await call(db,dashboard,undefined,sessions.get(a))).status,403);
 assert.equal((await call(db,sheet+'?round=second',undefined,sessions.get(a))).status,403);
 assert.equal((await get(sheet+'?round=second')).canWrite,false);
 assert.equal((await get(dashboard+'?crew='+b+'&round=second')).rows[0].waiting,1);
 const personal=await get(sheet,sessions.get(a));
 assert.equal((await call(db,sheet+'/submit',input('first',personal,['5'],[null]),sessions.get(a))).status,422);
 assert.equal((await call(db,sheet+'/submit',input('first',personal,['5'],[{name:'Лишняя позиция',qty:'0'}]),sessions.get(a))).status,422);
 await good(db,sheet+'/draft',input('first',personal,['999']),sessions.get(a));
 const reassign=(slot,user,version)=>call(db,sheet+'/assign',{slot,user,version},admin);
 assert.equal((await reassign('first',c,row1.version)).status,200);
 assert.equal((await reassign('second',a,row1.version)).status,409);
 assert.equal((await get(dashboard+'?crew='+a+'&round=first')).total,0);
 assert.deepEqual((await get(dashboard+'?crew='+c+'&round=first')).crews.find(x=>x.id===c).first,{assigned:1,submitted:0});
 const completion=(await get(base)).completion;
 assert.equal(completion.ready,false);
 assert.deepEqual(completion.rows.map(({employee,slot,remaining})=>[employee,slot,remaining]).sort(),[[b,'second',1],[c,'first',1]].sort());
 assert.equal((await get(base,sessions.get(c))).completion,null);
 const personalCabinet='/revisions/cabinet';
 assert.equal((await get(personalCabinet+'?filter=ready',sessions.get(b))).total,0);
 assert.equal((await get(personalCabinet+'?filter=ready',sessions.get(c))).total,1);
 assert.ok(!(await get(personalCabinet,sessions.get(a))).rows.some(x=>x.id===row1.id));
 assert.ok((await get(personalCabinet,sessions.get(c))).rows.some(x=>x.id===row1.id&&x.slot==='first'));
 assert.equal((await call(db,sheet+'/submit',input('first',personal,['5']),sessions.get(a))).status,404);
 const replacement=await get(sheet,sessions.get(c));
 assert.equal(replacement.draft.counts[replacement.items[0].id].raw,'999');
 assert.equal(replacement.executor_name,'Третья бригада');
 await good(db,sheet+'/submit',input('first',replacement,['2+3']),sessions.get(c));
 const checked=await get(sheet+'?round=first');
 assert.equal(checked.crew,roster.indexOf(c)+1);
 assert.equal(checked.saved.counts[replacement.items[0].id].total,5000);
 assert.equal(checked.canWrite,false);
 assert.equal((await reassign('first',a,checked.version)).status,409);
 assert.equal((await get(dashboard)).crews.find(x=>x.id===c).first.submitted,1);
 assert.equal((await get(dashboard+'?round=first&status=pending')).total,0);
 assert.equal((await get(personalCabinet+'?filter=ready',sessions.get(b))).total,1);
 assert.equal((await get(personalCabinet+'?filter=ready',sessions.get(c))).total,0);
 assert.deepEqual((await get(base)).completion.rows.map(row=>row.slot),['second']);
 assert.ok(sqlite.prepare('SELECT 1 FROM revision_notices WHERE employee=? AND key=?').get(b,'rv-second:'+row1.id));
 assert.equal((await reassign('second',a,checked.version)).status,200);
 assert.equal(sqlite.prepare('SELECT 1 FROM revision_notices WHERE employee=? AND key=?').get(b,'rv-second:'+row1.id),undefined);
 assert.ok(sqlite.prepare("SELECT 1 FROM revision_notices WHERE employee=? AND key LIKE 'rv-assignment:%:second:%'").get(a));
 assert.equal((await get(dashboard+'?crew='+b+'&round=second')).total,0);
 const second=await get(sheet,sessions.get(a));
 assert.equal(second.canWrite,true);
 await good(db,sheet+'/submit',input('second',second,['5']),sessions.get(a));
 assert.equal((await get(base)).completion.ready,true);
 await good(db,base+'/close',{},admin);
 const final=await get(dashboard);
 assert.ok(final.rows.every(row=>row.submitted&&!row.canAssign));
 assert.deepEqual(final.crews.find(x=>x.id===a).second,{assigned:1,submitted:1});
 assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('Revision draft compare-and-swap: parallel editors, lost ACK, stale submission, scope and immutable retry',async()=>{
 const {db,sqlite}=database();
 const login=async email=>(await good(db,'/login',{email,password:'Весна 42'})).cookie;
 const [admin,a,b]=await Promise.all(['test-manager','test-worker-a','test-worker-b'].map(login));
 const {result:{id}}=await good(db,'/revisions/native',{title:'Защита черновика',addressEnabled:true},admin);
 const base='/revisions/'+id,prep=base+'/prep';
 const w=(await good(db,prep+'/warehouse',{name:'Склад'},admin)).result.id;
 const ver=(await good(db,prep+'/rows?warehouse='+w,undefined,admin)).result.version;
 const patch={warehouse:w,version:ver,rows:[{no:1,name:'Коробка',variant:'S',address:'А-1',expected:'3'}]};
 const updated=await good(db,prep+'/rows',patch,admin);
 assert.equal(updated.result.version,ver+1);
 assert.equal((await call(db,prep+'/rows',{...patch,rows:[{no:1,expected:'17'}]},admin)).status,409);
 await good(db,prep+'/begin',{roster:['test-worker-a','test-worker-b'],version:ver+1},admin);
 await good(db,prep+'/generate',{},admin);
 await good(db,base+'/start',{},admin);
 const row=(await good(db,base,undefined,admin)).result.sections[0];
 const sheet='/sections/'+row.id,firstCookie=row.worker_1==='test-worker-a'?a:b,secondCookie=firstCookie===a?b:a;
 const form=(await good(db,sheet,undefined,firstCookie)).result;
 assert.equal(form.draftToken,null);
 const x=input('first',form,['1'],[{name:'Вне списка',variant:'',address:'А-2',qty:'2'}]),y=input('first',form,['2']);
 const results=await Promise.all([call(db,sheet+'/draft',x,firstCookie),call(db,sheet+'/draft',y,firstCookie)]);
 assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
 const winner=results[0].status===200?x:y,loser=winner===x?y:x;
 const fresh=(await good(db,sheet,undefined,firstCookie)).result;
 assert.match(fresh.draftToken,/^[0-9a-f]{64}$/);
 assert.equal(fresh.draft.counts[form.items[0].id].raw,winner.counts[form.items[0].id]);
 assert.equal((await good(db,sheet+'/draft',winner,firstCookie)).result.duplicate,true);
 assert.equal((await call(db,sheet+'/submit',loser,firstCookie)).status,409);
 assert.equal((await call(db,sheet+'/draft',{...winner,draftToken:fresh.draftToken},secondCookie)).status,403);
 const next=input('first',fresh,['3']);await good(db,sheet+'/submit',next,firstCookie);
 assert.equal((await good(db,sheet+'/submit',next,firstCookie)).result.duplicate,true);
 assert.equal((await call(db,sheet+'/draft',next,firstCookie)).status,409);
 const second=(await good(db,sheet,undefined,secondCookie)).result;
 assert.ok(second.items.every(p=>p.expected===undefined));
 await good(db,sheet+'/submit',input('second',second,['3']),secondCookie);
 assert.equal((await call(db,base+'/native-integrity',undefined,firstCookie)).status,403);
 const audit=(await good(db,base+'/native-integrity',undefined,admin)).result;
 assert.deepEqual(audit,{ok:true,sections:1,completed:1,invalid:0,firstInvalid:null,exact:true});
 sqlite.prepare('UPDATE revision_final_metrics SET units=units+1 WHERE section_id=?').run(row.id);
 assert.equal((await good(db,base+'/native-integrity',undefined,admin)).result.firstInvalid,1);
 assert.equal((await call(db,base+'/close',{},admin)).status,409);
 assert.equal((await call(db,base+'/report',undefined,admin)).status,409);
 sqlite.prepare('UPDATE revision_final_metrics SET units=units-1 WHERE section_id=?').run(row.id);
 await good(db,base+'/close',{},admin);
 const stats=(await good(db,base+'/native-stats',undefined,firstCookie)).result;
 assert.ok(stats.staff.every(x=>x.verified_sheets===1&&x.verified_positions===1&&x.wrong_sheets===0));
 sqlite.close();
});

test('Preparation rejects pooled quantities that cannot be entered and remains editable',async()=>{
 const {db,sqlite}=database();const admin=(await good(db,'/login',{email:'test-manager',password:'Весна 42'})).cookie;
 const {result:{id}}=await good(db,'/revisions/native',{title:'Проверка предела'},admin),prep='/revisions/'+id+'/prep';
 const w=(await good(db,prep+'/warehouse',{name:'Первый'},admin)).result.id;
 const w2=(await good(db,prep+'/warehouse',{name:'Второй',group:w},admin)).result.id;
 for(const warehouse of [w,w2])await good(db,prep+'/rows',{warehouse,rows:[{no:1,name:'Товар',expected:'600000000'}]},admin);
 const result=await call(db,prep+'/begin',{roster:['test-worker-a','test-worker-b']},admin);
 assert.equal(result.status,422);assert.match(result.result.error,/Суммарный остаток/);
 assert.equal((await good(db,prep,undefined,admin)).result.status,'open');
 await good(db,prep+'/rows',{warehouse:w2,rows:[{no:1,expected:'400000000'}]},admin);
 await good(db,prep+'/begin',{roster:['test-worker-a','test-worker-b']},admin);
 await good(db,prep+'/generate',{},admin);
 assert.equal(sqlite.prepare('SELECT expected FROM positions').get().expected,1e12);
 sqlite.close();
});

test('Messenger walks long direct and group histories in both directions, preserves reply destinations and unread counts',async()=>{
  const {db,sqlite}=database();
  const a=(await good(db,'/login',{email:'test-worker-a',password:'Весна 42'})).cookie;
  const b=(await good(db,'/login',{email:'test-worker-b',password:'Весна 42'})).cookie;
  const other=(await good(db,'/login',{email:'test-manager',password:'Весна 42'})).cookie;
  const direct='/chat/thread?peer=test-worker-a';
  const g=(await good(db,'/chat/groups',{title:'Длинная переписка',members:['test-worker-b']},a)).result.id;
  const group='/chat/groups/'+g;
  const d=sqlite.prepare('INSERT INTO chat_messages(id,thread,sender,recipient,nonce,text,sent_at) VALUES(?,?,?,?,?,?,?)');
  const gm=sqlite.prepare('INSERT INTO chat_group_messages(id,group_id,sender_id,nonce,content,sent) VALUES(?,?,?,?,?,?)');
  const thread=JSON.stringify(['test-worker-a','test-worker-b']);
  for(let i=1;i<=95;i++){
    const date=new Date(Date.UTC(2026,10,22,0,i)).toISOString();
    d.run(crypto.randomUUID(),thread,'test-worker-a','test-worker-b','direct-pages-'+i,'Личное '+i,date);
    // Global sequence gaps must not prevent forward pagination.
    d.run(crypto.randomUUID(),JSON.stringify(['test-manager','test-worker-a']),'test-manager','test-worker-a','unrelated-pages-'+i,'Другой чат',date);
    gm.run(crypto.randomUUID(),g,'test-worker-a','group-pages-'+i,'Группа '+i,date);
  }
  for(const path of [direct,group]){
    const join=path.includes('?')?'&':'?';
    const last=(await good(db,path,undefined,b)).result;
    assert.equal(last.messages.length,40);assert.ok(last.before);
    const middle=(await good(db,path+join+'before='+last.before,undefined,b)).result;
    const first=(await good(db,path+join+'before='+middle.before,undefined,b)).result;
    assert.equal(first.messages.length,15);assert.equal(first.before,null);
    const collected=[];let cursor=0;do{const r=(await good(db,path+join+'after='+cursor,undefined,b)).result;collected.push(...r.messages);cursor=r.after;}while(cursor!==null);
    assert.equal(collected.length,95);assert.deepEqual(collected.map(x=>x.id),[...first.messages,...middle.messages,...last.messages].map(x=>x.id));
    for(const bad of ['after=-1','after=1.5','before=0','before=42&after=1','after=9007199254740992'])assert.equal((await call(db,path+join+bad,undefined,b)).status,422);
  }
  const oldest=(await good(db,direct+'&after=0',undefined,b)).result.messages[0];
  const sent=(await good(db,'/chat',{peer:'test-worker-a',message:'Ответ на старое',quote:oldest.id,nonce:crypto.randomUUID()},b)).result;
  const latest=(await good(db,'/chat/thread?peer=test-worker-b',undefined,a)).result.messages.at(-1);
  assert.equal(latest.id,sent.id);assert.equal(latest.reply_seq,oldest.seq);assert.equal(latest.reply,'Личное 1');
  await good(db,'/chat/action',{peer:'test-worker-a',id:oldest.id,action:'pin'},b);
  assert.equal((await good(db,direct,undefined,b)).result.pin.seq,oldest.seq);
  const contacts=(await good(db,'/chat',undefined,b)).result;assert.equal(contacts[0].last_text,'Ответ на старое');assert.equal(contacts[0].unread,95);
  const groups=(await good(db,'/chat/groups',undefined,b)).result;assert.equal(groups[0].last_text,'Группа 95');assert.equal(groups[0].unread,95);
  assert.equal((await call(db,group+'?after=0',undefined,other)).status,404);
  assert.equal((await good(db,'/chat',undefined,other)).result.find(x=>x.id==='test-worker-b').last_text,null);
  await good(db,'/chat/read',{peer:'test-worker-a',through:oldest.seq},b);
  assert.equal((await good(db,'/chat',undefined,b)).result[0].unread,94);
});

test('Messenger retry of forwarded messages confirms the original immutable payload and never duplicates',async()=>{
  const {db,sqlite}=database();
  const a=(await good(db,'/login',{email:'test-worker-a',password:'Весна 42'})).cookie;
  const b=(await good(db,'/login',{email:'test-worker-b',password:'Весна 42'})).cookie;
  const source=(await good(db,'/chat',{peer:'test-worker-b',message:'Оригинал',nonce:crypto.randomUUID()},a)).result.id;
  const g=(await good(db,'/chat/groups',{title:'Пересылка',members:['test-worker-b']},a)).result.id;
  const f={peer:'test-worker-b',id:source,action:'forward',destination:{group:g},nonce:crypto.randomUUID()};
  const first=(await good(db,'/chat/action',f,a)).result,again=(await good(db,'/chat/action',f,a)).result;
  assert.equal(again.id,first.id);assert.equal(again.duplicate,true);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM chat_group_messages WHERE group_id=?').get(g).n,1);
  const toDirect={group:g,id:first.id,action:'forward',destination:{peer:'test-worker-a'},nonce:crypto.randomUUID()};
  const result=(await good(db,'/chat/action',toDirect,b)).result;
  assert.equal((await good(db,'/chat/action',toDirect,b)).result.id,result.id);
  assert.equal((await call(db,'/chat/action',{...toDirect,destination:{peer:'test-manager'}},b)).status,409);
  const feed=(await good(db,'/push/feed?after=0',undefined,b)).result.events;
  assert.ok(feed.some(x=>x.path==='/#messages/test-worker-a'));
  assert.ok(feed.some(x=>x.path==='/#groups/'+g));
  await good(db,'/chat/groups/'+g+'/members',{operation:'remove',employeeId:'test-worker-b'},a);
  const next=(await good(db,'/push/feed?after=0',undefined,b)).result.events;
  assert.ok(!next.some(x=>x.path==='/#groups/'+g));
  assert.ok(!JSON.stringify(next).includes('Оригинал'));
});

test('Chat reactions: add, replace, remove, duplicate-safe and private for direct and group messages',async()=>{
 const {db,sqlite}=database();try{
 const login=async id=>(await good(db,'/login',{email:id,password:'Весна 42'})).cookie;
 const a=await login('test-worker-a'),b=await login('test-worker-b'),other=await login('test-manager');
 const sent=(await good(db,'/chat',{peer:'test-worker-b',message:'Реакция',nonce:crypto.randomUUID()},a)).result.id;
 const roomA={peer:'test-worker-b',id:sent,action:'reaction'},roomB={peer:'test-worker-a',id:sent,action:'reaction'};
 const read=async (cookie,peer)=>(await good(db,'/chat/thread?peer='+peer,undefined,cookie)).result.messages.find(m=>m.id===sent).reactions;
 await good(db,'/chat/action',{...roomA,emoji:'👍'},a);await good(db,'/chat/action',{...roomA,emoji:'👍'},a);await good(db,'/chat/action',{...roomB,emoji:'👍'},b);
 assert.deepEqual(await read(a,'test-worker-b'),[{emoji:'👍',count:2,mine:true}]);
 await good(db,'/chat/action',{...roomB,emoji:'🔥'},b);
 assert.deepEqual((await read(a,'test-worker-b')).sort((a,b)=>a.emoji.localeCompare(b.emoji)),[{emoji:'👍',count:1,mine:true},{emoji:'🔥',count:1,mine:false}].sort((a,b)=>a.emoji.localeCompare(b.emoji)));
 assert.equal((await call(db,'/chat/action',{...roomB,emoji:'💀'},b)).status,422);
 assert.equal((await call(db,'/chat/action',{...roomB,emoji:'👍'},other)).status,404);
 for(const emoji of ['accepted','important','seen']){await good(db,'/chat/action',{...roomA,emoji},a);assert.ok((await read(a,'test-worker-b')).some(r=>r.emoji===emoji&&r.mine&&r.count===1));}
 await good(db,'/chat/action',{...roomA,emoji:null},a);assert.deepEqual(await read(a,'test-worker-b'),[{emoji:'🔥',count:1,mine:false}]);
 await good(db,'/chat/delete',{id:sent},a);assert.equal(sqlite.prepare('SELECT count(*) n FROM chat_reactions').get().n,0);
 const group=(await good(db,'/chat/groups',{title:'Группа',members:['test-worker-b']},a)).result.id;
 const id=(await good(db,'/chat/groups/'+group+'/messages',{content:'Группа',nonce:crypto.randomUUID()},a)).result.id;
 const action={group,id,action:'reaction',emoji:'❤️'};await good(db,'/chat/action',action,b);
 const rows=(await good(db,'/chat/groups/'+group,undefined,a)).result.messages;assert.deepEqual(rows[0].reactions,[{emoji:'❤️',count:1,mine:false}]);
 assert.equal((await call(db,'/chat/action',action,other)).status,404);
 await good(db,'/chat/action',{...action,emoji:'accepted'},b);assert.deepEqual((await good(db,'/chat/groups/'+group,undefined,a)).result.messages[0].reactions,[{emoji:'accepted',count:1,mine:false}]);
 await good(db,'/chat/groups/'+group+'/members',{operation:'remove',employeeId:'test-worker-b'},a);
 assert.equal((await call(db,'/chat/action',action,b)).status,404);
 await good(db,'/chat/action',{group,id,action:'delete'},a);assert.equal(sqlite.prepare('SELECT count(*) n FROM chat_reactions').get().n,0);
 }finally{sqlite.close();}
});

test('Revision breaks: only manager, duplicate guard, drafts survive, submit and stock blocked, clock excludes breaks',async()=>{
 const {db,sqlite}=database();try{
 const mgr=(await good(db,'/login',{email:'test-manager',password:'Весна 42'})).cookie;
 const a=(await good(db,'/login',{email:'test-worker-a',password:'Весна 42'})).cookie;
 const b=(await good(db,'/login',{email:'test-worker-b',password:'Весна 42'})).cookie;
 const {result:{id}}=await good(db,'/revisions',{title:'Перерыв',stock:{reasons:['Приёмка'],statuses:['Продажа']},rows:[{section:1,sku:'A',name:'Товар',expected:'1'}]},mgr);
 const base='/revisions/'+id,sid='/sections/'+(await good(db,base,undefined,mgr)).result.sections[0].id;
 await good(db,sid+'/assign',{slot:'first',user:'test-worker-a'},mgr);await good(db,sid+'/assign',{slot:'second',user:'test-worker-b'},mgr);
 assert.equal((await call(db,base+'/pause',{},mgr)).status,409);await good(db,base+'/start',{},mgr);
 assert.equal((await call(db,base+'/pause',{},a)).status,403);
 assert.ok((await good(db,base+'/pause',{},mgr)).result.pausedAt);assert.equal((await call(db,base+'/pause',{},mgr)).status,409);
 let f=(await good(db,sid,undefined,a)).result;assert.ok(f.timing.pausedAt);
 await good(db,sid+'/draft',input('first',f,['1']),a);f=(await good(db,sid,undefined,a)).result;
 assert.equal((await call(db,sid+'/submit',input('first',f,['1']),a)).status,409);
 assert.equal((await call(db,base+'/stock',{rows:[]},a)).status,409);assert.equal((await call(db,base+'/close',{},mgr)).status,409);
 sqlite.prepare("UPDATE revision_events SET at='2026-01-01T10:00:00Z' WHERE revision_id=? AND action='state:active'").run(id);
 sqlite.prepare("UPDATE revision_events SET at='2026-01-01T10:15:00Z' WHERE revision_id=? AND action='break:start'").run(id);
 await good(db,base+'/resume',{},mgr);assert.equal((await call(db,base+'/resume',{},mgr)).status,409);
 sqlite.prepare("UPDATE revision_events SET at='2026-01-01T10:25:00Z' WHERE revision_id=? AND action='break:end'").run(id);
 assert.equal((await good(db,base,undefined,mgr)).result.timing.breakMs,600000);
 f=(await good(db,sid,undefined,a)).result;assert.ok(f.draft);await good(db,sid+'/submit',input('first',f,['1']),a);
 f=(await good(db,sid,undefined,b)).result;await good(db,sid+'/submit',input('second',f,['1']),b);
 await good(db,base+'/pause',{},mgr);assert.equal((await call(db,base+'/stock',{rows:[]},a)).status,409);await good(db,base+'/resume',{},mgr);
 await good(db,base+'/stock',{rows:[]},a);await good(db,base+'/stock',{rows:[]},b);await good(db,base+'/close',{},mgr);
 const detail=(await good(db,base,undefined,mgr)).result;assert.equal(detail.stock.received,2);assert.equal(detail.stock.total,2);assert.equal(detail.timing.breaks,2);assert.ok(detail.timing.finished);assert.equal(detail.timing.pausedAt,null);
 assert.equal((await call(db,base+'/pause',{},mgr)).status,409);
 }finally{sqlite.close();}
});

test('Manual count handover to checker and leader preserves the single worksheet, draft, permissions and author',async()=>{
 const {db,sqlite}=database();
 put(sqlite,'help-check','Проверяющий','Учебный склад','controller');
 put(sqlite,'other-check','Другой проверяющий','Учебный склад','controller');
 const login=async email=>(await good(db,'/login',{email,password:'Весна 42'})).cookie;
 const ids=['test-manager','test-worker-a','test-worker-b','help-check','other-check'];
 const sessions=Object.fromEntries(await Promise.all(ids.map(async id=>[id,await login(id)])));
 const manager=sessions['test-manager'];
 const get=async(path,cookie=manager)=>(await good(db,path,undefined,cookie)).result;
 const {id}=(await good(db,'/revisions/native',{title:'Ручная передача контролю'},manager)).result;
 const base='/revisions/'+id,prep=base+'/prep';
 const warehouse=(await good(db,prep+'/warehouse',{name:'Склад'},manager)).result.id;
 await good(db,prep+'/rows',{warehouse,rows:[{no:1,name:'Товар',expected:'5'}]},manager);
 await good(db,prep+'/begin',{roster:ids,participantRoles:{'test-manager':'leader','help-check':'checker','other-check':'checker'}},manager);
 await good(db,prep+'/generate',{},manager);
 await good(db,base+'/start',{},manager);
 const {sections,staff}=await get(base),s=sections[0],path='/sections/'+s.id,old=s.worker_1,other=s.worker_2;
 assert.ok(['test-worker-a','test-worker-b'].includes(old));assert.ok(['test-worker-a','test-worker-b'].includes(other));
 assert.ok(staff.some(x=>x.id==='help-check'));assert.ok(staff.some(x=>x.id==='test-manager'));
 assert.ok((await get(base+'/worksheets')).eligible.some(x=>x.id==='help-check'&&x.role==='checker'));
 let f=await get(path+'?round=first',sessions[old]);
 await good(db,path+'/draft',input('first',f,['3']),sessions[old]);
 f=await get(path+'?round=first',sessions[old]);
 await good(db,path+'/assign',{slot:'first',user:'help-check',version:s.version},manager);
 assert.equal((await call(db,path+'/draft',input('first',f,['99']),sessions[old])).status,404);
 const cabinet=who=>get('/revisions/cabinet',sessions[who]);
 assert.equal((await cabinet(old)).rows.filter(x=>x.id===s.id&&x.slot==='first').length,0);
 assert.equal((await cabinet('help-check')).rows.filter(x=>x.id===s.id&&x.slot==='first').length,1);
 assert.equal((await get(base+'/worksheets')).total,2);
 assert.equal((await get(base+'/worksheets?crew='+old+'&round=first')).total,0);
 let transferred=await get(path+'?round=first',sessions['help-check']);
 assert.equal(transferred.canWrite,true);assert.equal(Object.values(transferred.draft.counts)[0].raw,'3');
 assert.equal((await call(db,path+'/assign',{slot:'second',user:'help-check',version:transferred.version},manager)).status,409);
 assert.equal((await call(db,path+'/assign',{slot:'first',user:other,version:transferred.version},manager)).status,409);
 await good(db,path+'/assign',{slot:'first',user:'test-manager',version:transferred.version},manager);
 assert.equal((await cabinet('help-check')).rows.filter(x=>x.id===s.id&&x.slot==='first').length,0);
 const leader=await get(path+'?round=first',manager);assert.equal(leader.canWrite,true);assert.equal(Object.values(leader.draft.counts)[0].raw,'3');
 await good(db,path+'/assign',{slot:'first',user:'help-check',version:leader.version},manager);
 transferred=await get(path+'?round=first',sessions['help-check']);
 await good(db,path+'/submit',input('first',transferred,['3']),sessions['help-check']);
 let second=await get(path+'?round=second',sessions[other]);
 await good(db,path+'/draft',input('second',second,['4']),sessions[other]);
 second=await get(path+'?round=second',sessions[other]);
 await good(db,path+'/assign',{slot:'second',user:'test-manager',version:second.version},manager);
 assert.equal((await cabinet(other)).rows.filter(x=>x.id===s.id&&x.slot==='second').length,0);
 assert.equal((await cabinet('test-manager')).rows.filter(x=>x.id===s.id&&x.slot==='second').length,1);
 assert.equal((await call(db,path+'/submit',input('second',second,['4']),sessions[other])).status,404);
 second=await get(path+'?round=second',manager);assert.equal(second.canWrite,true);assert.equal(Object.values(second.draft.counts)[0].raw,'4');
 await good(db,path+'/submit',input('second',second,['4']),manager);
 assert.equal((await cabinet('help-check')).rows.filter(x=>x.id===s.id&&x.slot==='check').length,0);
 assert.equal((await call(db,path+'/assign-checker',{employee:'help-check'},manager)).status,409);
 await good(db,path+'/assign-checker',{employee:'other-check'},manager);
 const reviewer=await get(path+'?round=check',sessions['other-check']);assert.equal(reviewer.canWrite,true);
 assert.equal((await get(base+'/worksheets?round=first')).rows[0].actual_employee,'help-check');
 assert.equal(sqlite.prepare('SELECT count(*) n FROM sections WHERE revision_id=?').get(id).n,1);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM submissions WHERE section_id=? AND slot='first'").get(s.id).n,1);
 assert.equal(JSON.parse(sqlite.prepare('SELECT participant_roles_json FROM revision_preparation WHERE revision_id=?').get(id).participant_roles_json)['help-check'],'checker');
});

test('Owner can assign tests across departments and to staff not yet activated; managers remain scoped',async t=>{
 const {db,sqlite}=database();t.after(()=>sqlite.close());
 put(sqlite,'test-owner','Владелец','Администрация','owner');
 put(sqlite,'other-worker','Другой отдел','Другой склад');
 sqlite.exec("DELETE FROM permission_overrides WHERE account_id='other-worker-account' AND permission_key='quiz.use'; INSERT INTO employees(id,display_name,warehouse,active) VALUES ('future-worker','Без аккаунта','Другой склад',1),('dismissed-worker','Уволен','Другой склад',0)");
 const login=async name=>(await good(db,'/login',{email:name,password:'Весна 42'})).cookie;
 const owner=await login('test-owner'),manager=await login('test-manager'),other=await login('other-worker');
 const initial=(await good(db,'/quizzes',undefined,other)).result;assert.deepEqual(initial.assigned,[]);assert.equal(initial.manages,false);assert.deepEqual(initial.tests,[]);
 const payload={title:'Проверка',questions:[{type:'single',title:'Вопрос',points:1,options:['А','Б'],correct:[1]}]};
 const quiz=(await good(db,'/quizzes',payload,owner)).result.id;
 const staff=(await good(db,'/quizzes',undefined,owner)).result.staff;
 assert(staff.some(e=>e.id==='other-worker'));assert(staff.some(e=>e.id==='future-worker'&&e.has_access===0));assert(!staff.some(e=>e.id==='dismissed-worker'));
 assert(!(await good(db,'/quizzes',undefined,manager)).result.staff.some(e=>e.id==='other-worker'));
 const scoped=(await good(db,'/quizzes',payload,manager)).result.id;
 assert.equal((await call(db,'/quizzes/'+scoped+'/assign',{employee:'other-worker'},manager)).status,422);
 assert.equal((await call(db,'/quizzes/'+quiz+'/assign',{employee:'other-worker'},manager)).status,404);
 const path='/quizzes/'+quiz+'/assign';await good(db,path,{employee:'future-worker'},owner);await good(db,path,{employee:'other-worker'},owner);
 assert.equal((await good(db,path,{employee:'other-worker'},owner)).result.duplicate,true);
 assert.equal((await call(db,path,{employee:'dismissed-worker'},owner)).status,422);
 const own=(await good(db,'/quizzes',undefined,other)).result;assert.equal(own.manages,false);assert.equal(own.assigned.length,1);assert(!JSON.stringify(own.assigned).includes('correct'));
 assert.equal((await call(db,'/quizzes',payload,other)).status,403);
 const job=own.assigned[0];assert.equal((await good(db,'/quizzes/'+job.id+'/answer',{version:job.version,index:0,action:'pick',option:1},other)).result.score,1);
});
