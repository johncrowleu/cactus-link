import {factKey,isDue} from '../payroll-fact-model.mjs?v=26.11.24';
// A disposable scenario for the unsaved rules. Never reads or updates employee facts.
export function bindMotivationExample(form,ctx,{readConfig,month,calendar,id}){
  if(!form.insertAdjacentHTML)return;
  form.insertAdjacentHTML('afterend',`<details class="pay-example"><summary>Проверить мотивацию на примере</summary>
    <p>Введи условные часы и результаты за ${ctx.esc(month)}. Отпуск, корректировки и выплаты в пример не входят.</p>
    <div class="plus-grid" data-example-fields></div>
    <button type="button" data-example-run>Посчитать пример</button><div data-example-output role="status"></div></details>`);
  const panel=form.nextElementSibling,fields=panel.querySelector('[data-example-fields]'),output=panel.querySelector('[data-example-output]');
  let generation=0,serial=0;const keys=new WeakMap();
  function refresh(){
    generation++;
    if(!panel.open)return;
    const previous=new Map([...fields.querySelectorAll('input')].map(i=>[i.dataset.key,i.value]));
    const rules=[...form.querySelectorAll('.metric-row')];
    const names=new Set();
    const controls=[];
    function field(key,label,value,disabled=false){
      const v=previous.get(key)??value;
      return `<label class="lab">${ctx.esc(label)}<input type="text" inputmode="decimal" ${disabled?'disabled':''} data-key="${ctx.esc(key)}" value="${ctx.esc(String(v))}"></label>`;
    }
    controls.push(field('hours','Отработано часов',calendar?.plannedMinutes/60||0));
    for(const [index,row] of rules.entries()){
      const get=name=>row.querySelector('[name="'+name+'"]')?.value||'';
      const title=get('metricName')||'Показатель '+(index+1),unit=get('metricUnit');
      if(!keys.has(row))keys.set(row,++serial);
      const period=get('metricPeriod')||'month',due=isDue({period},month);
      controls.push(field('fact:'+keys.get(row),title+(unit?' · '+unit:'')+(due?'':' · в конце квартала'),'0',!due));
      if(due&&get('metricMode')==='conditional_unit'){
        const condition=get('condition'),key=factKey(condition,'%',period);
        if(!names.has(key)){names.add(key);controls.push(field('quality:'+key,(condition||'Условие')+' · %'+(period==='quarter'?' за квартал':''),'0'));}
      }
    }
    fields.innerHTML=controls.join('');output.textContent='';
  }
  panel.ontoggle=refresh;
  form.addEventListener('input',()=>{generation++;output.textContent='';});
  form.addEventListener('change',refresh);
  new MutationObserver(refresh).observe(form.querySelector('#metricRows'),{childList:true,subtree:true,characterData:true});
  fields.oninput=()=>{generation++;output.textContent='';};
  const button=panel.querySelector('[data-example-run]');
  button.onclick=ctx.run(button,async()=>{
    const current=++generation;
    try{
      const config=readConfig(),actual=[],conditions=Object.create(null);
      let minutes=0;
      for(const input of fields.querySelectorAll('input')){
        if(input.disabled){actual.push(0);continue;}
        if(!input.value.trim())throw Error('Заполни поле «'+input.parentElement.textContent.trim()+'».');
        const n=ctx.payNumber(input.value);
        if(input.dataset.key==='hours')minutes=Math.round(n*60);
        else if(input.dataset.key.startsWith('fact:'))actual.push(n);
        else conditions[input.dataset.key.slice(8)]=n;
      }
      const result=await ctx.api('/plus/motivation-example',{config,month,minutes,actual,conditions,...(id?{id}:{})});
      if(current!==generation||!panel.isConnected)return;
      output.innerHTML='<p>Основная часть · '+ctx.rub(result.base)+'</p><ul>'+result.metrics.map(r=>'<li>'+ctx.esc(r.name)+' · '+(r.skipped?'В конце квартала':ctx.rub(r.earned)+' · '+ctx.esc(ctx.metricResultInfo(r,ctx.rub)))+'</li>').join('')+'</ul><strong>Итого по примеру · '+ctx.rub(result.gross)+'</strong>';
    }catch(e){if(current===generation)output.textContent=e.message;}
  });
}
