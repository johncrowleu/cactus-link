import {employeeNormSql} from './department-schedule.mjs';
import {productionCalendar} from './production-calendar.mjs';
export const plannedWorkdays=month=>productionCalendar(month).plannedDays;
// Approved vacations override manual work entries, including after a vacation transfer.
export function payrollTimeSummary(employee='?',month='?') {
  return `WITH RECURSIVE period(employee,month) AS (SELECT ${employee},${month}),
  days(day) AS (
    SELECT month||'-01' FROM period
    UNION ALL SELECT date(day,'+1 day') FROM days,period WHERE date(day,'+1 day')<date(month||'-01','+1 month')
  ), daily AS (
    SELECT d.day,coalesce(t.minutes,0) minutes,coalesce(t.mark,'') mark,
      ${employeeNormSql('p.employee','d.day')} norm,
      EXISTS(SELECT 1 FROM vacations v WHERE v.employee_id=p.employee AND v.status='approved' AND d.day BETWEEN v.starts AND v.ends) vacation
    FROM days d CROSS JOIN period p LEFT JOIN time_entries t ON t.employee_id=p.employee AND t.day=d.day
  )
  SELECT coalesce(sum(CASE WHEN vacation=0 AND mark='' THEN minutes ELSE 0 END),0) minutes,
    coalesce(sum(CASE WHEN (vacation=1 OR mark IN ('ОТ','К')) AND norm>0 THEN 1 ELSE 0 END),0) credited_days,
    coalesce(sum(CASE WHEN vacation=1 OR mark IN ('ОТ','К') THEN norm ELSE 0 END),0) credited_minutes,
    coalesce(sum(CASE WHEN norm>0 THEN 1 ELSE 0 END),0) planned_days,
    coalesce(sum(norm),0) planned_minutes
  FROM daily`;
}
