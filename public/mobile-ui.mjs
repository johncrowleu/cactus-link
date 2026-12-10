// Mobile ergonomics only. No network, financial or authorization state.
const tableSelector='.summary-scroll,.rv-inputgrid,.table-wrap,.rv-summary-table';
const keyboardInput='textarea,[contenteditable="true"],input:not([type]),input[type="text"],input[type="search"],input[type="number"],input[type="tel"],input[type="email"],input[type="password"],input[type="url"]';
export function keyboardVisible({mobile,editing,scale=1,height,layoutHeight,restHeight}){
  return !!(mobile&&editing&&Math.abs(scale-1)<.05&&Math.max(layoutHeight,restHeight)-height>=120);
}
export function tablePosition(left,width,scrollWidth){
  const max=Math.max(0,scrollWidth-width),x=Math.max(0,Math.min(max,left));
  return {overflow:max>2,first:x<=2,last:max-x<=2,percent:max?Math.round(x/max*100):0};
}
let installed=false;
export function installMobileUI({haptic=()=>{}}={}){
  if(installed)return;installed=true;
  const html=document.documentElement,screen=matchMedia('(max-width:999px)'),touch=matchMedia('(pointer:coarse)'),vv=window.visualViewport;
  const regions=new Map();let frame=0,rest=0,restWidth=0;
  function editing(){const el=document.activeElement;return !!(el?.matches(keyboardInput)&&!el.disabled&&!el.readOnly);}
  function sizeChat(chat,property,value){
    const log=chat.querySelector('#chatlog'),atBottom=log&&log.scrollHeight-log.clientHeight-log.scrollTop<=85;
    html.style.setProperty(property,value);if(atBottom)log.scrollTop=log.scrollHeight;
  }
  function sync(){
    frame=0;
    const height=vv?.height||innerHeight,scale=vv?.scale||1,top=vv?.offsetTop||0;
    const mobile=screen.matches&&(touch.matches||navigator.maxTouchPoints>0),edit=editing();
    if(Math.abs(scale-1)<.05){
      if(Math.abs(innerWidth-restWidth)>60){rest=0;restWidth=innerWidth;}
      if(!edit||!rest)rest=height;
      else rest=Math.max(rest,height);
    }
    const keyboard=keyboardVisible({mobile,editing:edit,scale,height,layoutHeight:innerHeight,restHeight:rest});
    html.toggleAttribute('data-mobile-keyboard',keyboard);
    if(screen.matches){const normalScale=Math.abs(scale-1)<.05;html.style.setProperty('--mobile-vv-height',`${Math.round(normalScale?height:innerHeight)}px`);html.style.setProperty('--mobile-vv-top',`${Math.round(normalScale?top:0)}px`);
      const chat=document.querySelector('.chat-grid.chat-open .chat-conversation');
      if(chat){
        const nav=document.getElementById('mobileNav');
        const bottom=keyboard||!nav?.getClientRects().length?height+top:Math.min(height+top,nav.getBoundingClientRect().top);
        const available=bottom-Math.max(top,chat.getBoundingClientRect().top)-8;
        sizeChat(chat,'--mobile-chat-height',Math.max(200,Math.floor(available))+'px');
      }
      else html.style.removeProperty('--mobile-chat-height');
    }
    else {html.style.removeProperty('--mobile-vv-height');html.style.removeProperty('--mobile-vv-top');html.style.removeProperty('--mobile-chat-height');}
    const desktopChat=!screen.matches&&document.querySelector('.chat-grid .chat-conversation');
    if(desktopChat)sizeChat(desktopChat,'--desktop-chat-height',Math.max(320,Math.floor(innerHeight-(desktopChat.getBoundingClientRect().top+window.scrollY)-28))+'px');
    else html.style.removeProperty('--desktop-chat-height');
    for(const [region,state] of regions){
      if(!region.isConnected){state.stop();regions.delete(region);continue;}
      const pos=tablePosition(region.scrollLeft,region.clientWidth,region.scrollWidth);
      state.bar.hidden=!screen.matches||!pos.overflow||!region.clientWidth;
      state.prev.disabled=pos.first;state.next.disabled=pos.last;
      const label=`${pos.percent}%`;if(state.progress.textContent!==label)state.progress.textContent=label;
    }
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(sync);}
  function register(region){
    if(regions.has(region)||!region.querySelector('table')||!region.parentElement)return;
    const bar=document.createElement('div');bar.className='mobile-table-tools';bar.hidden=true;bar.setAttribute('role','group');bar.setAttribute('aria-label','Горизонтальная прокрутка таблицы');
    bar.innerHTML='<button type="button" aria-label="Таблица: влево">←</button><span>Прокрутка таблицы <small>0%</small></span><button type="button" aria-label="Таблица: вправо">→</button>';
    const [prev,next]=bar.querySelectorAll('button'),progress=bar.querySelector('small');
    const go=direction=>{const sticky=region.querySelector('tr > :first-child');const covered=sticky&&getComputedStyle(sticky).position==='sticky'?sticky.offsetWidth:0;const step=Math.max(70,(region.clientWidth-covered)*.85);region.scrollBy({left:direction*step,behavior:'instant'});haptic(8);schedule();};
    prev.onclick=()=>go(-1);next.onclick=()=>go(1);region.before(bar);
    const observer=typeof ResizeObserver==='function'?new ResizeObserver(schedule):null;observer?.observe(region);observer?.observe(region.querySelector('table'));
    region.addEventListener('scroll',schedule,{passive:true});
    regions.set(region,{bar,prev,next,progress,stop(){observer?.disconnect();region.removeEventListener('scroll',schedule);bar.remove();}});
  }
  function scan(node){if(node.nodeType!==1)return;if(node.matches(tableSelector))register(node);node.querySelectorAll(tableSelector).forEach(register);const parent=node.closest(tableSelector);if(parent)register(parent);}
  scan(document.body);
  new MutationObserver(records=>{let changed=false;for(const record of records){for(const node of record.addedNodes)if(node.nodeType===1){scan(node);changed=true;}if([...record.removedNodes].some(node=>node.nodeType===1))changed=true;}if(changed)schedule();}).observe(document.body,{subtree:true,childList:true});
  // Text updates by this module must not create another animation-frame loop.
  window.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule,{passive:true});vv?.addEventListener('resize',schedule,{passive:true});vv?.addEventListener('scroll',schedule,{passive:true});screen.addEventListener?.('change',schedule);touch.addEventListener?.('change',schedule);
  document.addEventListener('focusin',schedule);document.addEventListener('focusout',schedule);window.addEventListener('hashchange',schedule);window.addEventListener('pageshow',schedule);
  document.addEventListener('click',e=>{if(e.target.closest('#mobileNav a,#openSections,#sectionMenu a,.chat-back'))haptic(8);});
  schedule();
}
