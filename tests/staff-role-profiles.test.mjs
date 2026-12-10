import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readdirSync,readFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import worker from '../src/worker.mjs';import {ownerResetSql} from '../tools/owner-reset.mjs';
async function fixture(){const c=new DatabaseSync(':memory:');c.exec('PRAGMA foreign_keys=ON');c.exec(readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort().map(n=>readFileSync('migrations/'+n,'utf8')).join('\n'));const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(seed.status,0,seed.stderr);c.exec(seed.stdout);c.exec(ownerResetSql('Fixture-Owner-Only7'));
 const DB={prepare(query){function bind(...args){const exec=()=>c.prepare(query).all(...args);return{bind,exec,first:async()=>exec()[0]??null,all:async()=>({results:exec()}),run:async()=>({results:exec()})};}return bind()},async batch(stmts){c.exec('BEGIN');try{const out=stmts.map(x=>({results:x.exec()}));c.exec('COMMIT');return out;}catch(e){c.exec('ROLLBACK');throw e;}}};
 const objects=new Map(), FILES={async put(id,b){objects.set(id,new Uint8Array(b));},async get(id){const b=objects.get(id);return b?{body:b,size:b.length}:null;},async delete(id){objects.delete(id);}};
 const origin='https://cactus-link-v24-manual-test.example.workers.dev',env={APP_ENV:'test',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off',DB,FILES};
 const req=async(path,data,cookie)=>{const r=await worker.fetch(new Request(origin+'/api'+path,{method:data===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);return {status:r.status,body:r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer()),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const o=await req('/login',{email:'exampleowner',password:'Fixture-Owner-Only7'});assert.equal(o.status,200);const own=(path,data)=>req(path,data,o.cookie);async function as(login){const inv=await own('/directory/employees/demo-v24-'+login+'/invite',{});assert.equal(inv.status,201);assert.equal((await req('/activate',{code:inv.body.code,password:'5831'})).status,200);const a=await req('/login',{email:login,password:'5831'});assert.equal(a.status,200);return (path,data)=>req(path,data,a.cookie);}const upload=async (purpose,name,bytes,cookie=o.cookie)=>{const r=await worker.fetch(new Request(origin+'/api/storage/upload?'+new URLSearchParams({purpose,name}),{method:'POST',headers:{origin,cookie,'content-type':'application/octet-stream'},body:bytes}),env);return {status:r.status,body:await r.json()};};return {c,req,own,as,upload,env,objects,cookie:o.cookie};}

const emp=k=>'demo-v24-'+k;
async function profile(own,key,id){const cat=await own('/admin/roles');assert.equal(cat.status,200);const p=cat.body.roles.find(x=>x.id===id);assert.ok(p,id);const a=await own('/directory/employees/'+emp(key)+'/access',{role:p.base_role,active:true,permissions:p.permissions,presetId:id,policy:p.policy});assert.equal(a.status,200,JSON.stringify(a.body));return p;}
test('Four warehouse presets have only self HR and documents, assigned tasks, chat and revisions; senior scoped to department',async t=>{
 const {c,own,as}=await fixture();t.after(()=>c.close());
 for(const [key,id] of [['picker','role_picker'],['controller','role_controller'],['operator','role_operator'],['driver','role_receiver']]){
 const p=await profile(own,key,id);assert.equal(p.policy.scopes['salary.read'],'self');assert.equal(p.policy.scopes['time.read'],'self');assert.equal(p.policy.scopes['payroll.manage'],'none');assert.equal(p.policy.scopes['documents.print'],'self');assert.equal(p.policy.actions['task.comment'],true);
 const employee=await as(key);const hr=await employee('/hr');assert.equal(hr.status,200,JSON.stringify(hr.body));assert.deepEqual(hr.body.employees.map(x=>x.id),[emp(key)]);assert.ok(hr.body.salary.every(x=>x.employee_id===emp(key)));assert.ok(hr.body.time.every(x=>x.employee_id===emp(key)));const docs=await employee('/documents');assert.equal(docs.status,200);assert.deepEqual(docs.body.printIds,[emp(key)]);assert.deepEqual(docs.body.generateIds,[emp(key)]);assert.equal((await employee('/documents/prefill?employeeId='+emp('owner')+'&kind=vacation')).status,403);assert.equal((await employee('/admin/roles')).status,403);assert.equal((await employee('/tasks')).status,200);assert.equal((await employee('/hr/time',{employeeId:emp(key)})).status,403);
 const task=await own('/tasks',{title:'Тест обсуждения '+key,assigneeId:emp(key)});assert.equal(task.status,201,JSON.stringify(task.body));assert.equal((await employee('/tasks/'+task.body.id)).body.canComment,true);const comment=await employee('/tasks/'+task.body.id+'/comments',{text:'Принято',nonce:crypto.randomUUID()});assert.ok([200,201].includes(comment.status),JSON.stringify(comment.body));
 }
 const p=await profile(own,'deputy','role_deputy');assert.equal(p.policy.scopes['documents.generate'],'department');assert.equal(p.policy.scopes['payments.write'],'none');const deputy=await as('deputy');assert.equal((await deputy('/admin/roles')).status,403);const docs=await deputy('/documents');assert.ok(docs.body.printIds.includes(emp('picker')));
});
test('Senior submits transfer, only assigned head can approve, pending leaves old dates and routes notification to head',async t=>{
 const {c,own,as}=await fixture();t.after(()=>c.close());await profile(own,'deputy','role_deputy');await profile(own,'operator','role_manager');await profile(own,'controller','role_manager');
 c.prepare('UPDATE departments SET leader_id=? WHERE id=?').run(emp('operator'),'demo-v24-dept');
 const deputy=await as('deputy'),head=await as('operator'),other=await as('controller');
 const orig=await own('/hr/vacations',{employeeId:emp('picker'),starts:'2027-02-01',ends:'2027-02-04'});assert.equal(orig.status,201,JSON.stringify(orig.body));assert.equal((await own('/hr/vacations/'+orig.body.id,{status:'approved'})).status,200);
 const result=await deputy('/hr/vacations',{employeeId:emp('picker'),sourceId:orig.body.id,starts:'2027-03-01',ends:'2027-03-04'});assert.equal(result.status,201,JSON.stringify(result.body));const id=result.body.id;
 assert.equal(c.prepare('SELECT status FROM vacations WHERE id=?').get(orig.body.id).status,'approved');assert.equal(c.prepare('SELECT status FROM vacations WHERE id=?').get(id).status,'requested');assert.deepEqual(c.prepare('SELECT employee_id FROM push_queue WHERE id LIKE ?').all('vac:'+id+':%').map(x=>x.employee_id),[emp('operator')]);
 const notices=await head('/notifications?category=leave');assert.equal(notices.status,200);assert.ok(notices.body.items.some(x=>x.key==='approval:'+id));const register=await head('/hr/vacation-register?year=2027');assert.equal(register.body.canApprove,true);assert.ok(register.body.rows.find(x=>x.id===emp('picker')).periods.some(x=>x.id===id));assert.equal((await deputy('/hr/vacations/'+id,{status:'approved'})).status,403);assert.equal((await other('/hr/vacations/'+id,{status:'approved'})).status,403);assert.equal((await head('/hr/vacations/'+id,{status:'approved'})).status,200);assert.equal(c.prepare('SELECT status FROM vacations WHERE id=?').get(id).status,'approved');assert.equal(c.prepare('SELECT status FROM vacations WHERE id=?').get(orig.body.id).status,'cancelled');
});

test('One position form creates linked access profile; assignment is atomic, ordinary edits preserve personal rights',async t=>{
 const {c,own}=await fixture();t.after(()=>c.close());const cat=(await own('/admin/roles')).body,base=cat.roles.find(r=>r.id==='role_picker');
 const created=await own('/admin/roles',{name:'Тестовая должность',base_role:base.base_role,permissions:base.permissions,policy:base.policy,active:true,position:{title:'Тестовая должность',genitive:'тестовой должности'}});assert.ok([200,201].includes(created.status),JSON.stringify(created.body));const {id:roleId,positionId}=created.body;
 const list=(await own('/admin/roles')).body;assert.equal(list.positions.find(p=>p.id===positionId).role_preset_id,roleId);
 const payload={name:'Тестовый сотрудник',email:'position-test@example.invalid',warehouse:'Учебный склад',departmentId:'demo-v24-dept',position:'тестовой должности',personnel:{position_title:'Тестовая должность'},positionId,applyPositionProfile:true};
 const result=await own('/directory/employees',payload);assert.ok([200,201].includes(result.status),JSON.stringify(result.body));const employee=result.body.id;
 let access=(await own('/directory/employees/'+employee+'/access')).body;assert.equal(access.presetId,roleId);assert.equal(access.role,base.base_role);assert.equal(access.policy.scopes['salary.read'],'self');
 const account=c.prepare('SELECT id FROM accounts WHERE employee_id=?').get(employee).id;c.prepare("INSERT OR REPLACE INTO permission_overrides VALUES(?, 'acl:scope:transport.edit:self',1)").run(account);
 const ordinary=await own('/directory/employees',{...payload,id:employee,applyPositionProfile:false,name:'Новое имя'});assert.equal(ordinary.status,200,JSON.stringify(ordinary.body));assert.equal(c.prepare("SELECT count(*) n FROM permission_overrides WHERE account_id=? AND permission_key='acl:scope:transport.edit:self'").get(account).n,1);
 const oldVersion=access.version;access=(await own('/directory/employees/'+employee+'/access')).body;assert.equal((await own('/directory/employees',{...payload,id:employee,accessVersion:access.version+1})).status,409);
 const reapplied=await own('/directory/employees',{...payload,id:employee,accessVersion:oldVersion});assert.equal(reapplied.status,200,JSON.stringify(reapplied.body));assert.equal(c.prepare("SELECT count(*) n FROM permission_overrides WHERE account_id=? AND permission_key='acl:scope:transport.edit:self'").get(account).n,0);
});

test('Company hierarchy: head, logistics director, senior, outsider and removed games are enforced by API',async t=>{
 const {c,own,as}=await fixture();t.after(()=>c.close());
 for(const [key,role] of [['operator','role_manager'],['controller','role_logistics_director'],['deputy','role_deputy']])await profile(own,key,role);
 c.exec(`INSERT INTO departments(id,name,leader_id) VALUES('logistics','Логистика','${emp('controller')}'),('outside','Продажи',NULL);
 INSERT INTO departments(id,name,parent_id) VALUES('khb','Склад ХБР','logistics');
 UPDATE departments SET parent_id='logistics',leader_id='${emp('operator')}' WHERE id='demo-v24-dept';
 UPDATE employees SET department_id='logistics' WHERE id='${emp('controller')}';
 UPDATE employees SET department_id='khb' WHERE id='${emp('driver')}';
 UPDATE employees SET department_id='outside' WHERE id='${emp('owner')}';
 UPDATE employee_department_periods SET department_id=(SELECT department_id FROM employees WHERE id=employee_id);`);
 const head=await as('operator'),director=await as('controller'),senior=await as('deputy');
 const stale=c.prepare('SELECT id FROM accounts WHERE employee_id=?').get(emp('deputy')).id;
 c.prepare("INSERT OR IGNORE INTO permission_overrides VALUES(?, 'acl:scope:salary.read:all',1)").run(stale);
 c.prepare("INSERT OR IGNORE INTO permission_overrides VALUES(?, 'acl:scope:payroll.manage:all',1)").run(stale);
 const sr=await senior('/hr');assert.equal(sr.status,200,JSON.stringify(sr.body));assert.deepEqual(sr.body.access.salary,[emp('deputy')]);assert.equal((await senior('/plus/payroll')).status,403);assert.equal((await senior('/plus/payroll',{id:emp('deputy')})).status,403);
 for(const [actor,allowed,denied] of [[head,emp('picker'),emp('driver')],[director,emp('driver'),emp('owner')]]){
   const hr=await actor('/hr');assert.equal(hr.status,200,JSON.stringify(hr.body));assert.ok(hr.body.access.salary.includes(allowed),JSON.stringify(hr.body.access));assert.ok(!hr.body.access.salary.includes(denied));
   const pay=await actor('/plus/payroll');assert.equal(pay.status,200,JSON.stringify(pay.body));assert.ok(pay.body.employees.some(x=>x.id===allowed));assert.ok(!pay.body.employees.some(x=>x.id===denied));
   const accounts=await actor('/admin/accounts');assert.equal(accounts.status,200,JSON.stringify(accounts.body));assert.ok(accounts.body.rows.some(x=>x.id===allowed));assert.ok(!accounts.body.rows.some(x=>x.id===denied));
   const test=await actor('/quizzes',{title:'Тест',questions:[{title:'Один?',type:'single',points:1,options:['Да','Нет'],correct:[0]}]});assert.ok([200,201].includes(test.status),JSON.stringify(test.body));
   assert.ok([200,201].includes((await actor('/quizzes/'+test.body.id+'/assign',{employee:allowed})).status));assert.equal((await actor('/quizzes/'+test.body.id+'/assign',{employee:denied})).status,422);
 }
 assert.equal((await senior('/quizzes',{title:'Нельзя',questions:[]})).status,403);assert.equal((await senior('/tasks')).status,200);assert.equal((await senior('/quizzes')).status,200);assert.equal((await own('/cactus-play')).status,404);assert.equal((await own('/mini-games')).status,404);
 c.prepare('DELETE FROM password_records WHERE account_id=(SELECT id FROM accounts WHERE employee_id=?)').run(emp('picker'));const invite=await head('/directory/employees/'+emp('picker')+'/invite',{});assert.equal(invite.status,201,JSON.stringify(invite.body));assert.equal((await head('/directory/employees/'+emp('driver')+'/invite',{})).status,404);
});

test('Individual delegation: own scope, no self elevation, no cross-department grants, revocation and administrator promotion',async t=>{
 const {c,own,as}=await fixture();t.after(()=>c.close());
 await profile(own,'operator','role_manager');await profile(own,'deputy','role_deputy');
 c.exec(`INSERT INTO departments(id,name) VALUES('outside','Чужой отдел'); UPDATE departments SET leader_id='${emp('operator')}' WHERE id='demo-v24-dept'; UPDATE employees SET department_id='outside' WHERE id='${emp('driver')}'; UPDATE employee_department_periods SET department_id=(SELECT department_id FROM employees WHERE id=employee_id);`);
 const head=await as('operator'),senior=await as('deputy');
 const path='/directory/employees/'+emp('deputy')+'/access';
 const get=async()=>{const r=await head(path);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
 const payload=a=>({version:a.version,role:a.role,active:a.active,permissions:a.permissions,presetId:a.presetId,policy:structuredClone(a.effectivePolicy)});
 let a=await get(),p=payload(a);assert.equal(a.effectivePolicy.scopes['salary.read'],'self');
 assert.equal((await head('/directory/employees/'+emp('operator')+'/access',p)).status,403);
 assert.equal((await head('/directory/employees/'+emp('driver')+'/access')).status,404);
 p.policy.scopes['salary.read']='all';assert.equal((await head(path,p)).status,403);
 p.policy.scopes['salary.read']='selected';p.policy.departmentScopes['salary.read']=['outside'];assert.equal((await head(path,p)).status,403);
 p.policy.departmentScopes['salary.read']=['demo-v24-dept'];p.policy.scopes['payments.write']='selected';p.policy.departmentScopes['payments.write']=['demo-v24-dept'];assert.equal((await head(path,p)).status,403);
 p.policy.scopes['payments.write']='none';delete p.policy.departmentScopes['payments.write'];
 assert.equal((await head(path,{...p,role:'administrator'})).status,403);
 const granted=await head(path,p);assert.equal(granted.status,200,JSON.stringify(granted.body));
 assert.notEqual((await senior('/hr')).status,200,'old session revoked');
 const next=await as('deputy'),hr=await next('/hr');assert.equal(hr.status,200,JSON.stringify(hr.body));assert.ok(hr.body.access.salary.includes(emp('picker')));assert.ok(!hr.body.access.salary.includes(emp('driver')));assert.equal((await next('/plus/payroll')).status,403);
 assert.equal((await head(path,p)).status,409,'stale version rejected');
 a=await get();p=payload(a);p.policy.scopes['salary.read']='self';delete p.policy.departmentScopes['salary.read'];assert.equal((await head(path,p)).status,200);
 const after=await as('deputy');assert.deepEqual((await after('/hr')).body.access.salary,[emp('deputy')]);
 const latest=(await own(path)).body;assert.equal((await own(path,{version:latest.version,role:'administrator',active:true,permissions:latest.permissions})).status,200);
 const promoted=await as('deputy');assert.equal((await promoted('/admin/roles')).status,200);
 assert.ok(c.prepare("SELECT count(*) n FROM audit_events WHERE entity_id=? AND event_type='employee.access'").get(emp('deputy')).n>=4);
});

test('Delegated training and access management stay inside selected departments; untouched role defaults follow transfers',async t=>{
 const {c,own,as}=await fixture();t.after(()=>c.close());await profile(own,'operator','role_manager');await profile(own,'deputy','role_deputy');
 c.exec(`INSERT INTO departments(id,name) VALUES('outside','Чужой отдел'); UPDATE departments SET leader_id='${emp('operator')}' WHERE id='demo-v24-dept'; UPDATE employees SET department_id='outside' WHERE id='${emp('driver')}';`);
 const head=await as('operator'),path='/directory/employees/'+emp('deputy')+'/access',a=(await head(path)).body;
 const p={version:a.version,role:a.role,active:a.active,permissions:a.permissions,presetId:a.presetId,policy:structuredClone(a.effectivePolicy)};
 for(const k of ['access.manage','quiz.manage','accounts.manage']){p.policy.scopes[k]='selected';p.policy.departmentScopes[k]=['demo-v24-dept'];}
 assert.equal((await head(path,p)).status,200);const senior=await as('deputy');
 const q=await senior('/quizzes',{title:'Делегированный тест',questions:[{title:'Один?',type:'single',points:1,options:['Да','Нет'],correct:[0]}]});assert.ok([200,201].includes(q.status),JSON.stringify(q.body));
 assert.ok([200,201].includes((await senior('/quizzes/'+q.body.id+'/assign',{employee:emp('picker')})).status));assert.equal((await senior('/quizzes/'+q.body.id+'/assign',{employee:emp('driver')})).status,422);
 const course=await senior('/academy/save',{title:'Курс',blocks:[{id:'p',type:'theory',title:'Текст',content:'Теория'}]});assert.equal(course.status,200,JSON.stringify(course.body));assert.equal((await senior('/academy/publish',course.body)).status,200);
 assert.equal((await senior('/academy/assign',{id:course.body.id,scope:'employee',target:emp('driver')})).status,422);
 assert.equal((await senior('/academy/assign',{id:course.body.id,scope:'employee',target:emp('picker')})).status,200);
 assert.equal(c.prepare('SELECT count(*) n FROM academy_enrollments WHERE course_id=? AND employee_id=?').get(course.body.id,emp('picker')).n,1);
 const pickerPath='/directory/employees/'+emp('picker')+'/access',b=(await senior(pickerPath)).body;assert.ok(b.effectivePolicy);const change={version:b.version,role:b.role,active:b.active,permissions:b.permissions,presetId:b.presetId,policy:structuredClone(b.effectivePolicy)};
 change.policy.scopes['salary.read']='selected';change.policy.departmentScopes['salary.read']=['demo-v24-dept'];assert.equal((await senior(pickerPath,change)).status,403);
 change.policy.scopes['salary.read']='self';delete change.policy.departmentScopes['salary.read'];change.policy.scopes['quiz.manage']='selected';change.policy.departmentScopes['quiz.manage']=['demo-v24-dept'];assert.equal((await senior(pickerPath,change)).status,200);
 assert.equal((await senior('/directory/employees/'+emp('driver')+'/access')).status,404);
 c.prepare('UPDATE employees SET department_id=? WHERE id=?').run('outside',emp('deputy'));
 const moved=(await own(path)).body.effectivePolicy;assert.deepEqual(moved.departmentScopes['vacation.read'],['outside']);assert.deepEqual(moved.departmentScopes['quiz.manage'],['demo-v24-dept']);
});
