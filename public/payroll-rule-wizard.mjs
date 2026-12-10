import {earnedMetric} from './payroll-metric.mjs';

// Guided construction only. The saved payload remains the established payroll model.
export function createPayrollRuleWizard(ctx,dialog,{onAdd,onAddMany,hasName=()=>false,catalog=[]}){
 if(!dialog||typeof dialog.querySelector!=='function')return {open(){},close(){}};
 const esc=ctx.esc;
 let state=null,step='type',returnFocus=null;
 const titles={type:'Как результат влияет на оплату?',more:'Дополнительные способы',what:'Что измеряем?',how:'Как начисляем?',check:'Проверь правило на примере'};
 const steps={type:'Шаг 1 из 4 · Способ оплаты',more:'Дополнительные способы · без складской привязки',what:'Шаг 2 из 4 · Показатель',how:'Шаг 3 из 4 · Правило',check:'Шаг 4 из 4 · Проверка перед добавлением'};
 const catalogOptions=(quality=false)=>catalog.map((c,i)=>({c,i})).filter(({c})=>quality?c.unit.trim()==='%'&&c.period===state.period:(!hasName(c.name)&&(c.period!=='quarter'||['band','conditional_unit'].includes(state.mode)))).map(({c,i})=>`<option value="${i}">${esc(c.name)} · ${esc(c.unit)} · ${c.period==='quarter'?'квартал':'месяц'}</option>`).join('');
 const tier=(min=0,max=null,bonus='',minOpen=false,maxOpen=false)=>({min:String(min),max:max===null?'':String(max),bonus:String(bonus),minOpen,maxOpen});
 const blank=mode=>({mode,name:'',unit:['band','ratio'].includes(mode)?'%':'шт.',period:'month',bonus:'',target:'100',cap:'100',condition:'',countOnly:false,tiers:['band','conditional_unit'].includes(mode)?[tier(0,0,''),tier(0,3,'',true),tier(3,null,'0',true)]:['range','unit_tier_all','unit_tier_progressive'].includes(mode)?[tier(0,null,'')]:[],sampleActual:mode==='ratio'?'80':mode==='band'?'0':'100',sampleCondition:'0'});
 const choice=(id,title,note)=>`<button type="button" id="${id}" class="pay-wizard-choice"><strong>${title}</strong><small>${note}</small></button>`;
 dialog.innerHTML=`<div class="pay-wizard-heading"><div><h3 id="payWizardTitle"></h3><p id="payWizardStep" class="muted"></p></div><button type="button" id="payWizardCancel" aria-label="Закрыть добавление">Закрыть</button></div><ol class="pay-wizard-progress" aria-label="Этапы добавления"><li data-progress="type">Способ</li><li data-progress="what">Показатель</li><li data-progress="how">Правило</li><li data-progress="check">Пример</li></ol><div id="payWizardBody"></div><p id="payWizardError" class="error" role="alert" hidden></p><div class="pay-wizard-footer"><button type="button" id="payWizardBack" hidden>← Назад</button><button type="button" id="payWizardNext" class="primary" hidden>Далее</button></div>`;
 const body=dialog.querySelector('#payWizardBody'),error=dialog.querySelector('#payWizardError'),back=dialog.querySelector('#payWizardBack'),next=dialog.querySelector('#payWizardNext');
 const money=value=>ctx.rub(Math.round(Number(value||0)*100));
 const number=(value,signed=false)=>ctx[signed?'signedPayNumber':'payNumber'](value);
 const capture=()=>{
  if(!state)return;
  for(const el of body.querySelectorAll('[name]'))if(Object.hasOwn(state,el.name))state[el.name]=el.type==='checkbox'?el.checked:el.value;
  const rows=[...body.querySelectorAll('[data-guided-tier]')];
  if(rows.length)state.tiers=rows.map(row=>{const get=name=>row.querySelector(`[name="${name}"]`)?.value??'';return {min:get('tierMin'),max:get('tierMax'),bonus:get('tierBonus'),minOpen:get('minOpen')==='1',maxOpen:get('maxOpen')==='1'};});
 };
 const showError=message=>{error.textContent=message||'';error.hidden=!message;};
 function normalize(){
  const name=state.name.trim(),unit=state.unit.trim(),mode=state.mode;
  if(!name)throw Error('Назови показатель: например, «Выполненные заказы».');
  if(hasName(name))throw Error('Такой показатель уже добавлен. Измени существующий или выбери другое название.');
  if(!unit)throw Error('Укажи единицу измерения.');
  if(mode==='conditional_unit'&&!state.condition.trim())throw Error('Назови условие качества, от которого зависит ставка.');
  const base={name,unit,mode};
  if(['band','conditional_unit'].includes(mode))base.period=state.period==='quarter'?'quarter':'month';
  if(['band','conditional_unit','range','unit_tier_all','unit_tier_progressive'].includes(mode)){
   if(!state.tiers.length||state.tiers.length>20)throw Error('Добавь от 1 до 20 условий.');
   const tiers=state.tiers.map(t=>({min:number(t.min),max:['unit_tier_all','unit_tier_progressive'].includes(mode)?null:t.max.trim()===''?null:number(t.max),minOpen:t.minOpen,maxOpen:t.maxOpen,bonusCents:Math.round(number(t.bonus,mode==='band')*100)})).sort((a,b)=>a.min-b.min||Number(a.minOpen)-Number(b.minOpen));
   if(!mode.startsWith('unit_tier_'))for(const [i,t] of tiers.entries()){
    if(t.max!==null&&(t.max<t.min||t.max===t.min&&(t.minOpen||t.maxOpen)))throw Error('В одном из условий нижняя граница больше верхней.');
    if(i){const prev=tiers[i-1];if(prev.max===null||t.min<prev.max||t.min===prev.max&&!prev.maxOpen&&!t.minOpen)throw Error('Диапазоны пересекаются. Для одного результата должна быть только одна сумма.');}
   }
   if(mode.startsWith('unit_tier_')&&tiers.some((t,i)=>i&&t.min===tiers[i-1].min))throw Error('Пороги ступеней не должны повторяться.');
   return {...base,...(mode==='conditional_unit'?{condition:state.condition.trim()}:{}),tiers};
  }
  const bonusCents=Math.round(number(state.countOnly?0:state.bonus)*100);
  if(mode==='unit')return {...base,target:1,bonusCents,cap:100,countOnly:state.countOnly};
  const target=number(state.target),cap=number(state.cap);
  if(target<=0)throw Error('План должен быть больше нуля.');
  if(cap<=0||cap>1000)throw Error('Предел должен быть больше 0 и не больше 1000%.');
  return {...base,target,bonusCents,cap};
 }
 function tierMarkup(t,index){
  const precise=['band','conditional_unit'].includes(state.mode),withMax=!state.mode.startsWith('unit_tier_'),signed=state.mode==='band';
  return `<div class="pay-guided-tier" data-guided-tier="${index}"><div class="pay-guided-tier-head"><strong>Условие ${index+1}</strong><button type="button" data-remove-tier="${index}" aria-label="Удалить условие ${index+1}" ${state.tiers.length===1?'disabled':''}>Удалить</button></div><div class="pay-guided-tier-grid"><label class="lab">От<input name="tierMin" required type="text" inputmode="decimal" data-arithmetic value="${esc(t.min)}"></label>${precise?`<label class="lab">Нижняя граница<select name="minOpen"><option value="0" ${!t.minOpen?'selected':''}>Включая число</option><option value="1" ${t.minOpen?'selected':''}>Строго больше</option></select></label>`:''}${withMax?`<label class="lab">До<input name="tierMax" type="text" inputmode="decimal" data-arithmetic placeholder="Без верхней границы" value="${esc(t.max)}"></label>`:''}${precise&&withMax?`<label class="lab">Верхняя граница<select name="maxOpen"><option value="0" ${!t.maxOpen?'selected':''}>Включая число</option><option value="1" ${t.maxOpen?'selected':''}>Строго меньше</option></select></label>`:''}<label class="lab">${state.mode==='conditional_unit'?'Ставка за 1 '+esc(state.unit||'ед.'):state.mode.startsWith('unit_tier_')?'Ставка за 1 ед.':'Начисление'}<span class="pay-money-input"><input name="tierBonus" required type="text" inputmode="decimal" data-arithmetic ${signed?'data-signed-arithmetic':''} value="${esc(t.bonus)}"><span>₽</span></span></label></div></div>`;
 }
 function render(){
  if(!state)return;
  dialog.querySelector('#payWizardTitle').textContent=titles[step];dialog.querySelector('#payWizardStep').textContent=steps[step];
  const order=['type','what','how','check'],current=order.indexOf(step);
  dialog.querySelectorAll('[data-progress]').forEach((el,i)=>{el.classList.toggle('active',step===el.dataset.progress);el.classList.toggle('done',current>i);el.hidden=step==='more';});
  showError('');next.disabled=false;
  if(step==='type')body.innerHTML=`<p class="pay-wizard-intro">Выбери понятный сценарий. Технические границы и формулу настроим на следующих шагах.</p><div class="pay-wizard-choices">${choice('addMetric','За каждую единицу работы','Заказы, строки, звонки, документы: количество × фиксированная ставка.')}${choice('addCondition','За работу с учётом качества','Количество × ставка, которая зависит от другого показателя.')}${choice('addBand','Фиксированная сумма за результат','Например, премия зависит от процента ошибок или уровня сервиса.')}${choice('addTierKpi','Ставка зависит от объёма','После достижения порога меняется цена каждой единицы.')}${choice('addErrors','Только учитывать результат','Показатель попадёт в отчёт, но не изменит начисление.')}${choice('more','Другой способ расчёта','Премия за диапазон, прогрессивные ступени или доля от плана.')}</div>`;
  else if(step==='more')body.innerHTML=`<div class="pay-wizard-choices">${choice('addBonus','Премия за простой диапазон','Все границы включены. Подходит для простых правил без строгих «больше» и «меньше».')}${choice('addProgressive','Прогрессивная оплата объёма','Каждая следующая ставка действует только на количество сверх порога.')}${choice('addRatio','Доля премии за выполнение плана','Например, 80% плана дают 80% от указанной премии.')}</div><details class="pay-wizard-library"><summary>Готовый набор из документов</summary><p>Отдельная необязательная возможность: добавить операции приёмки, сборки и комплектации из присланной схемы.</p><button type="button" id="addOperations">Добавить складские операции</button></details>`;
  else if(step==='what')body.innerHTML=`<div class="pay-guided-fields"><label class="lab pay-guided-wide">Показатель из справочника<select data-catalog-choice><option value="">Выбрать существующий или ввести новый ниже</option>${catalogOptions()}</select></label><label class="lab pay-guided-wide">Название показателя<input name="name" required maxlength="80" value="${esc(state.name)}" placeholder="Например, Обработанные заказы"></label><label class="lab">Единица измерения<input name="unit" required maxlength="40" value="${esc(state.unit)}" placeholder="шт., %, заказов"></label>${['band','conditional_unit'].includes(state.mode)?`<label class="lab">Период результата<select name="period"><option value="month" ${state.period==='month'?'selected':''}>Месяц</option><option value="quarter" ${state.period==='quarter'?'selected':''}>Квартал · начисление в конце квартала</option></select></label>`:''}</div><p class="pay-wizard-hint">Название увидят сотрудник и бухгалтер в расчётном листке. Лучше писать результат, а не аббревиатуру.</p>${state.mode==='conditional_unit'?`<label class="lab">Показатель качества из справочника<select data-catalog-condition><option value="">Выбрать существующий или ввести новый</option>${catalogOptions(true)}</select></label><label class="lab">Отдельный показатель качества<input name="condition" required maxlength="80" value="${esc(state.condition)}" placeholder="Например, Опоздавшие отгрузки, %"></label><p class="pay-wizard-hint">Объём работы и качество вводятся отдельно. Именно качество будет выбирать ставку.</p>`:''}`;
  else if(step==='how'){
   let content='';
   if(state.mode==='unit')content=state.countOnly?'<p class="pay-wizard-hint">В правиле сохранится ставка 0 ₽. Факт можно будет вводить и использовать в отчётах.</p>':`<label class="lab">Ставка за 1 ${esc(state.unit)}<span class="pay-money-input"><input name="bonus" required type="text" inputmode="decimal" data-arithmetic value="${esc(state.bonus)}" placeholder="0,00"><span>₽</span></span></label><p class="pay-wizard-hint">Итог = фактическое количество × эта ставка.</p>`;
   else if(state.mode==='ratio')content=`<div class="pay-guided-fields"><label class="lab">План<input name="target" required type="text" inputmode="decimal" data-arithmetic value="${esc(state.target)}"></label><label class="lab">Премия за 100% плана<span class="pay-money-input"><input name="bonus" required type="text" inputmode="decimal" data-arithmetic value="${esc(state.bonus)}"><span>₽</span></span></label><label class="lab">Максимум, % от премии<input name="cap" required type="text" inputmode="decimal" data-arithmetic value="${esc(state.cap)}"></label></div>`;
   else content=`<p class="pay-wizard-hint">${state.mode==='conditional_unit'?'Для каждого уровня качества задай цену единицы работы.':state.mode==='band'?'Для каждого результата задай фиксированную сумму. Отрицательное значение уменьшит начисление; итоговая зарплата всё равно проверяется сервером.':state.mode==='range'?'Задай диапазоны и фиксированную премию. В простом режиме обе границы включены.':state.mode==='unit_tier_progressive'?'Каждая ставка применяется только к количеству внутри своей ступени.':'Достигнутая ставка применяется ко всему количеству за период.'}</p><div class="pay-guided-tiers">${state.tiers.map(tierMarkup).join('')}</div><button type="button" id="payGuidedAddTier">＋ Добавить условие</button>`;
   body.innerHTML=content;
  }else{
   const metric=normalize();
   body.innerHTML=`<div class="pay-guided-summary"><span class="pay-guided-summary-label">Правило</span><strong>${esc(metric.name)}</strong><p>${esc(ctx.metricInfo(metric,ctx.rub))}</p><small>${metric.period==='quarter'?'Квартальный показатель · начисление в марте, июне, сентябре и декабре.':'Месячный показатель'}</small></div><div class="pay-guided-example"><h4>Проверь на своём примере</h4><div class="pay-guided-fields"><label class="lab">${esc(metric.name)}, ${esc(metric.unit)}<input name="sampleActual" required type="text" inputmode="decimal" data-arithmetic value="${esc(state.sampleActual)}"></label>${metric.mode==='conditional_unit'?`<label class="lab">${esc(metric.condition)}, %<input name="sampleCondition" required type="text" inputmode="decimal" data-arithmetic value="${esc(state.sampleCondition)}"></label>`:''}</div><div id="payGuidedResult" class="pay-guided-result" role="status"></div></div><p class="pay-wizard-hint">Пример ничего не сохраняет и не меняет фактические показатели сотрудника.</p>`;
   updatePreview();
  }
  back.hidden=step==='type';next.hidden=['type','more'].includes(step);next.textContent=step==='what'?'К правилу оплаты':step==='how'?'Проверить на примере':'Добавить показатель';
  if(step==='what')body.querySelector('[name=name]')?.focus({preventScroll:true});
 }
 function updatePreview(){
  if(step!=='check')return;
  capture();const out=dialog.querySelector('#payGuidedResult');if(!out)return;
  try{const metric=normalize(),actual=number(state.sampleActual),conditions=state.mode==='conditional_unit'?{[metric.condition]:number(state.sampleCondition)}:{},result=earnedMetric(metric,actual,{month:'2026-12',conditions});out.innerHTML=`<span>По этому правилу</span><strong>${ctx.rub(result.earned)}</strong><p>${esc(ctx.metricResultInfo(result,ctx.rub))}</p>`;showError('');next.disabled=false;}catch(e){out.innerHTML='<strong>Проверь введённые значения</strong><p>'+esc(e.message)+'</p>';next.disabled=true;}
 }
 function choose(mode,countOnly=false){state=blank(mode);state.countOnly=countOnly;step='what';render();}
 function close(){capture();if(dialog.open)dialog.close();returnFocus?.focus?.({preventScroll:true});}
 dialog.querySelector('#payWizardCancel').onclick=close;
 back.onclick=()=>{capture();step=step==='more'?'type':step==='what'?'type':step==='how'?'what':'how';render();};
 next.onclick=()=>{
  capture();
  try{if(step==='what'){if(!state.name.trim())throw Error('Введи название показателя.');if(hasName(state.name))throw Error('Такой показатель уже добавлен.');if(!state.unit.trim())throw Error('Укажи единицу измерения.');if(state.mode==='conditional_unit'&&!state.condition.trim())throw Error('Укажи показатель качества.');step='how';render();}else if(step==='how'){normalize();step='check';render();}else{const metric=normalize();onAdd(metric);close();}}catch(e){showError(e.message);}
 };
 body.onclick=event=>{
  const remove=event.target.closest('[data-remove-tier]');
  if(remove){capture();const index=Number(remove.dataset.removeTier);if(state.tiers.length>1)state.tiers.splice(index,1);render();return;}
  const id=event.target.closest('button')?.id;if(!id)return;
  if(id==='addMetric')choose('unit');else if(id==='addCondition')choose('conditional_unit');else if(id==='addBand')choose('band');else if(id==='addTierKpi')choose('unit_tier_all');else if(id==='addErrors')choose('unit',true);else if(id==='more'){state=blank('unit');step='more';render();}else if(id==='addBonus')choose('range');else if(id==='addProgressive')choose('unit_tier_progressive');else if(id==='addRatio')choose('ratio');else if(id==='addOperations'){onAddMany();close();}else if(id==='payGuidedAddTier'){capture();const prev=state.tiers.at(-1),nextTier=prev&&prev.max!==''?tier(prev.max,null,'0',!prev.maxOpen):tier();state.tiers.push(nextTier);render();}
 };
 body.oninput=()=>{if(step==='check')updatePreview();};body.onchange=event=>{if(step==='check')updatePreview();if(step!=='what')return;const el=event.target;if(el.matches('[data-catalog-choice],[data-catalog-condition]')&&el.value!==''){const c=catalog[Number(el.value)];if(!c)return;capture();if(el.matches('[data-catalog-condition]'))state.condition=c.name;else{state.name=c.name;state.unit=c.unit;state.period=c.period;}render();}};
 dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 return {open(){returnFocus=document.activeElement;state=blank('unit');step='type';next.disabled=false;render();dialog.showModal();},close};
}
