import {employeeScope,employmentScope,combinedEmploymentScope,combinedEmploymentMonthScope,allowsEmploymentDepartment,requireEmployee,requireEmployeePeriods,enabled} from './access-policy.mjs';
import {scheduleCalendar} from './domain/department-schedule.mjs';
import {productionCalendar} from './domain/production-calendar.mjs';
import {RequestError} from './core/http.mjs';
import {guardedTime} from './time-reliability.mjs';
import {employmentSegments} from './employee-transfers.mjs';

function date(value) {
  if (typeof value !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(value)) throw new RequestError(422,'Проверь дату.');
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0,10)!==value) throw new RequestError(422,'Проверь дату.');
  return value;
}

export function reportMonth(value) {
  if (typeof value!=='string'||!/^20\d\d-(0[1-9]|1[0-2])$/.test(value)) throw new RequestError(422,'Проверь месяц.');
  return value;
}

export function currentMonth() {
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Vladivostok',year:'numeric',month:'2-digit'}).format(new Date());
}

export async function hrMonth(db,user,month) {
  month = reportMonth(month);
  const from = month+'-01';
  const until = new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),1)).toISOString().slice(0,10);
  const categories={salary:['salary.read','payroll.manage'],time:['time.read','time.write','payroll.manage'],vacations:['vacation.read'],summary:['summary.read'],writeTime:['time.write'],payroll:['payroll.manage']};
  const scopes=Object.fromEntries(Object.entries(categories).map(([k,v])=>[k,combinedEmploymentMonthScope(user,v,'employees.id',from,until)]));
  const flags=Object.entries(scopes).map(([key,s])=>`CASE WHEN ${s.sql} THEN 1 ELSE 0 END AS allow_${key}`).join(',');
  const people=combinedEmploymentMonthScope(user,[...new Set(Object.values(categories).flat())],'employees.id',from,until);
  const salary=combinedEmploymentMonthScope(user,categories.salary,'salary_history.employee_id',from,until),time=combinedEmploymentScope(user,categories.time,'entry.employee_id','entry.day'),approvedTime=combinedEmploymentScope(user,categories.time,'entry.employee_id','calendar.day'),vacations=combinedEmploymentMonthScope(user,categories.vacations,'vacations.employee_id',from,until);
  const paymentLocks=combinedEmploymentMonthScope(user,['time.write','payroll.manage'],'payroll_payments.employee_id',from,until);
  const revisionScope=combinedEmploymentScope(user,['time.write'],'time_cell_versions.employee_id','time_cell_versions.day');
  const [employees,work,earnings,leave,monthState,paid,versions] = await db.batch([
    db.prepare(`SELECT id,display_name AS name,department,department_id,position_genitive AS position,active,${flags} FROM employees WHERE ${people.sql} ORDER BY display_name,id`).bind(...Object.values(scopes).flatMap(s=>s.args),...people.args),
    db.prepare(`WITH RECURSIVE period(first,last) AS (VALUES (?,?)),
      calendar(day) AS (
        SELECT first FROM period UNION ALL SELECT date(day,'+1 day') FROM calendar,period WHERE date(day,'+1 day')<last
      ), approved AS (
        SELECT DISTINCT entry.employee_id, calendar.day FROM vacations entry JOIN calendar ON calendar.day BETWEEN entry.starts AND entry.ends
        WHERE entry.status='approved' AND ${approvedTime.sql}
      )
      SELECT entry.employee_id,entry.day,entry.minutes,entry.note,entry.mark FROM time_entries entry,period
      WHERE entry.day>=first AND entry.day<last AND ${time.sql}
        AND NOT EXISTS(SELECT 1 FROM approved a WHERE a.employee_id=entry.employee_id AND a.day=entry.day)
      UNION ALL SELECT employee_id,day,0,'','ОТ' FROM approved ORDER BY day,employee_id`).bind(from,until,...approvedTime.args,...time.args),
    db.prepare(`SELECT employee_id,month,cents,advance_cents,payout_cents,coalesce((SELECT sum(a.cents) FROM payroll_adjustments a WHERE a.employee_id=salary_history.employee_id AND a.month=salary_history.month),0) correction_cents FROM salary_history WHERE month=? AND ${salary.sql} ORDER BY employee_id`).bind(month,...salary.args),
    db.prepare(`SELECT id,employee_id,starts,ends,status,source_id,reason,decision_at,decision_note FROM vacations WHERE starts<? AND ends>=? AND ${vacations.sql} ORDER BY starts,employee_id`).bind(until,from,...vacations.args),
    db.prepare('SELECT locked FROM time_month_state WHERE month=?').bind(month),
    db.prepare(`SELECT employee_id FROM payroll_payments WHERE month=? AND salary_at IS NOT NULL AND ${paymentLocks.sql}`).bind(month,...paymentLocks.args),
    db.prepare(`SELECT employee_id,day,version FROM time_cell_versions WHERE day>=? AND day<? AND ${revisionScope.sql}`).bind(from,until,...revisionScope.args)
  ]);
  const access=Object.fromEntries(Object.keys(categories).map(k=>[k,employees.results.filter(e=>e['allow_'+k]).map(e=>e.id)]));
  const names=employees.results.map(({id,name,department,department_id,position,active})=>({id,name,department,department_id,position,active}));
  const hrKeys=[...new Set(Object.values(categories).flat())];
  const savedDepartments=(names.length?(await db.prepare(`SELECT employee_id,department_id FROM employee_schedule_months WHERE month=? AND employee_id IN (SELECT value FROM json_each(?))`).bind(month,JSON.stringify(names.map(e=>e.id))).all()).results:[]).filter(s=>allowsEmploymentDepartment(user,hrKeys,s.employee_id,s.department_id));
  const employeeSegments=(await employmentSegments(db,month,names.map(e=>e.id))).filter(s=>allowsEmploymentDepartment(user,hrKeys,s.employee_id,s.department_id));
  const deptIds=[...new Set([...savedDepartments,...employeeSegments].map(e=>e.department_id).filter(Boolean))];
  const histories=deptIds.length?(await db.prepare(`SELECT * FROM department_schedules WHERE department_id IN (SELECT value FROM json_each(?)) AND effective_day<? ORDER BY effective_day DESC`).bind(JSON.stringify(deptIds),until).all()).results:[];
  const calendars=Object.fromEntries(deptIds.map(id=>[id,scheduleCalendar(month,histories.filter(s=>s.department_id===id))]));
  const employeeCalendars=Object.fromEntries(savedDepartments.filter(s=>names.find(e=>e.id===s.employee_id)?.department_id!==s.department_id).map(s=>[s.employee_id,calendars[s.department_id]??productionCalendar(month)]));
  return {month,calendar:productionCalendar(month),calendars,employeeCalendars,employeeSegments,employees:names,paidIds:paid.results.map(x=>x.employee_id),time:work.results,timeVersions:versions.results,salary:earnings.results,vacations:leave.results,access,
    canRequest:!!user.canVacationRequest,canRequestOthers:!!(user.owner||['deputy','manager'].includes(user.roleKey)),canApprove:canApproveVacation(user),canWriteTime:enabled(user,'time.write')&&!monthState.results[0]?.locked,canLockTime:user.owner,locked:!!monthState.results[0]?.locked};
}

export async function setTime(db,user,input) {
  if(!enabled(user,'time.write')) throw new RequestError(403,'Нет права редактирования табеля.');
  const day=date(input.day);
  const employee=String(input.employeeId??''), mark=input.mark??'', remove=input.remove===true;
  const membership=await db.prepare('SELECT department_id FROM employee_department_periods WHERE employee_id=? AND starts<=? AND (ends IS NULL OR ends>?) ORDER BY starts DESC LIMIT 1').bind(employee,day,day).first();
  if(!membership)throw new RequestError(409,'День находится вне периода работы в подразделении.');
  await requireEmployeePeriods(db,user,'time.write',[{id:employee,day}]);
  if (!['','Б','К','О'].includes(mark)||!Number.isInteger(input.minutes)||input.minutes<0||input.minutes>1440
    || (mark&&input.minutes!==0)||typeof input.note!=='string'||input.note.length>400) {
    throw new RequestError(422,'Проверь время и отметку.');
  }
  if(Object.hasOwn(input,'version'))return guardedTime(db,{id:employee,day,minutes:input.minutes,mark,remove,version:input.version,note:input.note},employmentScope(user,'time.write','s.id','s.day'));
  const available=`NOT EXISTS(SELECT 1 FROM time_month_state m WHERE m.month=substr(?,1,7) AND m.locked=1)
    AND NOT EXISTS(SELECT 1 FROM payroll_payments WHERE employee_id=? AND month=substr(?,1,7) AND salary_at IS NOT NULL)`;
  const approved="NOT EXISTS(SELECT 1 FROM vacations v WHERE v.employee_id=? AND v.status='approved' AND v.starts<=? AND v.ends>=?)";
  const writePeriod=employmentScope(user,'time.write',remove?'time_entries.employee_id':'employees.id',`'${day}'`);
  const statement=remove?db.prepare(`DELETE FROM time_entries WHERE employee_id=? AND day=? AND mark<>'ОТ'
    AND ${available} AND ${approved} AND ${writePeriod.sql} RETURNING employee_id`).bind(employee,day,day,employee,day,employee,day,day,...writePeriod.args):
    db.prepare(`INSERT INTO time_entries(employee_id,day,minutes,note,mark)
      SELECT id,?,?,?,? FROM employees WHERE id=? AND active=1 AND ${available} AND ${approved} AND ${writePeriod.sql}
      ON CONFLICT(employee_id,day) DO UPDATE SET minutes=excluded.minutes,note=excluded.note,mark=excluded.mark
      WHERE time_entries.mark<>'ОТ' RETURNING employee_id`).bind(day,input.minutes,input.note,mark,employee,day,employee,day,employee,day,day,...writePeriod.args);
  const row=await statement.first();
  if(!row)throw new RequestError(409,'Проверь сотрудника, запись отпуска и блокировку месяца.');
  return {ok:true};
}
export async function setMonthLock(db,user,input){
  if(!user.owner)throw new RequestError(403,'Табель закрывает владелец.');
  const month=reportMonth(input.month);
  if(typeof input.locked!=='boolean')throw new RequestError(422,'Проверь статус месяца.');
  await db.prepare(`INSERT INTO time_month_state VALUES (?,?,?,?)
    ON CONFLICT(month) DO UPDATE SET locked=excluded.locked,by_id=excluded.by_id,updated_at=excluded.updated_at`)
    .bind(month,+input.locked,user.id,Date.now()).run();
  return {locked:input.locked};
}

function cleanNote(value,max){
  if(value===undefined||value==='')return '';
  if(typeof value!=='string'||value.length>max||/[\u0000-\u0008\u000b-\u001f]/.test(value))throw new RequestError(422,'Проверь текст комментария.');
  return value.trim();
}

function vacationRequestStatement(db,user,input,{documentWorkflow=false}={}) {
  if(!documentWorkflow&&!user.canVacationRequest)throw new RequestError(403,'У тебя доступ только на просмотр графика.');
  if(documentWorkflow&&!user.canDocs)throw new RequestError(403,'Документооборот недоступен.');
  const starts=date(input.starts),ends=date(input.ends);
  if(starts>ends)throw new RequestError(422,'Дата окончания раньше начала.');
  const employee=String(input.employeeId||user.id);
  const scope=employeeScope(user,documentWorkflow?'documents.generate':'vacation.read','e.id');
  if(!documentWorkflow&&!user.owner&&user.roleKey!=='deputy'&&user.roleKey!=='manager'&&employee!==user.id)throw new RequestError(403,'Можно подать только свою заявку.');
  const source=typeof input.sourceId==='string'&&input.sourceId?input.sourceId:null;
  if(source&&!/^[a-zA-Z0-9_-]{1,128}$/.test(source))throw new RequestError(422,'Проверь исходный отпуск.');
  const id=crypto.randomUUID();
  const statement=db.prepare(`INSERT INTO vacations(id,employee_id,starts,ends,status,created_at,source_id,reason,created_by,planned_starts,planned_ends)
    SELECT ?,e.id,?,?,'requested',?,?,?,?,coalesce((SELECT prev.planned_starts FROM vacations prev WHERE prev.id=?),?),coalesce((SELECT prev.planned_ends FROM vacations prev WHERE prev.id=?),?) FROM employees e WHERE e.id=? AND e.active=1 AND ${scope.sql}
      AND (? IS NULL OR EXISTS(SELECT 1 FROM vacations prev
        WHERE prev.id=? AND prev.employee_id=e.id AND prev.status='approved'))
      AND NOT EXISTS(SELECT 1 FROM vacations v WHERE v.employee_id=e.id AND (
        (v.status IN ('requested','approved') AND v.starts<=? AND v.ends>=? AND v.id IS NOT ?)
        OR (v.status='requested' AND v.source_id=?))) RETURNING id`)
    .bind(id,starts,ends,Date.now(),source,cleanNote(input.reason,300),user.id,source,starts,source,ends,employee,...scope.args,source,source,ends,starts,source,source);
  return {id,statement};
}
export async function requestVacation(db,user,input) {
  if(!user.canVacationRequest)throw new RequestError(403,'У тебя доступ только на просмотр графика.');
  await requireEmployee(db,user,'vacation.read',String(input.employeeId||user.id));
  const {id,statement}=vacationRequestStatement(db,user,input),row=await statement.first();
  if(!row)throw new RequestError(409,'Проверь сотрудника, исходный отпуск и пересечения.');
  return {id};
}
export function documentVacationRequest(db,user,input){return vacationRequestStatement(db,user,input,{documentWorkflow:true});}

export const canApproveVacation=user=>!!(user.owner||(user.policy?enabled(user,'vacation.approve'):user.roleKey==='manager'&&user.leadsDepartment));
export function vacationApprovalScope(user,col='employee_id'){
  if(user.owner)return {sql:'1',args:[]};
  if(user.policy)return employeeScope(user,'vacation.approve',col);
  if(user.roleKey!=='manager')return {sql:'0',args:[]};
  if(Array.isArray(user.managedDepartments))return employeeScope(user,'vacation.read',col);
  return {sql:`EXISTS(SELECT 1 FROM employees ve JOIN departments vd ON vd.id=ve.department_id AND vd.active=1 WHERE ve.id=${col} AND vd.leader_id=?)`,args:[user.id]};
}
function vacationDecisionStatement(db,user,id,input,guard=null) {
  if(!canApproveVacation(user))throw new RequestError(403,'Отпуск согласует руководитель подразделения.');
  const approval=vacationApprovalScope(user,'pending.employee_id');
  if(!['approved','declined'].includes(input.status))throw new RequestError(422,'Укажи решение.');
  const caseGuard=guard?' AND EXISTS(SELECT 1 FROM hr_document_cases hc WHERE hc.id=? AND hc.version=? AND hc.vacation_id=pending.id)':'';
  const args=[input.status,Date.now(),user.id,cleanNote(input.note,300),id,user.id,...approval.args,input.status,...(guard?[guard.caseId,guard.version]:[])];
  return db.prepare(`UPDATE vacations AS pending SET status=?,decision_at=?,decision_by=?,decision_note=?
    WHERE id=? AND status='requested' AND employee_id<>? AND ${approval.sql} AND (
      ?='declined' OR (EXISTS(SELECT 1 FROM employees e WHERE e.id=pending.employee_id AND e.active=1)
      AND (pending.source_id IS NULL OR EXISTS(SELECT 1 FROM vacations prev
        WHERE prev.id=pending.source_id AND prev.employee_id=pending.employee_id AND prev.status='approved'))
      AND NOT EXISTS(
        SELECT 1 FROM (
          SELECT pending.starts starts,pending.ends ends
          UNION ALL SELECT starts,ends FROM vacations WHERE id=pending.source_id
        ) affected
        WHERE EXISTS(SELECT 1 FROM time_month_state m WHERE m.locked=1 AND m.month BETWEEN substr(affected.starts,1,7) AND substr(affected.ends,1,7))
           OR EXISTS(SELECT 1 FROM payroll_payments p WHERE p.employee_id=pending.employee_id AND p.salary_at IS NOT NULL
             AND p.month BETWEEN substr(affected.starts,1,7) AND substr(affected.ends,1,7))
      )
      AND NOT EXISTS(SELECT 1 FROM vacations v WHERE v.employee_id=pending.employee_id
        AND v.status='approved' AND v.starts<=pending.ends AND v.ends>=pending.starts AND v.id IS NOT pending.source_id)))${caseGuard}
    RETURNING id`).bind(...args);
}
// Manual register edits never undo a transfer or a linked document workflow.
async function changeRegisterVacationStatus(db,user,id,input){
  const statuses=['requested','approved','declined','cancelled'];
  if(!statuses.includes(input.status)||!statuses.includes(input.expectedStatus)||input.status===input.expectedStatus)throw new RequestError(422,'Выбери новый статус.');
  const scope=vacationApprovalScope(user,'v.employee_id');
  const row=await db.prepare(`UPDATE vacations AS v SET status=?,decision_at=?,decision_by=?,decision_note=?
    WHERE v.id=? AND v.status=? AND v.employee_id<>? AND ${scope.sql}
      AND v.source_id IS NULL AND NOT EXISTS(SELECT 1 FROM vacations child WHERE child.source_id=v.id)
      AND NOT EXISTS(SELECT 1 FROM hr_document_cases d WHERE d.vacation_id=v.id)
      AND NOT EXISTS(SELECT 1 FROM time_month_state m WHERE m.locked=1 AND m.month BETWEEN substr(v.starts,1,7) AND substr(v.ends,1,7))
      AND NOT EXISTS(SELECT 1 FROM payroll_payments p WHERE p.employee_id=v.employee_id AND p.salary_at IS NOT NULL AND p.month BETWEEN substr(v.starts,1,7) AND substr(v.ends,1,7))
      AND (? NOT IN ('approved','requested') OR (EXISTS(SELECT 1 FROM employees e WHERE e.id=v.employee_id AND e.active=1)
      AND NOT EXISTS(SELECT 1 FROM vacations other WHERE other.employee_id=v.employee_id AND other.id<>v.id AND other.status IN ('approved','requested') AND other.starts<=v.ends AND other.ends>=v.starts)))
    RETURNING id`).bind(input.status,Date.now(),user.id,cleanNote(input.note,300),id,input.expectedStatus,user.id,...scope.args,input.status).first();
  if(!row)throw new RequestError(409,'Статус изменился, период связан с документом или переносом, пересекается с другим отпуском либо затрагивает закрытый табель или выплату.');
  return {ok:true};
}
export async function decideVacation(db,user,id,input) {
  if(!canApproveVacation(user))throw new RequestError(403,'Отпуск согласует руководитель подразделения.');
  const scope=vacationApprovalScope(user,'v.employee_id');
  if(!user.owner&&!await db.prepare(`SELECT 1 FROM vacations v WHERE v.id=? AND ${scope.sql}`).bind(id,...scope.args).first())throw new RequestError(403,'Заявка другого подразделения недоступна.');
  if(input.expectedStatus!==undefined){
    if(input.expectedStatus==='requested'&&['approved','declined'].includes(input.status)) { /* existing approval workflow, including transfers */ }
    else return changeRegisterVacationStatus(db,user,id,input);
  }
  const row=await vacationDecisionStatement(db,user,id,input).first();
  if(!row)throw new RequestError(409,'Заявка недоступна, пересекается с графиком или затрагивает закрытый табель или выплату.');
  return {ok:true};
}
export function documentVacationDecision(db,user,id,input,guard){return vacationDecisionStatement(db,user,id,input,guard);}
