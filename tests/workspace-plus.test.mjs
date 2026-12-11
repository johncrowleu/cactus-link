import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readdirSync,readFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import worker from '../src/worker.mjs';import {ownerResetSql} from '../tools/owner-reset.mjs';import {calculatePay,normalizeMotivation} from '../src/workspace-plus.mjs';import {reportWorkbook} from '../public/report-workbook.mjs';import {openInventoryWorkbook} from '../public/inventory-import.mjs';import {currentMonth} from '../src/hr.mjs';
async function fixture(){const c=new DatabaseSync(':memory:');c.exec('PRAGMA foreign_keys=ON');c.exec(readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort().map(n=>readFileSync('migrations/'+n,'utf8')).join('\n'));const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(seed.status,0,seed.stderr);c.exec(seed.stdout);c.exec(ownerResetSql('Fixture-Owner-Only7'));
 const DB={prepare(query){function bind(...args){const exec=()=>c.prepare(query).all(...args);return{bind,exec,first:async()=>exec()[0]??null,all:async()=>({results:exec()}),run:async()=>({results:exec()})};}return bind()},async batch(stmts){c.exec('BEGIN');try{const out=stmts.map(x=>({results:x.exec()}));c.exec('COMMIT');return out;}catch(e){c.exec('ROLLBACK');throw e;}}};
 const origin='https://cactus-link-v24-manual-test.example.workers.dev',env={APP_ENV:'test',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off',DB};
 const req=async(path,data,cookie)=>{const r=await worker.fetch(new Request(origin+'/api'+path,{method:data===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);return {status:r.status,body:r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer()),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const o=await req('/login',{email:'exampleowner',password:'Fixture-Owner-Only7'});assert.equal(o.status,200);const own=(path,data)=>req(path,data,o.cookie);async function as(login){const inv=await own('/directory/employees/demo-v24-'+login+'/invite',{});assert.equal(inv.status,201);assert.equal((await req('/activate',{code:inv.body.code,password:'5831'})).status,200);const a=await req('/login',{email:login,password:'5831'});assert.equal(a.status,200);return (path,data)=>req(path,data,a.cookie);}return {c,req,own,as};}
const month=currentMonth(),id='demo-v24-picker';
const config={mode:'prorated',base:40000,normHours:160,metrics:[{name:'Сборка',target:100,bonus:10000,mode:'ratio',cap:120},{name:'Качество',target:95,bonus:5000,mode:'threshold',cap:100}]};
test('Motivation modes, decimal inputs, two KPIs, cap, deductions, advance, manual override reason',()=>{const c=normalizeMotivation(config),v=calculatePay(c,80*60,{actual:[130,94],bonus:1000,deduction:500,advance:10000});assert.equal(v.base,2000000);assert.deepEqual(v.metrics.map(m=>m.earned),[1200000,0]);assert.equal(v.gross,3250000);assert.equal(v.payout,2250000);assert.throws(()=>calculatePay(c,480,{actual:[100,95],override:12345}));assert.throws(()=>calculatePay(c,0,{actual:[0,0],advance:10}));assert.equal(calculatePay(normalizeMotivation({mode:'hourly',base:125.50,normHours:0,metrics:[]}),90,{actual:[]}).gross,18825);assert.equal(calculatePay(normalizeMotivation({mode:'fixed',base:3000,normHours:0,metrics:[]}),0,{actual:[]}).gross,300000);});
test('XLSX template opens through existing browser bundle with numeric cells and exact headers',()=>{const rows=[['Код сотрудника','ФИО','Тип расчёта','Ставка, ₽','Норма часов','KPI','Цель','Премия, ₽','Метод KPI','Предел, %'],[id,'=не формула','prorated',40000,160,'Сборка',100,10000,'ratio',120]];const x=reportWorkbook([['Мотивация',rows]]);const book=openInventoryWorkbook(x.buffer);assert.deepEqual(book.Sheets['Мотивация']['!data'].map(r=>r.map(c=>c.v)),rows);});
test('Bulk time handles rectangular data, protects month lock and vacations, clears records atomically',async()=>{const {c,own,as}=await fixture(),emp=await as('picker');const rows=[{id,day:month+'-02',minutes:450,mark:''},{id,day:month+'-03',minutes:0,mark:'Б'}];assert.equal((await emp('/plus/time',{month,rows})).status,403);let x=await own('/plus/time',{month,rows});assert.equal(x.status,200,JSON.stringify(x));assert.equal(c.prepare('SELECT minutes FROM time_entries WHERE employee_id=? AND day=?').get(id,month+'-02').minutes,450);const before=c.prepare('SELECT * FROM time_entries ORDER BY employee_id,day').all();x=await own('/plus/time',{month,rows:[{...rows[0],minutes:120},{...rows[1],id:'notfound'}]});assert.equal(x.status,409,JSON.stringify(x));assert.deepEqual(c.prepare('SELECT * FROM time_entries ORDER BY employee_id,day').all(),before);c.prepare("INSERT INTO vacations(id,employee_id,starts,ends,status,created_at) VALUES('test-vac',?,?,?,'approved',1)").run(id,month+'-04',month+'-05');assert.equal((await own('/plus/time',{month,rows:[{...rows[0],day:month+'-04'}]})).status,409);x=await own('/plus/time',{month,rows:[{...rows[0],remove:true}]});assert.equal(x.status,200);assert.equal(c.prepare('SELECT minutes FROM time_entries WHERE employee_id=? AND day=?').get(id,month+'-02'),undefined);assert.equal((await own('/hr/lock',{month,locked:true})).status,200);assert.equal((await own('/plus/time',{month,rows})).status,409);});
test('Motivation import and salary commit are owner-only, preview leaves history, closed month commits to employee salary and FOT scoped report',async()=>{const {c,own,as}=await fixture(),emp=await as('picker');let r=await own('/plus/motivations',{rows:[{id,config}]});assert.equal(r.status,200,JSON.stringify(r));assert.equal((await emp('/plus/payroll?month='+month)).status,403);assert.equal((await emp('/plus/motivations',{rows:[{id,config}]})).status,403);assert.equal((await own('/plus/motivations',{rows:[{id:'bad',config}]})).status,422);assert.equal((await own('/plus/payroll?month='+month)).body.motivations.length,1);let input={id,month,actual:[80,95],advance:1000};r=await own('/plus/payroll',input);assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.gross,1500000);assert.equal(c.prepare('SELECT count(*) n FROM payroll_calculations').get().n,0);assert.equal((await own('/plus/payroll',{...input,save:true})).status,409);await own('/hr/lock',{month,locked:true});r=await own('/plus/payroll',{...input,save:true});assert.equal(r.status,200,JSON.stringify(r));const expected=r.body.gross;assert.equal(c.prepare('SELECT cents FROM salary_history WHERE month=? AND employee_id=?').get(month,id).cents,expected);assert.equal((await emp('/plus/reports',{type:'salary',month,fields:['name','gross']})).status,403);const path='/directory/employees/'+id+'/access',a=(await own(path)).body;const policy=structuredClone(a.effectivePolicy);policy.switches['reports.read']=true;assert.equal((await own(path,{version:a.version,role:a.role,active:a.active,permissions:a.permissions,presetId:a.presetId,policy})).status,200);const reporter=await as('picker');const report=await reporter('/plus/reports',{type:'salary',month,fields:['name','gross']});assert.equal(report.status,200,JSON.stringify(report));assert.equal(report.body.rows.length,1);assert.equal(report.body.rows[0][1],expected/100);const fot=await reporter('/plus/reports',{type:'fot',month,fields:['people','gross']});assert.deepEqual(fot.body.rows,[[1,expected/100]]);assert.equal((await reporter('/plus/reports',{type:'salary',month,employeeId:'demo-v24-owner',fields:['gross']})).body.rows.length,0);assert.equal((await reporter('/plus/reports',{type:'salary',fields:['secret']})).status,422);});
test('Warehouse snapshot is versioned and separate by warehouse, accepts spreadsheet values, prevents stale overwrite',async()=>{const {c,own,as}=await fixture(),emp=await as('picker');const row={section:1,sku:'SKU-1',name:'Товар',variant:'',address:'A1',expected:'-2,125'},input={warehouse:'Склад А',version:null,rows:[row]};let r=await own('/plus/inventory',input);assert.equal(r.status,200,JSON.stringify(r));const version=r.body.version;let data=await own('/plus/inventory?warehouse='+encodeURIComponent(input.warehouse));assert.equal(data.body.rows[0].expected,'-2.125');assert.equal((await emp('/plus/inventory')).status,403);assert.equal((await own('/plus/inventory',{...input,rows:[{...row,expected:3}]})).status,409);r=await own('/plus/inventory',{...input,version,rows:[{...row,expected:3}]});assert.equal(r.status,200,JSON.stringify(r));assert.equal(c.prepare('SELECT count(*) n FROM inventory_book_chunks').get().n,1);const b=await own('/plus/inventory',{...input,warehouse:'Склад Б'});assert.equal(b.status,200);assert.equal((await own('/plus/inventory')).body.books.length,2);assert.equal((await own('/plus/inventory',{...input,warehouse:'Склад В',rows:[{...row,expected:''}]})).status,422);assert.deepEqual(c.prepare('PRAGMA foreign_key_check').all(),[]);});
test('Document library keeps private by default, targeted grants and public access are enforced on list and download, failed grant leaves no new doc',async()=>{const {c,own,req,as}=await fixture(),picker=await as('picker'),driver=await as('driver');const pdf=Buffer.from('%PDF-1.4\nsample');const input={title:'Документ',filename:'test.pdf',base64:pdf.toString('base64')};let r=await own('/plus/library',{...input,visibility:'private'});assert.equal(r.status,201,JSON.stringify(r));const d=r.body.id;assert.equal((await picker('/plus/library')).body.documents.length,0);assert.equal((await picker('/plus/library/'+d)).status,404);assert.equal((await req('/plus/library/'+d)).status,401);assert.equal((await own('/plus/library',{...input,visibility:'restricted',employees:['missing']})).status,422);assert.equal(c.prepare('SELECT count(*) n FROM admin_documents').get().n,1);assert.equal((await own('/plus/library/'+d,{visibility:'restricted',employees:[id]})).status,200);assert.equal((await picker('/plus/library')).body.documents.length,1);assert.deepEqual((await picker('/plus/library/'+d)).body,pdf);assert.equal((await driver('/plus/library/'+d)).status,404);assert.equal((await picker('/plus/library/'+d,{visibility:'public'})).status,403);assert.equal((await own('/plus/library/'+d,{visibility:'public'})).status,200);assert.equal((await driver('/plus/library/'+d)).status,200);assert.equal((await own('/plus/library/'+d,{visibility:'private'})).status,200);assert.equal((await picker('/plus/library/'+d)).status,404);});
test('Owner can maintain their own personnel details, lower role cannot change protected fields',async()=>{const {own,as}=await fixture(),emp=await as('picker');const r=await own('/profile',{username:'exampleowner',displayName:'Синтетический владелец',surname:'Примеров',first_name:'Пример',patronymic:'Тестовый',phone:'0000',position_title:'Руководитель',birthday:'1990-01-01',hired:'2020-01-01',warehouse:'Склад А',departmentId:'demo-v24-dept'});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.surname,'Примеров');assert.equal(r.body.position_title,'Руководитель');assert.equal(r.body.department_id,'demo-v24-dept');assert.equal((await emp('/profile',{username:'picker',warehouse:'Склад А'})).status,403);assert.equal((await own('/profile',{username:'exampleowner',birthday:'2099-01-01'})).status,422);});
test('Revision timing uses real state events, completed detail and report include participants and discrepancy with no fabricated history',async()=>{const {c,own,as}=await fixture(),picker=await as('picker'),op=await as('operator');const rev=await own('/revisions',{title:'Сверка',warehouse:'Учебный склад',rows:[{section:1,sku:'A',name:'A',variant:'',address:'',expected:'10'}]});assert.equal(rev.status,201,JSON.stringify(rev));const r=rev.body.id;let detail=(await own('/revisions/'+r)).body,s=detail.sections[0].id;await own('/sections/'+s+'/assign',{slot:'first',user:id});await own('/sections/'+s+'/assign',{slot:'second',user:'demo-v24-operator'});assert.equal((await own('/revisions/'+r+'/start',{})).status,200);const a=(await picker('/sections/'+s)).body,b=(await op('/sections/'+s)).body;for(const [actor,form] of [[picker,a],[op,b]])assert.equal((await actor('/sections/'+s+'/submit',{slot:form.slot,version:form.version,counts:{[form.items[0].id]:'10'},extras:[]})).status,200);assert.equal((await own('/revisions/'+r+'/close',{})).status,200);detail=(await own('/revisions/'+r)).body;assert.ok(detail.timing.started&&detail.timing.finished);assert.equal(detail.participants.length,2);assert.equal((await picker('/plus/reports',{type:'revisionRows',revisionId:r,fields:['fact']})).status,403);const result=await own('/plus/reports',{type:'revisionRows',revisionId:r,fields:['expected','fact','difference']});assert.deepEqual(result.body.rows,[[10,10,0]]);await own('/revisions/'+r+'/registry',{operation:'archive'});assert.equal((await own('/revisions/'+r)).status,200);});

import {motivationRows,motivationImport,motivationHeader} from '../public/payroll-config.mjs';

test('New Excel motivation template round trips all base and KPI modes and can calculate via Worker',async()=>{
 const {own}=await fixture();
 const employees=[{id,name:'Сборщик'},{id:'demo-v24-driver',name:'Водитель'},{id:'demo-v24-operator',name:'Оператор'},{id:'demo-v24-deputy',name:'Старший'}];
 const metrics=[
  {name:'Сборка',mode:'unit',unit:'заказ',bonus:2.5},
  {name:'Цель',mode:'threshold',target:5,bonus:11},
  {name:'Выработка',mode:'ratio',target:10,bonus:12,cap:100},
  {name:'Точность',mode:'range',tiers:[{min:98,max:100,bonus:20}]},
  {name:'Приёмка',mode:'unit_tier_all',tiers:[{min:0,bonus:1},{min:5,bonus:2}]},
  {name:'Упаковка',mode:'unit_tier_progressive',tiers:[{min:0,bonus:1},{min:5,bonus:2}]},
 ];
 const options=['workdays','fixed','hourly','prorated'];
 const configs=new Map(employees.map((e,i)=>[e.id,normalizeMotivation({mode:options[i],base:40000,normHours:i===3?160:0,metrics:i===0?metrics:[]})]));
 const workbook=reportWorkbook([['Мотивация',motivationRows(employees,configs)]]);
 const sheet=openInventoryWorkbook(workbook).Sheets['Мотивация']['!data'];
 const tsv=sheet.map(row=>Array.from({length:motivationHeader.length},(_,i)=>row[i]?.v??'').join('\t')).join('\n');
 const imported=motivationImport(tsv);
 assert.deepEqual(imported.map(r=>normalizeMotivation(r.config)),[...configs.values()]);
 assert.equal((await own('/plus/motivations',{rows:imported})).status,200);
 const feb='2026-02';
 const r=await own('/hr/time',{employeeId:id,day:feb+'-02',minutes:480,mark:'',note:''});
 assert.equal(r.status,200);
 const preview=await own('/plus/payroll',{id,month:feb,actual:[2,5,11,100,5,7]});
 assert.equal(preview.status,200,JSON.stringify(preview));
 assert.equal(preview.body.base,210526);
 assert.deepEqual(preview.body.metrics.map(x=>x.earned),[500,1100,1200,2000,1000,900]);
 assert.equal(preview.body.gross,217226);
});

import {builtinPresets} from '../public/payroll-presets.mjs';
test('Owner creates reusable template; employee scope enforced; assign copies; preview and persist separate correction reasons',async()=>{
 const {c,own,as}=await fixture(),workerUser=await as('picker');
 const source=builtinPresets.find(t=>t.id==='builtin-picker').config;
 const config={mode:'fixed',base:55000,metrics:source.metrics.map(m=>({...m,tiers:m.tiers.map(t=>({...t,bonus:t.bonusCents/100}))}))};
 assert.equal((await workerUser('/plus/payroll-templates',{name:'Тест',config})).status,403);
 const t=await own('/plus/payroll-templates',{name:'Тест',config});assert.equal(t.status,201,JSON.stringify(t));
 assert.equal((await own('/plus/payroll-templates',{name:'Тест',config})).status,409);
 assert.equal((await own('/plus/payroll?month='+month)).body.templates.length,1);
 const other='demo-v24-driver';assert.equal((await own('/plus/motivations',{rows:[{id,config:{...config,templateName:'Тест'}},{id:other,config:{...config,base:60000,templateName:'Тест'}}]})).status,200);
 assert.equal(JSON.parse(c.prepare('SELECT config FROM payroll_templates').get().config).baseCents,5500000);
 const input={id,month,actual:[10000,1000],conditions:{[source.metrics[0].condition]:3},adjustments:[{kind:'bonus',amount:5000,comment:'Премия'},{kind:'deduction',amount:1000,comment:'Документ'}]};
 const preview=await own('/plus/payroll',input);assert.equal(preview.status,200,JSON.stringify(preview));assert.equal(preview.body.gross,6300000);
 await own('/hr/lock',{month,locked:true});const r=await own('/plus/payroll',{...input,save:true});assert.equal(r.status,200,JSON.stringify(r));
 const stored=JSON.parse(c.prepare('SELECT calculation FROM payroll_calculations WHERE employee_id=? AND month=?').get(id,month).calculation);assert.deepEqual(stored.adjustments,preview.body.adjustments);assert.equal(stored.metrics[0].matchedTier.bonusCents,20);
});

test('Monthly KPI draft persists without earnings, rejects conflicting edits, becomes final only after tab lock',async()=>{
 const {c,own,as}=await fixture();const picker=await as('picker');const config={mode:'fixed',base:55000,metrics:[{name:'Ошибки',unit:'шт.',mode:'unit',bonus:0}]};
 assert.equal((await own('/plus/motivations',{rows:[{id,config}]})).status,200);
 const input={id,month,actual:[2],draft:true,draftVersion:null,adjustments:[{kind:'bonus',amount:500,comment:'Дополнительная работа'}]};
 assert.equal((await picker('/plus/payroll',input)).status,403);
 let res=await own('/plus/payroll',input);assert.equal(res.status,200,JSON.stringify(res));const ver=res.body.draftVersion;
 assert.equal((await own('/plus/payroll',input)).status,409);
 assert.equal(c.prepare('SELECT count(*) n FROM payroll_calculations WHERE employee_id=? AND month=?').get(id,month).n,0);
 const state=await own('/plus/payroll?month='+month);assert.equal(state.body.drafts[0].calculation.metrics[0].actual,2);
 res=await own('/plus/payroll',{...input,draftVersion:ver,actual:[3]});assert.equal(res.status,200);assert.notEqual(res.body.draftVersion,ver);
 await own('/hr/lock',{month,locked:true});assert.equal((await own('/plus/payroll',{...input,draftVersion:res.body.draftVersion})).status,409);
 assert.equal((await own('/plus/payroll',{...input,draft:false,save:true,draftVersion:ver})).status,409);
 const saved=await own('/plus/payroll',{...input,draft:false,save:true,draftVersion:res.body.draftVersion,actual:[3]});assert.equal(saved.status,200,JSON.stringify(saved));assert.equal(c.prepare('SELECT count(*) n FROM payroll_input_drafts').get().n,0);assert.equal(saved.body.gross,5550000);
});

test('Shared payroll facts, zero, empty, stale writes and paid history through the Worker',async t=>{
 const {c,own,as}=await fixture();t.after(()=>c.close());
 const month='2026-11',ids=['demo-v24-picker','demo-v24-driver'];
 const config={mode:'fixed',base:100,metrics:[{name:'Сборка',mode:'unit',unit:'стр.',bonus:2}]};
 const call=async(path,data,status=200)=>{
   const response=await own(path,data);assert.equal(response.status,status,JSON.stringify(response.body));return response.body;
 };
 await call('/plus/motivations',{rows:ids.map(id=>({id,config,version:null}))});
 const state=await call('/plus/payroll?month='+month);
 const key=JSON.stringify(['сборка','стр.','month']);
 const rows=ids.map(id=>({id,version:null,motivationVersion:state.motivations.find(m=>m.employee_id===id).updated_at,
   changes:[{key,scope:'shared',comment:'За месяц',value:0}]}));
 const save=rows=>({month,rows});
 const employee=await as('picker');
 assert.equal((await employee('/plus/payroll-facts',save(rows))).status,403);
 const zero=await call('/plus/payroll-facts',save(rows));
 const factsVersion=id=>zero.rows.find(r=>r.employee_id===id).updated_at;
 const calc={id:ids[0],month,actual:[99],advance:0,factVersion:factsVersion(ids[0])};
 assert.equal((await call('/plus/payroll',calc)).gross,10000);
 const blank=await call('/plus/payroll-facts',save([{...rows[1],version:factsVersion(ids[1]),changes:[{...rows[1].changes[0],value:null}]}]));
 await call('/plus/payroll',{...calc,id:ids[1],factVersion:blank.rows[0].updated_at},422);
 await call('/plus/payroll-facts',save(rows.map(r=>({...r,version:factsVersion(r.id),changes:[{...r.changes[0],value:5}]}))),409);
 assert.equal((await call('/plus/payroll',calc)).gross,10000);
 await call('/hr/lock',{month,locked:true});
 await call('/plus/payroll',{...calc,save:true});
 const payment={id:ids[0],month};
 const allocation=await call('/plus/payments',{...payment,action:'save',version:null,advanceCash:1000,advanceBank:2000,salaryCash:3000,salaryBank:4000});
 const advance=await call('/plus/payments',{...payment,action:'advance',version:allocation.version});
 const issue={...payment,action:'salary',version:advance.version};
 await call('/plus/payments',issue);await call('/plus/payments',issue,409);
 await call('/plus/payroll-facts',save([{...rows[0],version:factsVersion(ids[0])}]),409);
 await call('/plus/motivations',{rows:[{id:ids[0],config:{...config,base:200}}]});
 const slip=await call('/plus/payroll-statement?'+new URLSearchParams(payment));
 assert.equal(slip.final,10000);assert.equal(slip.transferred,10000);
 assert.equal(slip.calculation.config.baseCents,10000);assert.equal(slip.calculation.factNotes[key].value,0);
});


test('Payroll month follows active staff while dismissed employees and paid history stay immutable',async t=>{
 const {c,own}=await fixture();t.after(()=>c.close());
 const month='2026-11',person='demo-v24-picker',key=JSON.stringify(['сборка','шт.','month']);
 const motivation={mode:'fixed',base:100,metrics:[{name:'Сборка',mode:'unit',unit:'шт.',bonus:2}]};
 let response=await own('/plus/motivations',{rows:[{id:person,config:motivation,version:null}]});assert.equal(response.status,200,JSON.stringify(response.body));
 let state=(await own('/plus/payroll?month='+month)).body,version=state.motivations.find(x=>x.employee_id===person).updated_at;
 response=await own('/plus/payroll-facts',{month,rows:[{id:person,version:null,motivationVersion:version,changes:[{key,value:3,comment:'Проверено',scope:'individual'}]}]});assert.equal(response.status,200,JSON.stringify(response.body));
 const factVersion=response.body.rows[0].updated_at;
 await own('/hr/lock',{month,locked:true});
 response=await own('/plus/payroll',{id:person,month,actual:[3],factVersion,motivationVersion:version,save:true});assert.equal(response.status,200,JSON.stringify(response.body));
 const savedGross=response.body.gross,allocation=await own('/plus/payments',{id:person,month,action:'save',version:null,advanceCash:1000,advanceBank:2000,salaryCash:3000,salaryBank:savedGross-6000});assert.equal(allocation.status,200,JSON.stringify(allocation.body));
 const advance=await own('/plus/payments',{id:person,month,action:'advance',version:allocation.body.version});assert.equal(advance.status,200,JSON.stringify(advance.body));
 response=await own('/plus/payments',{id:person,month,action:'salary',version:advance.body.version});assert.equal(response.status,200,JSON.stringify(response.body));
 response=await own('/plus/payroll-facts',{month,rows:[{id:person,version:factVersion,motivationVersion:version,changes:[{key,value:98,comment:'Закрыто выплатой',scope:'individual'}]}]});assert.equal(response.status,409);assert.equal(response.body.error,'Зарплата уже выдана. Показатели закрыты.');
 c.prepare("UPDATE employees SET active=0 WHERE id=?").run(person);
 state=(await own('/plus/payroll?month='+month)).body;
 const historical=state.employees.find(x=>x.id===person);assert.equal(historical.active,0);assert.equal(state.calculations.find(x=>x.employee_id===person).calculation.gross,savedGross);assert.ok(state.paidIds.includes(person));
 const paymentRows=(await own('/plus/payments?month='+month)).body.rows,historicalPayment=paymentRows.find(x=>x.id===person);assert.equal(historicalPayment.active,0);assert.equal(historicalPayment.salary_bank,savedGross-6000);
 response=await own('/plus/payroll-facts',{month,rows:[{id:person,version:factVersion,motivationVersion:version,changes:[{key,value:99,comment:'Запрещено',scope:'individual'}]}]});assert.equal(response.status,422);assert.equal(response.body.error,'Сотрудник неактивен или нет мотивации.');assert.equal(JSON.parse(c.prepare('SELECT facts FROM payroll_month_facts WHERE employee_id=? AND month=?').get(person,month).facts)[key].value,3);
 response=await own('/directory/employees',{name:'Новый сотрудник',email:'payroll-new@example.invalid',warehouse:'Учебный склад',position:'сотрудника',departmentId:'demo-v24-dept'});assert.equal(response.status,200,JSON.stringify(response.body));const newPerson=response.body.id;
 state=(await own('/plus/payroll?month='+month)).body;assert.ok(state.employees.some(x=>x.id===newPerson&&x.active));
 response=await own('/plus/motivations',{rows:[{id:newPerson,config:motivation,version:null}]});assert.equal(response.status,200,JSON.stringify(response.body));
 state=(await own('/plus/payroll?month='+month)).body;assert.equal(state.motivations.find(x=>x.employee_id===newPerson).config.metrics[0].name,'Сборка');
});
