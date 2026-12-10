// Same-origin, independently initialized workspace. The parent never inserts a
// second copy of app markup and never transfers credentials or API responses.
export const embeddedWorkspace=()=>{try{return window.parent!==window&&new URLSearchParams(location.search).get('workspacePane')==='1'&&window.parent.location.origin===location.origin;}catch{return false;}};
export const memoryStorage=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};};
export function createSplitController({model,renderTabs,label,beforeMove=async()=>true,embedded=false,frameURL=route=>{const url=new URL(location.pathname||'/',location.origin);url.searchParams.set('workspacePane','1');url.hash=route;return url.href;}}){
 let pane=null,frame=null,frameId=null,drag=null,overlay=null,changePending=false;
 const wide=()=>window.matchMedia('(min-width:1100px)').matches;
 const main=()=>document.querySelector('main.container');
 const routeOf=id=>model.state.tabs.find(t=>t.id===id)?.route||'#home';
 function removeOverlay(){overlay?.remove();overlay=null;}
 function endDrag(){drag=null;removeOverlay();}
 function destroy(){endDrag();pane?.remove();pane=frame=null;frameId=null;main()?.classList.remove('workspace-is-split','workspace-split-left');main()?.style.removeProperty('--workspace-split-ratio');}
 async function focus(){if(pane&&wide()){frame?.focus();pane.scrollIntoView({block:'nearest'});}else if(pane&&!wide()){const id=model.state.split?.id;if(id&&await canClose()){model.unsplit();model.activate(id);}}}
 async function canClose(){if(!frame)return true;try{const fn=frame.contentWindow?.cactusPaneCanClose;return typeof fn==='function'?await fn():confirm('Закрыть второе окно? Несохранённые изменения могут быть потеряны.');}catch{return false;}}
 async function requestClose(id){return model.state.split?.id!==id||await canClose();}
 async function request(id,side='right'){
  if(embedded||changePending)return;changePending=true;
  try{const state=model.state;if(state.split){if(id===null&&await canClose())model.unsplit();return;}if(!id||!wide())return;if(!await beforeMove(id,state))return;model.split(id,side);}finally{changePending=false;}
 }
 function render(){
  if(embedded)return;const state=model.state,s=state.split,host=main();if(!s||!host){destroy();return;}
  if(frameId!==s.id||!pane){destroy();pane=document.createElement('section');pane.className='workspace-split-pane';pane.setAttribute('aria-label','Второе рабочее окно');
   pane.innerHTML='<div class="workspace-split-head"><strong></strong><label class="workspace-split-size" title="Ширина второго окна"><span>Ширина</span><input type="range" min="35" max="65" aria-label="Ширина второго окна"></label><button type="button" aria-label="Закрыть второе окно" title="Объединить окна">×</button></div>';
   frame=document.createElement('iframe');frame.title='Второе рабочее окно';frame.referrerPolicy='same-origin';frameId=s.id;pane.append(frame);host.append(pane);
   pane.querySelector('button').onclick=()=>void request(null);pane.querySelector('input').oninput=e=>{model.resizeSplit(e.target.value);host.style.setProperty('--workspace-split-ratio',model.state.split.ratio+'%');};
   frame.src=frameURL(routeOf(s.id));
  }
  host.classList.add('workspace-is-split');host.classList.toggle('workspace-split-left',s.side==='left');host.style.setProperty('--workspace-split-ratio',s.ratio+'%');pane.querySelector('strong').textContent=label(routeOf(s.id));pane.querySelector('input').value=s.ratio;
 }
 if(!embedded){
  document.addEventListener('dragstart',e=>{const tab=e.target.closest?.('[data-workspace-drag]');if(!tab||!wide()||model.state.split||e.target.closest?.('[data-workspace-close]'))return;drag=tab.dataset.workspaceDrag;e.dataTransfer.setData('application/x-cactus-workspace-tab',drag);e.dataTransfer.setData('text/plain','CACTUS LINK');e.dataTransfer.effectAllowed='move';});
  document.addEventListener('dragover',e=>{if(!drag||!wide())return;const host=main(),rect=host?.getBoundingClientRect();if(!rect||e.clientY<Math.max(0,rect.top)||e.clientX<rect.left||e.clientX>rect.right){removeOverlay();return;}e.preventDefault();e.dataTransfer.dropEffect='move';if(!overlay){overlay=document.createElement('div');overlay.className='workspace-split-drop';overlay.innerHTML='<span>Отпусти вкладку для разделения экрана</span>';document.body.append(overlay);}const left=e.clientX<rect.left+rect.width/2;Object.assign(overlay.style,{left:(left?rect.left:rect.left+rect.width/2)+'px',width:rect.width/2+'px',top:Math.max(0,rect.top)+'px',bottom:'8px'});});
  document.addEventListener('drop',e=>{if(!drag||!overlay)return;e.preventDefault();const id=drag,side=e.clientX<main().getBoundingClientRect().left+main().getBoundingClientRect().width/2?'left':'right';endDrag();void request(id,side);});
  document.addEventListener('dragend',endDrag);
  window.addEventListener('message',e=>{if(!frame||e.source!==frame.contentWindow||e.origin!==location.origin||e.data?.type!=='cactus-pane-route'||typeof e.data.route!=='string')return;if(model.updateSplitRoute(frameId,e.data.route)){renderTabs();render();}});
 }
 return {render,focus,request,requestClose,destroy};
}
