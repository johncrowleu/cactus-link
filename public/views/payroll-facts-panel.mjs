import {operationGroup,factSections} from '../payroll-operation-groups.mjs?v=26.11.24';
import {factFields,readFact} from '../payroll-fact-model.mjs?v=26.11.24';
export const deptKey=e=>e.department_id?'id:'+e.department_id:'name:'+(e.department||'');
const makeKey=(id,key)=>JSON.stringify([id,key]);
const AUTOSAVE_DELAY=700;

/**
 * Monthly facts worksheet. The server remains the source of truth: every save
 * uses fact and motivation versions, and only acknowledged values become clean.
 */
export function createFactsPanel(root,{ctx,month,employees,configs,records,lastFor,paid,versionFor,transportKeys={},onSave,onSaved=()=>{},onReview=()=>{}}){
 const pending=new Map(),modes=new Map(),groups=new Map(),fieldsByPerson=new Map(),invalid=new Map();
 let filter='',busy=false,savePromise=null,saveAgain=false,timer=null,lastError='',saveState='clean';
 const esc=ctx.esc,editable=e=>!paid.has(e.id),personById=new Map(employees.map(e=>[e.id,e]));
 for(const e of employees){
  const fields=factFields(configs.get(e.id),month);
  fieldsByPerson.set(e.id,new Map(fields.map(f=>[f.key,f])));
  for(const field of fields){
   const key=JSON.stringify([deptKey(e),field.key]);
   if(!groups.has(key))groups.set(key,{key,dept:deptKey(e),field,members:[]});
   groups.get(key).members.push(e);
  }
 }
 const initial=(e,key)=>readFact(records.get(e.id),lastFor(e.id),key);
 const get=(e,key)=>pending.get(makeKey(e.id,key))||{...initial(e,key),raw:initial(e,key).value??''};
 const same=xs=>xs.every(x=>String(x.raw??x.value??'')===String(xs[0]?.raw??xs[0]?.value??'')&&x.comment===xs[0]?.comment);
 const auto=(e,key)=>initial(e,key).source==='transport';
 const mapped=(e,key)=>transportKeys[e.id]===key||auto(e,key);
 const members=g=>g.members.filter(e=>editable(e)&&!mapped(e,g.field.key));
 for(const g of groups.values()){
  const list=members(g),values=list.map(e=>get(e,g.field.key));
  modes.set(g.key,{shared:list.length>1&&values.every(v=>v.scope==='shared')&&same(values),unresolved:false});
 }
 function stage(e,key,{raw,comment,scope}){
  const old=initial(e,key),k=makeKey(e.id,key),next={raw:String(raw),comment:String(comment??''),scope};
  if(String(old.value??'')===String(next.raw)&&old.comment===next.comment&&old.scope===next.scope)pending.delete(k);
  else pending.set(k,next);
  validateEntry(e,key,next);
 }
 function stageGroup(g,raw,comment){for(const e of members(g))stage(e,g.field.key,{raw,comment,scope:'shared'});}
 function parse(raw,max,name){
  const s=String(raw).trim().replace(/\s/g,'').replace(',','.');
  if(!s)return null;
  if(!/^\d+(?:\.\d+)?$/.test(s)||!Number.isFinite(+s)||+s>max)throw Error('Проверь число: '+name);
  return +s;
 }
 function validateEntry(e,key,value){
  const field=fieldsByPerson.get(e.id)?.get(key),k=makeKey(e.id,key);
  try{parse(value.raw,field?.max??1e9,field?.name??'показатель');invalid.delete(k);return true;}
  catch(error){invalid.set(k,error.message);return false;}
 }
 function validateAll(){
  for(const [k,v] of pending){const [id,key]=JSON.parse(k),e=personById.get(id);if(e)validateEntry(e,key,v);}
  return invalid.size===0;
 }
 const dirty=()=>pending.size>0||[...modes.values()].some(x=>x.unresolved);
 function payload(){
  if([...modes.values()].some(x=>x.unresolved))throw Error('Заполни новое общее значение или верни раздельный ввод.');
  if(!validateAll())throw Error([...invalid.values()][0]);
  const out=new Map();
  for(const [k,v] of pending){
   const [id,key]=JSON.parse(k),field=fieldsByPerson.get(id).get(key);
   if(!out.has(id))out.set(id,{id,version:records.get(id)?.updated_at??null,motivationVersion:versionFor(id),changes:[]});
   out.get(id).changes.push({key,value:parse(v.raw,field.max,field.name),comment:v.comment.trim(),scope:v.scope});
  }
  return [...out.values()];
 }
 function statusText(){
  if(busy)return 'Сохраняем на сервер…';
  if(lastError)return 'Не сохранено · '+lastError;
  if(invalid.size)return 'Проверь выделенные значения';
  if([...modes.values()].some(x=>x.unresolved))return 'Нужно общее значение';
  if(pending.size)return saveState==='waiting'?'Изменения · автосохранение через мгновение':'Есть несохранённые изменения';
  return 'Все изменения сохранены';
 }
 function updateSave(){
  const button=root.querySelector('[data-facts-save]');if(button)button.disabled=busy;
  const status=root.querySelector('[data-facts-status]');if(status){status.textContent=statusText();if(status.dataset)status.dataset.state=busy?'saving':lastError||invalid.size?'error':dirty()?'dirty':'saved';}
  const retry=root.querySelector('[data-facts-retry]');if(retry)retry.hidden=!lastError||busy;
  if(root.dataset)root.dataset.saveState=busy?'saving':lastError?'error':dirty()?'dirty':'saved';
 }
 function paintCell(cell){
  const [id,key]=JSON.parse(cell.dataset.factCell),e=personById.get(id),v=get(e,key),k=makeKey(id,key),g=groups.get(JSON.stringify([deptKey(e),key])),shared=modes.get(g.key)?.shared&&editable(e)&&!mapped(e,key);
  const value=cell.querySelector('[data-ind-value]'),comment=cell.querySelector('[data-ind-comment]'),state=cell.querySelector('[data-fact-state]');
  if(value&&value.value!==String(v.raw??''))value.value=v.raw??'';
  if(comment&&comment.value!==v.comment)comment.value=v.comment;
  const error=invalid.get(k),empty=!String(v.raw??'').trim(),zero=!error&&!empty&&parse(v.raw,fieldsByPerson.get(id).get(key).max,'')===0;
  cell.classList.toggle('pay-fact-invalid',!!error);cell.classList.toggle('pay-fact-empty',empty&&!error);cell.classList.toggle('pay-fact-zero',zero&&!error);cell.classList.toggle('pay-fact-shared',!!shared);cell.classList.toggle('pay-fact-closed',paid.has(id));
  value?.setAttribute('aria-invalid',String(!!error));
  if(state){state.textContent=error||(paid.has(id)?'Период закрыт':auto(e,key)?'Из транспорта':mapped(e,key)?'Очисти ручной пробег для перехода':shared?'Общее значение подразделения':empty?'Пусто · данных нет':zero?'Нулевой результат':pending.has(k)?(busy?'Сохраняем…':'Ожидает автосохранения'):'Сохранено');state.classList.toggle('flag',!!error);}
 }
 function paintCommon(row){
  const g=groups.get(row.dataset.commonRow),mode=modes.get(g.key),value=row.querySelector('[data-common-value]');
  if(!g||!value)return;const field=g.field;let error='';
  if(mode.shared&&value.value.trim()){try{parse(value.value,field.max,field.name);}catch(e){error=e.message;}}
  row.classList.toggle('pay-fact-invalid',!!error);row.classList.toggle('pay-fact-empty',mode.shared&&!value.value.trim());row.classList.toggle('pay-fact-zero',mode.shared&&value.value.trim()==='0');value.setAttribute('aria-invalid',String(!!error));
  const state=row.querySelector('[data-fact-state]');if(state)state.textContent=error||(mode.shared?!value.value.trim()?'Пусто · данных нет':Number(value.value.replace(',','.'))===0?'Нулевой результат для всего подразделения':'Применится ко всем доступным сотрудникам':'Включи общий ввод или заполни индивидуально ниже');
 }
 function paintAll(){root.querySelectorAll('[data-fact-cell]').forEach(paintCell);root.querySelectorAll('[data-common-row]').forEach(paintCommon);}
 function schedule(){
  clearTimeout(timer);saveState='waiting';updateSave();
  timer=setTimeout(()=>{flush().catch(()=>{});},AUTOSAVE_DELAY);
 }
 function applySaved(rows,batch,result){
  const versions=new Map((result?.rows||[]).map(r=>[r.employee_id,r.updated_at]));
  for(const row of rows){
   let record=records.get(row.id);
   if(!record){record={employee_id:row.id,month,facts:{},updated_at:null};records.set(row.id,record);}
   record.facts??={};
   for(const change of row.changes)record.facts[change.key]={value:change.value,comment:change.comment,scope:change.scope};
   if(versions.has(row.id))record.updated_at=versions.get(row.id);
   else if(record.updated_at==null)record.updated_at=Date.now();
  }
  for(const [k,v] of batch)if(pending.get(k)===v)pending.delete(k);
 }
 async function flush(){
  clearTimeout(timer);timer=null;
  if(savePromise){saveAgain=true;return savePromise;}
  if(!dirty()&&!lastError){saveState='clean';updateSave();return {count:0};}
  const batch=[...pending.entries()];let rows;
  try{rows=payload();}
  catch(error){lastError='';saveState='error';updateSave();paintAll();throw error;}
  if(!rows.length){updateSave();return {count:0};}
  busy=true;saveState='saving';lastError='';updateSave();
  savePromise=(async()=>{
   try{
    const result=await onSave(rows);
    applySaved(rows,batch,result);
    await onSaved(result,rows);
    saveState='clean';lastError='';
    return result;
   }catch(error){lastError=error?.message||String(error);saveState='error';throw error;}
   finally{busy=false;savePromise=null;updateSave();paintAll();}
  })();
  try{return await savePromise;}
  finally{
   if(saveAgain&&dirty()&&!lastError){saveAgain=false;return flush();}
   saveAgain=false;
  }
 }
 function syncGroup(g){for(const cell of root.querySelectorAll('[data-fact-cell]')){const [id,key]=JSON.parse(cell.dataset.factCell);if(key===g.field.key&&members(g).some(e=>e.id===id))paintCell(cell);}}
 function gridMove(input,event){
  if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key))return false;
  const table=input.closest('.pay-fact-table');if(!table)return false;
  const row=input.closest('tr'),rows=[...table.querySelectorAll('tbody tr')],rowIndex=rows.indexOf(row);if(rowIndex<0)return false;
  const cells=[...row.querySelectorAll('[data-fact-cell]')],cell=input.closest('[data-fact-cell]'),cellIndex=cells.indexOf(cell);if(cellIndex<0)return false;
  const comment=input.matches('[data-ind-comment]');let nextRow=rowIndex,nextCell=cellIndex,nextComment=comment;
  if(event.key==='ArrowUp')nextRow--;if(event.key==='ArrowDown')nextRow++;
  if(event.key==='ArrowLeft'){if(comment)nextComment=false;else nextCell--;}
  if(event.key==='ArrowRight'){if(!comment)nextComment=true;else nextCell++;}
  const targetCell=rows[nextRow]?.querySelectorAll('[data-fact-cell]')[nextCell];
  const target=targetCell?.querySelector(nextComment?'[data-ind-comment]':'[data-ind-value]');
  if(!target||target.disabled||target.readOnly)return true;
  event.preventDefault();target.focus();target.select();return true;
 }
 function bind(){
  const save=root.querySelector('[data-facts-save]');
  save.onclick=async()=>{try{await flush();await onReview();}catch{updateSave();paintAll();}};
  const retry=root.querySelector('[data-facts-retry]');if(retry)retry.onclick=()=>flush().catch(()=>{});
  for(const row of root.querySelectorAll('[data-common-row]')){
   const g=groups.get(row.dataset.commonRow),mode=modes.get(g.key),toggle=row.querySelector('[data-common-toggle]'),value=row.querySelector('[data-common-value]'),comment=row.querySelector('[data-common-comment]');
   toggle.onchange=()=>{
    const vals=members(g).map(e=>get(e,g.field.key));
    if(toggle.checked){
     if(!same(vals)&&!confirm('Это заменит разные значения одним общим для '+members(g).length+' сотрудников. Продолжить?')){toggle.checked=false;return;}
     mode.shared=true;mode.unresolved=!same(vals);mode.raw=vals[0]?.raw??'';mode.comment=vals[0]?.comment??'';
     if(!mode.unresolved)stageGroup(g,vals[0]?.raw??'',vals[0]?.comment??'');
    }else{
     mode.shared=false;mode.unresolved=false;
     for(const e of members(g)){const v=get(e,g.field.key);stage(e,g.field.key,{...v,scope:'individual'});}
    }
    lastError='';render(filter);schedule();
   };
   const change=()=>{
    if(!mode.shared)return;mode.raw=value.value;mode.comment=comment.value;
    if(mode.unresolved&&!value.value.trim()){updateSave();paintCommon(row);return;}
    mode.unresolved=false;stageGroup(g,value.value,comment.value);lastError='';syncGroup(g);paintCommon(row);schedule();
   };
   value.oninput=change;comment.oninput=change;
   value.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();const next=[...root.querySelectorAll('[data-common-value]:not(:disabled),[data-ind-value]:not(:disabled):not([readonly])')];next[next.indexOf(value)+1]?.focus();}};
  }
  for(const cell of root.querySelectorAll('[data-fact-cell]')){
   const [id,key]=JSON.parse(cell.dataset.factCell),e=personById.get(id),val=cell.querySelector('[data-ind-value]'),comment=cell.querySelector('[data-ind-comment]');
   if(val.disabled||val.readOnly)continue;
   const change=()=>{stage(e,key,{raw:val.value,comment:comment.value,scope:'individual'});lastError='';paintCell(cell);schedule();};
   val.oninput=change;comment.oninput=change;
   for(const input of [val,comment])input.onkeydown=event=>{
    if(gridMove(input,event))return;
    if(event.key!=='Enter')return;event.preventDefault();
    const list=[...root.querySelectorAll('[data-ind-value]:not(:disabled):not([readonly])')],index=list.indexOf(val),next=list[index+(event.shiftKey?-1:1)];next?.focus();next?.select();
   };
  }
  updateSave();paintAll();
 }
 function render(nextFilter=filter){
  filter=nextFilter;clearTimeout(timer);timer=null;
  const people=employees.filter(e=>!filter||deptKey(e)===filter),departments=[...new Set(people.map(deptKey))],sections=[];
  for(const dept of departments){
   const list=people.filter(e=>deptKey(e)===dept),allGroups=[...groups.values()].filter(g=>g.dept===dept),common=allGroups.filter(g=>members(g).length>1),fields=allGroups.map(g=>g.field),groupDept=esc(list[0]?.department||'Без подразделения');
   const sharedMarkup=common.length?`<div class="pay-facts-common"><h4>Общие показатели подразделения</h4><details class="cl-context-info"><summary>Информация</summary><p class="muted">Для общего результата включи переключатель и введи значение один раз. Индивидуальные значения останутся раздельными.</p></details>${common.map(g=>{const mode=modes.get(g.key),vals=members(g).map(e=>get(e,g.field.key)),v=mode.unresolved?{raw:mode.raw??'',comment:mode.comment??''}:vals[0],disabled=mode.shared?'':'disabled';return `<div class="pay-common-row" data-common-row="${esc(g.key)}"><div><strong>${esc(g.field.name)}${g.field.unit?' · '+esc(g.field.unit):''}</strong><small title="${esc(members(g).map(e=>e.name).join(', '))}">${members(g).length} сотрудников${g.members.length!==members(g).length?' · закрытые исключены':''}</small><label class="pay-common-toggle"><input type="checkbox" data-common-toggle ${mode.shared?'checked':''}> Одно значение на подразделение</label></div><label class="lab">Значение${g.field.unit?', '+esc(g.field.unit):''}<input data-common-value inputmode="decimal" autocomplete="off" value="${esc(mode.shared?v.raw:'')}" placeholder="Не введено" ${disabled}></label><label class="lab">Комментарий<input data-common-comment maxlength="500" value="${esc(mode.shared?v.comment:'')}" ${disabled} placeholder="Источник или пояснение"></label><small data-fact-state class="pay-cell-state"></small>${mode.unresolved?'<small class="flag">Значения различаются — введи одно общее число.</small>':''}</div>`;}).join('')}</div>`:'';
   const individual=factSections.map(category=>{
    const fields=allGroups.filter(g=>operationGroup(g.field)===category&&(!modes.get(g.key)?.shared||g.members.some(e=>mapped(e,g.field.key)))).map(g=>g.field);if(!fields.length)return '';
    const eligible=list.filter(e=>fields.some(f=>fieldsByPerson.get(e.id).has(f.key)));
    return `<section class="pay-operation-section"><h4>${esc(category)}</h4><div class="pay-fact-table-scroll"><table class="pay-fact-table"><thead><tr><th>Сотрудник</th>${fields.map(f=>`<th>${esc(f.name)}<small>Единица: ${esc(f.unit||'не указана')}${f.period==='quarter'?' · квартал':''}</small></th>`).join('')}</tr></thead><tbody>${eligible.map(e=>`<tr data-metric-person="${esc(e.id)}"><th scope="row">${esc(e.name)}<small>${esc(e.position||'')}${paid.has(e.id)?' · выплачено':''}</small></th>${fields.map(f=>{const field=fieldsByPerson.get(e.id).get(f.key);if(!field)return '<td class="pay-na"><span>Не требуется</span><small>Нет в мотивации</small></td>';const g=groups.get(JSON.stringify([dept,f.key])),shared=modes.get(g.key)?.shared&&editable(e)&&!mapped(e,f.key),v=get(e,f.key);return `<td data-fact-cell="${esc(makeKey(e.id,f.key))}" data-field-label="${esc(f.name+(f.unit?' · '+f.unit:''))}"><input aria-label="${esc(e.name+' · '+f.name)}" data-ind-value inputmode="decimal" autocomplete="off" placeholder="Пусто" value="${esc(v.raw)}" ${shared||auto(e,f.key)?'readonly':paid.has(e.id)?'disabled':''}><input aria-label="Комментарий · ${esc(e.name+' · '+f.name)}" data-ind-comment maxlength="500" placeholder="Комментарий" value="${esc(v.comment)}" ${shared||auto(e,f.key)?'readonly':paid.has(e.id)?'disabled':''}><small data-fact-state class="pay-cell-state"></small></td>`;}).join('')}</tr>`).join('')}</tbody></table></div></section>`;
   }).join('')||(!fields.length?'<p class="muted">Нет назначенных показателей. Настрой мотивацию сотрудника.</p>':'<p class="muted">Все показатели этого подразделения вынесены в общий ввод.</p>');
   sections.push(`<section class="pay-fact-dept"><h3>${groupDept}</h3>${sharedMarkup}${individual}</section>`);
  }
  root.innerHTML=`<div class="row between pay-facts-toolbar"><div><h2>Показатели · ${esc(month)}</h2></div><div class="pay-facts-actions"><small data-facts-status role="status" aria-live="polite"></small><button type="button" data-facts-retry hidden>Повторить сохранение</button><button type="button" class="primary" data-facts-save>Сохранить и открыть свод</button></div></div><details class="cl-context-info pay-facts-help"><summary>Управление с клавиатуры</summary><p>Enter — следующее поле · стрелки — соседняя ячейка · Tab — обычный порядок формы</p></details>${sections.join('')||'<div class="pay-facts-empty"><h3>В этом месяце пока нет показателей</h3><p>Назначь мотивацию сотруднику — нужные поля появятся здесь автоматически.</p><a class="btn primary" href="#payroll-staff?month='+encodeURIComponent(month)+'">Перейти к сотрудникам и мотивациям</a></div>'}`;
  bind();
 }
 function focusPerson(id,fieldKey=null){
  const person=personById.get(id);if(!person||paid.has(id))return;
  const candidates=[];
  for(const [key] of fieldsByPerson.get(id)||[]){
   if(fieldKey&&key!==fieldKey)continue;
   const groupKey=JSON.stringify([deptKey(person),key]),shared=modes.get(groupKey)?.shared;
   const row=shared?root.querySelector('[data-common-row="'+CSS.escape(groupKey)+'"]'):root.querySelector('[data-fact-cell="'+CSS.escape(makeKey(id,key))+'"]');
   const input=row?.querySelector(shared?'[data-common-value]':'[data-ind-value]');if(input&&!input.disabled&&!input.readOnly)candidates.push(input);
  }
  const next=candidates.find(el=>!el.value.trim())||candidates[0];if(next){next.focus();next.select();next.scrollIntoView({block:'center',inline:'nearest'});}
 }
 return {
  render,dirty,payload,focusPerson,flush,
  reset(){clearTimeout(timer);pending.clear();invalid.clear();lastError='';saveState='clean';for(const g of groups.values()){const vals=members(g).map(e=>get(e,g.field.key));modes.set(g.key,{shared:vals.length>1&&vals.every(v=>v.scope==='shared')&&same(vals),unresolved:false});}render(filter);}
 };
}
