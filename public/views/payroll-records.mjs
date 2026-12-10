import {moneyInput} from '../finance-input.mjs?v=0.1.9';
const eventNames={
 'payroll.motivation.baseline':'Мотивация на момент обновления','payroll.motivation.create':'Мотивация создана','payroll.motivation.change':'Мотивация изменена',
 'payroll.calculation.baseline':'Начисление на момент обновления','payroll.calculation.create':'Начисление сохранено','payroll.calculation.change':'Начисление пересчитано',
 'payroll.payment.plan':'Распределение выплат','payroll.payment.advance':'Выдан аванс','payroll.payment.salary':'Выдана зарплата','payroll.payment.reopen':'Отменена отметка выдачи','payroll.payment.reset':'Сброшено распределение','payroll.adjustment':'Доплата / возврат'
};
const date=stamp=>new Date(stamp).toLocaleString('ru-RU');
export function statementMarkup(s,ctx){
 const {esc,rub}=ctx,c=s.calculation,p=s.payment,h=s.earnings;
 if(!h&&!p)return '<p>За этот месяц начислений и выплат пока нет.</p>';
 const line=(name,value)=>`<tr><th scope="row">${esc(name)}</th><td>${rub(value)}</td></tr>`;
 const base=c?line('Основная оплата',c.base)+c.metrics.map(m=>line(m.name+' · '+m.actual+' '+(m.unit||'ед.'),m.earned)).join('')+line('Дополнительная премия',c.bonusCents)+line('Удержания',-c.deductionCents)+(c.override!=null?line('Ручная корректировка',c.gross-c.computed):''):h?line('Начислено без детализации',h.cents):'';
 const paidAdvance=p?.advance_at!=null?p.advance_cash+p.advance_bank:0,paidSalary=p?.salary_at!=null?p.salary_cash+p.salary_bank:0;
 return `<div class="stat-band"><span>Начислено с корректировками<strong>${s.final==null?'—':rub(s.final)}</strong></span><span>Фактически выдано<strong>${rub(s.transferred)}</strong></span><span>Осталось выплатить<strong>${s.final==null?'—':rub(s.final-s.transferred)}</strong></span></div>
 ${s.previous!=null&&s.final!=null?`<p>Предыдущий месяц: ${rub(s.previous)} · Изменение: ${rub(s.final-s.previous)}</p>`:''}
 <div class="summary-scroll"><table class="summary-table payroll-detail"><tbody>${base}${h?line('Исходное начисление',h.cents):''}${line('Доплаты / возвраты',s.delta)}${line('Выданный аванс',paidAdvance)}${line('Выданная зарплата',paidSalary)}</tbody></table></div>
 ${c?.adjustments?.length?`<h3>Основания начисления</h3><ul>${c.adjustments.map(a=>`<li>${rub(a.kind==='deduction'?-a.amountCents:a.amountCents)} · ${esc(a.comment)}</li>`).join('')}</ul>`:''}${c?.reason?`<p>Причина ручной корректировки: ${esc(c.reason)}</p>`:''}${c?.workdays?`<p>Норма ${c.workdays.plannedDays} дн. · ${(c.workdays.plannedMinutes??c.workdays.plannedDays*480)/60} ч · Факт ${c.minutes/60} ч · Оплачиваемые отметки ${(c.workdays.creditedMinutes??c.workdays.creditedDays*480)/60} ч</p>`:''}
 ${p?`<p>${p.advance_at!=null?'Аванс выдан '+date(p.advance_at):'Аванс не отмечен'} · ${p.salary_at!=null?'Зарплата выдана '+date(p.salary_at):'Зарплата не отмечена'}</p>`:''}
 ${s.adjustments.length?`<h3>Доплаты и возвраты</h3>${s.adjustments.map(a=>`<article class="item-card"><strong>${rub(a.cents)} · ${a.method==='cash'?'Наличные':'Безналичные'}</strong><p>${esc(a.reason)} · ${date(a.created_at)}</p></article>`).join('')}`:''}`;
}
function historyMarkup(r,ctx){
 const {esc,rub}=ctx;
 const describe=v=>{
  if(!v)return '—';
  if(v.mode)return `${({fixed:'Оклад',hourly:'Почасовая',prorated:'По норме часов',workdays:'По рабочим дням'})[v.mode]||v.mode}: ${rub(v.baseCents)}; `+(v.metrics||[]).map(m=>m.name+' ('+m.mode+'): '+(m.tiers?m.tiers.map(t=>`${t.min}${t.max!=null?'–'+t.max:''}: ${rub(t.bonusCents)}`).join(', '):rub(m.bonusCents))).join('; ');
  if(v.gross!=null)return `${rub(v.gross)} · аванс ${rub(v.advance??((v.advanceCash||0)+(v.advanceBank||0)))} · к выплате ${rub(v.payout??((v.salaryCash||0)+(v.salaryBank||0)))}`+(v.metrics?'; '+v.metrics.map(m=>`${m.name}: ${m.actual} → ${rub(m.earned)}`).join('; '):'');
  return '';
 };
 return r.rows.length?r.rows.map(row=>{const d=row.detail;return `<article class="item-card"><strong>${esc(eventNames[row.event_type]||row.event_type)}</strong><p>${esc(row.author)} · ${date(row.created_at)}</p>${d.before?`<p>Было: ${esc(describe(d.before))}</p>`:''}${d.after?`<p>Стало: ${esc(describe(d.after))}</p>`:''}${d.cents!=null?`<p>${rub(d.cents)}</p>`:''}${d.reason?`<p>${esc(d.reason)}</p>`:''}</article>`;}).join(''):'<p>История пока пуста.</p>';
}
export function bindPayrollRecords(root,ctx,month,{manager=false}={}){
 for(const panel of root?.querySelectorAll?.('[data-pay-statement]')||[]){
  const id=panel.dataset.payStatement,host=panel.querySelector('[data-record-body]');let loading=false,loaded=false,requestId=null;
  const params=new URLSearchParams({id,month});
  async function load(){
   if(loading)return;loading=true;host.textContent='Обновляем расчётный листок…';
   try{
    const s=await ctx.api('/plus/payroll-statement?'+params);if(!panel.isConnected)return;
    host.innerHTML=statementMarkup(s,ctx)+(s.canAdjust&&manager?`<details><summary>Записать доплату или возврат</summary><p>Записывай только фактически переданные или возвращённые деньги. Исходное начисление и отметки выплаты сохраняются.</p><form data-adjust-form class="hr-form"><label class="lab">Операция<select name="direction"><option value="1">Доплата сотруднику</option><option value="-1">Возврат от сотрудника</option></select></label><label class="lab">Сумма, ₽<input name="amount" inputmode="decimal" required></label><label class="lab">Способ<select name="method"><option value="bank">Безналичные</option><option value="cash">Наличные</option></select></label><label class="lab">Причина<textarea name="reason" required maxlength="300"></textarea></label><button class="primary" type="submit">Записать операцию</button></form></details>`:'');
    const form=host.querySelector('[data-adjust-form]');if(form){let busy=false;form.onsubmit=async e=>{e.preventDefault();if(busy)return;const d=new FormData(form),amount=moneyInput(String(d.get('amount')));if(!amount||amount<0){ctx.error(Error('Укажи положительную сумму в рублях.'));return;}if(!confirm('Подтвердить фактическую доплату или возврат?'))return;busy=true;const button=form.querySelector('button');button.disabled=true;requestId??=crypto.randomUUID();try{await ctx.api('/plus/payroll-adjustment',{id:requestId,employeeId:id,month,cents:amount*Number(d.get('direction')),method:d.get('method'),reason:d.get('reason')});requestId=null;loaded=false;await load();}catch(error){ctx.error(error);}finally{busy=false;button.disabled=false;}};}
    loaded=true;
   }catch(error){host.innerHTML='<p>Не удалось получить расчётный листок.</p><button type="button">Повторить</button>';host.querySelector('button').onclick=load;ctx.error(error);}finally{loading=false;}
  }
  panel.addEventListener('toggle',()=>{if(panel.open&&!loaded)load();});if(panel.open)load();
 }
 for(const panel of root?.querySelectorAll?.('[data-pay-history]')||[]){
  const host=panel.querySelector('[data-record-body]');let page=1,busy=false,loaded=false;
  const load=async()=>{if(busy)return;busy=true;try{const r=await ctx.api('/plus/payroll-history?'+new URLSearchParams({id:panel.dataset.payHistory,month,page}));if(!panel.isConnected)return;host.innerHTML=historyMarkup(r,ctx)+`<div class="row"><button data-prev ${page===1?'disabled':''}>Назад</button><span>Страница ${page}</span><button data-next ${r.more?'':'disabled'}>Далее</button></div>`;host.querySelector('[data-prev]').onclick=()=>{page--;load();};host.querySelector('[data-next]').onclick=()=>{page++;load();};loaded=true;}catch(error){host.innerHTML='<p>История недоступна.</p><button>Повторить</button>';host.querySelector('button').onclick=load;ctx.error(error);}finally{busy=false;}};
  panel.addEventListener('toggle',()=>{if(panel.open&&!loaded)load();});if(panel.open)load();
 }
}
