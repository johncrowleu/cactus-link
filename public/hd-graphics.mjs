const hdStorageKey='cactus-graphics';
const motionQuery=globalThis.matchMedia?globalThis.matchMedia('(prefers-reduced-motion: reduce)'):{matches:false,addEventListener(){},addListener(){}};
let observer,scanFrame=0,focused=true;

export function waveGeometry(rect,w=globalThis.innerWidth??0,h=globalThis.innerHeight??0){
 const x=rect?rect.left+rect.width/2:w*.82,y=rect?rect.top+rect.height/2:h*.18;
 const radius=Math.ceil(Math.hypot(Math.max(x,w-x),Math.max(y,h-y)));
 return {x:Math.max(0,Math.min(w,x)),y:Math.max(0,Math.min(h,y)),r:radius,radius};
}
function prepareWave(origin){
 const root=document.documentElement,{x,y,r}=waveGeometry(origin?.getBoundingClientRect?.());
 root.style.setProperty('--hd-wave-x',x+'px');root.style.setProperty('--hd-wave-y',y+'px');root.style.setProperty('--hd-wave-r',r+'px');
}
function staggeredReveal(){
 const items=[...document.querySelectorAll('.hero,.panel,.kpi,.smart-card,.smart-metric,.action-tile,.item-card')].filter(el=>{const r=el.getBoundingClientRect();return r.bottom>0&&r.top<innerHeight;}).slice(0,60);
 for(const [index,el] of items.entries()){el.classList.add('hd-revealing');el.style.setProperty('--hd-delay',Math.min(index*14,140)+'ms');}
 requestAnimationFrame(()=>requestAnimationFrame(()=>{for(const el of items)el.classList.remove('hd-revealing');}));
}
function removeTemporaryWaves(){document.querySelectorAll('.hd-optical-wave,.hd-fallback-wave').forEach(el=>el.remove());}

function pageActivity(){
 const root=document.documentElement;
 const active=!document.hidden&&(focused||(document.activeElement?.tagName==='IFRAME'&&document.hasFocus()))&&root.dataset.motion!=='off'&&!motionQuery.matches;
 root.dataset.hdPageActive=String(active);
}
function scanAmbient(){
 scanFrame=0;
 const root=document.documentElement;
 const targets=[...document.querySelectorAll('.smart-hero,.smart-metric,:is(.brand,.auth-logo,.hero-logo,.loader-mark) svg')];
 if(!observer){for(const el of targets)el.dataset.hdVisible='true';return;}
 const current=new Set(targets);
 for(const el of targets)observer.observe(el);
 for(const el of observerTargets)if(!current.has(el)){observer.unobserve(el);delete el.dataset.hdVisible;}
 observerTargets=current;
 pageActivity();
}
let observerTargets=new Set();
function scheduleScan(){if(!scanFrame)scanFrame=requestAnimationFrame(scanAmbient);}
function initHdRuntime(){
 const root=document.documentElement;root.dataset.hdManaged='true';focused=document.hasFocus();
 if('IntersectionObserver' in window){
  observer=new IntersectionObserver(entries=>{for(const entry of entries)entry.target.dataset.hdVisible=String(entry.isIntersecting);},{rootMargin:'80px 0px',threshold:.01});
 }
 document.addEventListener('visibilitychange',pageActivity);
 addEventListener('blur',()=>{focused=false;pageActivity();requestAnimationFrame(pageActivity);});
 addEventListener('focus',()=>{focused=true;pageActivity();});
 addEventListener('pagehide',()=>{focused=false;pageActivity();});
 addEventListener('pageshow',()=>{focused=true;pageActivity();scheduleScan();});
 const motionChanged=()=>pageActivity();
 if(motionQuery.addEventListener)motionQuery.addEventListener('change',motionChanged);else motionQuery.addListener(motionChanged);
 new MutationObserver(()=>{pageActivity();scheduleScan();}).observe(root,{attributes:true,attributeFilter:['data-graphics','data-motion']});
 const rootNode=document.getElementById('root');if(rootNode)new MutationObserver(scheduleScan).observe(rootNode,{childList:true,subtree:true});
 scheduleScan();
}

export function applyGraphics(enabled,origin){
 const root=document.documentElement,reduce=motionQuery.matches||root.dataset.motion==='off';
 const setMode=()=>{root.dataset.graphics=enabled?'hd':'standard';};
 try{localStorage.setItem(hdStorageKey,enabled?'hd':'standard');}catch{}
 const label=document.getElementById('graphicsHD');if(label)label.checked=enabled;
 pageActivity();
 if(reduce||!origin){setMode();scheduleScan();return;}
 prepareWave(origin);
 if(document.startViewTransition){
  root.dataset.hdTransition=enabled?'in':'out';
  const transition=document.startViewTransition(setMode);
  transition.finished.catch(()=>{}).finally(()=>{delete root.dataset.hdTransition;removeTemporaryWaves();staggeredReveal();});
 }else{
  setMode();staggeredReveal();
  const wave=document.createElement('div');wave.className='hd-fallback-wave';document.body.append(wave);
  setTimeout(removeTemporaryWaves,700);
 }
 scheduleScan();
}

if(typeof document!=='undefined')initHdRuntime();
