import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readdirSync,readFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import worker from '../src/worker.mjs';import {ownerResetSql} from '../tools/owner-reset.mjs';
async function fixture(){const c=new DatabaseSync(':memory:');c.exec('PRAGMA foreign_keys=ON');c.exec(readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort().map(n=>readFileSync('migrations/'+n,'utf8')).join('\n'));const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(seed.status,0,seed.stderr);c.exec(seed.stdout);c.exec(ownerResetSql('Fixture-Owner-Only7'));
 const DB={prepare(query){function bind(...args){const exec=()=>c.prepare(query).all(...args);return{bind,exec,first:async()=>exec()[0]??null,all:async()=>({results:exec()}),run:async()=>({results:exec()})};}return bind()},async batch(stmts){c.exec('BEGIN');try{const out=stmts.map(x=>({results:x.exec()}));c.exec('COMMIT');return out;}catch(e){c.exec('ROLLBACK');throw e;}}};
 const objects=new Map(), FILES={async put(id,b){objects.set(id,new Uint8Array(b));},async get(id){const b=objects.get(id);return b?{body:b,size:b.length}:null;},async delete(id){objects.delete(id);}};
 const origin='https://cactus-link-v24-manual-test.example.workers.dev',env={APP_ENV:'test',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off',DB,FILES};
 const req=async(path,data,cookie)=>{const r=await worker.fetch(new Request(origin+'/api'+path,{method:data===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);return {status:r.status,body:r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer()),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const o=await req('/login',{email:'exampleowner',password:'Fixture-Owner-Only7'});assert.equal(o.status,200);const own=(path,data)=>req(path,data,o.cookie);async function as(login){const inv=await own('/directory/employees/demo-v24-'+login+'/invite',{});assert.equal(inv.status,201);assert.equal((await req('/activate',{code:inv.body.code,password:'5831'})).status,200);const a=await req('/login',{email:login,password:'5831'});assert.equal(a.status,200);return (path,data)=>req(path,data,a.cookie);}const upload=async (purpose,name,bytes,cookie=o.cookie)=>{const r=await worker.fetch(new Request(origin+'/api/storage/upload?'+new URLSearchParams({purpose,name}),{method:'POST',headers:{origin,cookie,'content-type':'application/octet-stream'},body:bytes}),env);return {status:r.status,body:await r.json()};};return {c,req,own,as,upload,env,objects,cookie:o.cookie};}

const emp=k=>'demo-v24-'+k;
async function publishedCourse(actor,title){
 const saved=await actor('/academy/save',{title,catalog:true,blocks:[{id:'p',type:'theory',title:'Текст',content:'Теория'}]});
 assert.equal(saved.status,200,JSON.stringify(saved.body));
 const published=await actor('/academy/publish',saved.body);
 assert.equal(published.status,200,JSON.stringify(published.body));
 return published.body.id;
}

test('Company course assignments and catalog follow current active managed departments',async t=>{
 const {c,own,as}=await fixture();t.after(()=>c.close());
 await profile(own,'operator','role_manager');
 const head=await as('operator'),picker=await as('picker'),driver=await as('driver');
 const headId=emp('operator'), parent='demo-v24-dept';
 c.prepare('UPDATE departments SET leader_id=? WHERE id=?').run(headId,parent);
 const department=c.prepare('INSERT INTO departments(id,name,parent_id,active) VALUES(?,?,?,?)');
 department.run('course-child','Course child',parent,1);
 department.run('course-archived','Course archived',parent,0);
 department.run('course-outside','Course outside',null,1);
 const move=c.prepare('UPDATE employees SET department_id=? WHERE id=?');
 move.run('course-child',emp('picker'));
 move.run('course-outside',emp('driver'));
 move.run('course-archived',emp('controller'));
 const account=c.prepare('SELECT id FROM accounts WHERE employee_id=?').get(headId).id;
 const grant=c.prepare('INSERT OR REPLACE INTO permission_overrides VALUES(?,?,1)');
 for(const key of ['acl:v1','acl:delegation:v1','acl:partial:v1','acl:override:quiz.manage'])grant.run(account,key);
 const setScope=(mode)=>{
  c.prepare("DELETE FROM permission_overrides WHERE account_id=? AND permission_key LIKE 'acl:scope:quiz.manage:%'").run(account);
  grant.run(account,'acl:scope:quiz.manage:'+mode);
 };
 setScope('managed');
 const id=await publishedCourse(head,'Managed scope');
 const assignment=await head('/academy/assign',{id,scope:'all',automatic:true});
 assert.equal(assignment.status,200,JSON.stringify(assignment.body));
 const assigned=()=>c.prepare('SELECT employee_id FROM academy_enrollments WHERE course_id=? ORDER BY employee_id').all(id).map(row=>row.employee_id);
 const expected=c.prepare("SELECT id FROM employees WHERE active=1 AND department_id IN (?, 'course-child') ORDER BY id").all(parent).map(row=>row.id);
 assert.ok(expected.includes(emp('picker')));
 assert.deepEqual(assigned(),expected);
 const catalogId=await publishedCourse(head,'Managed catalog');
 assert.ok((await picker('/academy')).body.catalog.some(row=>row.id===catalogId));
 assert.ok(!(await driver('/academy')).body.catalog.some(row=>row.id===catalogId));

 setScope('selected');
 grant.run(account,'acl:dept:quiz.manage:course-child');
 const selected=await publishedCourse(head,'Selected scope');
 assert.equal((await head('/academy/assign',{id:selected,scope:'department',target:'course-child'})).status,200);
 assert.deepEqual(c.prepare('SELECT employee_id FROM academy_enrollments WHERE course_id=?').all(selected).map(row=>row.employee_id),[emp('picker')]);

 setScope('managed');
 c.prepare('UPDATE departments SET leader_id=? WHERE leader_id=?').run(emp('controller'),headId);
 move.run('course-child',emp('driver'));
 const after=await driver('/academy');
 assert.equal(after.status,200,JSON.stringify(after.body));
 assert.ok(!after.body.catalog.some(row=>row.id===catalogId));
 assert.deepEqual(assigned(),expected);
});

test('A personal training denial stops existing course rules and catalog enrollment without removing past results',async t=>{
 const {c,own,as}=await fixture();t.after(()=>c.close());
 await profile(own,'operator','role_manager');
 const head=await as('operator'),driver=await as('driver');
 const parent='demo-v24-dept',headId=emp('operator');
 c.prepare('UPDATE departments SET leader_id=? WHERE id=?').run(headId,parent);
 c.prepare("INSERT INTO departments(id,name) VALUES('course-transfer','Course transfer')").run();
 const move=c.prepare('UPDATE employees SET department_id=? WHERE id=?');
 move.run('course-transfer',emp('driver'));
 const account=c.prepare('SELECT id FROM accounts WHERE employee_id=?').get(headId).id;
 const grant=c.prepare('INSERT OR REPLACE INTO permission_overrides VALUES(?,?,1)');
 for(const key of ['acl:v1','acl:delegation:v1','acl:partial:v1','acl:override:quiz.manage','acl:scope:quiz.manage:selected','acl:dept:quiz.manage:'+parent,'acl:base-deny:quiz.manage']){
  if(key.startsWith('acl:scope:quiz.manage:'))c.prepare("DELETE FROM permission_overrides WHERE account_id=? AND permission_key LIKE 'acl:scope:quiz.manage:%'").run(account);
  grant.run(account,key);
 }
 const assignedId=await publishedCourse(head,'Automatic course');
 const catalogId=await publishedCourse(head,'Catalog course');
 assert.equal((await head('/academy/assign',{id:assignedId,scope:'department',target:parent,automatic:true})).status,200);
 const previous=c.prepare('SELECT id FROM academy_enrollments WHERE course_id=? AND employee_id=?').get(assignedId,emp('picker'));
 assert.ok(previous);
 c.prepare('UPDATE academy_enrollments SET completed=1 WHERE id=?').run(previous.id);
 grant.run(account,'acl:module:deny:quiz.manage');
 move.run(parent,emp('driver'));
 const catalog=await driver('/academy');
 assert.equal(catalog.status,200,JSON.stringify(catalog.body));
 assert.ok(!catalog.body.catalog.some(row=>row.id===catalogId));
 assert.equal((await driver('/academy/enroll',{id:catalogId})).status,404);
 assert.equal(c.prepare('SELECT count(*) n FROM academy_enrollments WHERE course_id=? AND employee_id=?').get(assignedId,emp('driver')).n,0);
 assert.equal(c.prepare('SELECT completed FROM academy_enrollments WHERE id=?').get(previous.id).completed,1);
});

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

test('66: position auto-inherits and changes propagate while personal exceptions survive',async t=>{
 const {c,own}=await fixture();t.after(()=>c.close());const cat=(await own('/admin/roles')).body,base=cat.roles.find(r=>r.id==='role_picker');const policy=structuredClone(base.policy);policy.scopes['salary.read']='self';const input={name:'Профиль 66',base_role:'picker',permissions:base.permissions,policy,active:true,position:{title:'Профиль 66',genitive:'профиля 66'}};const created=await own('/admin/roles',input);assert.equal(created.status,200,JSON.stringify(created.body));const {id,positionId}=created.body;
 const result=await own('/directory/employees',{name:'Сотрудник 66',username:'position66',warehouse:'Учебный склад',departmentId:'demo-v24-dept',position:'профиля 66',personnel:{position_title:'Профиль 66'},positionId});assert.ok(result.status<300,JSON.stringify(result.body));const employee=result.body.id,path='/directory/employees/'+employee+'/access';let access=(await own(path)).body;assert.equal(access.presetId,id);assert.equal(access.effectivePolicy.scopes['salary.read'],'self');const personal=structuredClone(access.effectivePolicy);personal.scopes['salary.read']='selected';personal.departmentScopes['salary.read']=['demo-v24-dept'];assert.equal((await own(path,{version:access.version,role:access.role,presetId:id,active:true,permissions:access.permissions,policy:personal})).status,200);
 policy.scopes['quiz.manage']='department';const update=await own('/admin/roles',{...input,id,position:{...input.position,id:positionId}});assert.ok(update.status<300,JSON.stringify(update.body));access=(await own(path)).body;assert.equal(access.effectivePolicy.scopes['quiz.manage'],'department');assert.equal(access.effectivePolicy.scopes['salary.read'],'selected');assert.deepEqual(access.effectivePolicy.departmentScopes['salary.read'],['demo-v24-dept']);
 const policyModes=Object.fromEntries([...Object.keys(access.basePolicy.scopes),...Object.keys(access.basePolicy.switches),...Object.keys(access.basePolicy.actions)].map(k=>[k,access.policyModes[k]||'inherit']));
 policyModes['task.copy']='deny';policyModes['reports.read']='allow';
 const pinned=await own(path,{version:access.version,role:access.role,presetId:id,active:true,permissions:access.permissions,policy:access.effectivePolicy,policyModes,moduleModes:{'events.read':'deny','documents.use':'allow'}});
 assert.equal(pinned.status,200,JSON.stringify(pinned.body));
 const changed=await own('/admin/roles',{...input,id,permissions:[...new Set([...input.permissions,'events.read'])],position:{...input.position,id:positionId}});
 assert.equal(changed.status,200);access=(await own(path)).body;
 assert.equal(access.policyModes['task.copy'],'deny');assert.equal(access.effectivePolicy.actions['task.copy'],false);assert.equal(access.effectivePolicy.switches['reports.read'],true);assert.equal(access.moduleModes['events.read'],'deny');assert.ok(!access.permissions.includes('events.read'));assert.ok(access.permissions.includes('documents.use'));
 const reset=await own(path,{version:access.version,resetPositionProfile:true});assert.equal(reset.status,200,JSON.stringify(reset.body));access=(await own(path)).body;assert.equal(access.effectivePolicy.scopes['salary.read'],'self');assert.equal(access.effectivePolicy.scopes['quiz.manage'],'department');
});
test('66: standalone quiz edit, immutable assignment, bulk, review, archive and scope',async t=>{
 const {c,own,as}=await fixture();t.after(()=>c.close());const example={title:'Тест 66',description:'',questions:[{type:'single',title:'Старый вопрос',points:1,options:['Да','Нет'],correct:[0]}]};const create=await own('/quizzes',example);assert.equal(create.status,201,JSON.stringify(create.body));const path='/quizzes/'+create.body.id;let d=(await own(path+'/manage')).body;assert.ok(d.revision);const employees=[emp('picker'),emp('driver')];const assign=await own(path+'/assign',{employees});assert.equal(assign.status,200,JSON.stringify(assign.body));assert.equal(assign.body.assigned,2);assert.equal((await own(path+'/assign',{employees})).body.skipped,2);
 const picker=await as('picker');assert.equal((await picker(path+'/manage')).status,403);const job=(await picker('/quizzes')).body.assigned.find(x=>x.title==='Тест 66');assert.ok(job);const updated={...example,questions:[{...example.questions[0],title:'Новый вопрос',correct:[1]}]};assert.equal((await own(path+'/manage',{...updated,action:'edit',revision:d.revision})).status,200);assert.equal((await own(path+'/manage',{...updated,action:'edit',revision:d.revision})).status,409);assert.equal((await picker('/quizzes/'+job.id+'/play')).body.question.title,'Старый вопрос');assert.equal((await picker('/quizzes/'+job.id+'/answer',{version:job.version,index:0,action:'pick',option:0})).body.score,1);const review=await own(path+'/review?job='+job.id);assert.equal(review.status,200,JSON.stringify(review.body));assert.equal(review.body.review[0].title,'Старый вопрос');d=(await own(path+'/manage')).body;assert.equal(d.test.questions[0].title,'Новый вопрос');const revoke=d.results.find(x=>x.employee===emp('driver'));assert.equal((await own(path+'/revoke',{job:revoke.id})).status,200);assert.equal((await own(path+'/revoke',{job:job.id})).status,409);assert.equal((await own(path+'/manage',{action:'delete'})).status,409);assert.equal((await own(path+'/manage',{action:'archive'})).status,200);assert.equal((await own(path+'/assign',{employees:[emp('driver')]})).status,409);const copy=await own(path+'/manage',{action:'duplicate'});assert.equal(copy.status,200);assert.equal((await own('/quizzes/'+copy.body.id+'/manage',{action:'delete'})).status,200);
});

test('67: answers remain available during a retry and the attempt limit is enforced',async t=>{
 const {c,own,as}=await fixture();t.after(()=>c.close());
 const quiz={title:'Повторная попытка',passPercent:80,attempts:2,required:false,questions:[{title:'Проверка',type:'single',points:1,options:['Да','Нет'],correct:[0]}]};
 const created=await own('/quizzes',quiz),path='/quizzes/'+created.body.id;
 assert.equal(created.status,201);await own(path+'/assign',{employees:[emp('picker')]});
 const employee=await as('picker'),job=(await employee('/quizzes')).body.assigned.find(x=>x.title===quiz.title);
 assert.equal(job.required,false);assert.equal(job.passPercent,80);
 const answer='/quizzes/'+job.id+'/answer';
 const first=await employee(answer,{version:job.version,index:0,action:'pick',option:1});assert.equal(first.body.score,0);
 const retry=await employee(answer,{version:first.body.version,action:'retry'});assert.equal(retry.body.attempt,2);
 assert.equal((await employee(answer,{version:first.body.version,action:'retry'})).status,409);
 const review=path+'/review?job='+job.id+'&attempt=';
 assert.equal((await own(review+'1')).body.review[0].answer,1);
 assert.equal((await own(review+'2')).status,404);
 const second=await employee(answer,{version:retry.body.version,index:0,action:'pick',option:0});assert.equal(second.body.score,1);
 assert.equal((await employee(answer,{version:second.body.version,action:'retry'})).status,409);
 assert.equal((await own(review+'2')).body.review[0].answer,0);
 assert.equal((await own(review+'1')).body.review[0].answer,1);
});

test('68: position module defaults yield to scoped delegation; explicit personal denial and scope boundaries remain enforced',async t=>{
 const {c,own,as,req}=await fixture();t.after(()=>c.close());await profile(own,'operator','role_manager');
 c.exec(`INSERT INTO departments(id,name) VALUES('outside68','Чужой отдел 68'); UPDATE departments SET leader_id='${emp('operator')}' WHERE id='demo-v24-dept'; UPDATE employees SET department_id='outside68' WHERE id='${emp('driver')}';`);
 const base=(await own('/admin/roles')).body.roles.find(r=>r.id==='role_picker');
 const policy=structuredClone(base.policy);policy.scopes['quiz.manage']='none';policy.scopes['documents.generate']='none';policy.scopes['documents.print']='none';
 const input={name:'Должность 68',base_role:'picker',permissions:base.permissions.filter(x=>!['quiz.manage','documents.use'].includes(x)),policy,moduleRules:true,active:true,position:{title:'Должность 68',genitive:'должности 68'}};
 const created=await own('/admin/roles',input);assert.equal(created.status,200,JSON.stringify(created.body));const {id,positionId}=created.body;
 const employee=await own('/directory/employees',{name:'Сотрудник 68',username:'position68',warehouse:'Учебный склад',departmentId:'demo-v24-dept',position:'должности 68',personnel:{position_title:'Должность 68'},positionId});assert.ok(employee.status<300,JSON.stringify(employee.body));
 const path='/directory/employees/'+employee.body.id+'/access';const head=await as('operator');
 let a=(await head(path)).body;assert.equal(a.effectivePolicy.scopes['quiz.manage'],'none');
 const payload=()=>({version:a.version,role:a.role,active:a.active,permissions:a.permissions,presetId:a.presetId,policy:structuredClone(a.effectivePolicy)});
 let p=payload();p.policy.scopes['quiz.manage']='selected';p.policy.departmentScopes['quiz.manage']=['outside68'];assert.equal((await head(path,p)).status,403);
 p=payload();p.policy.scopes['quiz.manage']='selected';p.policy.departmentScopes['quiz.manage']=['demo-v24-dept'];p.policy.scopes['documents.generate']='selected';p.policy.departmentScopes['documents.generate']=['demo-v24-dept'];assert.equal((await head(path,p)).status,200);
 a=(await own(path)).body;assert.equal(a.effectivePolicy.scopes['quiz.manage'],'selected');assert.equal(a.policyModes['quiz.manage'],'allow');assert.equal(a.effectivePolicy.scopes['documents.generate'],'selected');assert.equal(a.effectivePolicy.scopes['documents.print'],'none');
 const account=c.prepare('SELECT id FROM accounts WHERE employee_id=?').get(employee.body.id).id;
 const inv=await own('/directory/employees/'+employee.body.id+'/invite',{});assert.equal(inv.status,201);
 assert.equal((await req('/activate',{code:inv.body.code,password:'5831'})).status,200);
 const logged=await req('/login',{email:'position68',password:'5831'});assert.equal(logged.status,200);
 const quiz=await req('/quizzes',{title:'Делегирование 68',questions:[{title:'Один?',type:'single',points:1,options:['Да','Нет'],correct:[0]}]},logged.cookie);assert.equal(quiz.status,201,JSON.stringify(quiz.body));
 assert.equal((await req('/quizzes/'+quiz.body.id+'/assign',{employees:[emp('driver')]},logged.cookie)).status,422);
 assert.equal((await req('/quizzes/'+quiz.body.id+'/assign',{employees:[emp('picker')]},logged.cookie)).status,200);
 const docs=await req('/documents',undefined,logged.cookie);assert.equal(docs.status,200);assert.ok(docs.body.generateIds.includes(emp('picker')));assert.ok(!docs.body.generateIds.includes(emp('driver')));assert.deepEqual(docs.body.printIds,[]);
 const entries=()=>c.prepare('SELECT permission_key FROM permission_overrides WHERE account_id=?').all(account).map(x=>x.permission_key);
 assert.ok(entries().includes('acl:base-deny:quiz.manage'));assert.ok(entries().includes('acl:override:quiz.manage'));
 const {principal:build}=await import('../src/auth.mjs');
 const buildPrincipal=()=>build({role_key:'picker',employee_id:employee.body.id,department_id:'demo-v24-dept',acl_entries:JSON.stringify(entries()),managed_departments:'[]'});
 assert.equal(buildPrincipal().canQuizManage,true);
 // Position update must not erase the personal permission.
 assert.equal((await own('/admin/roles',{...input,id,position:{...input.position,id:positionId}})).status,200);a=(await own(path)).body;assert.equal(a.effectivePolicy.scopes['quiz.manage'],'selected');assert.equal(buildPrincipal().canQuizManage,true);
 const modes=Object.fromEntries([...Object.keys(a.basePolicy.scopes),...Object.keys(a.basePolicy.switches),...Object.keys(a.basePolicy.actions)].map(k=>[k,a.policyModes[k]||'inherit']));
 assert.equal((await own(path,{...payload(),policyModes:modes,moduleModes:{'quiz.manage':'deny'}})).status,200);
 assert.equal(buildPrincipal().canQuizManage,false);a=(await own(path)).body;assert.equal(a.effectivePolicy.scopes['quiz.manage'],'none');
 const forbidden=payload();forbidden.policy.scopes['quiz.manage']='selected';forbidden.policy.departmentScopes['quiz.manage']=['demo-v24-dept'];assert.equal((await head(path,forbidden)).status,403);
 assert.equal((await req('/quizzes',undefined,logged.cookie)).status,401);
 assert.equal((await own(path,{version:a.version,resetPositionProfile:true})).status,200);assert.equal(buildPrincipal().canQuizManage,false);
});
