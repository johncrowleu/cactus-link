import {buildMetricCatalog} from '../motivation-catalog.mjs';
import {bindMotivationAI} from './motivation-ai.mjs?v=26.11.68';
import {bindMotivationExample} from './motivation-example.mjs?v=26.11.68';
import {createPayrollRuleWizard} from '../payroll-rule-wizard.mjs?v=26.11.68';
import {drawMetricReport} from './payroll-metric-report.mjs?v=26.11.31';
import {factKey,factReadiness,isDue,readFact} from '../payroll-fact-model.mjs?v=26.11.24';
import {createFactsPanel,deptKey} from './payroll-facts-panel.mjs?v=26.11.31';
import {builtinPresets,warehouseOperations} from '../payroll-presets.mjs?v=26.11.20';
import {bindPayrollRecords} from './payroll-records.mjs?v=26.11.20';
import {timesheetCell,moneyInput,workMinutes,calendarDayOff,calendarDayKind,timeGridShortcut,timeGridTarget} from '../finance-input.mjs?v=26.11.68';
import {timeJournal,clearTimeJournals} from '../time-journal.mjs?v=26.11.02';
// accounting: isolated view module. All dependencies are supplied by the application shell.
export function createAccountingViews(appContext) {
const timeWrites=new Set(),journals=new Map();
const tabStorage=()=>{try{return globalThis.sessionStorage;}catch{return null;}};
const hasTimesheetWrites=()=>timeWrites.size>0;
async function waitForTimesheetWrites(){
 let successful=true;
 while(timeWrites.size){
   const results=await Promise.all([...timeWrites]);
   if(results.some(result=>!result))successful=false;
 }
 return successful;
}
let payrollDraft=null;
function clearPayrollSession(){payrollDraft=null;timeWrites.clear();for(const j of journals.values())j.close();journals.clear();clearTimeJournals(tabStorage());}
const hasPayrollDraft=()=>!!payrollDraft?.dirty();
const hasTimeRecovery=()=>[...journals.values()].some(j=>j.rows.size>0);
function confirmPayrollNavigation(path){
 return !hasPayrollDraft()||payrollDraft.path===path||confirm('Есть несохранённые изменения в зарплате. Уйти с потерей ввода?');
}

async function hr(ticket,month,transfer=null,employeeId=null){
 const state=month ? await appContext.api('/hr?month='+encodeURIComponent(month)) : appContext.snapshot.hr??await appContext.api('/hr');
 if(ticket!==appContext.viewNo)return;
 const mode=location.hash.slice(1).split('?')[0];
 const title={timesheet:'Табель',vacation:'Отпуска',salary:'Зарплата',hr:'Табель и отпуска',timecalendar:'Табель · календарь'}[mode]||'Табель и отпуска';
 const names=new Map(state.employees.map(e=>[e.id,e.name]));
 const staff=appContext.selectAccess(state,'vacations').filter(e=>e.active);
 const money=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
 const status={requested:'На согласовании',approved:'Согласован',declined:'Отклонён',cancelled:'Отменён'};
 const select=selection=>`<label class="lab">Сотрудник<select name="employeeId" required>${appContext.options(staff.map(e=>[e.id,e.name]),selection)}</select></label>`;
 const timePeople=appContext.selectAccess(state,'time'),current=timePeople.find(e=>e.id===(employeeId??appContext.user.id))??timePeople[0];
 const canEditCurrent=state.canWriteTime&&current&&!state.paidIds?.includes(current.id)&&(!state.access||state.access.writeTime.includes(current.id));
 const personCalendar=state.employeeCalendars?.[current?.id]??state.calendars?.[current?.department_id]??state.calendar;
 const work=state.time.filter(row=>row.employee_id===current?.id);
 const workDays=new Map(work.map(row=>[row.day,row]));
 const versions=new Map((state.timeVersions||[]).filter(row=>row.employee_id===current?.id).map(row=>[row.day,row.version]));
 const off=state.vacations.filter(r=>r.employee_id===current?.id&&r.status==='approved');
 const [year,monthNumber]=state.month.split('-').map(Number);
 const days=new Date(Date.UTC(year,monthNumber,0)).getUTCDate();
 const weekday=new Date(Date.UTC(year,monthNumber-1,1)).getUTCDay();
 const blanks=Array.from({length:(weekday+6)%7},()=>'<span aria-hidden="true"></span>').join('');
 const timeLabel=minutes=>Math.floor(minutes/60)+' ч '+minutes%60+' мин';
 const clock=minutes=>`${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;
 const calendar=Array.from({length:days},(_,i)=>{
   const date=state.month+'-'+String(i+1).padStart(2,'0'),entry=workDays.get(date);
   const holiday=off.some(r=>r.starts<=date&&r.ends>=date)||entry?.mark==='ОТ';
   const value=holiday?'ОТ':entry?.mark||(entry?(entry.minutes===0?'В':clock(entry.minutes)):calendarDayOff(date,personCalendar)?'В':'');
   const label=date+(value?' · '+value:'');
   const text=`<span>${i+1}</span><strong>${appContext.esc(value||'—')}</strong>`;
   return canEditCurrent&&!holiday?`<button class="workday" data-day-off="${value==='В'}" data-day="${date}" aria-label="${label}">${text}</button>`:
     `<span class="workday" data-day-off="${value==='В'}" aria-label="${label}">${text}</span>`;
 }).join('');
 const again=()=>hr(++appContext.viewNo,state.month,null,current?.id);
 appContext.layout(`<h1>${title}</h1>${mode==='timecalendar'?'<div class="row section-links"><a class="btn" href="#timesheet">Общий табель</a></div>':mode==='salary'&&(appContext.user.owner||appContext.user.policy&&appContext.canScope('payroll.manage'))?'<div class="row section-links"><a class="btn primary" href="#payroll">Расчёт зарплаты</a></div>':''}<label class="lab">Месяц<input type="month" id="hrMonth" value="${appContext.esc(state.month)}"></label>
 <section class="panel section" id="hrTime" ${['vacation','salary'].includes(mode)?'hidden':''}><div class="row between"><h2>Табель</h2>${state.canLockTime?`<button id="lockMonth">${state.locked?'Открыть месяц':'Закрыть месяц'}</button>`:''}</div>
 ${timePeople.length>1?`<label class="lab">Сотрудник<select id="timePerson">${appContext.options(timePeople.map(e=>[e.id,e.name]),current?.id)}</select></label>`:''}
 ${current?`<div class="hr-calendar" aria-label="Дни месяца">
   ${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(x=>`<span class="muted">${x}</span>`).join('')}${blanks}${calendar}
 </div><p>За месяц ${timeLabel(work.reduce((total,row)=>total+row.minutes,0))} · норма ${timeLabel(personCalendar?.plannedMinutes??0)}</p>`:''}
 ${canEditCurrent?`<dialog id="timeDialog" class="panel workspace-dialog"><h2>День табеля</h2><form id="timeDay" class="hr-form">
  <p id="timeDate"></p><input type="hidden" name="day">
  <label class="lab">Отметка<select name="mark">${appContext.options([['','Рабочий день · часы'],['В','Выходной'],['Б','Больничный'],['К','Командировка'],['О','Отгул']])}</select></label>
  <div class="row" id="clockInputs">${appContext.field('Часы','name="hours" type="number" min="0" max="24" required value="8"')}
  ${appContext.field('Минуты','name="minutes" type="number" min="0" max="59" required value="0"')}</div>
  ${appContext.field('Примечание','name="note" maxlength="400"')}
  <p id="timeError" role="alert"></p><div class="row"><button type="submit" class="primary">Сохранить</button><button type="button" id="clearDay" title="Удаляет запись и возвращает календарное значение">Сбросить</button><button type="button" id="cancelDay">Отмена</button></div>
 </form></dialog>`:''}</section>
 <section class="panel section" id="hrVacation" ${['timesheet','timecalendar','salary'].includes(mode)?'hidden':''}><h2>Отпуска</h2>
 ${state.canRequest?`<details ${transfer?'open':''}><summary>${transfer?'Перенос отпуска':'Новая заявка'}</summary><form id="vacationRequest" class="hr-form">
  ${transfer?`<p>${appContext.esc(names.get(transfer.employee_id))} · ${appContext.esc(transfer.starts)} — ${appContext.esc(transfer.ends)}</p>`:state.canRequestOthers?select(staff.find(e=>e.id!==appContext.user.id)?.id??appContext.user.id):''}
  <div class="row">${appContext.field('Дата начала','name="starts" type="date" required') }${appContext.field('Дата окончания','name="ends" type="date" required')}</div>
  ${appContext.field('Причина','name="reason" maxlength="300"') }<button type="submit" class="primary">Отправить заявку</button>
  ${transfer?'<button type="button" id="cancelTransfer">Отмена</button>':''}
 </form></details>`:''}
 ${state.vacations.length?state.vacations.map(r=>`<article class="item-card"><strong>${appContext.esc(names.get(r.employee_id))}</strong>
 <p>${appContext.esc(r.starts)} — ${appContext.esc(r.ends)} · ${appContext.esc(status[r.status])}${r.source_id?' · Перенос':''}</p>
 ${r.reason?`<p>${appContext.esc(r.reason)}</p>`:''}${r.decision_note?`<p>${appContext.esc(r.decision_note)}</p>`:''}
 ${state.canRequest&&r.status==='approved'&&(state.canRequestOthers||r.employee_id===appContext.user.id)?`<button data-transfer="${appContext.esc(r.id)}">Перенести</button>`:''}
 ${state.canApprove&&r.status==='requested'&&r.employee_id!==appContext.user.id?`<div class="row hr-actions"><input aria-label="Комментарий к решению" placeholder="Комментарий" maxlength="300">
 <button data-vacation="${appContext.esc(r.id)}" data-decision="approved">Одобрить</button><button data-vacation="${appContext.esc(r.id)}" data-decision="declined">Отклонить</button></div>`:''}
 </article>`).join(''):'<p>Записей за месяц нет.</p>'}</section>
 <section class="panel section" id="hrSalary" ${['timesheet','timecalendar','vacation'].includes(mode)?'hidden':''}><h2>Расчётные листки</h2>
 ${state.salary.length?state.salary.map(r=>`<article class="item-card"><strong>${appContext.esc(names.get(r.employee_id))}</strong><p>${money.format((r.cents+(r.correction_cents||0))/100)}${r.advance_cents==null?'':' · Аванс '+money.format(r.advance_cents/100)}${r.payout_cents==null?'':' · К выплате '+money.format((r.payout_cents+(r.correction_cents||0))/100)}</p><details data-pay-statement="${appContext.esc(r.employee_id)}"><summary>Открыть расчётный листок</summary><div data-record-body></div></details></article>`).join(''):'<p>Начислений за месяц нет.</p>'}</section>`);
 bindPayrollRecords(appContext.root,appContext,state.month);
 const picker=document.getElementById('hrMonth');
 picker.onchange=()=>{if(picker.value)hr(++appContext.viewNo,picker.value).catch(appContext.error);};
 const person=document.getElementById('timePerson');if(person)person.onchange=()=>hr(++appContext.viewNo,state.month,null,person.value).catch(appContext.error);
 const lock=document.getElementById('lockMonth');if(lock)lock.onclick=appContext.run(lock,async()=>{await appContext.api('/hr/lock',{month:state.month,locked:!state.locked});await again();});
 const dialogue=document.getElementById('timeDialog'), clockForm=document.getElementById('timeDay');
 if(dialogue&&clockForm){
   const form=clockForm.elements, problem=document.getElementById('timeError'),remove=document.getElementById('clearDay');
   const clockInputs=document.getElementById('clockInputs');
   form.mark.onchange=()=>{clockInputs.hidden=Boolean(form.mark.value);};
   for(const button of appContext.root.querySelectorAll('[data-day]'))button.onclick=()=>{
     const day=button.dataset.day, value=workDays.get(day);
     form.day.value=day;document.getElementById('timeDate').textContent=day;
     const norm=personCalendar?.days?.find(d=>d.day===day)?.shiftMinutes||personCalendar?.days?.find(d=>d.day===day)?.minutes||personCalendar?.days?.find(d=>d.minutes>0)?.minutes||480;const mins=value?.minutes>0?value.minutes:norm;form.hours.value=Math.floor(mins/60);form.minutes.value=mins%60;
     form.note.value=value?.note??'';form.mark.value=value?.mark||(value?value.minutes===0?'В':'':calendarDayOff(day,personCalendar)?'В':'');problem.textContent='';
     form.mark.onchange();remove.hidden=!value;dialogue.showModal();
   };
   const change=async(remove=false)=>{
     try{
       await appContext.api('/hr/time',{employeeId:current.id,day:form.day.value,note:form.note.value,mark:form.mark.value==='В'?'':form.mark.value,remove,
         minutes:form.mark.value?0:Number(form.hours.value)*60+Number(form.minutes.value),version:versions.get(form.day.value)??0});
       dialogue.close();await again();
     }catch(e){problem.textContent=e.message;}
   };
   clockForm.onsubmit=appContext.run(clockForm.querySelector('[type=submit]'),()=>change());
   remove.onclick=appContext.run(remove,()=>change(true));
   document.getElementById('cancelDay').onclick=()=>dialogue.close();
 }
 appContext.attachForm('vacationRequest',async data=>{await appContext.api('/hr/vacations',{...data,employeeId:transfer?.employee_id??data.employeeId??appContext.user.id,sourceId:transfer?.id});await again();});
 const cancel=document.getElementById('cancelTransfer');if(cancel)cancel.onclick=()=>again().catch(appContext.error);
 for(const b of appContext.root.querySelectorAll('[data-transfer]'))b.onclick=()=>hr(++appContext.viewNo,state.month,state.vacations.find(r=>r.id===b.dataset.transfer)).catch(appContext.error);
 for(const b of appContext.root.querySelectorAll('[data-vacation]'))b.onclick=appContext.run(b,async()=>{await appContext.api('/hr/vacations/'+b.dataset.vacation,{status:b.dataset.decision,note:b.parentElement.querySelector('input').value});await again();});
}

async function summaryView(ticket,month){
 const state=month?await appContext.api('/hr?month='+encodeURIComponent(month)):appContext.snapshot.hr??await appContext.api('/hr');
 if(ticket!==appContext.viewNo)return;
 const money=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
 const rows=appContext.selectAccess(state,'summary').map(e=>{const time=state.time.filter(r=>r.employee_id===e.id),pay=state.salary.find(r=>r.employee_id===e.id),minutes=time.reduce((n,r)=>n+r.minutes,0);return `<tr><td><strong>${appContext.esc(e.name)}</strong><small>${appContext.esc(e.department)}</small></td><td>${!state.access||state.access.time.includes(e.id)?Math.floor(minutes/60)+' ч '+minutes%60+' мин':'—'}</td><td>${!state.access||state.access.time.includes(e.id)?time.filter(r=>r.minutes>0).length:'—'}</td><td>${!state.access||state.access.vacations.includes(e.id)?state.vacations.filter(r=>r.employee_id===e.id&&r.status==='approved').length:'—'}</td><td>${pay?money.format((pay.cents+(pay.correction_cents||0))/100):'—'}</td></tr>`;}).join('');
 appContext.layout(`<div class="page-heading"><h1>Общая сводка</h1></div><section class="panel section"><label class="lab summary-month">Месяц<input type="month" id="summaryMonth" value="${appContext.esc(state.month)}"></label><div class="summary-scroll"><table class="summary-table"><thead><tr><th>Сотрудник</th><th>Рабочее время</th><th>Рабочие дни</th><th>Отпуска в периоде</th><th>Начислено</th></tr></thead><tbody>${rows}</tbody></table></div></section>`);
 document.getElementById('summaryMonth').onchange=e=>{if(e.target.value)summaryView(++appContext.viewNo,e.target.value).catch(appContext.error);};
}

const closingSteps={
 motivation:['Настроить мотивацию','payroll','К мотивации'],
 time:['Табель открыт','timesheet','К табелю'],
 calculate:['Начисление не сохранено','payroll','Рассчитать'],
 recalculate:['Нужен пересчёт','payroll','Пересчитать','Проверь табель и мотивацию. Если данные изменились, сохрани новый расчёт.'],
 distribution:['Распределить выплату','payments','К выплате'],
 advance:['Подтвердить аванс','payments','К выплате','Отметь выдачу аванса. Нулевой аванс тоже нужно подтвердить.'],
 payment:['Подтвердить зарплату','payments','К выплате'],
 paid:['Зарплата выдана','payments','К выплате'],
 calculated:['Начисление готово','payroll','К расчёту'],
 time_locked:['Табель закрыт','timesheet','К табелю'],
 inactive:['Сотрудник неактивен',null,null,'Проверь начисление за этот месяц в истории.']
};

async function monthClosingView(ticket,month=appContext.accountingMonth||appContext.monthNow(),filter='all'){
 const state=await appContext.api('/plus/month-closing?'+new URLSearchParams({month}));
 if(ticket!==appContext.viewNo)return;
 appContext.accountingMonth=state.month;
 const esc=appContext.esc;
 const href=(section,id)=>'#'+section+'?'+new URLSearchParams({month:state.month,...(id?{employee:id}:{})});
 const actions=state.rows.filter(row=>row.needsAction).length,paidCount=state.rows.filter(row=>row.status==='paid').length;
 appContext.layout(appContext.pageTitle('Закрытие месяца')+`<section class="closing-summary" aria-label="Состояние месяца"><div><small>Сотрудников</small><strong>${state.rows.length}</strong></div><div class="${actions?'attention':''}"><small>Требуют действия</small><strong>${actions}</strong></div><div><small>Зарплата выдана</small><strong>${paidCount}</strong></div><div><small>Табель</small><strong>${state.locked?'Закрыт':'Открыт'}</strong></div></section><section class="panel section">
 <div class="row month-closing-controls">
  <label class="lab">Месяц<input id="closingMonth" type="month" value="${esc(state.month)}"></label>
  <label class="lab">Найти сотрудника<input id="closingSearch" type="search" placeholder="Имя или подразделение"></label>
  <div class="closing-filter" role="group" aria-label="Фильтр сотрудников"><button type="button" id="closingAll" aria-pressed="${filter==='all'}">Все · ${state.rows.length}</button><button type="button" id="closingPending" aria-pressed="${filter==='pending'}">Требует действия · ${actions}</button><button type="button" id="closingPaid" aria-pressed="${filter==='paid'}">Выдано · ${paidCount}</button></div>
 </div><p>${state.locked?'Табель закрыт.':'Табель открыт. Проверь его перед окончательным начислением.'}
 ${appContext.canScope('time.write')?`<a href="${esc(href('timesheet'))}">Открыть общий табель</a>`:''}</p>
 <output id="closingCount" class="closing-count" role="status" aria-live="polite"></output><div id="closingRows" aria-live="polite"></div></section>`);
 const search=appContext.$('closingSearch'),pending=appContext.$('closingPending'),paid=appContext.$('closingPaid'),all=appContext.$('closingAll');
 function draw(){
   const term=search.value.trim().toLocaleLowerCase('ru');
   const rows=state.rows.filter(row=>(filter==='all'||filter==='pending'&&row.needsAction||filter==='paid'&&row.status==='paid')&&
     [row.name,row.department].join(' ').toLocaleLowerCase('ru').includes(term));
   appContext.$('closingCount').textContent=rows.length===state.rows.length?'Показаны все сотрудники · '+rows.length:'Показано '+rows.length+' из '+state.rows.length;
   appContext.$('closingRows').innerHTML=rows.length?`<div class="summary-scroll"><table class="summary-table month-closing-table">
    <thead><tr><th scope="col">Сотрудник</th><th scope="col">Состояние</th><th scope="col">Действие</th></tr></thead>
    <tbody>${rows.map(row=>{
      const [label,section,action,help]=closingSteps[row.status];
      const hint=row.reason==='motivation'?'Изменилась мотивация. Сохрани расчёт по новым правилам.':
        row.reason==='source'?'Проверь табель и сохрани актуальное начисление.':help;
      const allowed=row.access[section==='timesheet'?'time':section];
      const target=section==='timesheet'?'timecalendar':section;
      const destination=href(target,row.id)+(row.status==='motivation'?'&tab=motivation':'');
      return `<tr><td><strong>${esc(row.name)}</strong><small>${esc(row.department||'Без подразделения')}</small></td>
       <td><span class="flag ${row.status==='paid'?'done':''}">${label}</span>${hint?`<small>${hint}</small>`:''}</td>
       <td>${allowed?`<a class="btn" href="${esc(destination)}">${action}</a>`:'—'}</td></tr>`;
    }).join('')}</tbody></table></div>`:`<p>${filter==='pending'&&!term?'Нет сотрудников, требующих действия.':'Сотрудники не найдены.'}</p>`;
 }
 search.oninput=draw;
 const selectFilter=next=>{filter=filter===next?'all':next;pending.setAttribute('aria-pressed',String(filter==='pending'));paid.setAttribute('aria-pressed',String(filter==='paid'));all.setAttribute('aria-pressed',String(filter==='all'));if(typeof history!=='undefined')history.replaceState(history.state,'','#month-closing?'+new URLSearchParams({month:state.month,...(filter==='all'?{}:{filter})}));draw();};
 pending.onclick=()=>selectFilter('pending');paid.onclick=()=>selectFilter('paid');all.onclick=()=>selectFilter('all');
 const period=appContext.$('closingMonth');
 period.onchange=()=>{
   if(!period.value){period.value=state.month;return;}
   history.replaceState(history.state,'','#month-closing?'+new URLSearchParams({month:period.value,...(filter==='all'?{}:{filter})}));
   monthClosingView(++appContext.viewNo,period.value,filter).catch(appContext.error);
 };
 draw();
}

async function payrollView(ticket,month=appContext.accountingMonth||appContext.monthNow(),selected=null,initialTab=selected?'salary':'facts',initialDept=null,staffMode=initialTab==='motivation'){appContext.accountingMonth=month;
 if(!appContext.user.owner&&(!appContext.user.policy||!appContext.canScope('payroll.manage'))){appContext.layout(appContext.pageTitle('Расчёт зарплаты')+'<p>Нет права на расчёт зарплаты.</p>');return;}
 const [state,payments]=await Promise.all([appContext.api('/plus/payroll?month='+encodeURIComponent(month)),appContext.paymentAccess()?appContext.api('/plus/payments?month='+encodeURIComponent(month)):null]);if(ticket!==appContext.viewNo)return;const configs=new Map(state.motivations.map(r=>[r.employee_id,r.config])),saved=new Map(state.calculations.map(r=>[r.employee_id,r.calculation]));const employees=state.employees.filter(e=>e.active||saved.has(e.id)||(state.employeeSegments||[]).some(segment=>segment.employee_id===e.id));
 const activeEmployees=employees.filter(e=>e.active||(state.employeeSegments||[]).some(segment=>segment.employee_id===e.id)),records=new Map((state.facts||[]).map(r=>[r.employee_id,r])),paid=new Set(state.paidIds||[]),draftsById=new Map((state.drafts||[]).map(r=>[r.employee_id,r]));
 const lastFor=id=>saved.get(id)||draftsById.get(id)?.calculation,versionFor=id=>state.motivations.find(x=>x.employee_id===id)?.updated_at??null;
 const previews=new Map(),previewErrors=new Map();let activeTab=staffMode?'motivation':initialTab,detailOpen=!staffMode&&initialTab==='salary'&&!!selected,staffOpen=staffMode&&!!selected;
 const deptOptions=[...new Map(employees.map(e=>[deptKey(e),e.department||'Без подразделения'])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'ru'));
 const startDept=initialDept??(selected&&employees.find(e=>e.id===selected)?deptKey(employees.find(e=>e.id===selected)):'');
 const viewTitle=staffMode?'Сотрудники и мотивации':activeTab==='facts'?'Расчёт':'Свод зарплаты';
 const viewNote=staffMode?'':activeTab==='facts'?'Все фактические результаты месяца в одном окне. Значения сохраняются автоматически.':'Кто сколько и за что получил, включая аванс и зарплату наличными и безналичными.';
 appContext.layout(appContext.pageTitle(viewTitle,viewNote)+(state.transportWarnings?.length?`<section class="panel section"><strong class="tr-warning">Пробег не распределён в мотивацию</strong><p>${state.employees.filter(e=>state.transportWarnings.includes(e.id)).map(e=>appContext.esc(e.name||e.display_name)).join(', ')}. Проверь показатели в км перед начислением.</p></section>`:'')+`<section class="panel section payroll-context payroll-context-compact"><div class="plus-grid three"><label class="lab">Расчётный месяц<input type="month" id="payMonth" value="${state.month}"></label><label class="lab">Подразделение<select id="payDept"><option value="">Все доступные</option>${appContext.options(deptOptions,startDept)}</select></label><label class="lab" id="payPersonPicker" hidden>Сотрудник<select id="payPerson">${appContext.options(employees.filter(e=>!startDept||deptKey(e)===startDept).map(e=>[e.id,e.name]),selected)}</select></label></div><div class="payroll-context-foot"><span class="payroll-status" id="payrollStatus" data-state="${state.locked?'locked':'open'}">${state.locked?'Табель закрыт':'Табель открыт · предварительный расчёт'} ${startDept&&state.calendars?.[startDept.replace(/^id:/,'')]?`· ${state.calendars[startDept.replace(/^id:/,'')].plannedDays} дн. / ${state.calendars[startDept.replace(/^id:/,'')].plannedMinutes/60} ч`:''}</span><div class="payroll-context-links">${staffMode?`<a class="btn primary" href="#payroll?month=${encodeURIComponent(month)}">Открыть расчёт месяца →</a>`:`<a class="btn" href="#payroll-staff?month=${encodeURIComponent(month)}">Сотрудники и мотивации</a>`}<details class="compact-actions payroll-import" id="payImportPanel" hidden><summary>Импорт Excel</summary><div><button type="button" id="downloadMotivation">Скачать шаблон Excel</button><label class="lab">Файл XLSX, TSV или TXT<input id="motivationFile" type="file" accept=".xlsx,.tsv,.txt,text/plain"></label><label class="lab">Или вставь таблицу с заголовками<textarea id="motivationPaste" rows="5" spellcheck="false" placeholder="Код сотрудника, тип расчёта, ставка и показатели"></textarea></label><button id="motivationImport" class="primary">Проверить и импортировать</button><p>Шаблон содержит коды сотрудников. KPI = факт × ставка за единицу (или ступени по объёму); премия = сумма за попадание в указанный диапазон. Для нескольких диапазонов одного показателя повтори строку. Пустые строки без ставки пропускаются. Импорт заменяет мотивации только указанных сотрудников.</p></div></details></div></div></section><nav class="pay-center-tabs pay-summary-tabs" aria-label="Представления свода" ${staffMode||activeTab==='facts'?'hidden':''}><button type="button" data-pay-tab="salary">Свод</button><button type="button" data-pay-tab="metrics">По показателям</button><button type="button" data-pay-tab="history">История</button></nav><section id="payStaffPanel" class="panel section payroll-staff-panel" hidden><div class="payroll-section-head"><div><h2>Закреплённые мотивации</h2></div>${appContext.user.canDirectory?'<a class="btn" href="#directory">Управление сотрудниками</a>':''}</div><label class="lab payroll-staff-search">Найти сотрудника<input id="payStaffSearch" type="search" placeholder="Имя, должность или показатель" autocomplete="off"></label><div id="payStaffList"></div></section><section id="payPeoplePanel" class="panel section monthly-payroll" hidden><div class="payroll-section-head"><div><h2>Начисления и выплаты</h2></div><a class="btn" href="#payroll?month=${encodeURIComponent(month)}">← Ввести показатели</a></div><div id="payReadiness"></div><div id="payPeople"></div></section><section id="payMetricReport" class="panel section" hidden></section><section id="payMetricsPanel" class="panel section payroll-entry-panel" hidden></section><section id="payHistoryPanel" class="panel section" hidden><h2>История расчёта</h2><label class="lab pay-history-picker">Сотрудник<select id="payHistoryPerson">${appContext.options(employees.filter(e=>!startDept||deptKey(e)===startDept).map(e=>[e.id,e.name]),selected)}</select></label><div id="payHistoryRecords"></div></section><div id="payDetailHead" class="row pay-detail-head" hidden><button type="button" id="payBack">‹ Назад</button><button type="button" id="payOpenFacts">Показатели месяца →</button></div><div id="payEditor" hidden></div>`);
 const monthInput=appContext.$('payMonth'),department=appContext.$('payDept'),person=appContext.$('payPerson');
 function updatePayrollStatus(){
   const employee=employees.find(e=>e.id===person.value),selected=staffOpen||detailOpen;
   const calendar=selected&&employee?state.employeeCalendars?.[employee.id]??state.calendars?.[employee.department_id]??state.calendar:department.value?state.calendars?.[department.value.replace(/^id:/,'')]:null;
   const status=appContext.$('payrollStatus');if(status)status.textContent=(state.locked?'Табель закрыт':'Табель открыт · предварительный расчёт')+(calendar?` · ${calendar.plannedDays} дн. / ${calendar.plannedMinutes/60} ч`:'');
 }
 const editor=appContext.$('payEditor'),importBox=appContext.$('motivationPaste');
 let previousDept=department.value,previousPerson=person.value;
 const readFields=selector=>Array.from(editor.querySelectorAll(selector),field=>[field.name,field.value,field.checked??null]);
 const drafts=()=>{
   if(!editor.isConnected)return null;
   return {motivation:JSON.stringify(readFields('#motivationForm input, #motivationForm select')),
     calculation:JSON.stringify(readFields('#salaryCalc input, #salaryCalc textarea, #salaryCalc select')),
     import:importBox.value, payment:JSON.stringify(readFields('[data-pay-id] input'))};
 };
 let baseline=null,factsPanel=null;
 const dirty=(except)=>{const current=drafts();return !!current&&((except!=='facts'&&factsPanel?.dirty())||!!baseline&&Object.keys(current).some(key=>key!==except&&current[key]!==baseline[key]));};
 const discard=(except)=>!dirty(except)||confirm('Есть несохранённые изменения. Продолжить с потерей ввода?');
 payrollDraft={dirty,path:location.hash};
 const routeFor=tab=>staffMode||tab==='motivation'?'payroll-staff':tab==='facts'?'payroll':'payroll-summary';
 const reloadPayroll=async(nextMonth=month,employee=person.value,nextTab=activeTab)=>{
   const same=nextMonth===month&&employee===person.value&&nextTab===activeTab;
   const anchorSelector=nextTab==='motivation'?'#motivationForm button[type=submit]':nextTab==='salary'?'#salaryCalc':null;
   const anchor=same&&anchorSelector?document.querySelector(anchorSelector):null;
   const anchorTop=anchor?.getBoundingClientRect().top;const y=window.scrollY;
   const keep= same&&(detailOpen||staffOpen);
   const params=new URLSearchParams({month:nextMonth});if(employee)params.set('employee',employee);if(department.value)params.set('department',department.value);
   const route=routeFor(nextTab);if(typeof history!=='undefined')history.replaceState(history.state,'','#'+route+'?'+params);
   const nextTicket=++appContext.viewNo;await payrollView(nextTicket,nextMonth,employee,nextTab,department.value,staffMode||nextTab==='motivation');
   if(keep&&nextTicket===appContext.viewNo){const next=anchorSelector&&document.querySelector(anchorSelector);if(next&&Number.isFinite(anchorTop))window.scrollBy({top:next.getBoundingClientRect().top-anchorTop,behavior:'instant'});else window.scrollTo({top:y,behavior:'instant'});}
 };
 factsPanel=createFactsPanel(appContext.$('payMetricsPanel'),{ctx:appContext,month,employees:activeEmployees,configs,records,lastFor,paid,versionFor,transportKeys:state.transportKeys||{},onSave:rows=>appContext.api('/plus/payroll-facts',{month,rows}),onSaved:async(result,rows)=>{for(const row of rows){previews.delete(row.id);previewErrors.delete(row.id);}if(ticket!==appContext.viewNo)return;await previewPeople();refreshPreview();},onReview:()=>{if(ticket===appContext.viewNo)reloadPayroll(month,null,'salary').catch(appContext.error);}});
 factsPanel.render(department.value);
 monthInput.onchange=()=>{
   if(!monthInput.value||!discard()){monthInput.value=state.month;return;}
   reloadPayroll(monthInput.value,detailOpen||activeTab==='motivation'?person.value:null).catch(appContext.error);
 };
 appContext.$('downloadMotivation').onclick=appContext.run(appContext.$('downloadMotivation'),async()=>{const rows=appContext.motivationRows(employees,configs),{reportWorkbook}=await import('/report-workbook.mjs');const instructions=[['КАК ЗАПОЛНИТЬ МОТИВАЦИЮ','Пояснение'],['1. Сотрудники','Код и ФИО заполнены. Код не менять. Строки без настроенной ставки можно оставить пустыми.'],['2. Основная часть','Выбери тип начисления. Для месячного оклада норму оставь пустой: график подразделения и часы смены определяют норму. ОТ и К засчитываются по норме дня. Старый тип по фиксированной норме часов поддерживается для ранее настроенных мотиваций.'],['3. KPI за единицу','Показатель: сборка. Единица: заказ. Вид: KPI · оплата за единицу. Ставка: 5. Границы пустые. При 120 заказах начислится 600 ₽.'],['4. Премия по диапазону','Показатель: пробег. Единица: км. Вид: Премия · диапазон. От: 1000, до: 2000, сумма: 5000. Обе границы включены. Пустое «До» означает без верхнего ограничения.'],['5. Несколько диапазонов','Повтори строку с тем же названием и единицей показателя, измени границы и сумму. Например, 1000–2000 и 2001–3000. Диапазоны не должны пересекаться. Факт вводится один раз.'],['Ступени KPI','Вид: KPI · ступени за весь объём или KPI · прогрессивные ступени. Повтори показатель с другими порогами в колонке От и ставками. До оставь пустым. До первой ступени ставка 0. Весь объём: достигнутая ставка применяется ко всему факту. Прогрессивно: ставка применяется только к объёму сверх её порога.'],['6. Импорт','Не меняй заголовки и название листа «Мотивация». Основная ставка и норма должны совпадать во всех строках сотрудника. Импорт заменяет настройки только заполненных сотрудников.'],['7. Старые правила','Старые виды «при достижении цели» и «пропорционально цели» продолжают работать. Предел используется только в пропорциональном режиме.']];appContext.saveDownload('CACTUS-motivation.xlsx',reportWorkbook([['Мотивация',rows],['Инструкция',instructions]]),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');});
 appContext.$('motivationFile').onchange=async()=>{try{const f=appContext.$('motivationFile').files[0];if(!f)return;if(f.size>8*1024*1024)throw Error('Файл больше 8 МБ.');if(/\.xlsx$/i.test(f.name)){const mod=await import('/inventory-import.mjs'),book=mod.openInventoryWorkbook(await f.arrayBuffer()),sheet=book.Sheets['Мотивация'];if(!sheet?.['!data'])throw Error('В файле нужен лист «Мотивация» из шаблона.');const data=sheet['!data'];if(data.length>20001)throw Error('Слишком много строк мотивации.');const length=String(data[0]?.[6]?.v||'')==='Единица измерения'?Math.max(appContext.motivationHeader.length,data[0]?.length||0):10;appContext.$('motivationPaste').value=data.map(row=>Array.from({length},(_,i)=>String(row?.[i]?.v??'').replace(/[\r\n\t]/g,' ')).join('\t')).join('\n');}else appContext.$('motivationPaste').value=await f.text();}catch(e){appContext.error(e);}};
 appContext.$('motivationImport').onclick=appContext.run(appContext.$('motivationImport'),async()=>{const rows=appContext.motivationImport(appContext.$('motivationPaste').value);if(rows.some(r=>!employees.some(e=>e.id===r.id)))throw Error('В шаблоне есть недоступный или неактивный сотрудник.');if(!discard('import')||!confirm('Заменить мотивации '+rows.length+' сотрудников?'))return;await appContext.api('/plus/motivations',{rows:rows.map(r=>({...r,version:state.motivations.find(x=>x.employee_id===r.id)?.updated_at??null}))});await reloadPayroll(month,person.value,'motivation');});
 function edit(){const id=appContext.$('payPerson').value,e=employees.find(x=>x.id===id),c=configs.get(id),lastFinal=saved.get(id),draftRow=(state.drafts||[]).find(x=>x.employee_id===id),last=lastFinal||draftRow?.calculation,minutes=state.time.filter(x=>x.employee_id===id&&!x.mark).reduce((a,x)=>a+x.minutes,0);const host=appContext.$('payEditor');if(!e){host.innerHTML='<section class="panel section"><p>В выбранном подразделении нет сотрудников.</p>'+(appContext.user.canDirectory?'<a class="btn" href="#directory">К сотрудникам</a>':'')+'</section>';return;}
 const templates=[...builtinPresets,...(state.templates||[])];let templateName=c?.templateName||'';
 const quarterEnd=/-(03|06|09|12)$/.test(month);
 const conditions=[...new Map((c?.metrics||[]).filter(m=>m.condition&&isDue(m,month)).map(m=>[factKey(m.condition,'%',m.period),{name:m.condition,key:factKey(m.condition,'%',m.period),period:m.period}])).values()];
 const source=records.get(id),fact=k=>readFact(source,last,k),stored=k=>Object.hasOwn(source?.facts||{},k),factNote=k=>fact(k).comment,fieldNote=k=>factNote(k)?'<small class="pay-source-note">'+appContext.esc(factNote(k))+'</small>':'';
 const planAdvance=state.advances?.find(row=>row.employee_id===id)?.cents;
 const modeChoices=(appContext.modeLabels||[]).filter(([key])=>key!=='prorated'||c?.mode==='prorated').map(([key,label])=>[key,key==='workdays'?'Месячный оклад':key==='fixed'?'Сумма независимо от времени':key==='prorated'?'Прежняя фиксированная норма':label]);
 host.innerHTML=`<details id="payMotivation" class="panel section" ${c?'':'open'}><summary>${c?'Настроить мотивацию':'Настройка мотивации'}</summary><form id="motivationForm"><div class="payroll-preset-bar"><label class="lab">Готовая схема<select id="payPreset"><option value="">${c?appContext.esc(c.templateName||'Индивидуальная мотивация')+' · текущая':'Выбрать шаблон'}</option>${appContext.options(templates.map(t=>[t.id,t.name]),'')}<option value="__new">Создать с нуля</option></select></label><input type="hidden" name="templateName" value="${appContext.esc(templateName)}"></div><p class="muted payroll-preset-note" id="payPresetNote" role="status">${c?'':'Выбери шаблон или задай свои условия.'}</p><label class="lab">Должность в мотивации<input name="motivationPosition" maxlength="120" value="${appContext.esc(c?.position||e.position||'')}" placeholder="Должность из документа"></label><div class="payroll-base"><label class="lab">Вид основной оплаты<select name="mode">${appContext.options(modeChoices,c?.mode||'workdays')}</select></label>${appContext.field('Сумма, ₽',`name="base" type="text" inputmode="decimal" data-arithmetic min="0" step="0.01" required value="${c?c.baseCents/100:''}"`)}</div><p id="payNormNote" class="muted payroll-norm-note" hidden></p><div class="payroll-rules-heading"><div><h3 class="payroll-rules-title">Показатели и правила</h3></div></div><datalist id="payUnits"><option value="шт."><option value="%"><option value="строк"><option value="точек"><option value="заказов"><option value="км"><option value="паллет"></datalist><div id="metricRows"></div><p id="emptyRules" class="muted">Нет дополнительных условий. Можно оставить только оклад.</p><dialog id="payRuleMenu" class="pay-rule-wizard" aria-labelledby="payWizardTitle"></dialog><div class="row form-buttons payroll-rule-actions"><button type="button" id="payRuleOpen" class="pay-add-rule" aria-expanded="false" aria-haspopup="dialog" aria-controls="payRuleMenu">+ Добавить условие</button><button type="submit" class="primary">Сохранить мотивацию</button></div><details id="payTemplateMore" class="payroll-secondary"><summary>Дополнительно</summary><div class="payroll-template-tools"><label class="lab">Название своего шаблона<input id="payPresetName" maxlength="100" placeholder="Например, Сборщик 2027"></label><button type="button" id="paySavePreset">Сохранить как шаблон</button><p id="payTemplateStatus" role="status" class="muted" hidden></p></div><div data-ai-information></div></details></form></details>${c?`<section id="payCalculation" class="panel section"><span class="pay-step-kicker">Карточка сотрудника · начисление и выплаты</span><div class="row between"><h2>${appContext.esc(e.name)} · расчёт за ${appContext.esc(month)}</h2><button type="button" id="jumpMotivation">Настроить мотивацию</button></div><h3 class="pay-employee-section-label">Основная оплата и время</h3><div class="stat-band"><span>По табелю <strong>${Math.floor(minutes/60)} ч ${minutes%60} мин</strong></span>${c.mode==='prorated'?`<span>Норма <strong>${c.normMinutes/60} ч</strong></span>`:c.mode==='workdays'?`<span>Норма месяца<strong>${state.calendar?.plannedDays??'—'} дн. · ${state.calendar?state.calendar.plannedMinutes/60:'—'} ч</strong></span>`:''}</div><form id="salaryCalc">${conditions.length?`<h3>Проценты, от которых зависит ставка</h3><div class="plus-grid pay-quality">${conditions.map(n=>`<div>${appContext.field(n.name+(n.period==='quarter'?' · квартал':''),`name="conditionFact" data-condition="${appContext.esc(n.name)}" data-fact-key="${appContext.esc(n.key)}" type="text" inputmode="decimal" data-arithmetic required ${stored(n.key)?'readonly':''} value="${fact(n.key).value??''}"`)}${fieldNote(n.key)}</div>`).join('')}</div>`:''}${draftRow&&!lastFinal?'<p class="flag">Есть сохранённые показатели. После закрытия табеля сохрани начисление.</p>':''}<h3>Фактические результаты за период</h3><p class="muted">Сохранённые факты берутся из раздела «Расчёт».</p><div class="pay-facts">${c.metrics.map((m,i)=>`<div class="metric-fact" data-pay-metric="${i}">${appContext.field(m.name+' · '+(m.unit||'ед.')+(m.period==='quarter'?' · квартал':''),`name="actual" type="text" inputmode="decimal" data-arithmetic min="0" step="any" required data-fact-key="${appContext.esc(factKey(m.name,m.unit,m.period))}" ${!isDue(m,month)||stored(factKey(m.name,m.unit,m.period))?'readonly':''} value="${!isDue(m,month)?0:fact(factKey(m.name,m.unit,m.period)).value??''}"`)}<small>${appContext.esc(appContext.metricInfo(m,appContext.rub))}${fieldNote(factKey(m.name,m.unit,m.period))}</small><strong class="metric-earned" data-earned></strong></div>`).join('')}</div><details class="payroll-adjustments" ${(last?.adjustments?.length||last?.bonus||last?.deduction)?'open':''}><summary>Премии и удержания</summary><div class="plus-grid">${appContext.field('Дополнительная премия, ₽',`name="bonus" type="text" inputmode="decimal" data-arithmetic min="0" step="0.01" value="${last?.adjustments?((last.adjustments.find(x=>x.kind==='bonus')?.amountCents||0)/100):(last?.bonus??0)}"`)}${appContext.field('За что премия',`name="bonusComment" maxlength="200" value="${appContext.esc(last?.adjustments?.find(x=>x.kind==='bonus')?.comment||'')}"`)}${appContext.field('Удержания, ₽',`name="deduction" type="text" inputmode="decimal" data-arithmetic min="0" step="0.01" value="${last?.adjustments?((last.adjustments.find(x=>x.kind==='deduction')?.amountCents||0)/100):(last?.deduction??0)}"`)}${appContext.field('За что удержание',`name="deductionComment" maxlength="200" value="${appContext.esc(last?.adjustments?.find(x=>x.kind==='deduction')?.comment||'')}"`)}</div><div id="extraAdjustments"></div><button type="button" id="addAdjustment">+ Добавить корректировку</button><p class="muted">Укажи основание каждого изменения. Удержания — только по допустимым основаниям.</p></details><div class="payroll-advance">${appContext.field('Аванс, ₽',`name="advance" type="text" inputmode="decimal" data-arithmetic min="0" step="0.01" ${planAdvance!=null?'readonly':''} value="${(planAdvance??last?.advance??0)/100}"`)}</div><details><summary>Задать итоговую сумму вручную</summary><div class="plus-grid">${appContext.field('Задать общую сумму, ₽',`name="override" type="text" inputmode="decimal" data-arithmetic min="0" step="0.01" value="${last?.override??''}"`)}${appContext.field('Причина',`name="reason" maxlength="200" value="${appContext.esc(last?.reason||'')}"`)}</div></details><div class="row form-buttons"><button type="submit">Рассчитать зарплату</button>${!state.locked&&!lastFinal&&!state.paidIds?.includes(id)?'<button type="button" id="payDraft" class="primary" disabled>Сохранить показатели</button>':''}<button type="button" id="payCommit" class="primary" ${!state.locked&&!lastFinal?'hidden':''} disabled>Сохранить начисление</button></div></form><div id="payResult" aria-live="polite"></div></section>`:''}`;
 if(last?.employment?.segments?.length)host.insertAdjacentHTML('beforeend',`<section class="panel section payroll-employment-breakdown"><h2>Расчёт по подразделениям</h2><p class="muted">Фиксированные и процентные показатели распределены по дням периода. Сдельные KPI сохраняются за фактический объём.</p><div class="summary-scroll"><table class="summary-table"><thead><tr><th>Подразделение</th><th>Период</th><th>Доля месяца</th><th>Начислено</th></tr></thead><tbody>${last.employment.segments.map(segment=>`<tr><td>${appContext.esc(segment.departmentName)}</td><td>${appContext.esc(segment.start)} — ${appContext.esc(segment.end)}</td><td>${segment.days} / ${segment.totalDays}</td><td>${appContext.rub(segment.totalCents)}</td></tr>`).join('')}</tbody></table></div></section>`);
 if(typeof host.insertAdjacentHTML==='function'){host.insertAdjacentHTML('beforeend',`<details class="panel section" data-pay-statement="${appContext.esc(id)}"><summary>Расчётный листок и сравнение с прошлым месяцем</summary><div data-record-body></div></details><details class="panel section" data-pay-history="${appContext.esc(id)}"><summary>История начислений и мотиваций</summary><div data-record-body></div></details>`);bindPayrollRecords(host,appContext,month,{manager:true});}
 const payment=payments?.rows.find(x=>x.id===id);if(payment){const panel=document.createElement('section');panel.className='panel section';panel.innerHTML='<h2>Аванс и зарплата: наличные / безналичные</h2><p class="muted">Сначала сохрани начисление, затем распредели остаток. Аванс можно запланировать заранее. Отметки выдачи и закрытые периоды защищаются сервером.</p>'+paymentRow(payment,month);host.insertBefore(panel,host.querySelector('[data-pay-statement]'));bindPaymentRows(panel,month,()=>reloadPayroll(month,id),()=>discard('payment'));}if(c){host.append(appContext.$('payMotivation'));appContext.$('jumpMotivation').onclick=()=>openStaff(id);}else{const notice=document.createElement('p');notice.className='flag';notice.textContent='Чтобы рассчитать зарплату, сначала сохрани мотивацию сотрудника.';const b=document.createElement('button');b.type='button';b.textContent='Настроить мотивацию';b.onclick=()=>openStaff(id);notice.append(' ',b);host.prepend(notice);}if(state.paidIds?.includes(id)){const calc=appContext.$('salaryCalc');if(calc){calc.querySelectorAll('input,select,textarea,button').forEach(el=>el.disabled=true);const info=document.createElement('p');info.className='flag done';info.textContent='Зарплата выдана. Начисление за этот месяц закрыто.';calc.prepend(info);}}
 const rows=appContext.$('metricRows');
 function validateRule(rule){
   const message=rule.querySelector('.metric-validation'),val=n=>rule.querySelector(`[name="${n}"]`)?.value??'';
   try{
     const name=val('metricName').trim().toLocaleLowerCase('ru');if(!name)throw Error('Введи название показателя.');
     if([...rows.children].some(other=>other!==rule&&other.querySelector('[name=metricName]').value.trim().toLocaleLowerCase('ru')===name))throw Error('Такое название показателя уже есть. Укажи другое.');
     for(const field of rule.querySelectorAll('[data-arithmetic]'))if(field.value.trim()!==''||field.required)(field.matches('[data-signed-arithmetic]')?appContext.signedPayNumber:appContext.payNumber)(field.value);
     const tiers=[...rule.querySelectorAll('.tier-row')].map(r=>{const get=n=>r.querySelector(`[name="${n}"]`)?.value??'';return {min:appContext.payNumber(get('tierMin')),max:get('tierMax')===''?null:appContext.payNumber(get('tierMax')),minOpen:get('minOpen')==='1',maxOpen:get('maxOpen')==='1'};}).sort((a,b)=>a.min-b.min||Number(a.minOpen)-Number(b.minOpen));
     if(val('metricMode').startsWith('unit_tier_')){if(tiers.some((t,i)=>i>0&&t.min===tiers[i-1].min))throw Error('У двух цен одинаковый порог. Оставь одну цену для каждого количества.');}
     else if(tiers.length){for(const [i,t] of tiers.entries()){if(t.max!==null&&(t.max<t.min||t.max===t.min&&(t.minOpen||t.maxOpen)))throw Error('Проверь «От» и «До»: в этом условии нет подходящих чисел.');if(i){const prev=tiers[i-1];if(prev.max===null||t.min<prev.max||t.min===prev.max&&!prev.maxOpen&&!t.minOpen)throw Error('Условия пересекаются. Для каждого значения должна быть только одна сумма.');}}}
     if(val('metricMode')==='ratio'&&appContext.payNumber(val('metricTarget'))<=0)throw Error('План должен быть больше нуля.');
     message.hidden=true;return true;
   }catch(error){rule.openEditor?.();message.textContent=error.message;message.hidden=false;return false;}
 }
 function add(m={name:'',unit:'',bonusCents:0,mode:'unit',cap:100},expand=false){
   if(rows.children.length>=32){appContext.error(Error('До 32 показателей на сотрудника.'));return;}
   // A former threshold is exactly a range with no upper boundary. Preserve its meaning.
   if(m.mode==='threshold')m={name:m.name,unit:m.unit||'ед.',mode:'range',tiers:[{min:m.target,max:null,bonusCents:m.bonusCents}]};
   const a=document.createElement('details');a.className='metric-row metric-'+m.mode; a.open=false;
   const precise=['band','conditional_unit'].includes(m.mode),isRange=m.mode==='range'||precise,isTier=m.mode.startsWith('unit_tier_'),hasTiers=isRange||isTier,countOnly=m.mode==='unit'&&m.bonusCents===0&&(!expand||m.countOnly===true);
   const numberField=(title,name,value,attrs='')=>appContext.field(title,`name="${name}" required type="text" inputmode="decimal" data-arithmetic ${attrs} value="${appContext.esc(value)}"`);
   const guide=m.mode==='conditional_unit'?'Два разных показателя: объём работы и процент качества. Например, 100 строк × 5 ₽ = 500 ₽, если качество соответствует условию.':isTier?'Например, от 100 шт. — 5 ₽ за штуку. Выбери, применять новую ставку ко всем штукам или только сверх порога.':isRange?'Укажи результат и фиксированную сумму премии. Например, от 15 до 50 точек — всего 5 000 ₽, а не за каждую точку.':m.mode==='ratio'?'Например, план 100 заказов и премия 5 000 ₽. При 80 заказах начислится 4 000 ₽.':countOnly?'Записываем факт. Если не нужна оплата, оставь цену 0.':'Например, 100 строк по 5 ₽ = 500 ₽. В расчёте зарплаты останется ввести количество.';
   a.innerHTML=`<summary class="metric-summary"><span class="metric-summary-text"><strong data-rule-name></strong><small data-rule-description></small></span><span class="metric-edit-label"><span data-edit-text>Править</span></span></summary><dialog class="pay-condition-dialog" aria-label="Настройка условия"><div class="metric-dialog-head"><h3>${expand?'Новое условие':'Изменить условие'}</h3><p class="metric-guide">${guide}</p></div><div class="metric-editor"><div class="metric-main">${appContext.field(m.mode==='conditional_unit'?'Что оплачиваем поштучно?':'Название показателя',`name="metricName" required maxlength="80" placeholder="Например, сборка" value="${appContext.esc(m.name)}"`)}${appContext.field('Единица измерения',`name="metricUnit" maxlength="40" required placeholder="шт., %, точек" list="payUnits" value="${appContext.esc(m.unit||'шт.')}"`)}${!hasTiers&&!countOnly?numberField(m.mode==='unit'?'Ставка за 1 ед., ₽':'Премия за весь план, ₽','metricBonus',m.bonusCents/100,'min="0" step="0.01"'):''}</div>${countOnly?`<details class="metric-advanced"><summary><span data-count-price>Только учёт · изменить цену</span></summary>${numberField('Ставка за 1 ед., ₽','metricBonus',0,'min="0" step="0.01"')}</details>`:''}${isTier?`<label class="lab metric-method">Как применять новую цену?<select name="metricMode"><option value="unit_tier_all" ${m.mode==='unit_tier_all'?'selected':''}>Ко всему количеству за месяц</option><option value="unit_tier_progressive" ${m.mode==='unit_tier_progressive'?'selected':''}>Только к количеству сверх порога</option></select></label>`:`<input type="hidden" name="metricMode" value="${m.mode}">`}${m.mode==='conditional_unit'?appContext.field('Какой процент определяет ставку?',`name="condition" required maxlength="80" placeholder="Например, опоздавшие отгрузки, %" value="${appContext.esc(m.condition||'')}"`):''}${hasTiers?`<div class="tier-head"><span>${m.mode==='conditional_unit'?'От какого процента':'От'}</span>${isRange?'<span>До</span>':''}<span>${isRange&&m.mode!=='conditional_unit'?'Премия, ₽':'Ставка за 1 ед., ₽'}</span><span></span></div><div class="tier-list"></div><button type="button" class="tier-add">+ Ещё условие</button><p class="metric-help">${precise?'Например: от 0 до 3 включительно — сработает и при 3%. Для следующей строки выбери «Больше» 3. Пустая верхняя граница означает без ограничения. Если ни одно условие не подходит, начисление 0 ₽.':isRange?'От и до включены. Вне этих условий премия 0 ₽. Пустое «До» — без ограничения.':'Порог — количество, начиная с которого действует цена. До первого порога начисление равно 0.'}</p>`:m.mode==='unit'?'':`<div class="plus-grid">${numberField('План (100%)','metricTarget',m.target,'min="0.000001" step="any"')}${numberField('Максимум выполнения, %','metricCap',m.cap,'min="0" max="1000" step="any"')}</div>`}${precise?`<details class="metric-advanced" ${m.period==='quarter'?'open':''}><summary>Период: <span data-period-label>${m.period==='quarter'?'квартал':'месяц'}</span></summary><label class="lab metric-period">Когда начислять<select name="metricPeriod"><option value="month" ${m.period!=='quarter'?'selected':''}>Каждый месяц</option><option value="quarter" ${m.period==='quarter'?'selected':''}>В конце квартала</option></select></label></details>`:''}<div class="metric-rule-preview"><small>Как будет начисляться</small><p data-live-rule></p></div><p class="metric-validation" role="alert" hidden></p><div class="metric-footer"><button type="button" class="metric-remove" ${expand?'hidden':''}>Удалить</button><button type="button" class="metric-cancel">Отмена</button><button type="button" class="metric-close primary">Готово</button></div></div></dialog>`;
   rows.append(a);
   const updateEmpty=()=>appContext.$('emptyRules').hidden=rows.children.length>0;
   const updateSummary=()=>{const val=n=>a.querySelector(`[name="${n}"]`)?.value||'';const name=val('metricName'),unit=val('metricUnit').trim(),mode=val('metricMode');a.querySelector('[data-rule-name]').textContent=name||'Новое условие';const money=v=>{const n=Number(v.replace(',','.'));return v!==''&&Number.isFinite(n)?n.toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽':(v||'…')+' ₽';};const num=v=>{const n=Number(v.replace(',','.'));return v!==''&&Number.isFinite(n)?n.toLocaleString('ru-RU',{maximumFractionDigits:6}):v||'…';};const price=a.querySelector('[data-count-price]');if(price)price.textContent=Number(val('metricBonus').replace(',','.'))===0?'Только учёт · изменить цену':'Цена: '+money(val('metricBonus'))+' / '+unit;const period=a.querySelector('[data-period-label]');if(period)period.textContent=val('metricPeriod')==='quarter'?'квартал':'месяц';const byUnit=mode==='conditional_unit'||mode.startsWith('unit_tier_'),suffix=mode==='conditional_unit'||unit==='%'?'%':unit?' '+unit:'';const tiers=[...a.querySelectorAll('.tier-row')].map(r=>{const get=n=>r.querySelector(`[name="${n}"]`)?.value??'',lo=get('tierMin'),hi=get('tierMax'),minOpen=get('minOpen')==='1',maxOpen=get('maxOpen')==='1';if(!lo||!get('tierBonus'))return 'Не заполнено';let bounds;if(!r.querySelector('[name=tierMax]'))bounds='от '+num(lo)+suffix;else if(lo===hi&&!minOpen&&!maxOpen)bounds=num(lo)+suffix;else if(hi==='')bounds=(minOpen?'свыше ':'от ')+num(lo)+suffix;else if(lo==='0'&&!minOpen&&maxOpen)bounds='менее '+num(hi)+suffix;else bounds=(minOpen?'свыше ':'от ')+num(lo)+suffix+(maxOpen?' и менее ':' до ')+num(hi)+suffix;return bounds+' → '+money(get('tierBonus'))+(byUnit?' / '+unit:'');});const heading=mode==='conditional_unit'?'Цена зависит от «'+(val('condition')||'качества')+'»':mode==='band'||mode==='range'?'Премия':mode==='unit_tier_all'?'Цена на весь объём':mode==='unit_tier_progressive'?'Цена на объём сверх порога':mode==='ratio'?'За план '+num(val('metricTarget'))+(unit==='%'?'%':' '+unit)+' — '+money(val('metricBonus')):Number(val('metricBonus').replace(',','.'))===0?'Только учёт · '+(unit||'ед.'):money(val('metricBonus'))+' за 1 '+(unit||'ед.');a.querySelector('[data-rule-description]').textContent=heading+(tiers.length?' · '+tiers.slice(0,3).join(' · ')+(tiers.length>3?' / ещё '+(tiers.length-3):''):'')+(val('metricPeriod')==='quarter'?' · за квартал':'');a.querySelector('[data-live-rule]').textContent=a.querySelector('[data-rule-description]').textContent;};
   const dialog=a.querySelector('dialog');let fresh=expand, snapshot=null;
   const clearRuleError=()=>{a.querySelector('.metric-validation').hidden=true;updateSummary();};a.addEventListener('input',clearRuleError);a.addEventListener('change',clearRuleError);
   const capture=()=>({fields:[...a.querySelectorAll('input,select')].map(el=>[el,el.value]),tiers:[...(a.querySelector('.tier-list')?.children||[])]});
   const finishEdit=()=>{if(dialog.open)dialog.close();a.open=false;snapshot=null;a.querySelector('.metric-summary')?.focus({preventScroll:true});};
   const cancelEdit=()=>{if(fresh){finishEdit();a.remove();updateEmpty();appContext.$('payRuleOpen').focus({preventScroll:true});return;}if(snapshot){const list=a.querySelector('.tier-list');if(list)list.replaceChildren(...snapshot.tiers);for(const [el,value] of snapshot.fields){el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));}}finishEdit();clearRuleError();};
   a.openEditor=()=>{if(dialog.open)return;snapshot=capture();a.open=true;dialog.showModal();a.querySelector('[name=metricName]')?.focus({preventScroll:true});};
   a.querySelector('.metric-summary').onclick=event=>{event.preventDefault();if(!dialog.open)a.openEditor();};
   dialog.addEventListener('cancel',event=>{event.preventDefault();cancelEdit();});
   dialog.addEventListener('keydown',event=>{if(event.key==='Enter'&&event.target.matches('input')){event.preventDefault();a.querySelector('.metric-close').click();}});
   a.querySelector('.metric-cancel').onclick=cancelEdit;
   a.querySelector('.metric-remove').onclick=()=>{if(!confirm('Удалить это условие из мотивации?'))return;finishEdit();a.remove();updateEmpty();appContext.$('payRuleOpen').focus({preventScroll:true});};
   a.querySelector('.metric-close').onclick=()=>{const invalid=[...a.querySelectorAll('input,select')].find(el=>!el.checkValidity());if(invalid){const hidden=invalid.closest('.metric-advanced');if(hidden)hidden.open=true;invalid.reportValidity();return;}if(!validateRule(a))return;fresh=false;a.querySelector('.metric-remove').hidden=false;dialog.querySelector('h3').textContent='Изменить условие';updateSummary();finishEdit();};updateEmpty();
   if(hasTiers){const list=a.querySelector('.tier-list');function addTier(t={min:'',max:null,bonusCents:0}){if(list.children.length>=20){appContext.error(Error('До 20 диапазонов на показатель.'));return;}const r=document.createElement('div');r.className='tier-row';r.innerHTML=`<div class="tier-cell"><span class="tier-mobile-label">От</span><span class="tier-bound"><input name="tierMin" aria-label="От, включительно" type="text" inputmode="decimal" data-arithmetic min="0" step="any" required value="${t.min}">${precise?`<select data-native-control="true" name="minOpen" aria-label="Нижняя граница: включая или больше" title="От — включая число; свыше — строго больше"><option value="0" ${!t.minOpen?'selected':''}>От (включая)</option><option value="1" ${t.minOpen?'selected':''}>Больше</option></select>`:''}</span></div>${isRange?`<div class="tier-cell"><span class="tier-mobile-label">До</span><span class="tier-bound"><input name="tierMax" aria-label="До, включительно" type="text" inputmode="decimal" data-arithmetic min="0" step="any" placeholder="Без предела" value="${t.max??''}">${precise?`<select data-native-control="true" name="maxOpen" aria-label="Верхняя граница: включая или меньше" title="До — включая число; менее — строго меньше"><option value="0" ${!t.maxOpen?'selected':''}>До (включая)</option><option value="1" ${t.maxOpen?'selected':''}>Меньше</option></select>`:''}</span></div>`:''}<label><span class="tier-mobile-label">${isRange&&m.mode!=='conditional_unit'?'Премия':'Цена'}, ₽</span><input name="tierBonus" aria-label="Сумма, рублей" type="text" inputmode="decimal" data-arithmetic ${m.mode==='band'?'data-signed-arithmetic':''} min="0" step="0.01" required value="${t.bonusCents/100}"></label><button type="button" class="danger" aria-label="Удалить диапазон">×</button>`;list.append(r);r.querySelector('button').onclick=()=>{if(list.children.length<=1){appContext.error(Error('Нужна хотя бы одна ступень или диапазон.'));return;}r.remove();updateSummary();};updateSummary();}for(const t of m.tiers||[])addTier(t);if(!list.children.length)addTier();a.querySelector('.tier-add').onclick=()=>{const previous=list.lastElementChild,upper=previous?.querySelector('[name=tierMax]')?.value;const next=precise&&upper!==''&&upper!=null?{min:upper,minOpen:previous.querySelector('[name=maxOpen]').value==='0',max:null,bonusCents:0}:undefined;addTier(next);};}updateSummary();if(expand)a.openEditor();
 }
 c?.metrics.forEach(m=>add(m));appContext.$('emptyRules').hidden=rows.children.length>0;
 const metricCatalog=buildMetricCatalog([c,...configs.values(),...templates.map(t=>t.config),{metrics:warehouseOperations}]);
 const wizard=appContext.$('payRuleMenu'),wizardOpen=appContext.$('payRuleOpen');
 const closeWizard=()=>ruleWizard.close();
 const ruleWizard=createPayrollRuleWizard(appContext,wizard,{
   catalog:metricCatalog,
   hasName:name=>[...rows.querySelectorAll('[name=metricName]')].some(x=>x.value.trim().toLocaleLowerCase('ru')===name.trim().toLocaleLowerCase('ru')),
   onAdd:rule=>{add(rule,false);appContext.$('payPresetNote').textContent='Показатель добавлен. Проверь всю схему и нажми «Сохранить мотивацию».';},
   onAddMany:()=>{for(const m of warehouseOperations)if(![...rows.querySelectorAll('[name=metricName]')].some(x=>x.value===m.name))add(m);appContext.$('payPresetNote').textContent='Операции добавлены. Проверь правила и сохрани мотивацию.';}
 });
 wizardOpen.onclick=()=>{ruleWizard.open();wizardOpen.setAttribute('aria-expanded','true');};
 wizard.addEventListener('close',()=>wizardOpen.setAttribute('aria-expanded','false'));
 const f=appContext.$('motivationForm');let normMinutes=c?.normMinutes||0;
 const readConfig=()=>({mode:f.elements.mode.value,base:appContext.payNumber(f.elements.base.value),normHours:f.elements.mode.value==='prorated'?normMinutes/60:0,templateName:f.elements.templateName.value.trim(),position:f.elements.motivationPosition.value.trim(),metrics:[...rows.children].map(el=>{const val=n=>el.querySelector(`[name="${n}"]`)?.value,mode=val('metricMode'),common={name:val('metricName'),unit:val('metricUnit'),mode};if(['range','band','conditional_unit'].includes(mode)||mode.startsWith('unit_tier_'))return {...common,...(mode==='conditional_unit'?{condition:val('condition')}:{ }),...(val('metricPeriod')?{period:val('metricPeriod')}:{}),tiers:[...el.querySelectorAll('.tier-row')].map(r=>{const v=n=>r.querySelector(`[name="${n}"]`).value;return {min:appContext.payNumber(v('tierMin')),...(['range','band','conditional_unit'].includes(mode)?{max:v('tierMax')===''?null:appContext.payNumber(v('tierMax'))}:{}),...(mode==='band'||mode==='conditional_unit'?{minOpen:v('minOpen')==='1',maxOpen:v('maxOpen')==='1'}:{}),bonus:(mode==='band'?appContext.signedPayNumber:appContext.payNumber)(v('tierBonus'))};})};return {...common,target:mode==='unit'?1:appContext.payNumber(val('metricTarget')),bonus:appContext.payNumber(val('metricBonus')),cap:mode==='unit'?100:appContext.payNumber(val('metricCap'))};})});
 bindMotivationExample(f,appContext,{readConfig,month,calendar:state.employeeCalendars?.[id]??state.calendars?.[e.department_id]??state.calendar,id});
 const applyConfig=config=>{closeWizard();if(config.mode==='prorated'&&!Array.from(f.elements.mode.options).some(o=>o.value==='prorated')){const o=document.createElement('option');o.value='prorated';o.textContent='Прежняя фиксированная норма';f.elements.mode.append(o);}f.elements.mode.value=config.mode;f.elements.mode.dispatchEvent(new Event('input',{bubbles:true}));f.elements.base.value=config.baseCents/100;normMinutes=config.normMinutes||0;f.elements.templateName.value=config.templateName||'';f.elements.motivationPosition.value=config.position||e.position||'';rows.replaceChildren();config.metrics.forEach(m=>add(m));appContext.$('emptyRules').hidden=rows.children.length>0;updateNorm();};
 const presetSelect=appContext.$('payPreset'),presetNote=appContext.$('payPresetNote');let previousPreset='',presetSnapshot=drafts().motivation;
 if(typeof document!=='undefined'&&typeof f.before==='function')bindMotivationAI(f,appContext,{id,employeeName:e.name,applyConfig,catalog:metricCatalog,hasUnsaved:()=>drafts()?.motivation!==presetSnapshot,getDraftStamp:()=>drafts()?.motivation,isCurrent:()=>ticket===appContext.viewNo&&appContext.$('payPerson')?.value===id,onApply:d=>{presetSelect.value='';presetSelect.dispatchEvent(new Event('input',{bubbles:true}));previousPreset='';presetNote.textContent='';}});
 // Select is the action. Native confirmation only protects edits already made in this form.
 presetSelect.onchange=()=>{const choice=presetSelect.value,t=templates.find(t=>t.id===choice);if(!t&&choice!=='__new'&&!(choice===''&&c)){presetSelect.value=previousPreset;presetSelect.dispatchEvent(new Event('input',{bubbles:true}));return;}
   // Ignore the selector itself when detecting unsaved edits; its selected option is not a calculation rule.
   presetSelect.value=previousPreset;const changed=drafts().motivation!==presetSnapshot;
   if(changed&&!confirm('Заменить несохранённые условия выбранной мотивацией?')){presetSelect.dispatchEvent(new Event('input',{bubbles:true}));return;}
   presetSelect.value=choice;presetSelect.dispatchEvent(new Event('input',{bubbles:true}));previousPreset=choice;
   if(t){applyConfig({...t.config,templateName:t.name});presetNote.textContent='Шаблон «'+t.name+'» применён. Проверь оклад и нажми «Сохранить мотивацию».';}
   else if(choice===''&&c){applyConfig(c);presetNote.textContent='Восстановлены сохранённые условия сотрудника.';}else{applyConfig({mode:'workdays',baseCents:0,metrics:[]});f.elements.base.value='';presetNote.textContent='Укажи оклад и добавь нужные условия.';}
   presetSnapshot=drafts().motivation;
 };
 f.addEventListener('invalid',event=>{const first=[...f.elements].find(el=>el.willValidate&&!el.validity.valid);if(event.target!==first)return;const rule=event.target.closest('.metric-row');if(rule){rule.openEditor?.();const hidden=event.target.closest('.metric-advanced');if(hidden)hidden.open=true;}},true);
 appContext.$('paySavePreset').onclick=appContext.run(appContext.$('paySavePreset'),async()=>{if(!f.reportValidity()||![...rows.children].every(validateRule))return;const config=readConfig(),name=appContext.$('payPresetName').value.trim();if(!name){const note=appContext.$('payTemplateStatus');note.hidden=false;note.textContent='Укажи название нового шаблона.';appContext.$('payPresetName').focus({preventScroll:true});return;}const t=await appContext.api('/plus/payroll-templates',{name,config:{...config,templateName:name}});templates.push(t);const option=document.createElement('option');option.value=t.id;option.textContent=t.name;presetSelect.insertBefore(option,presetSelect.lastElementChild);presetSelect.value=t.id;presetSelect.dispatchEvent(new Event('input',{bubbles:true}));previousPreset=t.id;f.elements.templateName.value=t.name;const note=appContext.$('payTemplateStatus');note.hidden=false;note.textContent='Шаблон «'+t.name+'» сохранён. Чтобы назначить сотруднику, сохрани мотивацию.';presetNote.textContent='';});
 f.onsubmit=appContext.run(f.querySelector('[type=submit]'),async()=>{if(f.querySelector('dialog[open]'))return;if(![...rows.children].every(validateRule)||!discard('motivation'))return;const config=readConfig();await appContext.api('/plus/motivations',{rows:[{id,config,version:state.motivations.find(x=>x.employee_id===id)?.updated_at??null}]});await reloadPayroll(month,id,'motivation');
 });
 function updateNorm() {
   const note=appContext.$('payNormNote');if(!note)return;
   const mode=f.elements.mode.value;
   note.hidden=mode!=='prorated';
   note.textContent=mode==='prorated'?`Сохранена прежняя норма: ${normMinutes/60} ч. Чтобы использовать обычный месячный оклад, выбери «Месячный оклад».`:'';
 }
 f.elements.mode.addEventListener('change',updateNorm);
 updateNorm();
 const calc=appContext.$('salaryCalc');
 if(calc){
   const extra=appContext.$('extraAdjustments');calc.addEventListener('invalid',event=>{const section=event.target.closest('details');if(section)section.open=true;},true);
   function addAdjustment(a={kind:'bonus',amountCents:0,comment:''}){const row=document.createElement('div');row.className='plus-grid adjustment-row';row.innerHTML=`<label class="lab">Тип<select name="extraKind"><option value="bonus" ${a.kind==='bonus'?'selected':''}>Премия</option><option value="deduction" ${a.kind==='deduction'?'selected':''}>Удержание</option></select></label>${appContext.field('Сумма, ₽',`name="extraAmount" inputmode="decimal" data-arithmetic required value="${a.amountCents/100}"`)}${appContext.field('Основание',`name="extraComment" maxlength="200" required value="${appContext.esc(a.comment)}"`)}<button type="button">Удалить</button>`;extra.append(row);row.querySelector('button').onclick=()=>{row.remove();calc.dispatchEvent(new Event('input',{bubbles:true}));};}
   const seenKinds=new Set();for(const a of last?.adjustments||[]){if(seenKinds.has(a.kind))addAdjustment(a);seenKinds.add(a.kind);}
   appContext.$('addAdjustment').onclick=()=>{addAdjustment();calc.dispatchEvent(new Event('input',{bubbles:true}));};if(!e.active||state.paidIds?.includes(id))calc.querySelectorAll('input,select,textarea,button').forEach(el=>el.disabled=true);
   const resultHost=appContext.$('payResult'),commit=appContext.$('payCommit'),draftButton=appContext.$('payDraft');
   const canCommit=e.active&&state.locked&&!state.paidIds?.includes(id)&&!(c.mode==='workdays'&&state.calendar?.verified===false);
   let preview=null,formRevision=0,saving=false,previewTimer=null,previewSequence=0;
   const values=()=>{
     const d=new FormData(calc),adjustments=[];
     for(const kind of ['bonus','deduction']){const amount=appContext.payNumber(d.get(kind));if(amount){const comment=String(d.get(kind+'Comment')||'').trim();if(!comment)throw Error('Укажи основание: '+(kind==='bonus'?'премия':'удержание'));adjustments.push({kind,amount,comment});}}
     for(const row of extra.children){adjustments.push({kind:row.querySelector('[name=extraKind]').value,amount:appContext.payNumber(row.querySelector('[name=extraAmount]').value),comment:row.querySelector('[name=extraComment]').value});}
     if([...calc.querySelectorAll('[name=actual],[name=conditionFact]')].some(el=>el.value.trim()===''))throw Error('Есть незаполненные показатели. Введи факт или 0 во вкладке «Показатели».');
     return {id,month,factVersion:source?.updated_at??null,draftVersion:draftRow?.updated_at??null,calculationVersion:state.calculations.find(x=>x.employee_id===id)?.updated_at??null,motivationVersion:state.motivations.find(x=>x.employee_id===id)?.updated_at,
       actual:d.getAll('actual').map(appContext.payNumber),conditions:Object.fromEntries([...calc.querySelectorAll('[name=conditionFact]')].map(el=>[el.dataset.factKey||el.dataset.condition,appContext.payNumber(el.value)])),adjustments,bonus:appContext.payNumber(d.get('bonus')),
       deduction:appContext.payNumber(d.get('deduction')),advance:appContext.payNumber(d.get('advance')),
       override:d.get('override')===''?null:appContext.payNumber(d.get('override')),reason:d.get('reason')};
   };
   const render=(r,label)=>{
     if(!calc.isConnected||ticket!==appContext.viewNo)return;
     const details=r.workdays?`<p class="muted">Рабочих дней по норме: ${r.workdays.plannedDays}. Норма: ${(r.workdays.plannedMinutes??r.workdays.plannedDays*480)/60} ч. Оплачиваемые отметки ОТ и К: ${r.workdays.creditedDays} дн. (${(r.workdays.creditedMinutes??r.workdays.creditedDays*480)/60} ч). ${r.workdays.verified!==false?'':'Календарь не подтверждён — начисление сохранить нельзя.'}</p>`:'';
     for(const el of calc.querySelectorAll('[data-pay-metric]')){const m=r.metrics[Number(el.dataset.payMetric)];const current=c.metrics[Number(el.dataset.payMetric)];el.querySelector('[data-earned]').textContent=m&&m.name===current.name?appContext.metricResultInfo(m,appContext.rub)+' → '+appContext.rub(m.earned):'';}
     const adjustments=r.override==null?'':`<p class="muted">Расчёт по мотивации: ${appContext.rub(r.computed)}. Ручная корректировка: ${appContext.esc(r.reason)}.</p>`;
     const metricSource=m=>{const key=factKey(m.name,m.unit,m.period),note=last?.factNotes?.[key]||source?.facts?.[key];return (note?.scope==='shared'?'Общий показатель':'Индивидуальный факт')+(note?.comment?' · '+note.comment:'');};
     resultHost.innerHTML=`<h3>${label}</h3><div class="stat-band"><span>Основная часть<strong>${appContext.rub(r.base)}</strong></span><span>Начислено<strong>${appContext.rub(r.gross)}</strong></span><span>Аванс<strong>${appContext.rub(r.advance)}</strong></span><span>Зарплата после аванса<strong>${appContext.rub(r.payout)}</strong></span></div>${details}<p>Премия: ${appContext.rub(r.bonusCents??Math.round((r.bonus||0)*100))} · Удержания: ${appContext.rub(r.deductionCents??Math.round((r.deduction||0)*100))}</p>${adjustments}${r.adjustments?.length?`<ul>${r.adjustments.map(a=>`<li>${a.kind==='bonus'?'+':'−'}${appContext.rub(a.amountCents)} · ${appContext.esc(a.comment)}</li>`).join('')}</ul>`:''}${appContext.resultTable(['Показатель','Условие','Факт','Источник / комментарий','Начислено'],r.metrics.map(m=>[m.name,appContext.metricResultInfo(m,appContext.rub),String(m.actual)+' '+(m.unit||'ед.'),metricSource(m),appContext.rub(m.earned)+(m.earned===0?' · ноль по правилу':'')]))}`;
   };
   calc.addEventListener('input',()=>{
     formRevision++;
     preview=null;
     commit.disabled=true;if(draftButton)draftButton.disabled=true;
     resultHost.textContent='Предварительный расчёт обновляется…';calc.querySelectorAll('[data-earned]').forEach(el=>el.textContent='');
     clearTimeout(previewTimer);
     previewTimer=setTimeout(()=>{if(calc.isConnected&&ticket===appContext.viewNo&&!saving&&!state.paidIds?.includes(id)&&calc.checkValidity())runPreview().catch(error=>{if(calc.isConnected&&ticket===appContext.viewNo)resultHost.textContent=error.message;});else if(calc.isConnected&&ticket===appContext.viewNo)resultHost.textContent='Заполни показатели для расчёта.';},450);
   });
   async function runPreview(){
     const input=values(),revision=formRevision,sequence=++previewSequence;
     let result;
     try{result=await appContext.api('/plus/payroll',input);}catch(error){if(sequence===previewSequence&&revision===formRevision)throw error;return;}
     if(sequence!==previewSequence||revision!==formRevision||!calc.isConnected||ticket!==appContext.viewNo)return;
     preview={input,result};
     commit.disabled=!canCommit||saving;if(draftButton)draftButton.disabled=saving;
     render(result,'Предварительный расчёт');
   }
   calc.onsubmit=appContext.run(calc.querySelector('[type=submit]'),async()=>{clearTimeout(previewTimer);await runPreview();});
   if(draftButton)draftButton.onclick=async()=>{if(!preview||saving||!calc.reportValidity()||!discard('calculation'))return;const {input}=preview;saving=true;clearTimeout(previewTimer);const controls=[...calc.querySelectorAll('input,select,textarea,button')].filter(el=>!el.disabled);controls.forEach(el=>el.disabled=true);try{await appContext.api('/plus/payroll',{...input,draft:true});if(calc.isConnected&&ticket===appContext.viewNo)await payrollView(++appContext.viewNo,month,id);}catch(error){appContext.error(error);}finally{saving=false;controls.forEach(el=>el.disabled=false);}};
   commit.onclick=async()=>{
     if(!preview||saving||!canCommit||!calc.reportValidity())return;
     if(!discard('calculation')||!confirm('Сохранить начисление сотрудника за '+month+'?'))return;
     const {input,result}=preview;
     saving=true;
     commit.disabled=true;
     clearTimeout(previewTimer);
     const controls=Array.from(calc.querySelectorAll('input,select,textarea,button')).filter(el=>!el.disabled);
     controls.forEach(el=>el.disabled=true);
     try{
       await appContext.api('/plus/payroll',{...input,save:true,preview:Object.fromEntries(
         ['base','gross','advance','payout','minutes','metrics','workdays','adjustments'].filter(key=>result[key]!==undefined).map(key=>[key,result[key]]))});
       if(calc.isConnected&&ticket===appContext.viewNo)await payrollView(++appContext.viewNo,month,id);
     }catch(error){
       preview=null;
       resultHost.textContent='Пересчитай начисление перед сохранением.';
       appContext.error(error);
     }finally{
       saving=false;
       controls.forEach(el=>el.disabled=false);
       commit.disabled=!canCommit||!preview;
     }
   };
   if(lastFinal)render(last,(source?.updated_at??null)!==(last.factVersion??null)?'Прежнее начисление · показатели изменены':last.config&&JSON.stringify(last.config)!==JSON.stringify(c)?'Сохранённое начисление · мотивация изменена, пересчитай':'Сохранённое начисление');else if(last)render(last,'Сохранённые показатели · черновик, не начислено');if((!lastFinal||(source?.updated_at??null)!==(lastFinal.factVersion??null))&&calc.checkValidity()&&!state.paidIds?.includes(id))runPreview().catch(error=>{if(calc.isConnected&&ticket===appContext.viewNo)resultHost.textContent=error.message;});
 }
 }

 function readiness(id){return factReadiness(configs.get(id),month,records.get(id),lastFor(id));}
 function stale(id){const r=saved.get(id),p=payments?.rows.find(x=>x.id===id);return !!r&&((r.factVersion??null)!==(records.get(id)?.updated_at??null)||r.config&&JSON.stringify(r.config)!==JSON.stringify(configs.get(id))||p?.calculation_current===0);}
 function previewInput(id){const c=configs.get(id),r=lastFor(id),source=records.get(id),facts=k=>readFact(source,r,k).value;return {id,month,factVersion:source?.updated_at??null,motivationVersion:versionFor(id),calculationVersion:state.calculations.find(x=>x.employee_id===id)?.updated_at??null,draftVersion:draftsById.get(id)?.updated_at??null,actual:c.metrics.map(m=>isDue(m,month)?facts(factKey(m.name,m.unit,m.period)):0),conditions:Object.fromEntries(c.metrics.filter(m=>m.condition&&isDue(m,month)).map(m=>[factKey(m.condition,'%',m.period),facts(factKey(m.condition,'%',m.period))])),...(r?.adjustments?{adjustments:r.adjustments.map(a=>({kind:a.kind,amount:a.amountCents/100,comment:a.comment}))}:{bonus:r?.bonus??0,deduction:r?.deduction??0}),advance:(state.advances?.find(x=>x.employee_id===id)?.cents??r?.advance??0)/100,override:r?.override??null,reason:r?.reason??''};}
 let previewFrame=0;
 function refreshPreview(){
   if(previewFrame)return;
   previewFrame=requestAnimationFrame(()=>{
     previewFrame=0;if(ticket!==appContext.viewNo)return;
     if(activeTab==='salary'&&!detailOpen)drawPeople();
     if(activeTab==='metrics')drawReport();
   });
 }
 async function previewPeople(){
   const ids=activeEmployees.filter(e=>configs.has(e.id)&&!paid.has(e.id)&&(!saved.has(e.id)||stale(e.id))&&readiness(e.id).ready).map(e=>e.id);
   let cursor=0;
   async function job(){
     while(cursor<ids.length&&ticket===appContext.viewNo){
       const id=ids[cursor++];
       try{previews.set(id,await appContext.api('/plus/payroll',previewInput(id)));}
       catch(e){previewErrors.set(id,e.message);}
       refreshPreview();
     }
   }
   await Promise.all(Array.from({length:Math.min(4,ids.length)},job));
 }
 function openPersonFacts(id,fieldKey=null){
   if(staffMode||activeTab!=='facts'){const params=new URLSearchParams({month,tab:'facts'});if(id)params.set('employee',id);location.hash='#payroll?'+params;return;}
   showTab('facts');factsPanel.focusPerson(id,fieldKey);
 }
 function openStaff(id){
   if(!discard())return;const params=new URLSearchParams({month,employee:id});if(department.value)params.set('department',department.value);location.hash='#payroll-staff?'+params;
 }
 function drawStaff(){
   const host=appContext.$('payStaffList');if(!host)return;const search=appContext.$('payStaffSearch');search.oninput=drawStaff;const needle=search.value.trim().toLocaleLowerCase('ru');
   const list=activeEmployees.filter(e=>!department.value||deptKey(e)===department.value).filter(e=>{const c=configs.get(e.id);return !needle||[e.name,e.position,e.department,c?.position,c?.templateName,...(c?.metrics||[]).map(m=>m.name)].join(' ').toLocaleLowerCase('ru').includes(needle);});
   host.innerHTML=`<div class="pay-staff-overview"><span><strong>${activeEmployees.length}</strong> активных</span><span><strong>${activeEmployees.filter(e=>configs.has(e.id)).length}</strong> с мотивацией</span><span><strong>${activeEmployees.reduce((n,e)=>n+(configs.get(e.id)?.metrics.length||0),0)}</strong> показателей</span></div><div class="pay-staff-list">${list.map(e=>{const c=configs.get(e.id),metrics=c?.metrics||[];return `<button type="button" class="pay-staff-row" data-staff-person="${appContext.esc(e.id)}"><span class="pay-staff-identity"><strong>${appContext.esc(e.name)}</strong><small>${appContext.esc([c?.position||e.position,e.department].filter(Boolean).join(' · ')||'Без подразделения')}</small></span><span class="pay-staff-rules">${c?`<strong>${appContext.rub(c.baseCents)} <small>основа</small></strong><span>${metrics.length?metrics.map(m=>`<span>${appContext.esc(m.name)}${m.unit?` <small>${appContext.esc(m.unit)}</small>`:''}</span>`).join(''):'<small>Только основная оплата</small>'}</span>`:'<strong class="flag">Мотивация не назначена</strong>'}</span><span class="pay-staff-action">${c?'Изменить':'Назначить'} →</span></button>`;}).join('')||'<p class="muted">Никого не найдено. Измени поиск или подразделение.</p>'}</div>`;
   host.querySelectorAll('[data-staff-person]').forEach(b=>b.onclick=()=>{if(!discard('motivation'))return;person.value=b.dataset.staffPerson;previousPerson=person.value;staffOpen=true;showEmployee();appContext.$('payDetailHead').scrollIntoView({block:'start'});});
 }
 function drawReadiness(list){
   const host=appContext.$('payReadiness');if(!host)return;
   const active=list.filter(e=>e.active||(state.employeeSegments||[]).some(segment=>segment.employee_id===e.id)),noMotivation=active.filter(e=>!configs.has(e.id)),missing=[];
   for(const e of active)if(configs.has(e.id)&&!paid.has(e.id))for(const field of readiness(e.id).missing)missing.push({e,field});
   const recalculate=active.filter(e=>saved.has(e.id)&&stale(e.id)&&!paid.has(e.id));
   const accrued=active.filter(e=>saved.has(e.id)&&!stale(e.id)).length;
   const waitingPayment=active.filter(e=>saved.has(e.id)&&!paid.has(e.id)&&!stale(e.id));
   const issueCount=noMotivation.length+missing.length+recalculate.length+(state.locked?0:1);
   const item=(tone,title,text,action='')=>`<li class="pay-readiness-item" data-tone="${tone}"><div><strong>${title}</strong><small>${text}</small></div>${action?`<div class="pay-readiness-actions">${action}</div>`:''}</li>`;
   const items=[];
   if(noMotivation.length)items.push(item('error','Нужна мотивация',`${noMotivation.length} сотруд.`,noMotivation.slice(0,3).map(e=>`<button type="button" data-ready-motivation="${appContext.esc(e.id)}">${appContext.esc(e.name)}</button>`).join('')));
   if(missing.length){
     const factButton=({e,field},label)=>`<button type="button" data-ready-fact="${appContext.esc(e.id)}" data-ready-field="${appContext.esc(field.key)}">${label||`${appContext.esc(e.name)} · ${appContext.esc(field.name)}`}</button>`;
     items.push(item('error','Не заполнены показатели',`${missing.length} значений`,factButton(missing[0],'Заполнить показатели')+(missing.length>1?`<details class="pay-readiness-details" ${host.querySelector('.pay-readiness-details')?.open?'open':''}><summary>К конкретному показателю</summary><div>${missing.slice(0,5).map(f=>factButton(f)).join('')}${missing.length>5?`<small>Ещё ${missing.length-5} — в общей форме показателей.</small>`:''}</div></details>`:'')));
   }
   if(recalculate.length)items.push(item('warning','Расчёт устарел',`${recalculate.length} сотруд. · изменились факты, ставка или оплата`,recalculate.slice(0,3).map(e=>`<button type="button" data-ready-recalculate="${appContext.esc(e.id)}">Пересчитать · ${appContext.esc(e.name)}</button>`).join('')));
   if(!state.locked)items.push(item('warning','Табель ещё открыт','Закрой табель для сохранения начислений.',`<a class="btn" href="#timesheet?month=${encodeURIComponent(month)}">Проверить табель</a>`));
   if(!issueCount)items.push(item('done','Исходные данные готовы',`${accrued} начислений сохранено · ${waitingPayment.length} ожидают выплаты или закрытия`,waitingPayment[0]?`<button type="button" data-ready-recalculate="${appContext.esc(waitingPayment[0].id)}">Открыть выплаты</button>`:''));
   host.innerHTML=`<section class="pay-readiness" aria-label="Готовность расчёта"><div class="pay-readiness-head"><div><strong>${issueCount?'До начисления':'Месяц готов'}</strong><small>${issueCount?`${issueCount} блокирующих пунктов`:'Проверки исходных данных пройдены'}</small></div><span>${accrued} / ${active.length} начислено</span></div><ul>${items.join('')}</ul></section>`;
   host.querySelectorAll('[data-ready-fact]').forEach(b=>b.onclick=()=>openPersonFacts(b.dataset.readyFact,b.dataset.readyField));
   host.querySelectorAll('[data-ready-motivation]').forEach(b=>b.onclick=()=>openStaff(b.dataset.readyMotivation));
   host.querySelectorAll('[data-ready-recalculate]').forEach(b=>b.onclick=()=>{person.value=b.dataset.readyRecalculate;previousPerson=person.value;detailOpen=true;activeTab='salary';showEmployee();});
 }
 function drawPeople(){const root=appContext.$('payPeople');if(!root)return;
 const list=employees.filter(e=>!department.value||deptKey(e)===department.value),groups=new Map(),amount=v=>v==null?'—':appContext.rub(v);let total=0,known=0,final=0;const totals={advanceCash:0,advanceBank:0,salaryCash:0,salaryBank:0};let splitKnown=0;drawReadiness(list);
 const breakdown=(e,result)=>{
   if(!result)return '<p class="muted">Сумма появится после заполнения показателей и предварительного расчёта.</p>';
   const metrics=(result.metrics||[]).map(m=>`<li><span><strong>${appContext.esc(m.name)}</strong><small>${appContext.esc(String(m.actual)+' '+(m.unit||'ед.'))} · ${appContext.esc(appContext.metricResultInfo(m,appContext.rub))}</small></span><strong>${amount(m.earned)}</strong></li>`).join('');
   const adjustments=(result.adjustments||[]).map(a=>`<li><span><strong>${a.kind==='bonus'?'Дополнительная премия':'Удержание'}</strong><small>${appContext.esc(a.comment)}</small></span><strong>${a.kind==='bonus'?'+':'−'}${amount(a.amountCents)}</strong></li>`).join('');
   return `<div class="pay-breakdown"><div><span class="pay-step-kicker">За что начислено</span><ul><li><span><strong>Основная оплата</strong><small>${result.workdays?`${result.workdays.creditedDays} оплачиваемых дн. из ${result.workdays.plannedDays}`:'По закреплённой мотивации'}</small></span><strong>${amount(result.base)}</strong></li>${metrics||'<li><span>Дополнительных показателей нет</span><strong>—</strong></li>'}${adjustments}</ul>${result.override!=null?`<p class="flag">Ручная корректировка итога: ${amount(result.override)} · ${appContext.esc(result.reason||'без пояснения')}</p>`:''}</div><button type="button" data-person="${appContext.esc(e.id)}">Открыть расчёт и выплаты →</button></div>`;
 };
 for(const e of list){
   const p=payments?.rows.find(x=>x.id===e.id),r=saved.get(e.id),d=draftsById.get(e.id)?.calculation,pr=previews.get(e.id),needs=stale(e.id),ready=readiness(e.id),current=r&&!needs||paid.has(e.id),plan=!!p?.version,result=current?r:pr||(d&&(d.factVersion??null)===(records.get(e.id)?.updated_at??null)?d:null),delta=current?(p?.correction_cents||0):0,gross=result?result.gross+delta:null;
   const advanceCash=p?(plan?(p.advance_cash||0):0):null,advanceBank=p?(plan?(p.advance_bank||0):(p.previous_advance??result?.advance??0)):null,advance=result?(p?((advanceCash||0)+(advanceBank||0)):result.advance):null,payout=gross==null?null:gross-advance;
   const salaryCash=p?(plan?(p.salary_cash||0):0):null,salaryBank=p?(plan?(p.salary_bank||0):(p.calculated?(p.previous_salary??Math.max(0,payout||0)):null)):null;
   if(gross!=null){known++;total+=gross;}if(current&&r)final++;
   if(p&&[advanceCash,advanceBank,salaryCash,salaryBank].every(v=>v!=null)){splitKnown++;totals.advanceCash+=advanceCash;totals.advanceBank+=advanceBank;totals.salaryCash+=salaryCash;totals.salaryBank+=salaryBank;}
   const status=paid.has(e.id)||p?.salary_at?'Выдано':!e.active?'В истории':!configs.has(e.id)?'Нет мотивации':needs?(ready.ready?'Пересчитать':'Не все показатели'):r?'Начислено':!ready.ready?`${ready.missing.length} не заполнено`:previewErrors.has(e.id)?'Проверь расчёт':result?'Предварительно':'Считается…';
   const key=deptKey(e);if(!groups.has(key))groups.set(key,{name:e.department||'Без подразделения',rows:[]});groups.get(key).rows.push({e,result,gross,advanceCash,advanceBank,salaryCash,salaryBank,payout,status,missing:!current&&e.active&&configs.has(e.id)?ready.missing:[],detail:previewErrors.get(e.id)||'',estimate:!current&&gross!=null});
 }
 root.innerHTML=`<div class="pay-summary-cards pay-summary-totals"><div class="pay-summary-grand"><small>Начислено · ${known} из ${list.length}</small><strong>${amount(known?total:null)}</strong></div><div><small>Аванс · наличными</small><strong>${amount(splitKnown?totals.advanceCash:null)}</strong></div><div><small>Аванс · безналичными</small><strong>${amount(splitKnown?totals.advanceBank:null)}</strong></div><div><small>Зарплата · наличными</small><strong>${amount(splitKnown?totals.salaryCash:null)}</strong></div><div><small>Зарплата · безналичными</small><strong>${amount(splitKnown?totals.salaryBank:null)}</strong></div><div><small>Сохранено начислений</small><strong>${final} из ${list.length}</strong></div></div>${[...groups.values()].map(g=>`<section class="pay-dept-list"><h3>${appContext.esc(g.name)} <small>${g.rows.length} чел.</small></h3><div class="monthly-pay-scroll"><table class="monthly-pay-table payroll-money-table"><thead><tr><th>Сотрудник</th><th>Начислено</th><th>Аванс нал.</th><th>Аванс безнал.</th><th>ЗП нал.</th><th>ЗП безнал.</th><th>Статус</th><th><span class="sr-only">Состав</span></th></tr></thead><tbody>${g.rows.map(({e,result,gross,advanceCash,advanceBank,salaryCash,salaryBank,status,missing,detail,estimate})=>`<tr class="pay-money-row"><td><strong>${appContext.esc(e.name)}</strong><small>${appContext.esc(e.position||'')}</small></td><td data-label="Начислено"><strong class="pay-money-total">${amount(gross)}</strong>${estimate?'<small class="pay-estimate">предварительно</small>':''}</td><td data-label="Аванс нал.">${amount(advanceCash)}</td><td data-label="Аванс безнал.">${amount(advanceBank)}</td><td data-label="ЗП нал.">${amount(salaryCash)}</td><td data-label="ЗП безнал.">${amount(salaryBank)}</td><td class="pay-money-status" title="${appContext.esc(detail)}"><span>${appContext.esc(status)}</span>${missing.length?`<button type="button" data-person-facts="${appContext.esc(e.id)}">Заполнить показатели</button>`:''}</td><td><button type="button" class="pay-breakdown-toggle" data-summary-toggle="${appContext.esc(e.id)}" aria-expanded="false" aria-controls="pay-breakdown-${appContext.esc(e.id)}">За что ↓</button></td></tr><tr class="pay-breakdown-row" id="pay-breakdown-${appContext.esc(e.id)}" hidden><td colspan="8">${breakdown(e,result)}</td></tr>`).join('')}</tbody></table></div></section>`).join('')||'<p>Нет доступных сотрудников.</p>'}`;
 root.querySelectorAll('[data-person-facts]').forEach(b=>b.onclick=()=>openPersonFacts(b.dataset.personFacts));
 root.querySelectorAll('[data-summary-toggle]').forEach(b=>b.onclick=()=>{const row=appContext.$(b.getAttribute('aria-controls')),open=row.hidden;row.hidden=!open;b.setAttribute('aria-expanded',String(open));b.textContent=open?'Скрыть ↑':'За что ↓';if(open)row.closest('.monthly-pay-scroll').scrollLeft=0;});
 root.querySelectorAll('[data-person]').forEach(b=>b.onclick=()=>{if(!discard('facts'))return;person.value=b.dataset.person;previousPerson=person.value;detailOpen=true;showEmployee();showTab('salary');appContext.$('payDetailHead').scrollIntoView({block:'start'});});}
 function rememberPayrollView(tab){
   if(typeof history==='undefined'||!location.hash.startsWith('#payroll'))return;
   const params=new URLSearchParams({month});
   if(department.value)params.set('department',department.value);
   if((tab==='motivation'&&staffOpen||tab==='history'||tab==='salary'&&detailOpen)&&person.value)params.set('employee',person.value);
   history.replaceState(history.state,'','#'+routeFor(tab)+'?'+params);payrollDraft.path=location.hash;
 }
 function showTab(tab){activeTab=staffMode?'motivation':tab;rememberPayrollView(activeTab);const detail=!staffMode&&activeTab==='salary'&&detailOpen,staffList=staffMode&&!staffOpen;const staffPanel=appContext.$('payStaffPanel');if(staffPanel)staffPanel.hidden=!staffList;appContext.$('payPeoplePanel').hidden=activeTab!=='salary'||detail;appContext.$('payMetricsPanel').hidden=activeTab!=='facts';appContext.$('payMetricReport').hidden=activeTab!=='metrics';const historyPanel=appContext.$('payHistoryPanel');if(historyPanel)historyPanel.hidden=activeTab!=='history';appContext.$('payPersonPicker').hidden=true;appContext.$('payImportPanel').hidden=activeTab!=='motivation'||!staffList;appContext.$('payDetailHead').hidden=!(detail||staffMode&&staffOpen);appContext.$('payBack').textContent=staffMode?'‹ К списку сотрудников':'‹ К своду';appContext.$('payOpenFacts').hidden=staffMode;editor.hidden=!(detail||staffMode&&staffOpen);for(const child of editor.children){const motivationPart=['payMotivation','payMotivationUpload'].includes(child.id);child.hidden=activeTab==='motivation'?!motivationPart:motivationPart;}const motivation=appContext.$('payMotivation');if(activeTab==='motivation'&&motivation)motivation.open=true;
 document.querySelectorAll('[data-pay-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.payTab===activeTab)));if(staffList)drawStaff();if(activeTab==='salary'&&!detail)drawPeople();if(activeTab==='facts')factsPanel.render(department.value);if(activeTab==='metrics')drawReport();if(activeTab==='history')drawHistory();}
 function drawHistory(){
   const picker=appContext.$('payHistoryPerson'),host=appContext.$('payHistoryRecords'),list=employees.filter(e=>!department.value||deptKey(e)===department.value);
   picker.innerHTML=appContext.options(list.map(e=>[e.id,e.name]),list.some(e=>e.id===picker.value)?picker.value:person.value);
   const id=picker.value;person.value=id;previousPerson=id;host.innerHTML=id?`<details class="pay-record-panel" open data-pay-statement="${appContext.esc(id)}"><summary>Расчётный листок и выплаты</summary><div data-record-body></div></details><details class="pay-record-panel" open data-pay-history="${appContext.esc(id)}"><summary>Изменения начислений и мотиваций</summary><div data-record-body></div></details>`:'<p>Нет доступных сотрудников.</p>';
   picker.onchange=()=>{person.value=picker.value;previousPerson=picker.value;rememberPayrollView('history');drawHistory();};bindPayrollRecords(host,appContext,month,{manager:true});
 }
 function drawReport(){drawMetricReport(appContext.$('payMetricReport'),{ctx:appContext,month,employees,configs,records,lastFor,paid,filter:department.value,totalFor:id=>{const r=paid.has(id)||!stale(id)?saved.get(id):null;return r?r.gross+(payments?.rows.find(x=>x.id===id)?.correction_cents||0):previews.get(id)?.gross??null;},onInput:()=>openPersonFacts(person.value),onPerson:id=>{if(!discard('facts'))return;person.value=id;previousPerson=id;detailOpen=true;activeTab='salary';showEmployee();}});}
 document.querySelectorAll('[data-pay-tab]').forEach(b=>b.onclick=async()=>{if(b.dataset.payTab!=='facts'&&factsPanel.dirty()){try{await factsPanel.flush();}catch{return;}}if(b.dataset.payTab==='salary')detailOpen=false;showTab(b.dataset.payTab);});
 appContext.$('payBack').onclick=()=>{if(staffMode){staffOpen=false;showEmployee();}else{detailOpen=false;showTab('salary');}};appContext.$('payOpenFacts').onclick=()=>openPersonFacts(person.value);
 function showEmployee(){const imported=baseline?.import;edit();baseline=drafts();if(imported!=null)baseline.import=imported;updatePayrollStatus();showTab(activeTab);}
 department.onchange=()=>{
   if(dirty('facts')&&!confirm('Есть несохранённые изменения в карточке или импорте. Сменить подразделение?')){department.value=previousDept;return;}
   previousDept=department.value;person.innerHTML=appContext.options(employees.filter(e=>!previousDept||deptKey(e)===previousDept).map(e=>[e.id,e.name]),person.value);previousPerson=person.value;detailOpen=false;staffOpen=false;showEmployee();factsPanel.render(department.value);
 };
 person.onchange=()=>{if(dirty('facts')&&!confirm('Есть несохранённые изменения в карточке. Сменить сотрудника?')){person.value=previousPerson;return;}previousPerson=person.value;showEmployee();};
 showEmployee();if(activeTab==='facts'&&selected)factsPanel.focusPerson(selected);previewPeople().catch(appContext.error);
}

async function timeGridView(ticket,month=appContext.accountingMonth||appContext.monthNow()){
 appContext.accountingMonth=month;
 const data=await appContext.api('/hr?month='+encodeURIComponent(month));
 if(ticket!==appContext.viewNo)return;
 const [year,m]=data.month.split('-').map(Number),days=new Date(Date.UTC(year,m,0)).getUTCDate();
 const dates=Array.from({length:days},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
 const esc=appContext.esc,sourcePeople=appContext.selectAccess(data,'time').filter(e=>e.active||(data.employeeSegments||[]).some(s=>s.employee_id===e.id));
 const people=sourcePeople.flatMap(e=>{const segments=(data.employeeSegments||[]).filter(s=>s.employee_id===e.id);return segments.length?segments.map(segment=>({...e,department_id:segment.department_id,department:segment.department_name||'Без подразделения',segment})): [e];});
 const byId=new Map(people.map(e=>[e.id,e])),key=(id,day)=>id+'|'+day;
 const confirmed=new Map(data.time.map(row=>[key(row.employee_id,row.day),row]));
 for(const vacation of data.vacations){
   if(vacation.status!=='approved'||!byId.has(vacation.employee_id))continue;
   for(const day of dates){
     if(day>=vacation.starts&&day<=vacation.ends)confirmed.set(key(vacation.employee_id,day),{mark:'ОТ',minutes:0});
   }
 }
 const pending=new Map();
 const versions=new Map((data.timeVersions||[]).map(r=>[key(r.employee_id,r.day),r.version]));
 const journalKey=(appContext.user?.id||'test')+':'+month;
 if(!journals.has(journalKey))journals.set(journalKey,timeJournal(tabStorage(),appContext.user?.id||'test',month));
 const journal=journals.get(journalKey),failed=new Map(journal.rows);
 const paid=new Set(data.paidIds||[]),permitted=new Set(data.access?.writeTime||people.map(e=>e.id));
 const editable=(id,day)=>data.canWriteTime&&!paid.has(id)&&permitted.has(id)&&confirmed.get(key(id,day))?.mark!=='ОТ';
 for(const [k,r] of failed)if(!byId.has(r.id)||!permitted.has(r.id)||!dates.includes(r.day)){failed.delete(k);journal.remove(k);}
 const labels={'В':'Выходной','Б':'Больничный','К':'Командировка','О':'Отгул','ОТ':'Отпуск'};
 const tones={'В':'weekend','Б':'sick','К':'trip','О':'day-off','ОТ':'vacation'};
 const calendarFor=(id,day)=>{const segment=(data.employeeSegments||[]).find(s=>s.employee_id===id&&(!day||day>=s.segment_start&&day<s.segment_end));return segment?data.calendars?.[segment.department_id]??data.calendar:data.employeeCalendars?.[id]??data.calendars?.[byId.get(id)?.department_id]??data.calendar;};
 const norm=(id,day)=>calendarFor(id,day)?.days?.find(d=>d.day===day)?.minutes;
 const shift=(id,day)=>calendarFor(id,day)?.days?.find(d=>d.day===day)?.shiftMinutes||norm(id,day)||calendarFor(id,day)?.days?.find(d=>d.minutes>0)?.minutes||480;
 const defaultOff=(day,id)=>calendarDayOff(day,calendarFor(id,day));
 const kind=(day,id)=>calendarDayKind(day,calendarFor(id,day));
 const dayLabel=(day,id)=>kind(day,id)==='holiday'?'Праздничный / перенесённый выходной':kind(day,id)==='weekend'?'Выходной по графику':kind(day,id)==='short'?'Сокращённый день':'Рабочий день';
 const markChoices=[['Р','hours','Смена по графику'],...['В','Б','К','О'].map(mark=>[mark,tones[mark],labels[mark]]),['','','Сбросить']];
 const tone=(entry,day,id)=>!entry||entry.remove?(defaultOff(day,id)?'calendar-weekend':'empty'):tones[entry.mark]||(entry.minutes===0?'weekend':'hours');
 const clock=minutes=>Math.floor(minutes/60)+':'+String(minutes%60).padStart(2,'0');
 const display=entry=>!entry||entry.remove?'':entry.mark||(entry.minutes===0?'В':clock(entry.minutes));
 const title=(entry,day,id)=>!entry||entry.remove?(defaultOff(day,id)?dayLabel(day,id)+' · без записи':'Нет отметки'):labels[entry.mark]||(entry.minutes===0?'Выходной · вручную':'Часы работы');
 const total=person=>clock(dates.reduce((sum,day)=>sum+((!person.segment||day>=person.segment.segment_start&&day<person.segment.segment_end)?confirmed.get(key(person.id,day))?.minutes??0:0),0));
 const confirmedMinutes=data.time.reduce((sum,row)=>sum+(byId.has(row.employee_id)?row.minutes:0),0),markedDays=new Set(data.time.filter(row=>byId.has(row.employee_id)).map(row=>key(row.employee_id,row.day))).size;
 appContext.layout(appContext.pageTitle('Табель','Рабочее время команды, отметки и закрытие периода.')+`<section class="workspace-stat-band" aria-label="Сводка табеля"><div><small>Сотрудников</small><strong>${people.length}</strong></div><div><small>Подтверждённые часы</small><strong>${clock(confirmedMinutes)}</strong></div><div><small>Заполнено дней</small><strong>${markedDays}</strong></div><div class="${data.locked?'':'attention'}"><small>Период</small><strong>${data.locked?'Закрыт':'Открыт'}</strong></div></section><section class="panel section"><div class="plus-grid time-grid-controls">
   <label class="lab">Месяц<input id="gridMonth" type="month" value="${esc(month)}"></label>
   <label class="lab">Подразделение<select id="gridDepartment"><option value="">Все доступные</option>${appContext.options([...new Map(people.map(p=>[deptKey(p),p.department||'Без подразделения'])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'ru')))}</select></label>
   <label class="lab">Найти сотрудника<input type="search" id="gridSearch" placeholder="Фамилия или имя"></label>
   <div class="row form-buttons time-grid-actions"><a class="btn" href="#timecalendar?month=${esc(month)}">Личный календарь</a>
     ${data.canLockTime?`<button id="gridLock">${data.locked?'Открыть месяц':'Закрыть месяц'}</button>`:''}</div>
   </div>
   ${data.canWriteTime?`
   <details class="section" id="gridBatch"><summary>Заполнить отработанные смены</summary><div class="plus-grid">
   <label class="lab">Сотрудник<select id="gridBatchPerson"></select></label>
   <label class="lab">С числа<input id="gridFrom" type="number" min="1" max="${days}" value="1"></label>
   <label class="lab">По число<input id="gridTo" type="number" min="1" max="${days}" value="${days}"></label>
   <label class="lab">Часы за смену<input id="gridHours" inputmode="decimal" placeholder="По графику (или введи часы)"></label></div>
   <p>Выбери фактически отработанные смены. Заполняются только пустые рабочие дни по календарю. Отпуска, выходные и внесённые отметки пропускаются.</p>
   <button id="gridPreview" type="button">Показать смены</button><div id="gridBatchReview" aria-live="polite"></div></details>
   <div id="gridMarks" class="row time-grid-tools" role="group" aria-label="Отметки табеля">
     <span id="gridSelected">Выбери ячейку</span>
     <button type="button" data-time-choice="Р" data-time-tone="hours" disabled>Смена по графику</button>
     ${['В','Б','К','О'].map(mark=>`<button type="button" data-time-choice="${mark}" data-time-tone="${tones[mark]}" disabled>${labels[mark]}</button>`).join('')}
     <button type="button" data-time-choice="" title="Удалить ручную запись, оставить значение календаря" disabled>Сбросить</button>
   </div><div id="gridCellMenu" popover="auto" class="time-cell-menu" aria-label="Быстрые отметки"><strong id="gridMenuLabel"></strong>${markChoices.map(([value,tone,label])=>`<button type="button" data-cell-choice="${value}" data-time-tone="${tone}">${label}</button>`).join('')}</div>`:`<small class="muted">${data.locked?'Месяц закрыт':'Только просмотр'}</small>`}
   <p id="gridNorm">Норма указана отдельно для каждого сотрудника.</p><p id="gridInfo" role="status"></p><div id="gridRecovery" class="row time-grid-tools" hidden><button type="button" id="gridRetry">Повторить сохранение</button><button type="button" id="gridCheck">Сверить с сервером</button><button type="button" id="gridDiscard">Отменить несохранённое и обновить</button></div><div id="gridRecoveryList" hidden></div>
   <div class="time-calendar-legend"><span data-calendar-kind="weekend">Сб / Вс</span><span data-calendar-kind="holiday">Праздник / перенос</span></div>
   <div class="summary-scroll plus-table time-grid"><table class="summary-table">
     <thead><tr><th>Сотрудник</th>${dates.map((d,i)=>`<th scope="col" data-grid-day="${d}" data-calendar-kind="${kind(d)}" ${kind(d)==='short'?'class="calendar-short"':''} title="${dayLabel(d)}">${i+1}<small>${['Вс','Пн','Вт','Ср','Чт','Пт','Сб'][new Date(d+'T00:00:00Z').getUTCDay()]}</small></th>`).join('')}<th scope="col">Часы</th></tr></thead>
     <tbody id="gridRows"></tbody>
   </table></div><div id="gridPager" class="row form-buttons"></div>${data.canWriteTime?'<details class="grid-help"><summary>Информация · быстрый ввод</summary><p>Р / R — смена по графику. В / V — выходной. Enter — следующая ячейка. Двойной или правый клик — меню отметок.</p></details>':''}</section>`);
 const tbody=appContext.$('gridRows'),pager=appContext.$('gridPager'),info=appContext.$('gridInfo'),tools=appContext.$('gridMarks');
 const monthInput=appContext.$('gridMonth'),lock=appContext.$('gridLock'),recovery=appContext.$('gridRecovery'),retry=appContext.$('gridRetry'),discard=appContext.$('gridDiscard'),check=appContext.$('gridCheck'),recoveryList=appContext.$('gridRecoveryList');
 const menu=appContext.$('gridCellMenu');
 const choiceButtons=tools?[...tools.querySelectorAll('[data-time-choice]')]:[];
 let selected=null,page=0,filtered=people,lastError='';
 const rowInputs=()=>[...tbody.querySelectorAll('input[data-date]')];
 const cells=new Map();let highlighted=null;
 const findInput=cell=>cells.get(key(cell.id,cell.day));
 function syncTools(){
   const active=selected&&findInput(selected);
   const busy=!!active&&(pending.has(key(selected.id,selected.day))||failed.has(key(selected.id,selected.day)));
   choiceButtons.forEach(button=>{button.disabled=!active||busy;button.title=!active?'Выбери редактируемую ячейку':busy?'Дождись сохранения или проверь черновик':button.dataset.timeChoice===''?'Удалить ручную запись, оставить значение календаря':'';});
   if(highlighted!==active){if(highlighted)highlighted.closest('td').dataset.timeSelected='false';if(active)active.closest('td').dataset.timeSelected='true';highlighted=active;}
   const label=appContext.$('gridSelected');
   if(label)label.textContent=active?byId.get(selected.id).name+' · '+selected.day.slice(8)+' число':'Ячейка не выбрана';
 }
 function cellMarkup(person,day){
   const id=person.id,k=key(id,day);if(person.segment&&(day<person.segment.segment_start||day>=person.segment.segment_end))return '<td class="time-outside-segment" title="Вне периода работы в этом подразделении">—</td>';const entry=pending.get(k)??failed.get(k)??confirmed.get(k),busy=pending.has(k)||failed.has(k);
   const canEdit=editable(id,day),text=display(canEdit?entry:confirmed.get(k));
   return `<td data-calendar-kind="${kind(day,id)}" data-time-tone="${tone(canEdit?entry:confirmed.get(k),day,id)}" title="${title(canEdit?entry:confirmed.get(k),day,id)}">${canEdit?`<input data-id="${esc(id)}" data-date="${day}"
     aria-label="${esc(person.name)} ${day}" value="${esc(text)}" placeholder="${defaultOff(day,id)?'В':''}" type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" maxlength="20" ${busy?'readonly':''} ${pending.has(k)?'aria-busy="true"':''} ${failed.has(k)?'aria-invalid="true"':''}>`:esc(text||(defaultOff(day,id)?'В':'—'))}</td>`;
 }
 function draw(list){
   filtered=list;
   page=Math.min(page,Math.max(0,Math.ceil(list.length/50)-1));
   pager.hidden=list.length<=50;
   pager.innerHTML=`<button type="button" ${page===0?'disabled':''}>Назад</button><small>${list.length?page*50+1:0}–${Math.min(list.length,(page+1)*50)} / ${list.length}</small><button type="button" ${(page+1)*50>=list.length?'disabled':''}>Далее</button>`;
   const [prev,next]=pager.querySelectorAll('button');
   prev.onclick=()=>{page--;draw(filtered);};
   next.onclick=()=>{page++;draw(filtered);};
   tbody.innerHTML=list.slice(page*50,(page+1)*50).map(person=>`<tr><td><strong>${esc(person.name)}</strong><small>${esc(person.department)} · норма ${calendarFor(person.id,dates[0])?.plannedMinutes/60||0} ч${paid.has(person.id)?' · Выплаты закрыты':''}</small></td>
     ${dates.map(day=>cellMarkup(person,day)).join('')}<td data-time-total="${esc(person.id)}">${total(person)}</td></tr>`).join('');
   cells.clear();for(const input of rowInputs())cells.set(key(input.dataset.id,input.dataset.date),input);
   syncTools();
 }
 function updateCell(id,day){
   if(ticket!==appContext.viewNo)return;
   const k=key(id,day),entry=pending.get(k)??failed.get(k)??confirmed.get(k),input=findInput({id,day});
   if(input){
     input.value=display(entry);
     input.readOnly=pending.has(k)||failed.has(k);
     input.setAttribute('aria-busy',String(pending.has(k)));
     if(failed.has(k))input.setAttribute('aria-invalid','true');else input.removeAttribute('aria-invalid');
     const td=input.closest('td');
     td.dataset.timeTone=tone(entry,day,id);
     td.title=title(entry,day,id);
   }
   const person=people.find(p=>p.id===id&&(!p.segment||day>=p.segment.segment_start&&day<p.segment.segment_end)),hours=input?.closest('tr')?.querySelector('[data-time-total]');
   if(person&&hours)hours.textContent=total(person);
   syncTools();
 }
 function recoveryStatus(message=''){
   if(recovery)recovery.hidden=!failed.size;
   if(retry)retry.disabled=!!pending.size||![...failed.values()].some(r=>editable(r.id,r.day));
   if(check)check.disabled=!!pending.size;
   if(recoveryList){recoveryList.hidden=!failed.size;recoveryList.innerHTML=[...failed.values()].map(r=>`<p class="muted">${esc(byId.get(r.id)?.name)} · ${esc(r.day)}: введено <strong>${esc(display(r)||'пусто')}</strong> · подтверждено при загрузке: ${esc(display(confirmed.get(key(r.id,r.day)))||'пусто')}${editable(r.id,r.day)?'':' · редактирование заблокировано'}</p>`).join('');}
   if(discard)discard.disabled=!!pending.size;
   if(failed.size)info.textContent=(message?message+' ':'')+'Не подтверждено: '+failed.size+'. Введённые значения сохранены '+(journal.durable?'в черновике вкладки.':'только в памяти вкладки — не закрывай её.')+' Итог учитывает только подтверждённые часы.';
   else if(message)info.textContent=message;
 }
 function send(entry){
   const {id,day}=entry,k=key(id,day);
   if(pending.has(k))return;
   failed.delete(k);pending.set(k,entry);journal.put(entry);
   lastError='';updateCell(id,day);recoveryStatus('Сохраняем…');
   const write=(async()=>{
     let ok=false,message;
     try{
       const result=await appContext.api('/plus/time',{month,rows:[entry]});
       if(!journals.has(journalKey)||journals.get(journalKey)!==journal)return false;
       if(entry.remove)confirmed.delete(k);else confirmed.set(k,entry);
       versions.set(k,result.version??entry.version+1);
       journal.remove(k);ok=true;message='Сохранено';
     }catch(error){
       if(journals.get(journalKey)!==journal)return false;
       failed.set(k,entry);
       lastError=message=`${byId.get(id).name}, ${day.slice(8)} число. ${error.message}`;
     }finally{
       pending.delete(k);
       if(ticket===appContext.viewNo&&journals.get(journalKey)===journal){
         updateCell(id,day);
         recoveryStatus(lastError||(!pending.size?message:'Сохраняем…'));
       }
     }
     return ok;
   })();
   timeWrites.add(write);void write.finally(()=>timeWrites.delete(write));return write;
 }
 function commit(input,raw=input.value){
   const {id,date:day}=input.dataset,k=key(id,day);
   if(!id||!day||!editable(id,day)||pending.has(k)||failed.has(k))return;
   const entry=timesheetCell(id,day,raw,shift(id,day)),previous=confirmed.get(k);
   if(!entry){input.setAttribute('aria-invalid','true');info.textContent='Укажи часы (8 или 8:30) либо выбери отметку.';return;}
   input.removeAttribute('aria-invalid');
   if(display(entry)===display(previous)){input.value=display(previous);return Promise.resolve(true);}
   return send({...entry,version:versions.get(k)??0});
 }
 if(retry)retry.onclick=()=>{for(const entry of [...failed.values()])if(editable(entry.id,entry.day))send(entry);};
 if(check)check.onclick=()=>void timeGridView(++appContext.viewNo,month).catch(appContext.error);
 if(discard)discard.onclick=()=>{if(!confirm('Отменить неподтверждённые значения и загрузить актуальный табель?'))return;for(const k of failed.keys())journal.remove(k);failed.clear();void timeGridView(++appContext.viewNo,month).catch(appContext.error);};
 const selectCell=e=>{
   const input=e.target;
   if(!input.dataset.date)return;
   selected={id:input.dataset.id,day:input.dataset.date};
   syncTools();
 };
 tbody.addEventListener('focusin',selectCell);
 tbody.addEventListener('click',selectCell);
 tbody.oninput=e=>{
   const input=e.target;if(!input.dataset.date)return;
   input.removeAttribute('aria-invalid');
   if(['В','Б','К','О','Р','R','V'].includes(input.value.trim().toUpperCase()))void commit(input);
 };
 tbody.addEventListener('focusout',e=>{if(e.target.dataset.date&&!e.relatedTarget?.closest('#gridMarks,#gridCellMenu'))void commit(e.target);});
 tbody.onkeydown=e=>{
   const input=e.target;
   if(!input.dataset.date||e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return;
   const shortcut=timeGridShortcut(e.key);
   const shiftShortcut=['Р','R'].includes(e.key.toUpperCase());
   if(shortcut!==null&&!input.readOnly){e.preventDefault();void commit(input,shiftShortcut?'Р':shortcut);return;}
   if(e.key==='F2'&&!input.readOnly){e.preventDefault();openCellMenu(input);return;}
   const vector={Enter:[1,0],ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
   if(!vector||e.isComposing||!input.dataset.date||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
   e.preventDefault();
   const write=commit(input);
   if(!write&&!input.readOnly)return; // Stay on invalid input, but allow leaving a pending cell.
   const visible=filtered.slice(page*50,(page+1)*50);
   const target=timeGridTarget(visible,dates,input.dataset.id,input.dataset.date,...vector,cell=>{const next=findInput(cell);return !!next&&!next.readOnly;});
   const next=target&&findInput(target);
   next?.focus();next?.select();
   return write;
 };
 tbody.onpaste=e=>{
   if(e.target.dataset.date&&/[\t\r\n]/.test(e.clipboardData.getData('text/plain'))){
     e.preventDefault();
     info.textContent='В табеле заполняются отдельные ячейки.';
   }
 };
 function openCellMenu(input){
   if(!menu?.showPopover||!input?.dataset.date||input.readOnly||!editable(input.dataset.id,input.dataset.date))return;
   input.focus({preventScroll:true});selectCell({target:input});
   if(menu.matches(':popover-open'))menu.hidePopover();
   appContext.$('gridMenuLabel').textContent=byId.get(input.dataset.id).name+' · '+input.dataset.date.slice(8)+' число';
   const r=input.getBoundingClientRect();menu.style.left='8px';menu.style.top='8px';menu.showPopover();
   const w=menu.offsetWidth,h=menu.offsetHeight;
   menu.style.left=Math.max(8,Math.min(r.left,innerWidth-w-8))+'px';
   menu.style.top=Math.max(8,Math.min(r.bottom+5>innerHeight-h-8?r.top-h-5:r.bottom+5,innerHeight-h-8))+'px';
 }
 tbody.addEventListener('dblclick',e=>{if(e.target.dataset.date&&!e.target.readOnly){e.preventDefault();openCellMenu(e.target);}});
 tbody.addEventListener('contextmenu',e=>{if(e.target.dataset.date&&!e.target.readOnly&&menu?.showPopover){e.preventDefault();const input=e.target;setTimeout(()=>{if(input.isConnected&&ticket===appContext.viewNo)openCellMenu(input);},80);}});
 if(menu)for(const btn of menu.querySelectorAll('[data-cell-choice]')){
   btn.onpointerdown=e=>e.preventDefault();btn.onmousedown=e=>e.preventDefault();
   btn.onclick=()=>{const input=selected&&findInput(selected);menu.hidePopover();if(input&&!input.readOnly)void commit(input,btn.dataset.cellChoice);};
 }
 choiceButtons.forEach(button=>{
   button.onpointerdown=e=>e.preventDefault();
   button.onmousedown=e=>e.preventDefault();
   button.onclick=()=>{
     const input=selected&&findInput(selected);
     if(input){void commit(input,button.dataset.timeChoice);}
   };
 });
 const department=appContext.$('gridDepartment'),search=appContext.$('gridSearch'),batchPerson=appContext.$('gridBatchPerson');
 const review=appContext.$('gridBatchReview');
 const clearReview=()=>{if(review)review.replaceChildren();};
 function filterGrid(){
   const needle=search.value.trim().toLocaleLowerCase('ru');
   const list=people.filter(p=>(!department.value||department.value===deptKey(p))&&p.name.toLocaleLowerCase('ru').includes(needle));
   page=0;draw(list);clearReview();
   const normLabel=appContext.$('gridNorm'),chosen=list[0]&&department.value&&list.every(e=>calendarFor(e.id)?.plannedMinutes===calendarFor(list[0].id)?.plannedMinutes&&calendarFor(e.id)?.plannedDays===calendarFor(list[0].id)?.plannedDays)?calendarFor(list[0].id):null;
   for(const th of appContext.root.querySelectorAll('[data-grid-day]')){const d=th.dataset.gridDay;th.dataset.calendarKind=calendarDayKind(d,chosen||data.calendar);th.title=th.dataset.calendarKind==='work'?'Рабочий день':th.dataset.calendarKind==='holiday'?'Праздник / перенос':'Выходной по графику';}
   if(normLabel)normLabel.textContent=chosen?`Норма месяца: ${chosen.plannedDays} рабочих дней · ${chosen.plannedMinutes/60} ч`:'Норма указана отдельно для каждого сотрудника.';
   if(batchPerson){
     const previous=batchPerson.value;
     batchPerson.innerHTML='<option value="">Выбери сотрудника</option>'+appContext.options(list.filter(p=>permitted.has(p.id)&&!paid.has(p.id)).map(p=>[p.id,p.name]),previous);
     if(department.value&&!needle)batchPerson.add(new Option('Всё подразделение · '+department.selectedOptions[0].textContent,'*'));
   }
 }
 department.onchange=filterGrid;search.oninput=filterGrid;
 filterGrid();recoveryStatus();
 if(review){
   const batch=appContext.$('gridBatch');
   batch.addEventListener('input',clearReview);
   batch.addEventListener('change',clearReview);
   const preview=appContext.$('gridPreview');
   preview.onclick=async()=>{
     clearReview();
     if(!await waitForTimesheetWrites()||ticket!==appContext.viewNo)return;
     const first=Number(appContext.$('gridFrom').value),last=Number(appContext.$('gridTo').value);
     const hoursRaw=appContext.$('gridHours').value.trim(),minutes=hoursRaw?workMinutes(hoursRaw):null;
     if(!batchPerson.value||!Number.isInteger(first)||!Number.isInteger(last)||first<1||last>days||last<first||(hoursRaw&&!minutes)){
       review.textContent='Выбери сотрудника, диапазон чисел месяца и длительность смены.';return;
     }
     const targets=batchPerson.value==='*'?filtered:filtered.filter(p=>p.id===batchPerson.value);
     const rows=[],lines=[];
     for(const person of targets){
       const included=[];
       for(const day of dates.slice(first-1,last)){
         const k=key(person.id,day);
         if(defaultOff(day,person.id)||!editable(person.id,day)||confirmed.has(k)||failed.has(k)||pending.has(k))continue;
         included.push(Number(day.slice(-2)));
         rows.push({id:person.id,day,minutes:minutes??shift(person.id,day),scheduleNorm:norm(person.id,day),mark:'',version:versions.get(k)??0});
       }
       if(included.length)lines.push('<li>'+esc(person.name)+' · '+included.join(', ')+'</li>');
     }
     if(!rows.length||rows.length>3000){review.textContent=rows.length?'Сузь период до 3000 смен за раз.':'Пустых рабочих дней для заполнения нет.';return;}
     review.innerHTML='<p>Месяц '+esc(month)+' · смен: '+rows.length+' · всего '+clock(rows.reduce((sum,r)=>sum+r.minutes,0))+'</p><ul>'+lines.join('')+'</ul><button type="button" class="primary">Подтвердить смены</button>';
     const submit=review.querySelector('button');
     submit.onclick=appContext.run(submit,async()=>{
       const write=appContext.api('/plus/time',{month,rows,fillEmpty:true});
       const tracked=write.then(()=>true,()=>false);
       timeWrites.add(tracked);
       try{await write;}finally{timeWrites.delete(tracked);}
       if(ticket!==appContext.viewNo)return;
       for(const row of rows){confirmed.set(key(row.id,row.day),row);versions.set(key(row.id,row.day),row.version+1);}
       draw(filtered);review.textContent='Записано смен: '+rows.length+'.';info.textContent=review.textContent;
     });
   };
 }
 monthInput.onchange=async()=>{
   const next=monthInput.value;
   if(!next||!await waitForTimesheetWrites()){monthInput.value=month;return;}
   if(ticket===appContext.viewNo){history.replaceState(history.state,'','#timesheet?month='+next);await timeGridView(++appContext.viewNo,next).catch(appContext.error);}
 };
 if(lock)lock.onclick=appContext.run(lock,async()=>{
   if(!await waitForTimesheetWrites()||ticket!==appContext.viewNo)return;
   if(failed.size){recoveryStatus('Сначала проверь неподтверждённые значения.');return;}
   if(!confirm((data.locked?'Открыть':'Закрыть')+' табель за '+month+' для всех сотрудников?'))return;
   await appContext.api('/hr/lock',{month,locked:!data.locked});
   if(ticket===appContext.viewNo)await timeGridView(++appContext.viewNo,month);
 });
}
function issuedCents(r){
 return (r.advance_at?r.advance_cash+r.advance_bank:0)+(r.salary_at?r.salary_cash+r.salary_bank+(r.correction_cents||0):0);
}
function paymentRow(r,month){
 const values=r.version?[r.advance_cash,r.advance_bank,r.salary_cash,r.salary_bank]:[0,r.previous_advance||0,0,r.calculated?(r.previous_salary??Math.max(0,(r.accrued||0)-(r.previous_advance||0))):0];
 const editable=r.can_write&&!r.salary_at,paid=r.salary_at&&r.advance_at;
 const date=t=>t?new Date(t).toLocaleString('ru-RU'):'',n=(name,i)=>`<input aria-label="${name}" name="${['advanceCash','advanceBank','salaryCash','salaryBank'][i]}" type="text" inputmode="decimal" required value="${(values[i]||0)/100}" ${!editable||i<2&&r.advance_at?'disabled':''}>`;
 return `<article class="payment-row item-card" data-pay-id="${appContext.esc(r.id)}" data-version="${appContext.esc(r.version||'')}" data-accrued="${r.calculated?r.accrued:''}"><div class="payment-head row between"><div><strong>${appContext.esc(r.name)}</strong><small>${appContext.esc(r.department||'Без отдела')}</small></div><div><small>Начислено</small><strong class="payment-total">${appContext.rub(r.accrued==null?null:r.accrued+(r.correction_cents||0))}</strong>${r.correction_cents?`<small>Корректировки: ${appContext.rub(r.correction_cents)}</small>`:''}</div><span class="flag ${paid?'done':r.advance_at?'active':'draft'}">${paid?'Выплачено · закрыто':r.advance_at?'Аванс выдан':r.calculated?'Ожидает выдачи':'Начисление не готово'}</span></div><p class="payment-reconcile">Фактически выдано <strong>${appContext.rub(issuedCents(r))}</strong>${r.calculated?' · '+((r.accrued+(r.correction_cents||0)-issuedCents(r))<0?'Переплата ':'Осталось выплатить ')+'<strong>'+appContext.rub(Math.abs(r.accrued+(r.correction_cents||0)-issuedCents(r)))+'</strong>':''}
 ${appContext.canScope('payroll.manage')&&location.hash.startsWith('#payments')?'<a href="#payroll?'+new URLSearchParams({month,employee:r.id})+'">Открыть расчёт</a>':''}</p><div class="payment-splits"><fieldset><legend>Аванс</legend><label>Наличные${n('Аванс наличными',0)}</label><label>Безналичные${n('Аванс на карту',1)}</label><small>Итого <strong data-advance-total></strong>${r.advance_at?' · выдан '+appContext.esc(date(r.advance_at))+' · '+appContext.esc(r.advance_name||''):''}</small></fieldset><fieldset><legend>Зарплата</legend><label>Наличные${n('ЗП наличными',2)}</label><label>Безналичные${n('ЗП на карту',3)}</label><small>Итого <strong data-salary-total></strong>${r.salary_at?' · выдана '+appContext.esc(date(r.salary_at))+' · '+appContext.esc(r.salary_name||''):''}</small></fieldset></div>${r.calculated&&r.calculation_current===0&&!paid?'<p class="muted">Табель открыт или изменился. Обнови начисление перед выдачей зарплаты.</p>':''}<div class="row between"><output data-pay-diff></output>${editable&&r.calculated?`<details><summary>Распределить остаток после аванса</summary><p>Подставить всю оставшуюся зарплату одним способом. Проверь суммы перед сохранением.</p><button type="button" data-rest="bank">На карту</button> <button type="button" data-rest="cash">Наличными</button></details>`:''}<div class="row form-buttons">${editable?`<button data-pay-action="save" class="primary">Сохранить</button><button data-pay-action="advance" ${!r.version||r.advance_at?'disabled':''}>Аванс выдан</button><button data-pay-action="salary" ${!r.version||!r.advance_at||!r.calculated||r.calculation_current===0||r.gross_cents!==r.accrued?'disabled':''}>ЗП выдана</button>`:''}${appContext.user.owner&&!r.has_corrections&&(r.advance_at||r.salary_at)?'<button data-pay-action="reopen">Отменить ошибочную отметку выдачи</button>':''}</div></div></article>`;
}

function bindPaymentRows(host,month,refresh,beforeAction=()=>true){for(const el of host.querySelectorAll('[data-pay-id]')){
 const fields=['advanceCash','advanceBank','salaryCash','salaryBank'],inputs=fields.map(k=>el.querySelector('[name='+k+']')),original=inputs.map(x=>x.value);const values=()=>inputs.map(x=>moneyInput(x.value));
 const update=()=>{const amounts=values(),valid=amounts.every(x=>x!==null);inputs.forEach((x,i)=>x.setAttribute('aria-invalid',String(amounts[i]===null)));const [a,b,c,d]=amounts,ac=a+b,sa=c+d,diff=el.dataset.accrued===''?null:Number(el.dataset.accrued)-ac-sa,dirty=inputs.some((x,i)=>x.value!==original[i]);el.querySelector('[data-advance-total]').textContent=valid?appContext.rub(ac):'—';el.querySelector('[data-salary-total]').textContent=valid?appContext.rub(sa):'—';el.querySelector('[data-pay-diff]').textContent=!valid?'Проверь суммы: не более двух знаков после запятой.':diff===null?'Запланировано '+appContext.rub(ac+sa):diff===0?'Распределено полностью':diff>0?'Осталось распределить '+appContext.rub(diff):'Превышение на '+appContext.rub(-diff);for(const k of ['advance','salary']){const b=el.querySelector(`[data-pay-action="${k}"]`);if(b){if(!b.hasAttribute('data-base-disabled'))b.dataset.baseDisabled=String(b.disabled);b.disabled=!valid||dirty||b.dataset.baseDisabled==='true'||(k==='salary'&&diff!==0);}}};inputs.forEach(x=>x.addEventListener('input',update));update();
 for(const button of el.querySelectorAll('[data-rest]'))button.onclick=()=>{
   const [cash,bank]=values(),remaining=Number(el.dataset.accrued)-cash-bank;
   if(cash===null||bank===null||remaining<0){appContext.error(Error('Проверь аванс: обе суммы должны быть заполнены, а их итог не может превышать начисление.'));return;}
   inputs[2].value=String(button.dataset.rest==='cash'?remaining/100:0);
   inputs[3].value=String(button.dataset.rest==='bank'?remaining/100:0);
   update();
 };
 for(const b of el.querySelectorAll('[data-pay-action]'))b.onclick=appContext.run(b,async()=>{if(!beforeAction(el))return;const action=b.dataset.payAction,data={id:el.dataset.payId,month,version:el.dataset.version||null,action};if(action==='save'){if(values().some(x=>x===null))throw Error('Заполни все четыре суммы, нули допустимы.');Object.assign(data,Object.fromEntries(fields.map((k,i)=>[k,values()[i]])));}else if(action==='reopen'){const reason=prompt('Только если деньги НЕ были выданы. Старые отметки будут сняты. Для фактической доплаты используй расчётный листок. Укажи причину.');if(!reason?.trim())return;data.reason=reason.trim();}else if(!confirm(action==='advance'?'Подтвердить, что аванс действительно выдан?':'Подтвердить выдачу зарплаты? Начисление и табель сотрудника за месяц будут закрыты.'))return;await appContext.api('/plus/payments',data);if(el.isConnected)await refresh();});
}}

async function paymentsView(ticket,month=appContext.accountingMonth||appContext.monthNow(),dept='',selected=null){appContext.accountingMonth=month;
 if(!appContext.paymentAccess())throw Error('Нет доступа к выплатам.');const state=await appContext.api('/plus/payments?month='+encodeURIComponent(month));if(ticket!==appContext.viewNo)return;
 const rows=state.rows.filter(x=>(!dept||x.department===dept)&&(!selected||x.id===selected)),sum=k=>rows.reduce((a,r)=>a+(r[k]||0),0);
 appContext.layout(appContext.pageTitle('Выплаты','Распредели начисленную сумму между наличными и безналичными выплатами. Отмечай выдачу только после оплаты.')+`<section class="panel section">${selected?`<a class="btn" href="#payments?month=${appContext.esc(month)}">Все сотрудники</a>`:''}<div class="plus-grid"><label class="lab">Месяц<input id="paymentMonth" type="month" value="${appContext.esc(month)}"></label><label class="lab">Подразделение<select id="paymentDept"><option value="">Все доступные</option>${appContext.options([...new Set(state.rows.map(x=>x.department).filter(Boolean))].sort().map(x=>[x,x]),dept)}</select></label></div><div class="stat-band"><span>Начислено<strong>${appContext.rub(sum('accrued')+sum('correction_cents'))}</strong></span><span>Выдано авансов<strong>${appContext.rub(rows.reduce((a,r)=>a+(r.advance_at?r.advance_cash+r.advance_bank:0),0))}</strong></span><span>Выдано зарплаты<strong>${appContext.rub(rows.reduce((a,r)=>a+(r.salary_at?r.salary_cash+r.salary_bank+(r.correction_cents||0):0),0))}</strong></span><span>К выплате по рассчитанным<strong>${appContext.rub(rows.filter(r=>r.calculated).reduce((n,r)=>n+Math.max(0,r.accrued+(r.correction_cents||0)-issuedCents(r)),0))}</strong></span><span>Закрыто<strong>${rows.filter(r=>r.salary_at&&r.advance_at).length} / ${rows.length}</strong></span></div></section><div class="payment-toolbar"><label class="lab">Поиск сотрудника<input id="paymentSearch" type="search" placeholder="ФИО или подразделение"></label><label class="lab">Состояние<select id="paymentStatus"><option value="all">Все состояния</option><option value="pending">Ожидают выдачи</option><option value="advance">Выдан только аванс</option><option value="paid">Полностью выплачено</option><option value="unready">Начисление не готово</option></select></label><output id="paymentCount" role="status" aria-live="polite"></output></div><section id="payRows" class="section">${rows.map(x=>paymentRow(x,month)).join('')||'<p>Нет доступных сотрудников.</p>'}</section>`);
 if(typeof history!=='undefined'&&location.hash.startsWith('#payments')){
   const params=new URLSearchParams({month,...(dept?{department:dept}:{}),...(selected?{employee:selected}:{})});
   history.replaceState(history.state,'','#payments?'+params);
 }
 const paymentHost=appContext.$('payRows'),monthInput=appContext.$('paymentMonth'),department=appContext.$('paymentDept');
 const paymentInputs=Array.from(paymentHost.querySelectorAll('input[name]'),field=>({field,value:field.value}));
 const changed=except=>paymentHost.isConnected&&paymentInputs.some(({field,value})=>
   (!except||!except.contains(field))&&field.value!==value);
 const discard=except=>!changed(except)||confirm('Есть несохранённые суммы выплат. Продолжить с потерей ввода?');
 payrollDraft={dirty:changed,path:location.hash};
 const paymentSearch=appContext.$('paymentSearch'),paymentStatus=appContext.$('paymentStatus'),filterPayments=()=>{
   const needle=paymentSearch.value.trim().toLocaleLowerCase('ru');let visible=0;
   for(const el of paymentHost.querySelectorAll('[data-pay-id]')){
     const person=rows.find(r=>r.id===el.dataset.payId),fullyPaid=!!(person.salary_at&&person.advance_at),matches=paymentStatus.value==='all'||paymentStatus.value==='pending'&&person.calculated&&!fullyPaid||paymentStatus.value==='advance'&&!!person.advance_at&&!person.salary_at||paymentStatus.value==='paid'&&fullyPaid||paymentStatus.value==='unready'&&!person.calculated;
     el.hidden=!(matches&&[person.name,person.department].join(' ').toLocaleLowerCase('ru').includes(needle));if(!el.hidden)visible++;
   }
   appContext.$('paymentCount').textContent='Показано '+visible+' из '+rows.length;
 };
 paymentSearch.oninput=filterPayments;paymentStatus.onchange=filterPayments;filterPayments();
 monthInput.onchange=()=>{
   if(!monthInput.value||!discard()){monthInput.value=month;return;}
   paymentsView(++appContext.viewNo,monthInput.value,dept,selected).catch(appContext.error);
 };
 department.onchange=()=>{
   if(!discard()){department.value=dept;return;}
   paymentsView(++appContext.viewNo,month,department.value,selected).catch(appContext.error);
 };
 bindPaymentRows(paymentHost,month,()=>paymentsView(++appContext.viewNo,month,dept,selected),discard);
}

async function accountableView(ticket,id='',page=1){
 if(!appContext.accountableAccess())throw Error('Нет доступа к подотчёту.');const state=await appContext.api('/plus/accountable?'+new URLSearchParams({...(id?{id}:{}),page}));if(ticket!==appContext.viewNo)return;const selected=state.people.find(x=>x.id===state.id),today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Vladivostok'}).format(new Date());
 appContext.layout(appContext.pageTitle('Подотчётные средства')+`<section class="panel section"><div class="plus-grid"><label class="lab">Ответственный<select id="accountPerson">${appContext.options(state.people.map(x=>[x.id,x.name+' · '+(x.department||'Без отдела')]),state.id)}</select></label><div class="stat-band"><span>Текущий баланс<strong>${appContext.rub(selected?.balance)}</strong></span></div></div>${selected?.can_write?`<form id="accountForm"><div class="plus-grid three"><label class="lab">Операция<select name="kind"><option value="income">Приход</option><option value="expense">Расход</option></select></label>${appContext.field('Дата',`type="date" name="day" value="${today}" required`)}${appContext.field('Сумма, ₽','name="sum" type="number" min="0.01" max="1000000000" step="0.01" required')}</div><label class="lab">Комментарий (кому, от кого, за что)<textarea name="comment" maxlength="500" required rows="2"></textarea></label><button type="submit" class="primary">Записать операцию</button></form>`:''}</section><section class="panel section"><div class="row between"><h2>Журнал операций</h2>${page>1||state.more?`<span>Страница ${state.page}</span>`:''}</div><div class="table-wrap"><table class="account-ledger"><thead><tr><th>Дата</th><th>Комментарий</th><th>Приход</th><th>Расход</th><th>Внёс</th><th></th></tr></thead><tbody>${state.rows.map(r=>`<tr><td>${appContext.esc(r.day)}</td><td>${appContext.esc(r.comment)}${r.reversal_of?' · сторно':r.reversed?' · сторнировано':''}</td><td>${r.kind==='income'?appContext.rub(r.cents):'—'}</td><td>${r.kind==='expense'?appContext.rub(r.cents):'—'}</td><td>${appContext.esc(r.author)}</td><td>${selected?.can_write&&!r.reversed&&!r.reversal_of?`<button data-reverse="${appContext.esc(r.id)}">Сторно</button>`:''}</td></tr>`).join('')}</tbody></table></div>${state.rows.length?'':'<p>Операций пока нет.</p>'}<div class="row" ${page<=1&&!state.more?'hidden':''}><button id="prevAccount" ${page<=1?'disabled':''}>Назад</button><button id="nextAccount" ${!state.more?'disabled':''}>Далее</button></div></section>`);
 appContext.$('accountPerson').onchange=()=>accountableView(++appContext.viewNo,appContext.$('accountPerson').value).catch(appContext.error);appContext.$('prevAccount').onclick=()=>accountableView(++appContext.viewNo,state.id,page-1).catch(appContext.error);appContext.$('nextAccount').onclick=()=>accountableView(++appContext.viewNo,state.id,page+1).catch(appContext.error);
 const f=appContext.$('accountForm');if(f){let txn=crypto.randomUUID();f.onsubmit=appContext.run(f.querySelector('button[type=submit]'),async()=>{const d=new FormData(f);await appContext.api('/plus/accountable',{employeeId:state.id,id:txn,kind:d.get('kind'),day:d.get('day'),cents:Math.round(Number(d.get('sum'))*100),comment:d.get('comment')});await accountableView(++appContext.viewNo,state.id);});}
 for(const b of appContext.root.querySelectorAll('[data-reverse]'))b.onclick=appContext.run(b,async()=>{const reason=prompt('Причина сторнирования. Исходная запись останется в журнале.');if(!reason?.trim())return;await appContext.api('/plus/accountable',{employeeId:state.id,id:crypto.randomUUID(),day:today,comment:reason,reversalOf:b.dataset.reverse});await accountableView(++appContext.viewNo,state.id);});
}
return {monthClosingView,payrollView,clearPayrollSession,hasTimeRecovery,hasPayrollDraft,confirmPayrollNavigation,hasTimesheetWrites,waitForTimesheetWrites,timeGridView, paymentRow, bindPaymentRows, paymentsView, accountableView, hr, summaryView};
}
