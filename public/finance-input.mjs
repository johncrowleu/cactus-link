import {arithmetic} from './arithmetic.mjs';

// Amounts are validated in kopecks before sending an API request.
export function moneyInput(raw) {
  const result = arithmetic(raw);
  const cents = result?.scaled(2);
  return Number.isSafeInteger(cents) && cents >= 0 && cents <= 1e12 ? cents : null;
}

export function workMinutes(raw) {
  const value = String(raw ?? '').trim();
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(value);
  if (clock) {
    const minutes = Number(clock[1])*60 + Number(clock[2]);
    return minutes <= 1440 ? minutes : null;
  }
  const result = arithmetic(value);
  if (!result || result.value < 0 || result.value > 24) return null;
  return Math.round(result.value * 60);
}

export function timesheetCell(id,day,raw,shiftMinutes=480){
  const value=raw.trim(),mark=value.toUpperCase();
  if(['Р','R'].includes(mark))return {id,day,mark:'',minutes:shiftMinutes};
  if(mark==='V')return {id,day,mark:'',minutes:0};
  if(mark==='В')return {id,day,mark:'',minutes:0};
  if(['Б','К','О'].includes(mark))return {id,day,mark,minutes:0};
  if(!value)return {id,day,mark:'',minutes:0,remove:true};
  const minutes=workMinutes(value);
  return minutes===null?null:{id,day,mark:'',minutes};
}

// Empty weekends are a calendar suggestion, not a confirmed attendance record.
export function calendarDayOff(day,calendar){
  const norm=calendar?.days?.find(d=>d.day===day)?.minutes;
  if(Number.isFinite(norm))return norm===0;
  return [0,6].includes(new Date(day+'T00:00:00Z').getUTCDay());
}
// Distinguish non-working weekdays from ordinary weekends; never override the payroll calendar.
export function calendarDayKind(day,calendar){
  const weekday=new Date(day+'T00:00:00Z').getUTCDay();
  if(calendarDayOff(day,calendar))return calendar?.days?.find(d=>d.day===day)?.cyclic||[0,6].includes(weekday)?'weekend':'holiday';
  return calendar?.days?.find(d=>d.day===day)?.minutes===420?'short':'work';
}
export function timeGridShortcut(key,shiftMinutes=480){
  const value=String(key).toUpperCase();
  return ['В','V'].includes(value)?'В':['Р','R'].includes(value)?String(shiftMinutes/60):null;
}
export function timeGridTarget(people,dates,id,day,dx,dy,available){
  let x=dates.indexOf(day),y=people.findIndex(person=>person.id===id);
  if(x<0||y<0||(!dx&&!dy))return null;
  while(true){x+=dx;y+=dy;if(x<0||x>=dates.length||y<0||y>=people.length)return null;
    const target={id:people[y].id,day:dates[x]};if(available(target))return target;
  }
}
