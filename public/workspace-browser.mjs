const cleanRoute=value=>{
 const route=String(value||'#home');if(!/^#[a-zA-Z0-9_/?&%=+.,:;-]+$/.test(route))return '#home';return route;
};
const makeId=()=>globalThis.crypto?.randomUUID?.()||'tab_'+Date.now().toString(36)+Math.random().toString(36).slice(2);
const ratioValue=value=>Number.isFinite(Number(value))?Math.min(65,Math.max(35,Number(value))):50;

// Only the primary route uses the top-level URL. A split tab has its own document
// and navigation history; no duplicate element IDs or global view state.
export function createWorkspaceBrowser({storage=null,label=()=> 'Раздел',navigate=()=>{},onChange=()=>{},focusSplit=()=>{},requestClose=null,requestSplit=null,allowSplit=true}={}){
 let employee=null,state={tabs:[],active:null,split:null};
 const store=()=>{if(storage)return storage;try{return globalThis.localStorage;}catch{return null;}};
 const key=()=> 'cactus-workspace-tabs:'+employee;
 function save(){if(!employee)return;try{store()?.setItem(key(),JSON.stringify(state));}catch{}}
 function normalize(value){
  const tabs=(Array.isArray(value?.tabs)?value.tabs:[]).filter(tab=>tab&&typeof tab.id==='string'&&typeof tab.route==='string').slice(0,20).map(tab=>({id:tab.id.slice(0,80),route:cleanRoute(tab.route)}));
  const unique=[...new Map(tabs.map(tab=>[tab.id,tab])).values()];
  const active=unique.some(tab=>tab.id===value?.active)?value.active:unique[0]?.id||null;
  const split=allowSplit&&value?.split?.id!==active&&unique.some(t=>t.id===value?.split?.id)?{id:value.split.id,side:value.split.side==='left'?'left':'right',ratio:ratioValue(value.split.ratio)}:null;
  return {tabs:unique,active,split};
 }
 function start(id){employee=id||null;state={tabs:[],active:null,split:null};if(!employee)return;try{state=normalize(JSON.parse(store()?.getItem(key())||'null'));}catch{}}
 function active(){return state.tabs.find(tab=>tab.id===state.active)||null;}
 function evict(){if(state.tabs.length>=20){const i=state.tabs.findIndex(t=>t.id!==state.active&&t.id!==state.split?.id);if(i>=0)state.tabs.splice(i,1);}}
 function ensure(route){
  route=cleanRoute(route);let tab=active();
  if(!tab){evict();tab={id:makeId(),route};state.tabs.push(tab);state.active=tab.id;}
  else tab.route=route;
  save();return tab;
 }
 function restore(hash){
  if(!employee)return hash||'#home';
  const explicit=hash&&hash!=='#home';const route=explicit?cleanRoute(hash):active()?.route||'#home';
  ensure(route);return route;
 }
 function sync(route){if(employee)ensure(route);}
 function open(route){
  if(!employee){navigate(cleanRoute(route));return;}
  const tab={id:makeId(),route:cleanRoute(route)};evict();state.tabs.push(tab);state.active=tab.id;save();navigate(tab.route);
 }
 function activate(id){
  const tab=state.tabs.find(item=>item.id===id);if(!tab)return;if(id===state.split?.id){focusSplit();return;}state.active=id;save();navigate(tab.route);
 }
 function close(id){
  const index=state.tabs.findIndex(tab=>tab.id===id);if(index<0)return;const wasActive=state.active===id,wasSplit=state.split?.id===id;state.tabs.splice(index,1);if(wasSplit)state.split=null;
  if(wasActive){let next=state.tabs.slice(index).find(t=>t.id!==state.split?.id)||state.tabs.slice(0,index).reverse().find(t=>t.id!==state.split?.id);if(!next){next={id:makeId(),route:'#home'};state.tabs.push(next);}state.active=next.id;save();navigate(next.route);}else save();
  onChange();
 }
 function split(id,side='right'){
  if(!allowSplit||!employee||state.split||!state.tabs.some(t=>t.id===id))return false;
  let next=null;if(id===state.active){next=state.tabs.find(t=>t.id!==id);if(!next){next={id:makeId(),route:'#home'};state.tabs.push(next);}state.active=next.id;}
  state.split={id,side:side==='left'?'left':'right',ratio:50};save();onChange();if(next)navigate(next.route);return true;
 }
 function updateSplitRoute(id,route){const t=state.tabs.find(t=>t.id===id);if(!t||state.split?.id!==id)return false;const clean=cleanRoute(route);if(clean===t.route)return false;t.route=clean;save();return true;}
 function resizeSplit(value){if(!state.split)return;state.split.ratio=ratioValue(value);save();}
 function unsplit(){if(!state.split)return;state.split=null;save();onChange();}
 function markup(esc){
  if(!employee||!state.tabs.length)return '';
  return `<nav class="workspace-browser" aria-label="Вкладки Линка"><div class="workspace-browser-tabs" role="tablist">${state.tabs.map(tab=>`<div class="workspace-browser-tab ${tab.id===state.active?'active':''} ${tab.id===state.split?.id?'secondary':''}" role="presentation"${allowSplit?' draggable="true" data-workspace-drag="'+esc(tab.id)+'"':''}><button type="button" role="tab" data-workspace-activate="${esc(tab.id)}" aria-selected="${tab.id===state.active}" title="${esc(tab.route)}">${esc(label(tab.route))}</button><button type="button" class="workspace-tab-close" data-workspace-close="${esc(tab.id)}" aria-label="Закрыть вкладку ${esc(label(tab.route))}" title="Закрыть вкладку">×</button></div>`).join('')}</div><div class="workspace-browser-tools"><button type="button" class="workspace-tab-new" data-workspace-new aria-label="Новая вкладка" title="Новая вкладка">+</button>${allowSplit?`<button type="button" class="workspace-tab-split" data-workspace-split aria-label="${state.split?'Объединить окна':'Разделить экран'}" title="${state.split?'Объединить окна':'Разделить экран — или перетащи вкладку вниз'}">◫</button>`:''}</div></nav>`;
 }
 function bind(scope){
  scope.querySelectorAll('[data-workspace-activate]').forEach(button=>button.onclick=()=>activate(button.dataset.workspaceActivate));
  scope.querySelectorAll('[data-workspace-close]').forEach(button=>button.onclick=async()=>{const id=button.dataset.workspaceClose;if(requestClose&&!await requestClose(id))return;const current=state.active;close(id);if(state.active===current)button.closest('.workspace-browser-tab')?.remove();});
  const add=scope.querySelector('[data-workspace-new]');if(add)add.onclick=()=>open('#home');
  const splitButton=scope.querySelector('[data-workspace-split]');if(splitButton)splitButton.onclick=()=>{if(requestSplit)requestSplit(state.split?null:state.tabs.find(t=>t.id!==state.active)?.id||state.active,'right');};
 }
 return {start,restore,sync,open,activate,close,split,unsplit,resizeSplit,updateSplitRoute,markup,bind,get state(){return JSON.parse(JSON.stringify(state));}};
}
