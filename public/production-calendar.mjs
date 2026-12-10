// Russian federal holiday/transfer dates; CACTUS payroll policy assigns 480 minutes to every working day.
// This internal calculation norm is not a statement of statutory working-time requirements.
// Sources: Government decrees 24.09.2025 No. 1466 and 17.09.2026 No. 1187;
// https://www.consultant.ru/law/ref/calendar/proizvodstvennye/2026/
// https://www.consultant.ru/law/ref/calendar/proizvodstvennye/2027/
const years = Object.freeze({
  2026:{off:['01-01','01-02','01-03','01-04','01-05','01-06','01-07','01-08','01-09','02-23','03-08','03-09','05-01','05-09','05-11','06-12','11-04','12-31'],work:[]},
  2027:{off:['01-01','01-02','01-03','01-04','01-05','01-06','01-07','01-08','02-22','02-23','03-08','05-01','05-03','05-09','05-10','06-12','06-14','11-04','11-05','12-31'],work:['02-20']}
});
const dates = kind => Object.entries(years).flatMap(([year,row])=>row[kind].map(day=>year+'-'+day));
const off=new Set(dates('off')),work=new Set(dates('work'));
export const verifiedCalendar = month => Object.hasOwn(years,month.slice(0,4));
export function dayMinutes(day) {
  if(off.has(day))return 0;
  const weekday=new Date(day+'T00:00:00Z').getUTCDay();
  if(!work.has(day)&&(weekday===0||weekday===6))return 0;
  return 480;
}
export function productionCalendar(month) {
  const [year,m]=month.split('-').map(Number);
  const count=new Date(Date.UTC(year,m,0)).getUTCDate();
  const days=Array.from({length:count},(_,i)=>({day:month+'-'+String(i+1).padStart(2,'0'),minutes:dayMinutes(month+'-'+String(i+1).padStart(2,'0'))}));
  return {month,verified:verifiedCalendar(month),source:verifiedCalendar(month)?'RU-federal-dates-cactus-8h-'+year:'weekday-fallback',plannedDays:days.filter(d=>d.minutes>0).length,plannedMinutes:days.reduce((sum,d)=>sum+d.minutes,0),days};
}
// SQL uses the exact same exception lists as the browser-facing calendar.
export function calendarMinutesSql(day) {
  const list=kind=>dates(kind).map(d=>"'"+d+"'").join(',');
  return `(CASE WHEN ${day} IN (${list('off')}) THEN 0 WHEN ${day} NOT IN (${list('work')}) AND strftime('%w',${day}) IN ('0','6') THEN 0 ELSE 480 END)`;
}
