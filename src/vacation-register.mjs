import {employeeScope} from './access-policy.mjs';
import {canApproveVacation,vacationApprovalScope} from './hr.mjs';
import {RequestError} from './core/http.mjs';

const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
const yearOf=value=>{const year=Number(value);if(!Number.isInteger(year)||year<2000||year>2100)throw new RequestError(422,'Выбери год от 2000 до 2100.');return year;};
const days=(a,b)=>Math.floor((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000)+1;
const localDay=time=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Vladivostok'}).format(new Date(time));

export async function vacationRegister(db,u,input){
 const year=yearOf(input),read=employeeScope(u,'vacation.read','e.id'),approve=vacationApprovalScope(u,'e.id'),scope=canApproveVacation(u)?{sql:`(${read.sql} OR ${approve.sql})`,args:[...read.args,...approve.args]}:read,from=year+'-01-01',until=year+'-12-31';
 const [people,periods,entitlements,history,years]=await db.batch([
  q(db,`SELECT e.id,e.display_name name,e.department,e.department_id,e.position_genitive position,e.active FROM employees e WHERE ${scope.sql} ORDER BY e.department,e.display_name,e.id`,...scope.args),
  q(db,`SELECT v.*, CASE WHEN v.employee_id<>? AND (${approve.sql}) AND v.source_id IS NULL AND NOT EXISTS(SELECT 1 FROM vacations child WHERE child.source_id=v.id) AND NOT EXISTS(SELECT 1 FROM hr_document_cases d WHERE d.vacation_id=v.id) THEN 1 ELSE 0 END can_change_status, CASE WHEN v.employee_id<>? AND (${approve.sql}) THEN 1 ELSE 0 END can_decide FROM vacations v JOIN employees e ON e.id=v.employee_id WHERE ${scope.sql} AND v.starts<=? AND v.ends>=? ORDER BY v.starts,v.employee_id`,u.id,...approve.args,u.id,...approve.args,...scope.args,until,from),
  q(db,`SELECT t.employee_id,t.year,t.days,t.updated_at FROM vacation_entitlements t JOIN employees e ON e.id=t.employee_id WHERE t.year=? AND ${scope.sql}`,year,...scope.args),
  q(db,`SELECT h.id,h.vacation_id,h.employee_id,h.actor_id,h.action,h.starts,h.ends,h.planned_starts,h.planned_ends,h.status,h.created_at,e.display_name actor_name FROM vacation_history h LEFT JOIN employees e ON e.id=h.actor_id WHERE h.employee_id IN (SELECT e.id FROM employees e WHERE ${scope.sql}) AND (substr(h.starts,1,4)=? OR substr(h.ends,1,4)=? OR EXISTS(SELECT 1 FROM vacations v WHERE v.id=h.vacation_id AND v.starts<=? AND v.ends>=?)) ORDER BY h.created_at DESC LIMIT 1000`,...scope.args,String(year),String(year),until,from),
  q(db,`SELECT DISTINCT CAST(substr(value,1,4) AS INTEGER) year FROM (SELECT starts value FROM vacations UNION ALL SELECT ends FROM vacations UNION ALL SELECT planned_starts FROM vacations WHERE planned_starts IS NOT NULL UNION ALL SELECT planned_ends FROM vacations WHERE planned_starts IS NOT NULL) WHERE value GLOB '[0-9][0-9][0-9][0-9]-*'`)
 ]);
 const allowance=new Map(entitlements.results.map(x=>[x.employee_id,x.days]));
 const rows=people.results.map(person=>{const items=periods.results.filter(v=>v.employee_id===person.id);let used=0;for(const v of items)if(v.status==='approved')used+=days(v.starts<from?from:v.starts,v.ends>until?until:v.ends);const entitled=allowance.get(person.id)??36;return {...person,entitled,used,remaining:entitled-used,periods:items};});
 const availableYears=[...new Set([...years.results.map(x=>x.year).filter(x=>x>=2000&&x<=2100),year])].sort((a,b)=>b-a);
 return {year,rows,history:history.results,canPlan:!!u.canVacationRequest,canApprove:canApproveVacation(u),canEdit:!!u.owner,availableYears};
}

export async function saveVacationEntitlement(db,u,input){
 if(!u.owner)throw new RequestError(403,'Норму отпуска меняет владелец.');const year=yearOf(input.year),employeeId=String(input.employeeId||''),value=Number(input.days);
 if(!/^[a-zA-Z0-9_-]{1,128}$/.test(employeeId)||!Number.isInteger(value)||value<0||value>366)throw new RequestError(422,'Проверь сотрудника и количество дней.');if(!await q(db,'SELECT id FROM employees WHERE id=?',employeeId).first())throw new RequestError(404,'Сотрудник не найден.');
 await q(db,`INSERT INTO vacation_entitlements VALUES(?,?,?,?,?) ON CONFLICT(employee_id,year) DO UPDATE SET days=excluded.days,updated_at=excluded.updated_at,updated_by=excluded.updated_by`,employeeId,year,value,Date.now(),u.id).run();return {ok:true};
}

async function reminderRecipients(db,vacation){
 const ids=new Set([vacation.employee_id]);
 const managers=await q(db,`SELECT DISTINCT e.id FROM employees e JOIN accounts a ON a.employee_id=e.id WHERE e.active=1 AND a.active=1 AND ((e.department_id IS NOT NULL AND e.department_id=(SELECT department_id FROM employees WHERE id=?) AND a.role_key IN('manager','deputy')) OR (a.role_key='owner' AND NOT EXISTS(SELECT 1 FROM employees m JOIN accounts am ON am.employee_id=m.id WHERE m.active=1 AND am.active=1 AND m.department_id=(SELECT department_id FROM employees WHERE id=?) AND am.role_key IN('manager','deputy'))))`,vacation.employee_id,vacation.employee_id).all();
 for(const row of managers.results)ids.add(row.id);return [...ids];
}
export async function enqueueVacationReminders(db,time=Date.now()){
 const day=localDay(time),rows=await q(db,`SELECT * FROM vacations WHERE status='approved' AND starts BETWEEN ? AND date(?,'+14 days')`,day,day).all();let created=0;
 for(const vacation of rows.results)for(const employee of await reminderRecipients(db,vacation)){
  const inserted=await q(db,`INSERT OR IGNORE INTO vacation_reminders VALUES(?,?,'14d',?) RETURNING vacation_id`,vacation.id,employee,time).first();if(!inserted)continue;created++;
  await q(db,`INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created,target_path) VALUES(?,?,'notification',?,?)`,'vac-reminder:'+vacation.id+':'+employee,employee,time,'/#vacation-register?year='+vacation.starts.slice(0,4)+'&vacation='+vacation.id).run();
 }
 return {created};
}
