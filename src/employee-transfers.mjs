import {RequestError} from './core/http.mjs';

const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
const fail=(status,message)=>{throw new RequestError(status,message)};
const id=value=>{if(typeof value!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(value))fail(422,'Некорректный идентификатор.');return value};
const day=value=>{if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)fail(422,'Проверь дату вступления в силу.');return value};
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Vladivostok'}).format(new Date());
const nextDay=value=>new Date(Date.parse(value)+86400000).toISOString().slice(0,10);
const event=(db,employeeId,key,title,destination='directory')=>q(db,'INSERT INTO workspace_events(key,employee_id,title,destination,created_at,category) VALUES(?,?,?,?,?,\'other\')',key,employeeId,title,destination,new Date().toISOString());
const audit=(db,user,type,entity,detail)=>q(db,'INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) VALUES(?,?,?,?,?,?)',crypto.randomUUID(),user.id,type,entity,Date.now(),JSON.stringify(detail));

async function leads(db,user,departmentId){
 if(user.owner)return true;
 if(!departmentId||user.roleKey!=='manager')return false;
 if(Array.isArray(user.managedDepartments))return user.managedDepartments.includes(departmentId);
 return !!(await q(db,'SELECT 1 FROM departments WHERE id=? AND leader_id=? AND active=1',departmentId,user.id).first());
}
async function canApprove(db,user,request){
 return leads(db,user,request.direction==='outgoing'?request.to_department_id:request.from_department_id);
}
async function openPeriod(db,employeeId){
 return q(db,'SELECT * FROM employee_department_periods WHERE employee_id=? AND ends IS NULL ORDER BY starts DESC LIMIT 1',employeeId).first();
}
async function guardOpenMonth(db,employeeId,effectiveDay){
 const month=effectiveDay.slice(0,7);
 if(await q(db,'SELECT 1 FROM time_month_state WHERE month=? AND locked=1',month).first())fail(409,'Месяц перевода закрыт. Сначала открой табель.');
 if(await q(db,'SELECT 1 FROM payroll_payments WHERE employee_id=? AND month=? AND salary_at IS NOT NULL',employeeId,month).first())fail(409,'Зарплата за месяц перевода уже выдана.');
}
function applyStatements(db,request,user,status='completed'){
 const close=q(db,`UPDATE employee_department_periods SET ends=? WHERE employee_id=? AND department_id IS ? AND ends IS NULL AND starts<? RETURNING employee_id`,request.effective_day,request.employee_id,request.from_department_id,request.effective_day);
 const insert=q(db,`INSERT INTO employee_department_periods(employee_id,department_id,starts,ends) SELECT ?,?,?,NULL WHERE EXISTS(SELECT 1 FROM employee_department_periods WHERE employee_id=? AND ends=?) ON CONFLICT(employee_id,starts) DO NOTHING`,request.employee_id,request.to_department_id,request.effective_day,request.employee_id,request.effective_day);
 const employee=q(db,`UPDATE employees SET department_id=?,department=(SELECT name FROM departments WHERE id=?) WHERE id=? AND EXISTS(SELECT 1 FROM employee_department_periods WHERE employee_id=? AND starts=? AND department_id=?)`,request.to_department_id,request.to_department_id,request.employee_id,request.employee_id,request.effective_day,request.to_department_id);
 const transfer=q(db,`UPDATE employee_transfer_requests SET status=?,decided_at=?,decided_by=? WHERE id=? AND status IN('pending','accepted') RETURNING id`,status,Date.now(),user.id,request.id);
 return [close,insert,employee,transfer,audit(db,user,'employee.transfer.apply',request.employee_id,{requestId:request.id,effectiveDay:request.effective_day,fromDepartmentId:request.from_department_id,toDepartmentId:request.to_department_id})];
}

export async function materializeTransfers(db,user={id:'system',owner:true}){
 const due=await q(db,"SELECT * FROM employee_transfer_requests WHERE status='accepted' AND effective_day<=? ORDER BY effective_day,created_at LIMIT 100",today()).all();
 for(const request of due.results){
  const results=await db.batch(applyStatements(db,request,user));
  if(!results[0].results.length||!results[3].results.length)fail(409,'Не удалось применить перевод без разрыва периодов. Проверь текущий отдел.');
 }
 return due.results.length;
}

export async function requestTransfer(db,user,employeeId,input){
 id(employeeId);await materializeTransfers(db,user);
 const employee=await q(db,'SELECT id,display_name,department_id,active FROM employees WHERE id=?',employeeId).first();
 if(!employee?.active)fail(404,'Сотрудник недоступен.');
 const target=await q(db,'SELECT id,name,leader_id FROM departments WHERE id=? AND active=1',id(input.departmentId)).first();
 if(!target||target.id===employee.department_id)fail(422,'Выбери другой действующий отдел.');
 const outgoing=await leads(db,user,employee.department_id),incoming=await leads(db,user,target.id);
 let direction=input.direction;
 if(!['outgoing','incoming'].includes(direction))direction=outgoing?'outgoing':incoming?'incoming':'';
 if(direction==='outgoing'&&!outgoing)fail(403,'Заявку на вывод создаёт руководитель текущего отдела.');
 if(direction==='incoming'&&!incoming)fail(403,'Запрос на приём создаёт руководитель принимающего отдела.');
 if(!['outgoing','incoming'].includes(direction))fail(403,'Перевод создаёт руководитель одного из отделов.');
 const effectiveDay=day(input.effectiveDay);await guardOpenMonth(db,employeeId,effectiveDay);
 const period=await openPeriod(db,employeeId);
 if(period&&period.starts>=effectiveDay)fail(409,'Дата перевода раньше текущего периода отдела.');
 if(await q(db,"SELECT 1 FROM employee_transfer_requests WHERE employee_id=? AND status IN('pending','accepted')",employeeId).first())fail(409,'По сотруднику уже есть заявка на перевод.');
 const request={id:'transfer_'+crypto.randomUUID(),employee_id:employeeId,from_department_id:employee.department_id,to_department_id:target.id,effective_day:effectiveDay,direction,requested_by:user.id};
 const approver=direction==='outgoing'?target.leader_id:(await q(db,'SELECT leader_id FROM departments WHERE id=?',employee.department_id)).leader_id;
 const jobs=[q(db,`INSERT INTO employee_transfer_requests(id,employee_id,from_department_id,to_department_id,effective_day,direction,requested_by,created_at) VALUES(?,?,?,?,?,?,?,?)`,request.id,employeeId,employee.department_id,target.id,effectiveDay,direction,user.id,Date.now()),audit(db,user,'employee.transfer.request',employeeId,{requestId:request.id,direction,effectiveDay,toDepartmentId:target.id})];
 if(approver&&approver!==user.id)jobs.push(event(db,approver,'transfer:'+request.id,(direction==='outgoing'?'К вам переводят сотрудника: ':'Запрос на перевод сотрудника: ')+employee.display_name+' · с '+effectiveDay));
 await db.batch(jobs);return {ok:true,id:request.id,status:'pending',direction,effectiveDay};
}

export async function decideTransfer(db,user,transferId,input){
 id(transferId);if(!['accept','decline'].includes(input.decision))fail(422,'Выбери решение по заявке.');
 await materializeTransfers(db,user);
 const request=await q(db,'SELECT * FROM employee_transfer_requests WHERE id=?',transferId).first();
 if(!request||request.status!=='pending')fail(409,'Заявка уже обработана.');
 if(!await canApprove(db,user,request))fail(403,'Заявку согласует руководитель другого отдела.');
 if(request.requested_by===user.id&&!user.owner)fail(403,'Заявку должен согласовать второй руководитель.');
 const employee=await q(db,'SELECT display_name,department_id,active FROM employees WHERE id=?',request.employee_id).first();
 if(!employee?.active||employee.department_id!==request.from_department_id)fail(409,'Отдел сотрудника изменился. Создай новую заявку.');
 if(input.decision==='decline'){
  await db.batch([q(db,"UPDATE employee_transfer_requests SET status='declined',decided_at=?,decided_by=? WHERE id=? AND status='pending'",Date.now(),user.id,transferId),event(db,request.requested_by,'transfer-decision:'+transferId,'Перевод отклонён: '+employee.display_name),audit(db,user,'employee.transfer.decline',request.employee_id,{requestId:transferId})]);
  return {ok:true,status:'declined'};
 }
 await guardOpenMonth(db,request.employee_id,request.effective_day);
 if(request.effective_day<=today()){
  const results=await db.batch([...applyStatements(db,request,user),event(db,request.requested_by,'transfer-decision:'+transferId,'Перевод принят: '+employee.display_name+' · с '+request.effective_day)]);
  if(!results[0].results.length)fail(409,'Непрерывность периодов нарушена. Перевод отменён.');
 }else{
  await db.batch([q(db,"UPDATE employee_transfer_requests SET status='accepted',decided_at=?,decided_by=? WHERE id=? AND status='pending'",Date.now(),user.id,transferId),event(db,request.requested_by,'transfer-decision:'+transferId,'Перевод согласован: '+employee.display_name+' · с '+request.effective_day),audit(db,user,'employee.transfer.accept',request.employee_id,{requestId:transferId,effectiveDay:request.effective_day})]);
 }
 return {ok:true,status:request.effective_day<=today()?'completed':'accepted',effectiveDay:request.effective_day};
}

export async function transferList(db,user){
 await materializeTransfers(db,user);
 const rows=user.owner?await q(db,`SELECT t.*,e.display_name employee_name,fd.name from_department,td.name to_department,fd.leader_id from_leader_id,td.leader_id to_leader_id,rd.display_name requester_name FROM employee_transfer_requests t JOIN employees e ON e.id=t.employee_id LEFT JOIN departments fd ON fd.id=t.from_department_id JOIN departments td ON td.id=t.to_department_id LEFT JOIN employees rd ON rd.id=t.requested_by ORDER BY t.created_at DESC LIMIT 100`).all():await q(db,`SELECT t.*,e.display_name employee_name,fd.name from_department,td.name to_department,fd.leader_id from_leader_id,td.leader_id to_leader_id,rd.display_name requester_name FROM employee_transfer_requests t JOIN employees e ON e.id=t.employee_id LEFT JOIN departments fd ON fd.id=t.from_department_id JOIN departments td ON td.id=t.to_department_id LEFT JOIN employees rd ON rd.id=t.requested_by WHERE t.requested_by=? OR (t.direction='outgoing' AND (td.leader_id=? OR td.id IN (SELECT value FROM json_each(?)))) OR (t.direction='incoming' AND (fd.leader_id=? OR fd.id IN (SELECT value FROM json_each(?)))) ORDER BY t.created_at DESC LIMIT 100`,user.id,user.roleKey==='manager'?user.id:'',JSON.stringify(user.managedDepartments||[]),user.roleKey==='manager'?user.id:'',JSON.stringify(user.managedDepartments||[])).all();
 return rows.results.map(row=>({...row,canDecide:row.status==='pending'&&row.requested_by!==user.id&&(user.owner||(user.roleKey==='manager'&&(row.direction==='outgoing'?row.to_leader_id:row.from_leader_id)===user.id)||(user.managedDepartments||[]).includes(row.direction==='outgoing'?row.to_department_id:row.from_department_id))}));
}

export async function employmentSegments(db,month,employeeIds=[]){
 if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))fail(422,'Проверь месяц.');
 const from=month+'-01',until=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),1)).toISOString().slice(0,10);
 const filter=employeeIds.length?' AND employee_id IN (SELECT value FROM json_each(?))':'';
 const dates=[from,until,until,until,from];const args=employeeIds.length?[...dates,JSON.stringify(employeeIds)]:dates;
 const rows=await q(db,`SELECT p.employee_id,p.department_id,d.name department_name,p.starts,p.ends,
   max(p.starts,?) segment_start,coalesce(min(p.ends,?),?) segment_end
   FROM employee_department_periods p LEFT JOIN departments d ON d.id=p.department_id
   WHERE p.starts<? AND coalesce(p.ends,'9999-12-31')>?${filter} ORDER BY p.employee_id,p.starts`,...args).all();
 const daysInMonth=Math.round((Date.parse(until)-Date.parse(from))/86400000);
 return rows.results.map(row=>({...row,days:Math.round((Date.parse(row.segment_end)-Date.parse(row.segment_start))/86400000),daysInMonth}));
}

export async function terminateWithPeriod(db,user,employeeId,input={}){
 id(employeeId);await materializeTransfers(db,user);
 const employee=await q(db,'SELECT e.id,e.department_id,e.active,a.id account_id,a.role_key FROM employees e LEFT JOIN accounts a ON a.employee_id=e.id WHERE e.id=?',employeeId).first();
 if(!employee?.active)fail(404,'Сотрудник недоступен.');
 if(!await leads(db,user,employee.department_id))fail(403,'Увольнение выполняет руководитель подразделения или владелец.');
 if(employee.role_key==='owner'||employee.id===user.id||employee.role_key==='administrator'&&!user.rootOwner)fail(403,'Эту учётную запись нельзя уволить.');
 const effectiveDay=day(input.effectiveDay||today());if(effectiveDay>today())fail(422,'Дата увольнения не может быть в будущем.');await guardOpenMonth(db,employeeId,effectiveDay);
 const period=await openPeriod(db,employeeId);if(period&&period.starts>=effectiveDay)fail(409,'Дата увольнения раньше начала текущего периода.');
 const jobs=[q(db,'UPDATE employee_department_periods SET ends=? WHERE employee_id=? AND ends IS NULL AND starts<? RETURNING employee_id',nextDay(effectiveDay),employeeId,nextDay(effectiveDay)),q(db,'UPDATE employees SET active=0 WHERE id=?',employeeId),q(db,'UPDATE accounts SET active=0,auth_version=auth_version+1 WHERE id=?',employee.account_id),q(db,'DELETE FROM sessions WHERE account_id=?',employee.account_id),q(db,'UPDATE account_invites SET used_at=? WHERE account_id=? AND used_at IS NULL',Date.now(),employee.account_id),q(db,`INSERT INTO employee_personnel(employee_id,deactivated) VALUES(?,?) ON CONFLICT(employee_id) DO UPDATE SET deactivated=excluded.deactivated`,employeeId,effectiveDay),q(db,"UPDATE employee_transfer_requests SET status='cancelled',decided_at=?,decided_by=? WHERE employee_id=? AND status IN('pending','accepted')",Date.now(),user.id,employeeId),audit(db,user,'employee.terminate',employeeId,{effectiveDay})];
 const result=await db.batch(jobs);if(!result[0].results.length)fail(409,'Не удалось закрыть период отдела. Проверь дату увольнения.');return {ok:true,effectiveDay};
}
