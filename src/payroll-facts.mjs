import {boundKey,UNBOUND} from './domain/transport-motivation.mjs';
import {employeeScope,enabled,requireEmployees,requireFinancialMonth} from './access-policy.mjs';
import {RequestError} from './core/http.mjs';
import {factFields} from '../public/payroll-fact-model.mjs';
const fail=(s,m)=>{throw new RequestError(s,m)};
const q=(db,sql,...a)=>db.prepare(sql).bind(...a);
const version=v=>v===null||Number.isSafeInteger(v)&&v>=0;
export async function saveMonthFacts(db,u,month,input){
 if(!enabled(u,'payroll.manage'))fail(403,'Нет доступа к расчёту зарплаты.');
 if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>500)fail(422,'Укажи от 1 до 500 сотрудников.');
 const rows=input.rows,ids=rows.map(r=>r?.id);
 if(ids.some(id=>typeof id!=='string'||!id.length||id.length>128)||new Set(ids).size!==ids.length)fail(422,'Проверь сотрудников.');
 await requireEmployees(db,u,'payroll.manage',ids);await requireFinancialMonth(db,u,['payroll.manage'],ids,month);
 const scope=employeeScope(u,'payroll.manage','e.id');
 const current=(await q(db,`SELECT e.id,e.active,p.config,p.updated_at AS motivation_version,f.facts,f.updated_at AS version, pp.salary_at,(SELECT fact_key FROM transport_vehicles WHERE employee_id=e.id AND active_from<=?) AS transport_key,(SELECT json_group_array(DISTINCT s.fact_key) FROM transport_shifts s WHERE s.employee_id=e.id AND substr(s.day,1,7)=? AND s.ended_at IS NOT NULL) AS month_keys FROM employees e LEFT JOIN payroll_motivations p ON p.employee_id=e.id LEFT JOIN payroll_month_facts f ON f.employee_id=e.id AND f.month=? LEFT JOIN payroll_payments pp ON pp.employee_id=e.id AND pp.month=? WHERE e.id IN (SELECT value FROM json_each(?)) AND ${scope.sql}`,month,month,month,month,JSON.stringify(ids),...scope.args).all()).results;
 const map=new Map(current.map(r=>[r.id,r]));
 const incoming=rows.map(r=>{
   const old=map.get(r.id);if(!old?.active||!old.config)fail(422,'Сотрудник неактивен или нет мотивации.');if(old.salary_at!=null)fail(409,'Зарплата уже выдана. Показатели закрыты.');
   if(!version(r.version)||r.version!==(old.version??null)||r.motivationVersion!==old.motivation_version)fail(409,'Показатели или мотивация изменились. Обнови страницу.');
   if(!Array.isArray(r.changes)||!r.changes.length||r.changes.length>64)fail(422,'Проверь список показателей.');
   const allowed=new Map(factFields(JSON.parse(old.config),month).map(f=>[f.key,f])),facts=old.facts?JSON.parse(old.facts):{},seen=new Set();
   for(const entry of r.changes){
     const field=allowed.get(entry?.key);if(!field||seen.has(entry.key))fail(422,'Показатель не предусмотрен текущей мотивацией.');seen.add(entry.key);
     const {value,comment,scope}=entry;
     if((facts[entry.key]?.source==='transport'||entry.key===boundKey(old.transport_key?old:null,JSON.parse(old.config)))&&(value!==null||facts[entry.key]?.source==='transport'))fail(409,'Рабочий пробег заполняется автоматически из раздела «Транспорт».');
     if(value!==null&&(typeof value!=='number'||!Number.isFinite(value)||value<0||value>field.max))fail(422,'Проверь значение: '+field.name);
     if(typeof comment!=='string'||comment.length>500||/[\u0000-\u001f]/.test(comment)||!['shared','individual'].includes(scope))fail(422,'Проверь комментарий и тип показателя.');
     facts[entry.key]={value,comment:comment.trim(),scope};
   }
   return {id:r.id,version:r.version,motivationVersion:r.motivationVersion,facts,stamp:Math.max(Date.now(),(old.version??0)+1)};
 });
 // Guard all recipients in the same statement. No partial group update if any source changed or became paid.
 const saved=await q(db,`WITH incoming AS (SELECT value v FROM json_each(?))
 INSERT INTO payroll_month_facts(employee_id,month,facts,updated_at,updated_by)
 SELECT json_extract(v,'$.id'),?,json_extract(v,'$.facts'),json_extract(v,'$.stamp'),? FROM incoming
 WHERE NOT EXISTS(SELECT 1 FROM incoming i WHERE
  NOT EXISTS(SELECT 1 FROM employees e JOIN payroll_motivations p ON p.employee_id=e.id WHERE e.id=json_extract(i.v,'$.id') AND e.active=1 AND p.updated_at=json_extract(i.v,'$.motivationVersion') AND ${scope.sql})
  OR (SELECT updated_at FROM payroll_month_facts f WHERE f.employee_id=json_extract(i.v,'$.id') AND f.month=?) IS NOT json_extract(i.v,'$.version')
  OR EXISTS(SELECT 1 FROM payroll_payments pp WHERE pp.employee_id=json_extract(i.v,'$.id') AND pp.month=? AND pp.salary_at IS NOT NULL))
 ON CONFLICT(employee_id,month) DO UPDATE SET facts=excluded.facts,updated_at=excluded.updated_at,updated_by=excluded.updated_by RETURNING employee_id,updated_at`,JSON.stringify(incoming),month,u.id,...scope.args,month,month).all();
 if(saved.results.length!==incoming.length)fail(409,'Данные изменились во время сохранения. Обнови страницу.');
 return {count:saved.results.length,rows:saved.results};
}
