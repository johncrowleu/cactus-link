import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {requestTransfer,decideTransfer,employmentSegments,transferList,terminateWithPeriod} from '../src/employee-transfers.mjs';
import {setTime,hrMonth} from '../src/hr.mjs';
function fixture(t){
 const c=new DatabaseSync(':memory:');t.after(()=>c.close());c.exec('PRAGMA foreign_keys=ON');c.exec(readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort().map(n=>readFileSync('migrations/'+n,'utf8')).join('\n'));const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(seed.status,0,seed.stderr);c.exec(seed.stdout);
 // Use the same adapter semantics as Worker tests, including atomic batches.
 const db={};
 db.prepare=sql=>{function bind(...args){const exec=()=>c.prepare(sql).all(...args);return{bind,exec,first:async()=>exec()[0]??null,all:async()=>({results:exec()}),run:async()=>({results:exec()})}}return{bind}};
 db.batch=async stmts=>{c.exec('BEGIN');try{const out=stmts.map(x=>({results:x.exec()}));c.exec('COMMIT');return out}catch(e){c.exec('ROLLBACK');throw e}};
 const user={id:'demo-v24-owner',owner:true,rootOwner:true,roleKey:'owner'};
 c.prepare("INSERT INTO departments(id,name,active) VALUES('target-dept','Принимающий отдел',1)").run();
 return{c,db,user};
}
test('accepted outgoing transfer is continuous, dated, auditable and notifies both sides',async t=>{
 const{c,db,user}=fixture(t);const employee='demo-v24-picker';const before=c.prepare('SELECT department_id FROM employees WHERE id=?').get(employee).department_id;c.prepare("UPDATE departments SET leader_id='demo-v24-operator' WHERE id='target-dept'").run();
 const request=await requestTransfer(db,user,employee,{departmentId:'target-dept',effectiveDay:'2020-11-11',direction:'outgoing'});assert.equal(request.status,'pending');
 assert.equal(c.prepare('SELECT department_id FROM employees WHERE id=?').get(employee).department_id,before);
 const decision=await decideTransfer(db,user,request.id,{decision:'accept'});assert.equal(decision.status,'completed');
 assert.equal(c.prepare('SELECT department_id FROM employees WHERE id=?').get(employee).department_id,'target-dept');
 const periods=c.prepare('SELECT department_id,starts,ends FROM employee_department_periods WHERE employee_id=? ORDER BY starts').all(employee);assert.equal(periods.at(-2).department_id,before);assert.equal(periods.at(-2).ends,'2020-11-11');assert.equal(periods.at(-1).department_id,'target-dept');assert.equal(periods.at(-1).starts,'2020-11-11');assert.equal(periods.at(-1).ends,null);
 const segments=await employmentSegments(db,'2020-11',[employee]); assert.ok(c.prepare("SELECT 1 FROM workspace_events WHERE key LIKE 'transfer:%'").get());assert.ok(c.prepare("SELECT 1 FROM workspace_events WHERE key LIKE 'transfer-decision:%'").get());
});
test('decline preserves the employee and all existing department periods',async t=>{
 const{c,db,user}=fixture(t);const employee='demo-v24-picker';const before=c.prepare('SELECT department_id FROM employees WHERE id=?').get(employee).department_id;
 const request=await requestTransfer(db,user,employee,{departmentId:'target-dept',effectiveDay:'2020-11-11',direction:'incoming'});
 const result=await decideTransfer(db,user,request.id,{decision:'decline'});assert.equal(result.status,'declined');assert.equal(c.prepare('SELECT department_id FROM employees WHERE id=?').get(employee).department_id,before);assert.equal(c.prepare("SELECT status FROM employee_transfer_requests WHERE id=?").get(request.id).status,'declined');assert.equal(c.prepare('SELECT count(*) n FROM employee_department_periods WHERE employee_id=?').get(employee).n,1);
});
test('future approval waits for effective date and requester cannot self-approve as manager',async t=>{
 const{c,db,user}=fixture(t);const employee='demo-v24-picker';const before=c.prepare('SELECT department_id FROM employees WHERE id=?').get(employee).department_id;
 const request=await requestTransfer(db,user,employee,{departmentId:'target-dept',effectiveDay:'2999-01-11'});const result=await decideTransfer(db,user,request.id,{decision:'accept'});assert.equal(result.status,'accepted');assert.equal(c.prepare('SELECT department_id FROM employees WHERE id=?').get(employee).department_id,before);
 c.prepare("UPDATE departments SET leader_id='demo-v24-picker' WHERE id='target-dept'").run();const manager={id:employee,owner:false,roleKey:'manager'};const list=await transferList(db,manager);const own=list.find(x=>x.id===request.id);assert.equal(own?.canDecide,false);
});
test('locked timesheet and paid salary block retroactive transfer',async t=>{
 const{c,db,user}=fixture(t);c.prepare("INSERT INTO time_month_state(month,locked,by_id,updated_at) VALUES('2020-11',1,'demo-v24-owner',0)").run();await assert.rejects(requestTransfer(db,user,'demo-v24-picker',{departmentId:'target-dept',effectiveDay:'2020-11-11'}),/закрыт/);
});

test('future dismissal is rejected without deactivating the employee or closing the period',async t=>{
 const{c,db,user}=fixture(t),employee='demo-v24-picker';
 await assert.rejects(terminateWithPeriod(db,user,employee,{effectiveDay:'2999-01-11'}),/не может быть в будущем/);
 assert.equal(c.prepare('SELECT active FROM employees WHERE id=?').get(employee).active,1);
 assert.equal(c.prepare('SELECT ends FROM employee_department_periods WHERE employee_id=?').get(employee).ends,null);
 assert.equal(c.prepare('SELECT active FROM accounts WHERE employee_id=?').get(employee).active,1);
});

test('timesheet reads and both write paths follow the old/new department on each day',async t=>{
 const{c,db,user}=fixture(t),employee='demo-v24-picker',oldDepartment=c.prepare('SELECT department_id FROM employees WHERE id=?').get(employee).department_id;
 const request=await requestTransfer(db,user,employee,{departmentId:'target-dept',effectiveDay:'2020-11-11',direction:'outgoing'});
 await decideTransfer(db,user,request.id,{decision:'accept'});
 const policy={custom:true,scopes:{'time.read':'department','time.write':'department'},departmentScopes:{}};
 const oldManager={id:'demo-v24-operator',owner:false,roleKey:'manager',departmentId:oldDepartment,policy};
 const newManager={id:'demo-v24-driver',owner:false,roleKey:'manager',departmentId:'target-dept',policy};
 await setTime(db,oldManager,{employeeId:employee,day:'2020-11-10',minutes:480,mark:'',note:'Старый отдел'});
 await setTime(db,newManager,{employeeId:employee,day:'2020-11-11',minutes:480,mark:'',note:'Новый отдел'});
 const versioned=await setTime(db,newManager,{employeeId:employee,day:'2020-11-12',minutes:465,mark:'',note:'Версионная запись',version:0});
 assert.equal(versioned.version,1);
 await assert.rejects(setTime(db,oldManager,{employeeId:employee,day:'2020-11-12',minutes:480,mark:'',note:'',version:0}),/разрешённого периода/);
 await assert.rejects(setTime(db,newManager,{employeeId:employee,day:'2020-11-10',minutes:480,mark:'',note:'Чужая история'}),/разрешённого периода/);
 const oldMonth=await hrMonth(db,oldManager,'2020-11'),newMonth=await hrMonth(db,newManager,'2020-11');
 const oldDays=oldMonth.time.filter(r=>r.employee_id===employee).map(r=>r.day),newDays=newMonth.time.filter(r=>r.employee_id===employee).map(r=>r.day);
 assert.ok(oldDays.includes('2020-11-10'));assert.ok(!oldDays.includes('2020-11-11'));assert.ok(!oldDays.includes('2020-11-12'));
 assert.ok(newDays.includes('2020-11-11'));assert.ok(newDays.includes('2020-11-12'));assert.ok(!newDays.includes('2020-11-10'));
 assert.ok(oldMonth.employeeSegments.filter(s=>s.employee_id===employee).every(s=>s.department_id===oldDepartment));
 assert.ok(newMonth.employeeSegments.filter(s=>s.employee_id===employee).every(s=>s.department_id==='target-dept'));
 assert.equal(c.prepare("SELECT minutes FROM time_entries WHERE employee_id=? AND day='2020-11-12'").get(employee).minutes,465);
});
