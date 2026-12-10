import {RequestError} from './core/http.mjs';
const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
export function validateTimeVersion(value){
 if(!Number.isSafeInteger(value)||value<0||value>=Number.MAX_SAFE_INTEGER-1)throw new RequestError(422,'Некорректная версия ячейки. Обнови табель.');
 return value;
}
// D1 executes batch transactionally. The same immutable input is used by all statements.
// Only a matching revision may write; a retry of the immediately preceding result is a no-op.
export async function guardedTime(db,{id,day,minutes,mark,remove,version,note},access={sql:'1',args:[]}){
 validateTimeVersion(version);
 const input=JSON.stringify({id,day,minutes,mark,remove:!!remove,version,note:note??null});
 const cte=`WITH i AS (SELECT json_extract(value,'$.id') id,json_extract(value,'$.day') day,json_extract(value,'$.minutes') minutes,json_extract(value,'$.mark') mark,json_extract(value,'$.remove') removal,json_extract(value,'$.version') expected,json_extract(value,'$.note') note FROM json_each(json_array(json(?)))),
 s AS (SELECT i.*, coalesce(v.version,0) current_version, CASE WHEN i.removal=1 THEN t.employee_id IS NULL ELSE t.employee_id IS NOT NULL AND t.minutes=i.minutes AND t.mark=i.mark AND (i.note IS NULL OR t.note=i.note) END same_value
 FROM i LEFT JOIN time_cell_versions v ON v.employee_id=i.id AND v.day=i.day LEFT JOIN time_entries t ON t.employee_id=i.id AND t.day=i.day),
 eligible AS (SELECT * FROM s WHERE EXISTS(SELECT 1 FROM employees e WHERE e.id=s.id AND e.active=1)
 AND EXISTS(SELECT 1 FROM employee_department_periods p WHERE p.employee_id=s.id AND p.starts<=s.day AND coalesce(p.ends,'9999-12-31')>s.day)
 AND ${access.sql}
 AND NOT EXISTS(SELECT 1 FROM time_month_state m WHERE m.month=substr(s.day,1,7) AND m.locked=1)
 AND NOT EXISTS(SELECT 1 FROM vacations v WHERE v.employee_id=s.id AND v.status='approved' AND s.day BETWEEN v.starts AND v.ends)
 AND NOT EXISTS(SELECT 1 FROM time_entries t WHERE t.employee_id=s.id AND t.day=s.day AND t.mark='ОТ')
 AND NOT EXISTS(SELECT 1 FROM payroll_payments p WHERE p.employee_id=s.id AND p.month=substr(s.day,1,7) AND p.salary_at IS NOT NULL))`;
 const [valid,,,final]=await db.batch([
 q(db,`${cte} SELECT 1 allowed FROM eligible WHERE current_version=expected OR (current_version=expected+1 AND same_value)`,input,...access.args),
 q(db,`${cte} DELETE FROM time_entries WHERE EXISTS(SELECT 1 FROM eligible e WHERE e.id=time_entries.employee_id AND e.day=time_entries.day AND e.removal=1 AND e.current_version=e.expected AND NOT e.same_value)`,input,...access.args),
 q(db,`${cte} INSERT INTO time_entries(employee_id,day,minutes,note,mark) SELECT id,day,minutes,coalesce(note,''),mark FROM eligible WHERE removal=0 AND current_version=expected AND NOT same_value
 ON CONFLICT(employee_id,day) DO UPDATE SET minutes=excluded.minutes,mark=excluded.mark,note=coalesce((SELECT note FROM i),CASE WHEN time_entries.note='Учебная запись' THEN '' ELSE time_entries.note END)`,input,...access.args),
 q(db,`${cte} SELECT current_version AS version FROM eligible WHERE same_value AND current_version IN (expected,expected+1)`,input,...access.args)
 ]);
 if(!valid.results.length||!final.results.length)throw new RequestError(409,'Ячейка изменилась, месяц закрыт или редактирование недоступно. Обнови табель и проверь значение.');
 return {ok:true,count:1,version:final.results[0].version};
}
