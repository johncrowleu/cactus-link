// Add an existing catalogue operation beside a select, without navigating away.
// Use only with an already authorized create endpoint. No implicit writes.
export function guideMissing(ctx,select,{label,fields,create,emptyMessage,auto=false}){
 if(!select)return;
 const original=select.value;
 const wrapper=document.createElement('div');wrapper.className='guided-field';wrapper.hidden=true;select.closest('label').after(wrapper);
 const newOption=new Option('＋ '+label,'__create_inline');select.add(newOption);
 let busy=false,previous=original;
 const hide=()=>{wrapper.hidden=true;wrapper.replaceChildren();};
 function show(){if(busy||!wrapper.hidden)return;select.value=newOption.value;wrapper.hidden=false;wrapper.innerHTML=`<strong>${ctx.esc(label)}</strong>${fields}<output role="status"></output><div class="row"><button type="button" class="primary" data-guided-save>Добавить</button><button type="button" data-guided-cancel>Отмена</button></div>`;const save=wrapper.querySelector('[data-guided-save]'),output=wrapper.querySelector('output');wrapper.querySelector('[data-guided-cancel]').onclick=()=>{if(busy)return;select.value=previous;hide();};save.onclick=async()=>{if(busy)return;const values=Object.fromEntries([...wrapper.querySelectorAll('[data-guided-name]')].map(x=>[x.dataset.guidedName,x.value.trim()]));if([...wrapper.querySelectorAll('[data-guided-name]')].some(x=>x.required&&!x.value.trim())){output.textContent='Заполни обязательные поля.';return;}busy=true;save.disabled=true;select.disabled=true;try{const row=await create(values);if(!select.isConnected)return;select.add(new Option(row.title,row.id),newOption);select.value=row.id;previous=row.id;hide();select.dispatchEvent(new Event('change',{bubbles:true}));}catch(err){if(select.isConnected)output.textContent=err.message;}finally{busy=false;save.disabled=false;select.disabled=false;}};wrapper.querySelector('input,select')?.focus();}
 select.addEventListener('change',()=>{if(select.value===newOption.value)show();else{previous=select.value;hide();}});
 // Prevent parent form writes while the additional data editor is incomplete.
 select.form?.addEventListener('submit',ev=>{if(select.value===newOption.value||busy){ev.preventDefault();ev.stopImmediatePropagation();show();const out=wrapper.querySelector('output');if(out)out.textContent=emptyMessage||'Сначала сохрани новые данные.';}},true);
 if(auto)show();return {show};
}
