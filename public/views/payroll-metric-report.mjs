import {metricResultInfo} from '../payroll-config.mjs?v=26.11.24';
import {factKey,isDue,readFact} from '../payroll-fact-model.mjs?v=26.11.24';
import {earnedMetric} from '../payroll-metric.mjs?v=26.11.24';
import {deptKey} from './payroll-facts-panel.mjs?v=26.11.24';
// Monetary preview uses the same exact rounding and rules as the server. It never commits a salary.
export function metricReportRows(config,month,record,last,{paid=false}={}){
 const rules=paid&&last?.metrics?last.metrics:config?.metrics||[];
 return rules.map(m=>{
  if(!isDue(m,month))return {metric:m,skipped:true};
  if(paid&&last?.metrics){const key=factKey(m.name,m.unit,m.period),note=last.factNotes?.[key]?.comment||'';return {metric:m,value:m.actual,conditionValue:m.conditionActual,scope:last.factNotes?.[key]?.scope,comment:note,conditionComment:m.condition?last.factNotes?.[factKey(m.condition,'%',m.period)]?.comment||'':'',earned:m.earned};}
  const fact=readFact(record,last,factKey(m.name,m.unit,m.period)),condition=m.condition?readFact(record,last,factKey(m.condition,'%',m.period)):null;
  const row={metric:m,value:fact.value,comment:fact.comment,conditionValue:condition?.value,conditionComment:condition?.comment,scope:fact.scope};
  if(fact.value==null||condition&&condition.value==null)return {...row,missing:true};
  try{const result=earnedMetric(m,fact.value,{month,conditions:condition?{[factKey(m.condition,'%',m.period)]:condition.value}:{}});return {...row,metric:result,earned:result.earned};}catch(e){return {...row,error:e.message};}
 });
}
export function drawMetricReport(root,{ctx,month,employees,configs,records,lastFor,paid,filter,onInput,onPerson,totalFor=()=>null}){
 const esc=ctx.esc,rub=ctx.rub,groups=new Map(),num=v=>v==null?'Не введено':Number(v).toLocaleString('ru-RU',{maximumFractionDigits:12});
 for(const e of employees.filter(e=>!filter||deptKey(e)===filter)){
  const rows=metricReportRows(configs.get(e.id),month,records.get(e.id),lastFor(e.id),{paid:paid.has(e.id)});
  if(!groups.has(deptKey(e)))groups.set(deptKey(e),{name:e.department||'Без подразделения',people:[]});
  groups.get(deptKey(e)).people.push({e,rows});
 }
 const section=g=>{const columns=new Map();for(const {rows} of g.people)for(const r of rows){const k=factKey(r.metric.name,r.metric.unit,r.metric.period);if(!columns.has(k))columns.set(k,r.metric);}
 const listed=[...columns];return `<section class="pay-fact-dept"><h3>${esc(g.name)}</h3><div class="pay-report-scroll"><table class="pay-report-table"><thead><tr><th>Сотрудник</th>${listed.map(([k,m])=>`<th>${esc(m.name)}<small>${esc(m.unit||'')}${m.period==='quarter'?' · квартал':''}</small></th>`).join('')}<th>Всего KPI</th><th>Вся зарплата</th></tr></thead><tbody>${g.people.map(({e,rows})=>{const byKey=new Map(rows.map(r=>[factKey(r.metric.name,r.metric.unit,r.metric.period),r])),done=rows.filter(r=>r.earned!=null),partial=rows.some(r=>r.missing||r.error),sum=done.reduce((n,r)=>n+r.earned,0);return `<tr><th><button type="button" data-report-person="${esc(e.id)}">${esc(e.name)}<small>${esc(e.position||'')}${paid.has(e.id)?' · выплачено':''}</small></button></th>${listed.map(([k,m])=>{const r=byKey.get(k);if(!r)return '<td class="pay-na">—</td>';if(r.skipped)return '<td class="pay-na">В конце квартала</td>';return `<td data-report-label="${esc(m.name)}"><small>Факт: ${esc(num(r.value))} ${r.value==null?'':esc(r.metric.unit||'')}</small><small class="pay-report-source">Источник: ${r.scope==='shared'?'общий показатель подразделения':'индивидуальный факт'}</small>${r.metric.condition?`<small>${esc(r.metric.condition)}: ${esc(num(r.conditionValue))}${r.conditionValue==null?'':'%'}</small>`:''}<strong>${r.earned!=null?rub(r.earned):r.error?'Проверь правило':'—'}</strong>${r.earned!=null?`<small class="pay-applied-rule">Правило: ${esc(metricResultInfo(r.metric,rub))}</small>`:''}${r.earned===0?`<small class="pay-zero-reason">${Number(r.value)===0?'Факт равен нулю — начисление отсутствует.':'Для этого факта применённое правило даёт 0 ₽.'}</small>`:''}${r.error?`<small class="flag">${esc(r.error)}</small>`:''}${r.comment?`<small class="pay-report-comment">${esc(r.comment)}</small>`:''}${r.conditionComment?`<small class="pay-report-comment">${esc(r.conditionComment)}</small>`:''}</td>`;}).join('')}<td data-report-label="Всего KPI"><strong>${done.length||rows.length&&!partial?rub(sum):'—'}</strong>${partial?'<small class="flag">Не все показатели готовы</small>':''}${!rows.length?'<small>Нет условий KPI</small>':''}</td><td data-report-label="Вся зарплата"><strong>${totalFor(e.id)==null?'—':rub(totalFor(e.id))}</strong></td></tr>`;}).join('')}</tbody></table></div></section>`;};
 root.innerHTML=`<div class="row between pay-facts-toolbar"><div><h2>Начисления по показателям</h2><details class="cl-context-info"><summary>Информация</summary><p class="muted">Факт, применённое правило и сумма по каждому условию. Итого KPI не включает оклад и корректировки; до сохранения начисления суммы предварительные.</p></details></div><button type="button" class="primary" data-report-input>← Вернуться к вводу</button></div>${[...groups.values()].map(section).join('')||'<p>Нет сотрудников.</p>'}`;
 root.querySelector('[data-report-input]').onclick=onInput;root.querySelectorAll('[data-report-person]').forEach(b=>b.onclick=()=>onPerson(b.dataset.reportPerson));
}
