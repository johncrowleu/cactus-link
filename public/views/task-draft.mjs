// Signed-in tab only. Creation still uses the ordinary form, permissions and request nonce.
const prefix='cl-new-task:';
export function clearTaskPreferences(){
  try{for(const key of Object.keys(sessionStorage))if(key.startsWith(prefix)||key.startsWith('cl-task-filters:'))sessionStorage.removeItem(key);}catch{}
}
export function bindTaskDraft(form,scope,refreshChecklist,button){
  const key=prefix+scope;
  const names=['title','description','templateId','assigneeId','projectId','flowId','due','priority','requireApproval','checklist'];
  const choices=()=>[...form.querySelectorAll('[data-picker-id]')];
  const capture=()=>{
    const fields={};
    for(const name of names){const el=form.elements[name];if(el)fields[name]=el.type==='checkbox'?el.checked:el.value;}
    return {fields,members:choices().filter(el=>el.checked).map(el=>[el.closest('[data-picker]').dataset.picker,el.dataset.pickerId])};
  };
  const initial=JSON.stringify(capture());
  let attempt=null,restoring=false;
  function clear(){try{sessionStorage.removeItem(key);}catch{}}
  function write(){
    if(restoring||!form.isConnected)return;
    const value=capture();
    if(!attempt&&JSON.stringify(value)===initial){clear();return;}
    try{sessionStorage.setItem(key,JSON.stringify({...value,attempt}));}catch{}
  }
  let saved=null;try{saved=JSON.parse(sessionStorage.getItem(key));}catch{}
  if(saved?.fields&&Array.isArray(saved.members)){
    restoring=true;
    for(const name of names){
      const el=form.elements[name];if(!el||!Object.hasOwn(saved.fields,name))continue;
      if(el.type==='checkbox')el.checked=saved.fields[name]===true;
      else el.value=saved.fields[name];
      // Never apply a template a second time over the employee's changes.
      if(name!=='templateId')el.dispatchEvent(new Event('change',{bubbles:true}));
    }
    refreshChecklist?.();
    for(const el of choices()){
      const kind=el.closest('[data-picker]').dataset.picker;
      el.checked=!el.disabled&&saved.members.some(([k,id])=>k===kind&&id===el.dataset.pickerId);
      if(el.checked)el.dispatchEvent(new Event('change',{bubbles:true}));
    }
    if(form.elements.description?.value)form.elements.description.closest('details')?.setAttribute('open','');
    if(saved.members.length)form.querySelector('.task-people')?.setAttribute('open','');
    if(form.elements.checklist?.value)form.elements.checklist.closest('details').open=true;
    if(form.elements.projectId?.value||form.elements.flowId?.value)form.querySelector('.task-links-fields')?.setAttribute('open','');
    attempt=saved.attempt;
    button.textContent='Продолжить черновик задачи';
    restoring=false;
  }
  form.addEventListener('input',write);
  form.addEventListener('change',write);
  // Picker chips and checklist removals update hidden controls programmatically.
  form.addEventListener('click',e=>{if(e.target.closest('.picker-chip,.cl-check-editor-row button'))queueMicrotask(write);});
  return {get attempt(){return attempt;},remember(value){attempt=value;write();},clear,dirty:()=>JSON.stringify(capture())!==initial};
}
