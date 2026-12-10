import {calendarMinutesSql,productionCalendar} from './production-calendar.mjs';
import {RequestError} from '../core/http.mjs';
export function normalizeSchedule(input){
 const work=Number(input.workDays),rest=Number(input.restDays),hours=Number(input.shiftHours),minutes=Math.round(hours*60),day=input.effectiveDay;
 if([input.workDays,input.restDays,input.shiftHours].some(x=>x==null||typeof x==='boolean'||String(x).trim()==='')||!Number.isInteger(work)||work<1||work>366||!Number.isInteger(rest)||rest<0||rest>366||!Number.isFinite(hours)||hours<=0||hours>24||minutes<1||typeof day!=='string'||!/^20\d\d-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)throw new RequestError(422,'Проверь рабочие и выходные дни, часы смены и дату начала.');
 return {work_days:work,rest_days:rest,shift_minutes:minutes,effective_day:day};
}
// 5/2 uses the federal calendar; other cycles start with a working day.
export function scheduleDayMinutes(day,base,history=[]){
 const s=history.find(x=>x.effective_day<=day);
 if(!s)return base;
 if(s.work_days===5&&s.rest_days===2)return base? s.shift_minutes:0;
 const elapsed=Math.round((Date.parse(day)-Date.parse(s.effective_day))/86400000);
 return elapsed%(s.work_days+s.rest_days)<s.work_days?s.shift_minutes:0;
}
export function scheduleCalendar(month,history=[]){
 const c=productionCalendar(month),ordered=[...history].sort((a,b)=>b.effective_day.localeCompare(a.effective_day));
 const days=c.days.map(d=>{const active=ordered.find(s=>s.effective_day<=d.day);return {...d,minutes:scheduleDayMinutes(d.day,d.minutes,ordered),shiftMinutes:active?.shift_minutes??480,...(active&&(active.work_days!==5||active.rest_days!==2)?{cyclic:true}:{})};});
 return {...c,days,plannedDays:days.filter(d=>d.minutes>0).length,plannedMinutes:days.reduce((n,d)=>n+d.minutes,0)};
}
export function employeeNormSql(employee,day){
 const base=calendarMinutesSql(day);
 const dept=`(CASE WHEN EXISTS(SELECT 1 FROM employee_schedule_months sm WHERE sm.employee_id=${employee} AND sm.month=substr(${day},1,7)) THEN (SELECT sm.department_id FROM employee_schedule_months sm WHERE sm.employee_id=${employee} AND sm.month=substr(${day},1,7)) ELSE (SELECT se.department_id FROM employees se WHERE se.id=${employee}) END)`;
 return `coalesce((SELECT CASE WHEN s.work_days=5 AND s.rest_days=2 THEN CASE WHEN ${base}>0 THEN s.shift_minutes ELSE 0 END WHEN CAST(julianday(${day})-julianday(s.effective_day) AS INTEGER) % (s.work_days+s.rest_days)<s.work_days THEN s.shift_minutes ELSE 0 END FROM department_schedules s WHERE s.department_id=${dept} AND s.effective_day<=${day} ORDER BY s.effective_day DESC LIMIT 1),${base})`;
}
