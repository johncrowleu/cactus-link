// Read-only management analytics. Every query has its own existing permission scope;
// no union of salary, time and task privileges. Never return raw calculations or payloads.
import {employeeScope,combinedScope,enabled,feature,financialDynamicScope,employmentScope} from './access-policy.mjs';
import {visibleTasks} from './corporate.mjs';
import {taskDay} from './task-planning.mjs';
import {RequestError} from './core/http.mjs';
export const analyticsAllowed=u=>!!(u&&(u.owner||u.role==='manager'||u.roleKey==='deputy')&&feature(u,'reports.read'));
const validMonth=m=>typeof m==='string'&&/^20\d\d-(0[1-9]|1[0-2])$/.test(m);
function shiftMonth(m,delta){const [y,n]=m.split('-').map(Number);return new Date(Date.UTC(y,n-1+delta,1)).toISOString().slice(0,7);}
const bounds=m=>[m+'-01',shiftMonth(m,1)+'-01'];
const utcStart=m=>new Date(Date.parse(m+'-01T00:00:00+10:00')).toISOString();
const dept=`CASE WHEN e.department_id IS NOT NULL THEN 'id:'||e.department_id WHEN trim(e.department)<>'' THEN 'text:'||e.department ELSE 'none' END`;
const deptName=`coalesce(d.name,nullif(trim(e.department),''),'Без отдела')`;
const employee=`e.id employee,e.display_name name,${dept} departmentKey,${deptName} department`;
const joinEmployee=(alias,col)=>`JOIN employees e ON e.id=${alias}.${col} LEFT JOIN departments d ON d.id=e.department_id`;
const fields={salary:['accrued','people'],payments:['paid','adjustment','advance','salary','closed','plans'],time:['minutes','shifts','people'],tasks:['total','done','overdue','open','cancelled','review'],kpi:['earned','metrics','targets','achieved'],revisions:['revisions','closed','sheets','done','count','check','arb','verified','plus','minus'],rounds:['sheets','positions','units','verified','errors']};
const zero=kind=>Object.fromEntries(fields[kind].map(k=>[k,0]));
function normalized(kind,row){return Object.fromEntries(fields[kind].map(k=>{const v=Number(row[k]??0);if(!Number.isSafeInteger(v))throw Error('Invalid analytics integer');return [k,v];}));}
function append(kind,out,row){const v=normalized(kind,row);for(const k of fields[kind]){out[k]+=v[k];if(!Number.isSafeInteger(out[k]))throw Error('Analytics integer overflow');}}
// Return only aggregate values, with one row per person (or revision warehouse) in a period.
// Grouping by current department is explicitly labelled in the view; no historical org chart exists.
function pack(kind,rows,month,compare){const summary={[month]:zero(kind),[compare]:zero(kind)};for(const r of rows)append(kind,summary[r.period],r);return {summary,rows};}
export async function analyticsOverview(db,u,params,now=Date.now()){
 if(!analyticsAllowed(u))throw new RequestError(403,'Нет доступа к аналитике руководителя.');
 const today=taskDay(now),month=params.get('month')??today.slice(0,7),compare=params.get('compare')??(validMonth(month)?shiftMonth(month,-1):'');
 if(!validMonth(month)||!validMonth(compare)||month===compare)throw new RequestError(422,'Выбери два разных месяца с 2000 по 2099 год.');
 const pair=[month,compare],queries=[],scope=k=>employeeScope(u,k,'e.id');
 const add=(key,sql,args)=>queries.push({key,sql,args});
 if(enabled(u,'salary.read')){const s=financialDynamicScope(u,['salary.read'],'e.id','h.month');add('salary',`SELECT h.month period,${employee},h.cents accrued,1 people FROM salary_history h ${joinEmployee('h','employee_id')} WHERE h.month IN (?,?) AND ${s.sql}`,[...pair,...s.args]);
 const k=financialDynamicScope(u,['salary.read'],'e.id','c.month');add('kpi',`SELECT c.month period,${employee},CAST(json_extract(m.value,'$.name') AS TEXT) metric,coalesce(json_extract(m.value,'$.unit'),'') unit,json_extract(m.value,'$.mode') mode,max(json_extract(m.value,'$.actual')) actual,max(CASE WHEN json_extract(m.value,'$.mode') IN ('ratio','threshold') AND json_extract(m.value,'$.target')>0 THEN json_extract(m.value,'$.target') END) target,count(*) metrics,sum(CAST(json_extract(m.value,'$.earned') AS INTEGER)) earned,sum(CASE WHEN json_extract(m.value,'$.mode') IN ('ratio','threshold') AND json_extract(m.value,'$.target')>0 THEN 1 ELSE 0 END) targets,sum(CASE WHEN json_extract(m.value,'$.mode') IN ('ratio','threshold') AND json_extract(m.value,'$.target')>0 AND json_extract(m.value,'$.actual')>=json_extract(m.value,'$.target') THEN 1 ELSE 0 END) achieved FROM payroll_calculations c ${joinEmployee('c','employee_id')},json_each(c.calculation,'$.metrics') m WHERE c.month IN (?,?) AND ${k.sql} GROUP BY c.month,e.id,metric,unit,mode`,[...pair,...k.args]);}
 if(enabled(u,'payments.read')||enabled(u,'payments.write')){const s=financialDynamicScope(u,['payments.read','payments.write'],'e.id','a.month');add('payments',`WITH amounts AS (SELECT employee_id,month,CASE WHEN advance_at IS NOT NULL THEN advance_cash+advance_bank ELSE 0 END advance,CASE WHEN salary_at IS NOT NULL THEN salary_cash+salary_bank ELSE 0 END salary,0 adjustment,salary_at IS NOT NULL closed,1 plans FROM payroll_payments WHERE month IN (?,?) UNION ALL SELECT employee_id,month,0,0,cents,0,0 FROM payroll_adjustments WHERE month IN (?,?)) SELECT a.month period,${employee},sum(a.advance+a.salary+a.adjustment) paid,sum(a.advance) advance,sum(a.salary) salary,sum(a.adjustment) adjustment,sum(a.closed) closed,sum(a.plans) plans FROM amounts a ${joinEmployee('a','employee_id')} WHERE ${s.sql} GROUP BY a.month,e.id`,[...pair,...pair,...s.args]);}
 if(enabled(u,'time.read')){const s=u.roleKey==='manager'&&Array.isArray(u.managedDepartments)?employmentScope(u,'time.read','e.id','t.day'):scope('time.read'),[a,b]=bounds(month),[c,d]=bounds(compare);add('time',`SELECT substr(t.day,1,7) period,${employee},sum(t.minutes) minutes,sum(t.minutes>0) shifts,1 people FROM time_entries t ${joinEmployee('t','employee_id')} WHERE ((t.day>=? AND t.day<?) OR (t.day>=? AND t.day<?)) AND ${s.sql} AND t.mark='' AND NOT EXISTS(SELECT 1 FROM vacations v WHERE v.employee_id=t.employee_id AND v.status='approved' AND t.day BETWEEN v.starts AND v.ends) GROUP BY period,e.id`,[a,b,c,d,...s.args]);}
 if(u.canTasks&&enabled(u,'tasks.scope')){const v=visibleTasks(u),s=scope('tasks.scope'),[a,b]=bounds(month),[c,d]=bounds(compare);add('tasks',`SELECT substr(company_tasks.due,1,7) period,${employee},count(*) total,sum(status='Готово') done,sum(status NOT IN ('Готово','Отменена') AND due<?) overdue,sum(status NOT IN ('Готово','Отменена')) open,sum(status='Отменена') cancelled,sum(status='На проверке') review FROM company_tasks ${joinEmployee('company_tasks','assignee_id')} WHERE (${v.condition}) AND ${s.sql} AND ((due>=? AND due<?) OR (due>=? AND due<?)) GROUP BY period,e.id`,[today,...v.bindings,...s.args,a,b,c,d]);}
 if(u.owner||u.role==='manager'){
 const dates=[utcStart(month),utcStart(shiftMonth(month,1)),utcStart(compare),utcStart(shiftMonth(compare,1))];
 const range=`((r.created>=? AND r.created<?) OR (r.created>=? AND r.created<?))`,allowed=`(?=1 OR r.warehouse IN (SELECT value FROM json_each(?))) AND NOT EXISTS(SELECT 1 FROM revision_registry x WHERE x.revision_id=r.id AND x.visibility='trashed')`;
 const rights=[+!!u.owner,JSON.stringify(u.revisionWarehouses??[])];
 add('revisions',`WITH rev AS (SELECT r.id,substr(datetime(r.created,'+10 hours'),1,7) period,r.warehouse department,r.state FROM revisions r WHERE ${range} AND ${allowed}), totals AS (SELECT r.id,r.period,r.department,r.state,count(s.id) sheets,sum(CASE WHEN s.stage='done' THEN 1 ELSE 0 END) done,sum(CASE WHEN s.stage='count' THEN 1 ELSE 0 END) count,sum(CASE WHEN s.stage='check' THEN 1 ELSE 0 END) "check",sum(CASE WHEN s.stage='arb' THEN 1 ELSE 0 END) arb,count(f.section_id) verified,coalesce(sum(f.plus_units),0) plus,coalesce(sum(f.minus_units),0) minus FROM rev r LEFT JOIN sections s ON s.revision_id=r.id LEFT JOIN revision_final_metrics f ON f.section_id=s.id GROUP BY r.id) SELECT period,'warehouse:'||department departmentKey,department,count(*) revisions,sum(state='closed') closed,sum(sheets) sheets,sum(done) done,sum(count) count,sum("check") "check",sum(arb) arb,sum(verified) verified,sum(plus) plus,sum(minus) minus FROM totals GROUP BY period,department`,[...dates,...rights]);
 // Round statistics reflect actual stored submitter, not the current sheet assignee.
 // Only verifiable first/second rounds contribute to accuracy counts.
 add('rounds',`SELECT substr(datetime(r.created,'+10 hours'),1,7) period,${employee},m.slot,count(*) sheets,sum(m.positions) positions,sum(m.units) units,sum(CASE WHEN m.slot IN ('first','second') AND f.section_id IS NOT NULL THEN f.positions ELSE 0 END) verified,sum(CASE WHEN m.slot='first' THEN coalesce(f.first_errors,0) WHEN m.slot='second' THEN coalesce(f.second_errors,0) ELSE 0 END) errors FROM revision_round_metrics m JOIN sections s ON s.id=m.section_id JOIN revisions r ON r.id=s.revision_id ${joinEmployee('m','employee')} LEFT JOIN revision_final_metrics f ON f.section_id=s.id WHERE ${range} AND ${allowed} GROUP BY period,e.id,m.slot`,[...dates,...rights]);
 }
 const result={month,compare,today,generatedAt:now,sections:{}};
 // Independent statements: a failed section is not silently treated as zero.
 const data=await Promise.allSettled(queries.map(async ({sql,args})=>(await db.prepare(sql).bind(...args).all()).results));
 for(let i=0;i<queries.length;i++){const {key}=queries[i],r=data[i];try{if(r.status!=='fulfilled')throw r.reason;result.sections[key]=pack(key,r.value,month,compare);}catch(e){console.warn('CACTUS analytics section unavailable',key,e?.message);result.sections[key]={unavailable:true};}}
 return result;
}
