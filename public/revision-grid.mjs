// Spreadsheet selection and text editing are deliberately separate modes.
// A printable key replaces a selected value; F2 or double-click edits it.
export function bindRevisionGrid(root,{selector,coords,paint,clear,copy,paste,undo,all,changed,canEdit=()=>true,onFocus=()=>{},onLeave=()=>{},rowHeader,enterDirection='down'}={}){
 const inputs=()=>[...root.querySelectorAll(selector)],key=el=>coords(el).join(':'),selected=new Set();
 // Touch-first devices must not be put into a readonly spreadsheet selection mode.
 // Do not cancel pointer events: iOS needs the native user-initiated focus to show its keyboard.
 if(matchMedia('(pointer:coarse)').matches){
   let active=null;
   const selectedInputs=()=>inputs().filter(el=>selected.has(key(el)));
   function paintAll(){for(const el of inputs()){const on=selected.has(key(el));el.classList.toggle('rv-excel-selected',on);el.classList.toggle('rv-excel-active',el===active);el.setAttribute('aria-selected',String(on));}paint?.(selected,active);}
   function reset(){active=null;selected.clear();for(const el of inputs()){el.readOnly=!canEdit(el);el.classList.remove('rv-excel-editing');}paintAll();}
   function choose(el){active=el;selected.clear();selected.add(key(el));onFocus(el);paintAll();}
   function edit(el,replacement,select=false){if(!el||!canEdit(el)||el.disabled)return;el.readOnly=false;choose(el);el.focus();if(replacement!==undefined){el.value=replacement;changed?.([el]);}if(select)el.select();}
   function erase(){const cells=selectedInputs().filter(el=>canEdit(el)&&!el.disabled);if(clear)clear(cells);else{cells.forEach(el=>el.value='');changed?.(cells);}paintAll();}
   function selectAll(){selected.clear();for(const el of inputs())selected.add(key(el));paintAll();all?.();}
   root.addEventListener('focusin',e=>{if(e.target.matches(selector))choose(e.target);});
   root.addEventListener('focusout',e=>{if(e.target.matches(selector))onLeave(e.target);});
   root.addEventListener('keydown',e=>{if(e.key!=='Enter'||e.isComposing||!e.target.matches(selector))return;e.preventDefault();const [r,c]=coords(e.target),step=e.shiftKey?-1:1;const next=inputs().find(el=>{const [a,b]=coords(el);return canEdit(el)&&!el.disabled&&a===r+(enterDirection==='down'?step:0)&&b===c+(enterDirection==='right'?step:0);});if(next)edit(next);else e.target.blur();});
   // Regular clipboard editing is native; administrator bulk paste has its own toolbar.
   reset();return {reset,erase,selectAll,edit,selected,selectedInputs,paint:paintAll};
 }

 let anchor=null,active=null,editing=null,oldValue='',drag=null,moving=false;
 function paintAll(){for(const el of inputs()){const on=selected.has(key(el));el.classList.toggle('rv-excel-selected',on);el.classList.toggle('rv-excel-active',el===active);el.setAttribute('aria-selected',String(on));}paint?.(selected,active);}
 function lock(el){el.readOnly=true;el.classList.remove('rv-excel-editing');}
 function end(cancel=false){if(!editing)return;const el=editing;editing=null;if(cancel&&el.value!==oldValue){el.value=oldValue;changed?.([el]);}lock(el);if(!cancel)onLeave(el);}
 function choose(el,{shift=false,add=false,focus=true,scroll=true}={}){if(!el)return;end();active=el;if(!shift||!anchor)anchor=el;if(shift){rectangle(anchor,el,add);}else if(add){const k=key(el);selected.has(k)?selected.delete(k):selected.add(k);}else{selected.clear();selected.add(key(el));}if(focus){moving=true;el.focus({preventScroll:true});moving=false;if(scroll)el.scrollIntoView({block:'nearest',inline:'nearest'});}onFocus(el);paintAll();}
 function rectangle(a,b,append=false,whole=false){if(!append)selected.clear();const [r1,c1]=coords(a),[r2,c2]=coords(b);for(const el of inputs()){const [r,c]=coords(el);if(r>=Math.min(r1,r2)&&r<=Math.max(r1,r2)&&(whole||c>=Math.min(c1,c2)&&c<=Math.max(c1,c2)))selected.add(key(el));}}
 function edit(el,replacement,select=false){if(!el||!canEdit(el))return;end();if(active!==el||!selected.has(key(el)))choose(el);editing=el;oldValue=el.value;el.readOnly=false;el.classList.add('rv-excel-editing');el.focus();if(replacement!==undefined){el.value=replacement;changed?.([el]);el.setSelectionRange(el.value.length,el.value.length);}else if(select)el.select();else el.setSelectionRange(el.value.length,el.value.length);}
 function reset(){end();selected.clear();active=anchor=drag=null;for(const el of inputs())lock(el);paintAll();}
 function next(el,dr,dc){const [r,c]=coords(el);return inputs().find(x=>{const [a,b]=coords(x);return a===r+dr&&b===c+dc;});}
 function selectedInputs(){return inputs().filter(el=>selected.has(key(el)));}
 function selectAll(){end();selected.clear();for(const el of inputs())selected.add(key(el));paintAll();all?.();}
 function erase(){end();if(!selected.size)return;if(clear)clear(selectedInputs());else{const cells=selectedInputs();for(const el of cells)el.value='';changed?.(cells);}paintAll();}
 root.addEventListener('pointerdown',e=>{if(e.button!==0)return;const hit=e.target.closest(selector),header=!hit&&rowHeader?.(e.target),el=hit||header;if(!el||!root.contains(el))return;if(editing===el&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey)return;e.preventDefault();const add=e.ctrlKey||e.metaKey;choose(el,{shift:e.shiftKey,add,scroll:false});if(header){rectangle(el,el,add,true);paintAll();}drag={start:e.shiftKey?anchor:el,whole:!!header,add,base:add?new Set(selected):null};});
 root.addEventListener('pointerover',e=>{if(!drag||!(e.buttons&1)){drag=null;return;}const el=e.target.closest(selector)||rowHeader?.(e.target);if(!el||el===active)return;active=el;if(drag.base){selected.clear();for(const k of drag.base)selected.add(k);}rectangle(drag.start,el,drag.add,drag.whole);onFocus(el);paintAll();});
 root.addEventListener('pointerup',()=>{if(drag&&active&&document.activeElement!==active){moving=true;active.focus({preventScroll:true});moving=false;}drag=null;});root.addEventListener('pointercancel',()=>drag=null);
 root.addEventListener('dblclick',e=>{const el=e.target.closest(selector);if(el){e.preventDefault();edit(el);}});
 root.addEventListener('focusin',e=>{const el=e.target;if(!el.matches(selector)||moving||editing===el||active===el)return;choose(el,{focus:false});});
 root.addEventListener('focusout',e=>{if(e.target===editing)end();});
 root.addEventListener('keydown',e=>{if(!e.target.matches(selector))return;const el=e.target,k=e.key,mod=e.ctrlKey||e.metaKey;if(editing===el){if(k==='Escape'){e.preventDefault();end(true);}else if(k==='Enter'||k==='Tab'){e.preventDefault();end();const n=k==='Tab'?next(el,0,e.shiftKey?-1:1):next(el,enterDirection==='down'?(e.shiftKey?-1:1):0,enterDirection==='down'?0:(e.shiftKey?-1:1));if(n)choose(n);else if(k==='Tab'){const i=inputs().indexOf(el),x=inputs()[i+(e.shiftKey?-1:1)];if(x)choose(x);else e.target.blur();}}return;}
 if(mod&&k.toLowerCase()==='a'){e.preventDefault();selectAll();return;}if(mod&&k.toLowerCase()==='z'&&undo){e.preventDefault();undo();return;}if(k==='Delete'||k==='Backspace'){e.preventDefault();erase();return;}if(k==='F2'){e.preventDefault();edit(el);return;}if(k==='Escape'){e.preventDefault();choose(el);return;}
 const directions={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1],Enter:enterDirection==='down'?[e.shiftKey?-1:1,0]:[0,e.shiftKey?-1:1]};if(directions[k]){e.preventDefault();const n=next(active||el,...directions[k]);if(n)choose(n,{shift:k!=='Enter'&&e.shiftKey});else if(k==='Enter'&&enterDirection==='right'){const [r]=coords(active||el);const first=inputs().find(x=>coords(x)[0]===r+1);if(first)choose(first);}return;}
 if(!mod&&!e.altKey&&k.length===1){e.preventDefault();edit(el,k);}});
 root.addEventListener('copy',e=>{if(editing||!selected.size)return;if(copy){copy(e,selectedInputs());return;}const cells=selectedInputs(),pairs=cells.map(coords),rs=pairs.map(x=>x[0]),cs=pairs.map(x=>x[1]),out=[];if(!cells.length)return;for(let r=Math.min(...rs);r<=Math.max(...rs);r++){const line=[];for(let c=Math.min(...cs);c<=Math.max(...cs);c++)line.push(cells.find(x=>key(x)===r+':'+c)?.value??'');out.push(line.join('\t'));}e.clipboardData?.setData('text/plain',out.join('\n'));e.preventDefault();});
 root.addEventListener('paste',e=>{if(editing||!e.target.matches(selector))return;const el=active||e.target;if(!canEdit(el))return;const raw=e.clipboardData?.getData('text/plain')||'',html=e.clipboardData?.getData('text/html')||'';if(!raw&&!html)return;e.preventDefault();if(paste){paste(raw,html,el);return;}const [r,c]=coords(el),touched=[];raw.replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n').forEach((line,i)=>line.split('\t').forEach((v,j)=>{const target=inputs().find(x=>key(x)===(r+i)+':'+(c+j));if(target&&canEdit(target)){target.value=v;touched.push(target);}}));changed?.(touched);});
 reset();return {reset,erase,selectAll,edit,selected,selectedInputs,paint:paintAll};
}
