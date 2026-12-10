// Native SELECT stays in the form (value, name, validation, events). The
// enhanced control is used only when the browser supports the top layer.
let installed=false;
export function installControls(){
  if(installed||!('showPopover' in HTMLElement.prototype))return;
  installed=true;
  let open=null,serial=0;
  const controls=new WeakMap();
  const enabled=opt=>!!opt&&!opt.hidden&&!opt.disabled&&!opt.parentElement.disabled;
  function close(restore=false){
    if(!open)return;
    const state=open;open=null;
    try{state.list.hidePopover();}catch{}
    state.trigger.setAttribute('aria-expanded','false');
    state.trigger.removeAttribute('aria-activedescendant');
    if(restore&&state.trigger.isConnected&&!state.select.disabled)state.trigger.focus({preventScroll:true});
  }
  function enhance(select){
    if(select.dataset.nativeControl||controls.has(select)||select.multiple||select.size>1||!select.parentNode)return;
    const wrap=document.createElement('div');wrap.className='cl-select-wrap';select.before(wrap);wrap.append(select);
    select.classList.add('cl-select-native');select.tabIndex=-1;select.setAttribute('aria-hidden','true');
    const trigger=document.createElement('div');trigger.className='cl-select-trigger';trigger.tabIndex=0;
    trigger.setAttribute('role','combobox');trigger.setAttribute('aria-haspopup','listbox');trigger.setAttribute('aria-expanded','false');
    const label=select.getAttribute('aria-label')||Array.from(select.labels||[]).map(l=>Array.from(l.childNodes).filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).join(' ')).filter(Boolean).join(' ')||select.title||'Выбрать';
    trigger.setAttribute('aria-label',label);
    if(select.hasAttribute('aria-labelledby'))trigger.setAttribute('aria-labelledby',select.getAttribute('aria-labelledby'));
    if(select.hasAttribute('aria-describedby'))trigger.setAttribute('aria-describedby',select.getAttribute('aria-describedby'));
    const value=document.createElement('span');trigger.append(value);const arrow=document.createElementNS("http://www.w3.org/2000/svg","svg");arrow.setAttribute("viewBox","0 0 16 16");arrow.setAttribute("aria-hidden","true");arrow.classList.add("cl-select-arrow");const path=document.createElementNS(arrow.namespaceURI,"path");path.setAttribute("d","m4 6 4 4 4-4");arrow.append(path);trigger.append(arrow);wrap.append(trigger);
    const list=document.createElement('div');list.className='cl-select-options';list.popover='manual';list.id='cl-options-'+(++serial);list.setAttribute('role','listbox');list.setAttribute('aria-label',label);trigger.setAttribute('aria-controls',list.id);wrap.append(list);
    const state={select,wrap,trigger,list,active:-1,sync:null};controls.set(select,state);
    function sync(){
      const disabled=select.matches(':disabled');
      value.textContent=select.selectedOptions[0]?.textContent||'Выбрать';
      trigger.setAttribute('aria-disabled',String(disabled));trigger.tabIndex=disabled?-1:0;
      trigger.setAttribute('aria-required',String(select.required));
      if(select.validity.valid)trigger.removeAttribute('aria-invalid');
      if(disabled&&open===state)close();
    }
    state.sync=sync;
    const options=()=>Array.from(select.options);
    function position(){
      const r=trigger.getBoundingClientRect(),v=window.visualViewport;
      const left=v?.offsetLeft||0,top=v?.offsetTop||0,vw=v?.width||innerWidth,vh=v?.height||innerHeight;
      const below=Math.max(0,top+vh-r.bottom-10),above=Math.max(0,r.top-top-10);
      const placement=below>=Math.min(160,list.scrollHeight)||below>=above;
      const width=Math.max(0,Math.min(r.width,vw-16));
      const height=Math.max(0,Math.min(300,placement?below:above,list.scrollHeight+3));
      list.style.width=width+'px';list.style.maxHeight=height+'px';
      list.style.left=Math.max(left+8,Math.min(r.left,left+vw-width-8))+'px';
      list.style.top=(placement?r.bottom+5:Math.max(top+5,r.top-height-5))+'px';
    }
    state.position=position;
    function highlight(){
      const nodes=Array.from(list.querySelectorAll('[data-option-index]'));
      for(const node of nodes)node.dataset.focus=String(+node.dataset.optionIndex===state.active);
      const el=nodes.find(n=>+n.dataset.optionIndex===state.active);
      if(!el){trigger.removeAttribute('aria-activedescendant');return;}
      trigger.setAttribute('aria-activedescendant',el.id);
      if(el.offsetTop<list.scrollTop)list.scrollTop=el.offsetTop;
      else if(el.offsetTop+el.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=el.offsetTop+el.offsetHeight-list.clientHeight;
    }
    function choose(i){
      if(select.matches(':disabled')||!enabled(select.options[i]))return;
      const changed=select.selectedIndex!==i;select.selectedIndex=i;sync();close(true);
      if(changed){select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}));}
    }
    function draw(){
      list.replaceChildren();let group=null;
      options().forEach((opt,i)=>{
        if(opt.hidden)return;
        const parent=opt.parentElement;
        if(parent.tagName==='OPTGROUP'&&parent!==group){const title=document.createElement('div');title.className='cl-select-group';title.setAttribute('role','presentation');title.textContent=parent.label;list.append(title);}
        group=parent;
        const node=document.createElement('div');node.className='cl-select-option';node.id=list.id+'-'+i;node.dataset.optionIndex=String(i);node.setAttribute('role','option');node.setAttribute('aria-selected',String(i===select.selectedIndex));node.setAttribute('aria-disabled',String(!enabled(opt)));node.textContent=opt.textContent;
        node.addEventListener('pointerdown',e=>e.preventDefault());node.addEventListener('click',()=>choose(i));list.append(node);
      });
    }
    const available=()=>options().map((o,i)=>enabled(o)?i:-1).filter(i=>i>=0);
    function show(){
      if(select.matches(':disabled'))return;
      if(open===state){close(true);return;}
      close();sync();draw();const valid=available();state.active=valid.includes(select.selectedIndex)?select.selectedIndex:(valid[0]??-1);
      try{list.showPopover();}catch{return;}
      open=state;trigger.setAttribute('aria-expanded','true');position();highlight();
    }
    // A wrapping LABEL otherwise forwards option clicks to the hidden native
    // SELECT after our popover closes, opening a second, browser-owned picker.
    wrap.addEventListener('click',e=>e.preventDefault(),true);
    for(const lab of select.labels||[])lab.addEventListener('click',e=>{
      if(wrap.contains(e.target)||lab.control!==select||e.defaultPrevented)return;
      if(e.target.closest('a,button,input,select,textarea,[role=button],[role=combobox]'))return;
      e.preventDefault();if(!select.matches(':disabled')){trigger.focus({preventScroll:true});show();}
    });
    trigger.addEventListener('click',e=>{e.preventDefault();show();});
    trigger.addEventListener('focus',sync);
    let typed='',lastType=0;
    trigger.addEventListener('keydown',e=>{
      if(e.key==='Tab'){close();return;}
      if(e.key==='Escape'&&open===state){e.preventDefault();e.stopPropagation();close(true);return;}
      if(['Enter',' ','ArrowDown','ArrowUp','Home','End'].includes(e.key)){
        e.preventDefault();if(open!==state){show();return;}
        if(e.key==='Enter'||e.key===' '){choose(state.active);return;}
        const indices=available(),at=indices.indexOf(state.active);
        state.active=(e.key==='Home'?indices[0]:e.key==='End'?indices.at(-1):indices[Math.max(0,Math.min(indices.length-1,at+(e.key==='ArrowUp'?-1:1)))])??-1;highlight();return;
      }
      if(e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
        e.preventDefault();if(open!==state)show();const now=Date.now();typed=(now-lastType>650?'':typed)+e.key.toLocaleLowerCase();lastType=now;
        let match=options().findIndex(o=>enabled(o)&&o.textContent.trim().toLocaleLowerCase().startsWith(typed));
        if(match<0){typed=e.key.toLocaleLowerCase();match=options().findIndex(o=>enabled(o)&&o.textContent.trim().toLocaleLowerCase().startsWith(typed));}
        if(match>=0){state.active=match;highlight();}
      }
    });
    select.addEventListener('change',sync);select.addEventListener('input',sync);
    select.addEventListener('invalid',e=>{e.preventDefault();trigger.setAttribute('aria-invalid','true');trigger.focus();trigger.scrollIntoView({block:'nearest'});const error=select.closest('form')?.querySelector('[role=alert]')||document.getElementById('error');if(error)error.textContent='Заполни обязательные поля.';});
    new MutationObserver(()=>{sync();if(open===state){draw();if(!available().includes(state.active))state.active=available()[0]??-1;position();highlight();}}).observe(select,{attributes:true,childList:true,subtree:true,characterData:true});
    sync();
  }
  function scan(node){if(node.nodeType!==1)return;if(node.matches('select:not(.cl-select-native)'))enhance(node);node.querySelectorAll('select:not(.cl-select-native)').forEach(enhance);}
  new MutationObserver(records=>{if(open&&!open.select.isConnected)close();for(const record of records){for(const node of record.addedNodes)scan(node);if(record.type==='attributes'&&record.target.tagName==='FIELDSET')record.target.querySelectorAll('select').forEach(s=>controls.get(s)?.sync());}}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});
  scan(document.body);
  document.addEventListener('pointerdown',e=>{if(open&&!open.wrap.contains(e.target))close();},true);
  // Scroll can still be settling when the user opens a field near the bottom of a form.
  // Keep the menu anchored while its trigger is visible rather than closing it on every scroll.
  document.addEventListener('scroll',e=>{if(!open||open.list.contains(e.target))return;const r=open.trigger.getBoundingClientRect(),vv=window.visualViewport,top=vv?.offsetTop||0,bottom=top+(vv?.height||innerHeight);if(r.bottom<=top||r.top>=bottom)close();else open.position();},true);
  window.addEventListener('resize',close.bind(null,false));window.visualViewport?.addEventListener('resize',()=>close());window.addEventListener('hashchange',()=>close());document.addEventListener('close',()=>close(),true);
  const syncAll=()=>document.querySelectorAll('.cl-select-native').forEach(s=>controls.get(s)?.sync());
  document.addEventListener('reset',()=>queueMicrotask(syncAll));
  document.addEventListener('click',()=>queueMicrotask(syncAll));
  document.addEventListener('pointermove',e=>{const target=e.target.closest('.action-tile,.kpi,a.item-card,.permission-choice');if(!target)return;const r=target.getBoundingClientRect();target.style.setProperty('--cursor-x',`${e.clientX-r.left}px`);target.style.setProperty('--cursor-y',`${e.clientY-r.top}px`);},{passive:true});
}
