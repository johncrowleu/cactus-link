// Compact-only, independent floating list. Clone only links already allowed by nav().
export function bindCompactNavigation(desktop,mode){
 desktop._compactNavClose?.();desktop._compactNavAbort?.abort();
 document.getElementById('compactNavFlyout')?.remove();
 const fly=document.createElement('nav');fly.id='compactNavFlyout';fly.hidden=true;fly.setAttribute('aria-label','Подразделы');document.body.append(fly);
 let anchor=null,timer;
 const compact=()=>mode()==='compact'&&matchMedia('(min-width:1000px)').matches;
 const close=()=>{clearTimeout(timer);fly.hidden=true;if(anchor)anchor.setAttribute('aria-expanded','false');anchor=null;};
 const later=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(!fly.matches(':hover')&&!anchor?.matches(':hover')&&!fly.contains(document.activeElement))close();},240);};
 const position=()=>{if(!anchor||fly.hidden)return;const r=anchor.getBoundingClientRect();fly.style.left=`${Math.round(desktop.getBoundingClientRect().right-1)}px`;fly.style.top=`${Math.max(8,Math.min(r.top,innerHeight-fly.offsetHeight-8))}px`;};
 const show=(summary,focus=false)=>{
  if(!compact())return;
  clearTimeout(timer);
  if(anchor===summary&&!fly.hidden){if(focus)fly.querySelector('a')?.focus();return;}
  close();anchor=summary;const title=document.createElement('strong');title.textContent=summary.querySelector('.nav-group-name').textContent;
  fly.replaceChildren(title,...[...summary.parentElement.querySelectorAll('.compact-nav-links>a')].map(a=>a.cloneNode(true)));fly.hidden=false;summary.setAttribute('aria-expanded','true');position();
  if(focus)fly.querySelector('a')?.focus();
 };
 desktop.querySelectorAll('.nav-group>summary').forEach(summary=>{
  summary.addEventListener('pointerenter',e=>{if(e.pointerType!=='touch')show(summary);});summary.addEventListener('pointerleave',later);
  summary.onclick=e=>{if(!compact())return;e.preventDefault();show(summary,e.detail===0);};
  summary.onkeydown=e=>{if(compact()&&['ArrowRight','ArrowDown'].includes(e.key)){e.preventDefault();show(summary,true);}};
 });
 fly.onpointerenter=()=>clearTimeout(timer);fly.onpointerleave=later;fly.onfocusout=later;fly.onclick=e=>{if(e.target.closest('a'))close();};
 const controller=new AbortController();desktop._compactNavAbort=controller;desktop._compactNavClose=close;const opt={signal:controller.signal};
 document.addEventListener('pointerdown',e=>{if(anchor&&!fly.contains(e.target)&&!anchor.contains(e.target))close();},opt);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&anchor){const a=anchor;close();a.focus();}},opt);
 window.addEventListener('resize',close,opt);window.addEventListener('hashchange',close,opt);desktop.addEventListener('scroll',close,opt);
 return close;
}
