import {revisionTabs} from '../revision-tabs.mjs?v=26.12.20';
import {pickerMarkup,picked} from '../people-picker.mjs?v=26.11.68';
import {watchRefresh,refreshIntervals} from '../network-refresh.mjs?v=26.11.42';
import {watchRevisionLive} from '../revision-live.mjs?v=26.12.20';
import {guideMissing} from './guided-fields.mjs?v=26.11.16';
import {revisionDraftStore,recoverAutomatically} from '../revision-drafts.mjs?v=0.2.2';
// revisions: isolated view module. All dependencies are supplied by the application shell.
export function createRevisionsViews(appContext) {
async function revisionsView(ticket){
 if(appContext.user.role==='employee')return revisionCabinetView(ticket);
 const allRows=await appContext.api('/revisions');appContext.snapshot.revisions=allRows;const rows=allRows.filter(r=>appContext.user.role==='admin'||(appContext.user.revisionWarehouses||[]).includes(r.warehouse));if(ticket!==appContext.viewNo)return;
 const cards=rows.map(r=>`<article class="item-card rv-cab-row" data-revision-state="${appContext.esc(r.state)}" data-revision-search="${appContext.esc((r.name+' '+r.warehouse).toLocaleLowerCase('ru'))}"><div><strong>${appContext.esc(r.name)}</strong><p>${appContext.esc(r.warehouse)} · Сдано участков ${r.done||0} из ${r.sections}</p><progress class="revprogress" aria-label="Прогресс участков" value="${r.done||0}" max="${r.sections||1}"></progress></div>${appContext.flag(r.state)}<div class="rv-cab-card-actions"><a class="btn" href="#r/${appContext.esc(r.id)}">${r.state==='draft'?'Подготовка':r.state==='closed'?'Итоги':'Открыть'}</a>${r.state==='active'?`<a class="btn primary" href="#progress/${appContext.esc(r.id)}">Мониторинг</a>`:''}</div></article>`).join('');
 appContext.layout(`<div class="rv-cab-head"><div><h1>Все ревизии</h1></div><div class="rv-cab-actions"><button id="new" class="primary">Создать ревизию</button></div></div>${managementTabs('revisions/catalog')}
 <section class="panel section rv-cab-panel">${rows.length?`<div class="rv-catalog-tools"><label class="lab">Поиск ревизии<input id="rvCatalogSearch" type="search" placeholder="Название или подразделение" autocomplete="off"></label><label class="lab">Состояние<select id="rvCatalogState"><option value="">Все состояния</option><option value="draft">Подготовка</option><option value="active">В работе</option><option value="closed">Завершена</option></select></label><output id="rvCatalogCount" role="status" aria-live="polite"></output></div><div id="rvCatalogList">${cards}</div><div id="rvCatalogEmpty" class="rv-cab-empty" hidden><h3>Ничего не найдено</h3><p>Измени запрос или состояние ревизии.</p><button type="button" id="rvCatalogReset">Сбросить фильтры</button></div>`:'<div class="rv-cab-empty"><span class="action-icon">'+appContext.navIcon('revisions')+'</span><h3>Ревизий пока нет</h3><p>Создай подразделения, добавь сотрудников и подготовь первую ревизию.</p></div>'}</section>`);
 appContext.$('new').onclick=()=>{location.hash='revision-new';};
 if(rows.length){
   const search=appContext.$('rvCatalogSearch'),state=appContext.$('rvCatalogState'),items=[...appContext.root.querySelectorAll('[data-revision-search]')];
   const apply=()=>{const term=String(search.value||'').trim().toLocaleLowerCase('ru');let visible=0;for(const item of items){item.hidden=!!((term&&!String(item.dataset.revisionSearch||'').includes(term))||(state.value&&item.dataset.revisionState!==state.value));if(!item.hidden)visible++;}appContext.$('rvCatalogCount').textContent='Показано '+visible+' из '+rows.length;appContext.$('rvCatalogEmpty').hidden=visible>0;};
   search.oninput=apply;state.onchange=apply;appContext.$('rvCatalogReset').onclick=()=>{search.value='';state.value='';state.dispatchEvent(new Event('change',{bubbles:true}));search.focus();apply();};apply();
 }
}

const minutes=ms=>{const m=Math.floor(Math.max(0,Number(ms)||0)/60000);return `${Math.floor(m/60)} ч ${m%60} мин`;};
const pauseMarkup=(timing,state,manage=true)=>`<div class="rv-break-strip" data-paused="${!!timing?.pausedAt}"><div><strong>${timing?.pausedAt?'Перерыв':'Рабочее время'}</strong>${timing?.started?`<small>Работа: ${minutes(timing.workMs)} · Перерывы: ${minutes(timing.breakMs)} (${timing.breaks||0})</small>`:''}</div>${manage&&state==='active'?`<button type="button" data-break-action="${timing?.pausedAt?'resume':'pause'}">${timing?.pausedAt?'Продолжить ревизию':'Объявить перерыв'}</button>`:''}</div>`;
function bindBreak(id){appContext.root.querySelectorAll('[data-break-action]').forEach(b=>b.onclick=appContext.run(b,async()=>{await appContext.api('/revisions/'+id+'/'+b.dataset.breakAction,{});await appContext.view();}));}

const cabinetEmpty=(title,note='')=>`<div class="rv-cab-empty"><span class="action-icon">${appContext.navIcon('revisionCabinet')}</span><h3>${title}</h3>${note?`<p>${note}</p>`:''}</div>`;

const managementTabs=active=>`<nav class="workspace-tabs-inline" aria-label="Управление ревизиями">${[['revisions','Проверки и арбитраж'],['revisions/catalog','Все ревизии'],['archive','Архив']].map(([path,label])=>`<a class="btn" href="#${path}" ${active===path?'aria-current="page"':''}>${label}</a>`).join('')}</nav>`;
const personalTabs=(active='revisionCabinet')=>`<nav class="workspace-tabs-inline" aria-label="Личный кабинет ревизий">${[['revisionCabinet','Мои ведомости'],['archive','Архив']].map(([path,label])=>`<a class="btn" href="#${path}" ${active===path?'aria-current="page"':''}>${label}</a>`).join('')}</nav>`;
const cabinetHeading=manages=>manages?`<div class="rv-cab-head"><div><h1>Ревизии</h1></div><button id="new" class="primary">Создать ревизию</button></div>${managementTabs('revisions')}`:`<div class="rv-cab-head"><div><h1>Кабинет ревизий</h1></div></div>${personalTabs()}`;

const cabPager=(page,total)=>total>100?`<div class="rv-cab-actions"><button id="cabPrev" ${page===0?'disabled':''}>Назад</button><span>${page+1} / ${Math.ceil(total/100)}</span><button id="cabNext" ${(page+1)*100>=total?'disabled':''}>Далее</button></div>`:'';

function cabPageBind(fn,page){if(appContext.$('cabPrev'))appContext.$('cabPrev').onclick=()=>fn(++appContext.viewNo,page-1).catch(appContext.error);if(appContext.$('cabNext'))appContext.$('cabNext').onclick=()=>fn(++appContext.viewNo,page+1).catch(appContext.error);}

async function controlCabinetView(ticket,page=0,stage='check',prefetched=null){
 const d=prefetched??await appContext.api('/revisions/control-cabinet?stage='+stage+'&page='+page);if(ticket!==appContext.viewNo)return;
 const total=d[stage];
 const tile=(key,label,n)=>`<button type="button" class="rv-control-tab ${stage===key?'primary':''}" data-stage="${key}" aria-pressed="${stage===key}"><span>${label}</span><strong>${n}</strong></button>`;
 appContext.layout(cabinetHeading(true)+`<div class="rv-control-tabs">${tile('check','Проверочные ведомости',d.check)}${tile('arb','Арбитраж',d.arb)}</div><section class="panel section rv-cab-panel"><div class="row between rv-control-head"><h2>${stage==='check'?'На проверке':'На арбитраже'}</h2><button id="cabRefresh">Обновить</button></div>${d.rows.length?d.rows.map(s=>`<article class="item-card rv-cab-row"><div><strong>Участок №${s.number}${s.group_name?' · '+appContext.esc(s.group_name):''}</strong><p>${appContext.esc(s.title)} · ${appContext.esc(s.warehouse)}</p></div>${appContext.flag(s.stage)}<a class="btn primary" href="#s/${appContext.esc(s.id)}?from=control">${stage==='check'?'Проверить':'Пересчитать'}</a></article>`).join(''):cabinetEmpty(d.activeCount===0?'Пока ревизий на просчёт не создано':stage==='check'?'Пока нет проверочных ведомостей':'Пока нет ведомостей для арбитража',d.activeCount===0?'Создай или запусти ревизию, чтобы начать подсчёты.':stage==='check'?'Они появятся после сдачи обоих кругов при расхождениях.':'Арбитраж открывается после завершения всех проверок.')}${stage==='arb'&&d.waitingArb?`<p class="muted">Ожидают завершения проверок: ${d.waitingArb}</p>`:''}${cabPager(page,total)}</section>`);
 appContext.$('new').onclick=()=>{location.hash='revision-new';};appContext.$('cabRefresh').onclick=()=>controlCabinetView(++appContext.viewNo,page,stage).catch(appContext.error);appContext.root.querySelectorAll('[data-stage]').forEach(b=>b.onclick=()=>{const target=b.dataset.stage==='arb'?'revisions/arb':'revisions';if(location.hash==='#'+target)controlCabinetView(++appContext.viewNo,0,b.dataset.stage).catch(appContext.error);else location.hash=target;});cabPageBind((t,p)=>controlCabinetView(t,p,stage),page);
 let updating=false;appContext.disconnectChat?.();const watcher=watchRefresh(async()=>{if(ticket!==appContext.viewNo)return;if(document.hidden||updating)return;updating=true;try{const fresh=await appContext.api('/revisions/control-cabinet?stage='+stage+'&page='+page);if(ticket===appContext.viewNo&&JSON.stringify(d)!==JSON.stringify(fresh)){watcher.dispose();const next=Math.min(page,Math.max(0,Math.ceil(fresh[stage]/100)-1));await controlCabinetView(++appContext.viewNo,next,stage,next===page?fresh:null);}}catch{}finally{updating=false;}},{interval:refreshIntervals.revision,alive:()=>ticket===appContext.viewNo,acceptPush:k=>k==='notification'});appContext.disconnectChat=watcher.dispose;
}

async function revisionCabinetView(ticket,page=0,filter='all',prefetched=null){
 const path=p=>'/revisions/cabinet?'+new URLSearchParams({page:String(p),...(filter==='ready'?{filter}:{})});
 const d=prefetched??await appContext.api(path(page));if(ticket!==appContext.viewNo)return;
 const slotName={first:'Первый круг',second:'Второй круг',check:'Контрольный просчёт',arb:'Арбитраж'};
 const active=d.active||[],next=d.rows.find(s=>!s.done&&!s.waiting&&!s.paused);
 appContext.layout(cabinetHeading(false)+`<div class="stat-band rv-personal-stats"><span>Можно считать сейчас<strong>${d.ready??d.rows.filter(s=>!s.done&&!s.waiting).length}</strong></span><span>Назначено в списке<strong>${d.total}</strong></span><span>Текущие ревизии<strong>${active.length}</strong></span></div>`+`${next?`<section class="rv-next-step"><div><small>Следующее действие</small><strong>Участок №${next.number} · ${slotName[next.slot]}</strong></div><a class="btn primary" href="#s/${appContext.esc(next.id)}?from=cabinet&round=${appContext.esc(next.slot)}">Начать подсчёт</a></section>`:''}<section class="panel section rv-cab-panel"><div class="row between rv-control-head"><h2>Мои ведомости</h2><button id="cabRefresh">Обновить</button></div><div class="row actions" aria-label="Фильтр ведомостей"><button id="cabAll" aria-pressed="${filter==='all'}">Все</button><button id="cabReady" aria-pressed="${filter==='ready'}">Можно считать сейчас${d.ready!=null?' · '+d.ready:''}</button></div>${d.rows.length?`<div class="rv-cab-list">${d.rows.map(s=>`<article class="item-card rv-cab-row"><div><strong>Участок №${s.number}${s.group_name?' · '+appContext.esc(s.group_name):''}</strong><p>${appContext.esc(s.title)} · ${appContext.esc(s.warehouse)}</p><small>${slotName[s.slot]}</small></div><span class="flag ${s.done?'done':'count'}">${s.done?'Сдано':s.paused?'Перерыв':s.waiting?'Ожидает первый круг':'К подсчёту'}</span><a class="btn ${s.done||s.waiting||s.paused?'':'primary'}" href="#s/${appContext.esc(s.id)}?from=cabinet&round=${appContext.esc(s.slot)}">${s.done?'Результат':'Открыть'}</a></article>`).join('')}</div>`:filter==='ready'?cabinetEmpty('Нет ведомостей, готовых к подсчёту','Следующий круг появится после сдачи предыдущего. В разделе «Все» видны ожидающие и сданные листы.'):cabinetEmpty('Пока ревизий на просчёт не создано','Когда тебе назначат ведомости, они появятся здесь.')}${cabPager(page,d.total)}</section>${active.length?`<section class="panel section rv-cab-panel"><h2>Текущие ревизии</h2>${active.map(r=>`<article class="item-card rv-cab-row"><div><strong>${appContext.esc(r.name)}</strong><p>${appContext.esc(r.warehouse)}</p></div><span>${r.paused?'<span class="flag">Перерыв</span>':''}</span><div class="rv-cab-card-actions"><a class="btn" href="#r/${appContext.esc(r.id)}">Подробнее</a>${r.arbitration?`<a class="btn" href="#arbitration/${appContext.esc(r.id)}">Арбитраж · ${r.arbitration}</a>`:''}</div></article>`).join('')}</section>`:''}`);
 const show=(p,f)=>revisionCabinetView(++appContext.viewNo,p,f).catch(appContext.error);
 appContext.$('cabRefresh').onclick=()=>show(page,filter);
 appContext.$('cabAll').onclick=()=>show(0,'all');
 appContext.$('cabReady').onclick=()=>show(0,'ready');
 cabPageBind((t,p)=>revisionCabinetView(t,p,filter),page);
 let refreshing=false;appContext.disconnectChat?.();const watcher=watchRefresh(async()=>{if(ticket!==appContext.viewNo)return;if(document.hidden||refreshing)return;refreshing=true;try{const fresh=await appContext.api(path(page));if(ticket===appContext.viewNo&&JSON.stringify(d)!==JSON.stringify(fresh)){watcher.dispose();const next=Math.min(page,Math.max(0,Math.ceil(fresh.total/100)-1));await revisionCabinetView(++appContext.viewNo,next,filter,next===page?fresh:null);}}catch{}finally{refreshing=false;}},{interval:refreshIntervals.revision,alive:()=>ticket===appContext.viewNo,acceptPush:k=>k==='notification'});appContext.disconnectChat=watcher.dispose;
}

async function newRevision(ticket=appContext.viewNo){
 const departments=await appContext.api('/revisions/departments');if(ticket!==appContext.viewNo)return;
 appContext.layout(`<section class="panel narrow"><h1>Новая ревизия</h1><form id="newForm">${appContext.field('Название','name="title" required maxlength="150"')}<label class="lab">Подразделение<select name="departmentId" required><option value="">Выбрать подразделение</option>${appContext.options(departments.map(x=>[x.id,x.name]),departments.find(x=>x.name===appContext.user.warehouse)?.id||(departments.length===1?departments[0].id:''))}</select></label><label class="permission-choice"><input type="checkbox" name="addressEnabled"><span><strong>Адресное хранение</strong><small>Добавляет колонку «Адрес» в остатки и ведомости.</small></span></label><details class="staff-extra"><summary>Настройки неучтённого подсчёта</summary><label class="lab"><span><input type="checkbox" name="stockEnabled" checked style="width:auto"> Учитывать неучтённый товар</span></label>${appContext.field('Основания (через запятую)','name="reasons" value="Приёмка, Возврат"')}${appContext.field('Статусы (через запятую)','name="statuses" value="Брак, Товар для продажи, Красная марка · брак, Красная марка · для продажи"')}</details><div class="row actions"><button type="submit" class="primary">Продолжить →</button><button type="submit" id="newPrices" class="btn">Цены →</button></div></form></section>`);
 const f=appContext.$('newForm');if(appContext.user.owner)guideMissing(appContext,f.elements.departmentId,{label:'Создать подразделение',fields:'<label class="lab">Название<input data-guided-name="name" maxlength="120"></label>',auto:!departments.length,create:async ({name})=>{if(!name)throw Error('Введи название подразделения.');const r=await appContext.api('/directory/departments',{name,active:true});return {id:r.id,title:name};}});else if(!departments.length){const p=document.createElement('p');p.textContent='Нет доступных подразделений. Попроси администратора назначить склад.';f.prepend(p);}f.onsubmit=appContext.run(f.querySelector('[type=submit]'),async event=>{const d=Object.fromEntries(new FormData(f));const result=await appContext.api('/revisions/native',{title:d.title,departmentId:d.departmentId,addressEnabled:!!d.addressEnabled,stock:d.stockEnabled?{reasons:d.reasons.split(',').map(x=>x.trim()).filter(Boolean),statuses:d.statuses.split(',').map(x=>x.trim()).filter(Boolean)}:null});history.replaceState(history.state,'','#'+(event?.submitter?.id==='newPrices'?'prices/':'prep/')+result.id);await appContext.view();});
}

async function revisionPreparation(id,ticket){return appContext.preparationUI({id,api: appContext.api,layout: html=>appContext.layout(revisionTabs(id,"prep",true)+html),esc: appContext.esc,alive:()=>ticket===appContext.viewNo,run: appContext.run,error: appContext.error,view: appContext.view});}

const archiveLabels={all:'Все завершённые и скрытые',closed:'Завершённые',archived:'Архив',trashed:'Корзина'};

async function revisionArchive(ticket,visibility='all',cursor=null){
 const params=new URLSearchParams({visibility,...cursor}), result=await appContext.api('/revisions/archive?'+params);
 if(ticket!==appContext.viewNo)return;
 appContext.layout(`${appContext.user.role==='employee'?personalTabs('archive'):managementTabs('archive')}<section class="panel section"><div class="row between"><h1>Архив ревизий</h1><select id="archiveFilter" ${appContext.user.role==='employee'?'hidden':''} aria-label="Фильтр архива">${appContext.options(Object.entries(archiveLabels),visibility)}</select></div>
  ${result.current.length?result.current.map(r=>`<article class="item-card"><div class="row between"><strong>${appContext.esc(r.name)}</strong>${appContext.flag(r.state)}</div><p>${appContext.esc(r.warehouse)} · ${appContext.esc(r.created.slice(0,10))} · Завершено участков ${r.done} из ${r.sections}${r.visibility==='active'?'':' · '+archiveLabels[r.visibility]}</p>
   <div class="row">${r.ruleset>=3?`<a class="btn" href="#r/${r.id}">Открыть результаты</a>`:`<a class="btn" href="/api/revisions/${r.id}/report">Скачать Excel</a>`}${appContext.user.role==='employee'?'':`
   ${r.visibility==='archived'?`<a class="btn" href="#r/${r.id}">Открыть результаты</a>`:''}${r.visibility==='active'?`<a class="btn" href="#r/${r.id}">Открыть</a><button data-operation="archive" data-id="${r.id}">В архив</button>`:r.visibility!=='trashed'||appContext.user.owner?`<button data-operation="restore" data-id="${r.id}">Восстановить</button>`:''}
   ${appContext.user.owner&&r.visibility!=='trashed'?`<button data-operation="trash" data-id="${r.id}">В корзину</button>`:''}`}</div></article>`).join(''):'<p>Нет ревизий с выбранным статусом.</p>'}
   ${cursor?'<button type="button" id="archiveFirst">Первая страница</button>':''}${result.next?'<button type="button" id="archiveNext">Следующая страница</button>':''}</section>
   ${result.legacy.length?`<section class="panel section"><h2>История до переноса</h2>${result.legacy.map(r=>`<article class="item-card"><strong>${appContext.esc(r.name)}</strong><p>${appContext.esc(r.warehouse)} · ${appContext.esc(r.state)}</p>${r.note?`<p>${appContext.esc(r.note)}</p>`:''}</article>`).join('')}</section>`:''}`);
 document.getElementById('archiveFilter').onchange=e=>revisionArchive(++appContext.viewNo,e.target.value).catch(appContext.error);
 const first=document.getElementById('archiveFirst'),next=document.getElementById('archiveNext');
 if(first)first.onclick=appContext.run(first,()=>revisionArchive(++appContext.viewNo,visibility));
 if(next)next.onclick=appContext.run(next,()=>revisionArchive(++appContext.viewNo,visibility,result.next));
 appContext.root.querySelectorAll('[data-operation]').forEach(b=>b.onclick=appContext.run(b,async()=>{
   if(b.dataset.operation==='trash'&&!confirm('Переместить ревизию в корзину?'))return;
   await appContext.api('/revisions/'+b.dataset.id+'/registry',{operation:b.dataset.operation});
   appContext.snapshot.revisions=await appContext.api('/revisions');
   await revisionArchive(++appContext.viewNo,visibility,cursor);
 }));
}

function revisionNext(id,progress,stock){
 if(!progress)return '';
 if(progress.ready)return '<section class="panel section" aria-label="Готовность ревизии"><strong>Готова к закрытию</strong><p>Все ведомости сданы, проверки завершены.</p></section>';
 const queue=[['first','Первый круг'],['second','Второй круг'],['check','Проверка'],['arb','Арбитраж'],['final','Подтверждение итогов']];
 const steps=queue.map(([slot,title])=>{
   const groups=progress.rows.filter(row=>row.slot===slot);
   if(!groups.length)return '';
   const total=groups.reduce((sum,row)=>sum+row.remaining,0);
   const names=groups.slice(0,5).map(row=>`${appContext.esc(row.name||'Без исполнителя')} · ${row.remaining}`).join(', ');
   const link=['first','second'].includes(slot)?`<a href="#worksheets/${id}?round=${slot}&amp;status=pending">Открыть несданные</a>`:
     ['check','arb'].includes(slot)?`<button type="button" data-revision-filter="${slot}">К участкам</button>`:'';
   return `<li><strong>${title} · осталось ${total}</strong><span>${slot==='final'?'Требуется сверка итоговых данных.':names+(groups.length>5?' и другие':'')}</span>${link}</li>`;
 }).join('');
 const unreceived=progress.stockPending&&stock?`<li><strong>Неучтённый товар · бланки ${stock.received}/${stock.total}</strong>
  <span>${stock.missing?.length?'Ждём: '+stock.missing.slice(0,5).map(appContext.esc).join(', ')+(stock.missing.length>5?' и других':''):'В работе контрольные бланки.'}</span>
  <button type="button" id="rvShowUnreceived">К бланкам</button></li>`:'';
 return `<section class="panel section"><h2>Что осталось до закрытия</h2><ul class="rv-next-list">${steps}${unreceived}</ul></section>`;
}

async function revision(id,ticket,page=0,filter="all"){
 const {revision:r,sections,staff,reviewers,manages,stock,arbitration,timing,participants,prep,pageInfo,completion}=await appContext.api('/revisions/'+id+'?page='+page+'&filter='+filter);if(ticket!==appContext.viewNo)return;
 if(r.ruleset>=3&&r.state==='closed')return nativeMonitor(ticket,id,true);
 if(manages&&r.state==='draft'&&prep&&prep!=='ready'){history.replaceState(history.state,'','#prep/'+id);return revisionPreparation(id,ticket);}

 const options=(s,excluded=[])=>'<option value="">Выбери сотрудника</option>'+staff.filter(e=>e.id===s||!excluded.includes(e.id)).map(e=>`<option value="${appContext.esc(e.id)}" ${e.id===s?'selected':''}>${appContext.esc(e.name)}</option>`).join('');
 appContext.layout(`${manages?revisionTabs(id,"r",!!prep):''}<section class="panel"><div class="row between"><h1>${appContext.esc(r.name)}</h1>${appContext.flag(r.state)}</div><p>${appContext.esc(r.warehouse)}</p>${arbitration&&r.visibility==='active'?`<a class="btn" href="#arbitration/${id}">Позиции для арбитража</a>`:''}${manages?`<div class="row actions">${r.visibility==='active'&&r.state==='draft'?'<button class="primary" data-action="start">Начать ревизию</button>':''}${r.visibility==='active'&&r.state==='active'?`<button data-action="close" ${(completion&&!completion.ready||timing?.pausedAt)?'disabled':''}>Завершить</button>`:''}${!prep?`<a class="btn" href="/api/revisions/${id}/report">Скачать Excel</a>`:''}<button id="refresh">Обновить</button></div>`:''}</section>
 ${r.state==='active'||r.state==='closed'?pauseMarkup(timing,r.state,manages):''}${revisionNext(id,completion,stock)}
 ${manages&&r.state!=='draft'?`<section class="panel section"><h2>${r.state==='closed'?'Итоги ревизии':'Ход ревизии'}</h2><div class="stat-band"><span>Начало<strong>${appContext.esc(appContext.dateLabel(timing?.started))}</strong></span><span>Завершение<strong>${appContext.esc(appContext.dateLabel(timing?.finished))}</strong></span><span>Длительность<strong>${appContext.esc(appContext.durationLabel(timing?.started,timing?.finished))}</strong></span><span>Сдано участков<strong>${pageInfo?.done??sections.filter(s=>s.stage==='done').length} / ${pageInfo?.total??sections.length}</strong></span></div>${participants?.length?appContext.resultTable(['Участник','Этап','Ведомостей'],participants.map(p=>[p.name,appContext.slots[p.slot]||p.slot,p.sheets])):'<p>Сданных ведомостей пока нет.</p>'}${r.state==='closed'?`<button id="revisionResults" type="button">Показать результат по позициям</button><div id="revisionResultRows"></div>`:''}</section>`:''}
 <section class="panel section" id="rvSections"><div class="row between"><h2>Ведомости участков</h2>${r.ruleset>=3?`<select id="rvFilter" aria-label="Фильтр ведомостей">${(manages?[["all","Все"],["count","Два круга"],["check","На проверке"],["arb","Арбитраж"],["done","Готово"]]:[["all","Все мои"],["available","Готовы к подсчёту"],["first","Первый круг"],["second","Второй круг"]]).map(([k,n])=>`<option value="${k}" ${filter===k?"selected":""}>${n}</option>`).join("")}</select>`:""}</div>
 ${manages&&r.visibility==='active'&&r.state==='draft'&&!prep&&staff.length>=2?`<details><summary>Распределить свободные участки</summary><form id="assignCrews">
 <div data-picker-group="multiple">${pickerMarkup(staff,[],'employees','Сотрудники',appContext.esc)}</div>
 <button type="submit" class="primary">Распределить</button></form></details>`:''}
 ${sections.map(s=>`<article class="item-card"><div class="row between"><strong>Участок №${s.number}${s.group_name?' · '+appContext.esc(s.group_name):''}</strong>${appContext.flag(manages?s.stage:s.mine_done?'done':'count')}</div>
 ${!manages&&r.ruleset>=3?`<p>${s.mine==='first'?'Первый круг':s.mine==='second'?'Второй круг':s.mine==='arb'?'Арбитраж':'Контрольный просчёт'}${s.waiting?' · ожидает первый круг':''}</p>`:''}${manages?`<p>Сдача бригад: ${Number(s.first_done)+Number(s.second_done)} из 2</p>
 ${r.visibility==='active'&&r.state!=='closed'&&s.stage==='count'?`<div class="crew">${[['first','worker_1','first_done'],['second','worker_2','second_done']].map(([slot,key,done])=>`<label class="lab">${appContext.slots[slot]}<select ${s[done]?'disabled':''} data-section="${s.id}" data-slot="${slot}" data-version="${s.version}">${options(s[key],[s[key==='worker_1'?'worker_2':'worker_1'],s.checker_id])}</select></label>`).join('')}</div>`:''}`:''}
 ${manages&&reviewers.length&&r.visibility==='active'&&r.state!=='closed'&&['count','check'].includes(s.stage)?`<label class="lab">Проверяющий<select data-checker="${s.id}" data-version="${s.version}"><option value="">Без назначения</option>${appContext.options(reviewers.filter(e=>e.id!==s.worker_1&&e.id!==s.worker_2).map(e=>[e.id,e.name]),s.checker_id)}</select></label>`:''}
 ${(manages?['check','arb'].includes(s.stage):true)?`<a class="btn actions" href="#s/${s.id}">${manages?(s.stage==='check'?'Открыть проверку':'Открыть арбитраж'):'Открыть ведомость'}</a>`:''}</article>`).join('')}${pageInfo&&pageInfo.total>100?`<div class="row actions"><button id="rvPagePrev" ${page===0?'disabled':''}>←</button><span>${page+1} / ${Math.ceil(pageInfo.total/100)}</span><button id="rvPageNext" ${(page+1)*100>=pageInfo.total?'disabled':''}>→</button></div>`:''}</section>${stockMarkup(stock,id)}`);
 if(appContext.$('rvPagePrev'))appContext.$('rvPagePrev').onclick=()=>revision(id,++appContext.viewNo,page-1,filter).catch(appContext.error);if(appContext.$('rvPageNext'))appContext.$('rvPageNext').onclick=()=>revision(id,++appContext.viewNo,page+1,filter).catch(appContext.error);
 if(appContext.$('rvFilter'))appContext.$('rvFilter').onchange=e=>revision(id,++appContext.viewNo,0,e.target.value).catch(appContext.error);
 const resButton=document.getElementById('revisionResults');if(resButton)resButton.onclick=appContext.run(resButton,async()=>{const result=await appContext.api('/plus/reports',{type:'revisionRows',revisionId:id,fields:appContext.reportFields.revisionRows.map(x=>x[0])});if(ticket!==appContext.viewNo)return;const out=document.getElementById('revisionResultRows');out.innerHTML=`<p>Позиций: ${result.rows.length} · отклонений: ${result.rows.filter(r=>r[11]!=null&&r[11]!==0).length}</p>${appContext.resultTable(appContext.reportFields.revisionRows.map(x=>x[1]),result.rows.slice(0,250))}${result.rows.length>250?'<p>На экране первые 250 строк. Полный результат — в отчёте Excel.</p>':''}`;});
 bindBreak(id);
 const goUnreceived=appContext.$('rvShowUnreceived');
 if(goUnreceived)goUnreceived.onclick=()=>appContext.$('rvUnreceived')?.scrollIntoView({block:'start'});
 appContext.root.querySelectorAll('[data-revision-filter]').forEach(button=>button.onclick=async()=>{
   try{await revision(id,++appContext.viewNo,0,button.dataset.revisionFilter);appContext.$('rvSections')?.scrollIntoView({block:'start'});}
   catch(error){appContext.error(error);}
 });
 const assign=document.getElementById('assignCrews');
 if(assign)assign.onsubmit=appContext.run(assign.querySelector('[type=submit]'),async()=>{
   const employees=picked(assign,'employees');if(employees.length<2)throw Error('Выбери не менее двух сотрудников.');await appContext.api('/revisions/'+id+'/assign-crews',{employees});await appContext.view();
 });
 appContext.root.querySelectorAll('[data-action]').forEach(b=>b.onclick=appContext.run(b,async()=>{if(b.dataset.action==='close'&&!confirm('Завершить ревизию и зафиксировать результаты?'))return;await appContext.api('/revisions/'+id+'/'+b.dataset.action,{});await appContext.view();}));
 appContext.root.querySelectorAll('select[data-section]').forEach(s=>s.onchange=appContext.run(s,async()=>{if(!s.value)throw Error('Выбери сотрудника.');try{await appContext.api('/sections/'+s.dataset.section+'/assign',{slot:s.dataset.slot,user:s.value,version:Number(s.dataset.version)});}catch(e){await appContext.view();throw Error(e.message+' Для проверки открой «Ведомости и мониторинг».');}await appContext.view();}));
 appContext.root.querySelectorAll('[data-checker]').forEach(s=>s.onchange=appContext.run(s,async()=>{
   await appContext.api('/sections/'+s.dataset.checker+'/assign-checker',{employee:s.value,version:Number(s.dataset.version)});await appContext.view();
 }));
 const refresh=document.getElementById('refresh');if(refresh)refresh.onclick=appContext.view;
 appContext.root.querySelectorAll('[data-stock]').forEach(button=>button.onclick=()=>{
  const number=Number(button.dataset.stock), group=stock.groups.find(g=>g.number===number);
  stockForm(id,stock,group);
 });
}

const rvResultHeaders=address=>['Участок','Склад / группа','Номенклатура','Характеристика',...(address?['Адрес']:[]),'Учёт','1 круг','2 круг','Проверка','Арбитраж','Факт','Разница','Вне списка'];

const rvResultRow=(x,address)=>[x.number,x.warehouse,x.name,x.variant,...(address?[x.address||'']:[]),...['expected','first','second','checked','arbitration','fact','difference'].map(k=>x[k]==null?'':x[k]/1000),x.outside?'Да':'Нет'];

const rvStaffHeaders=['Сотрудник','Круг','Назначено листов','Сдано листов','Позиций','Штук','Листов с ошибкой','Ошибочных позиций','Ошибка, шт.','Проверено листов','Проверено позиций','Листов без ошибок, %'];

const rvStaffScreenHeaders=['Сотрудник','Круг','Назначено','Сдано','Позиций','Штук','Листов с ошибкой','Позиций с ошибкой','Ошибка, шт.','Проверено листов','Проверено позиций','Без ошибок, %'];

const rvStaffRow=x=>[x.name,x.slot==='first'?'Первый круг':x.slot==='second'?'Второй круг':appContext.slots[x.slot]||x.slot,x.planned,x.sheets,x.positions,x.units/1000,x.wrong_sheets,x.wrong_positions,x.wrong_units/1000,x.verified_sheets,x.verified_positions,x.verified_sheets?Math.round(1000*(x.verified_sheets-x.wrong_sheets)/x.verified_sheets)/10:''];

function nativeWorksheetList(data){
 const queue=data.worksheets||{rows:[],total:0,page:0},labels={first:'1 круг',second:'2 круг',check:'Проверка',arb:'Арбитраж'},active=[];
 const person=(name,crew,actor,actual,submitted,entered,total,row,slot)=>{
  const who=actual||name||'Не назначен',changed=actual&&name&&actual!==name,current=row[slot+'_current'],count=row[slot+'_total']??total;
  if(current&&!submitted)active.push({who,crew,slot,row,current,entered:row[slot+'_entered']??entered,total:row[slot+'_total']??count});
  return `<div class="rv-live-person" data-live-person="${slot}"><span class="rv-round-label">${labels[slot]}</span><a href="#s/${escSafe(row.id)}?round=${slot}&amp;from=worksheets"><strong>${escSafe(who)}${crew?` · №${crew}`:''}</strong></a><small>${submitted?'Сдано · '+escSafe(appContext.dateLabel(submitted)):`${row[slot+'_entered']??entered??0} / ${count||0} поз.`}${changed?` · назначено: ${escSafe(name)}`:''}</small>${current&&!submitted?`<div class="rv-live-current"><small>Сейчас · лист №${row.number} · позиция ${current.index} из ${current.total}</small><strong>${escSafe(current.name)}</strong>${current.variant?`<small>${escSafe(current.variant)}</small>`:''}</div>`:''}</div>`;
 };
 const rows=queue.rows.map(row=>{
  const current=row.stage==='count'?'Два круга':row.stage==='check'?'Проверка':row.stage==='arb'?'Арбитраж':'Завершено';
  return `<article class="rv-live-sheet ${row.round_discrepancies||row.final_differences?'has-difference':''}" data-live-sheet="${escSafe(row.id)}"><div class="rv-live-sheet-head"><div><small>Лист / участок</small><strong>№${row.number}</strong></div><span class="flag ${row.stage==='done'?'done':row.stage}">${current}</span></div><p class="rv-live-warehouse">${escSafe(row.group_name||data.warehouse)}</p><div class="rv-live-people">${person(row.first_name,row.crew_1,row.first_actor,row.first_actor_name,row.first_submitted,row.first_entered,row.total,row,'first')}${person(row.second_name,row.crew_2,row.second_actor,row.second_actor_name,row.second_submitted,row.second_entered,row.total,row,'second')}${row.stage!=='count'?person(row.checker_name||'Руководитель',row.check_crew,row.check_actor,row.check_actor_name,row.check_submitted,row.check_entered,row.total,row,'check'):''}${['arb','done'].includes(row.stage)&&(row.arb_actor||row.stage==='arb')?person('Руководитель',null,row.arb_actor,row.arb_actor_name,row.arb_submitted,row.arb_entered,row.total,row,'arb'):''}</div><div class="rv-live-foot"><span class="${row.round_discrepancies||row.final_differences?'rv-error':''}">${row.final_differences?`Итоговых расхождений: ${row.final_differences}`:row.round_discrepancies?`После двух кругов: ${row.round_discrepancies} расх.`:row.first_submitted&&row.second_submitted?'Расхождений не выявлено':'Ожидает сдачи двух кругов'}</span><a class="btn" href="#s/${escSafe(row.id)}${row.stage==='count'?'?from=worksheets':''}">Открыть</a></div></article>`;
 }).join('');
 const activity=`<div class="rv-active-work"><div class="rv-active-work-head"><strong>Сейчас считают</strong><span>${active.length}</span></div>${active.length?`<div class="rv-active-work-list">${active.map(item=>`<a data-active-work href="#s/${escSafe(item.row.id)}?round=${item.slot}&amp;from=worksheets"><span><strong>${escSafe(item.who)}${item.crew?` · бригада №${item.crew}`:''}</strong><small>${labels[item.slot]} · лист №${item.row.number} · ${item.entered}/${item.total} поз.</small></span><span class="rv-active-position"><small>Позиция ${item.current.index}</small><strong>${escSafe(item.current.name)}</strong></span></a>`).join('')}</div>`:'<p>На этой странице нет сохранённого активного ввода.</p>'}</div>`;
 const pages=Math.max(1,Math.ceil(queue.total/60));
 return `${activity}${rows||'<div class="rv-cab-empty"><h3>Ведомостей с таким статусом нет</h3><p>Выбери другой этап.</p></div>'}${pages>1?`<nav class="row actions rv-live-pages"><button id="rvLivePrev" ${queue.page<=0?'disabled':''}>Назад</button><span>Страница ${queue.page+1} / ${pages} · всего ${queue.total}</span><button id="rvLiveNext" ${(queue.page+1)*60>=queue.total?'disabled':''}>Далее</button></nav>`:''}`;
}
function escSafe(value){return appContext.esc(value??'');}
function nativePositionStatus(row){
 if(row.fact!=null)return Number(row.difference)===0?['Совпадает','good']:['Расхождение','bad'];
 const both=row.first_saved&&row.second_saved,roundDifference=both&&(row.first!==row.second||row.first!==row.expected||row.second!==row.expected);
 if(both&&!roundDifference)return ['Круги совпали','good'];
 if(row.stage==='arb')return [row.arb_draft?'Идёт арбитраж':'Арбитраж',row.arb_draft?'work':'warn'];
 if(row.stage==='check')return [row.check_draft?'Идёт проверка':'Проверка',row.check_draft?'work':'warn'];
 if(both)return ['Разные круги','bad'];
 if(row.first_draft||row.second_draft)return ['Считают','work'];
 return ['Ожидает','wait'];
}
function nativePositionTable(grid,canPrevious=false){
 const rows=grid?.rows||[];
 if(!rows.length)return `<div class="rv-grid-empty-state"><strong>${grid?.differences?'Расхождений не найдено':'Позиций на этой странице нет'}</strong><p>${grid?.differences?'Сними фильтр, чтобы увидеть все позиции.':'Проверь состав ревизии или вернись на предыдущую страницу.'}</p></div>${canPrevious?'<div class="rv-grid-pages"><button id="rvGridPrev">Назад</button></div>':''}`;
 const counts=new Map();for(const row of rows)counts.set(row.section_id,(counts.get(row.section_id)||0)+1);
 const quantity=(saved,value,draft)=>saved?escSafe(appContext.format(value)):draft!=null?`<span class="rv-grid-draft">${escSafe(draft)}<small>черновик</small></span>`:'<span class="rv-grid-blank">—</span>';
 const body=rows.map((row,index)=>{
  const firstOfGroup=index===0||rows[index-1].section_id!==row.section_id,[status,tone]=nativePositionStatus(row),both=row.first_saved&&row.second_saved;
  const roundDifference=both&&(row.first!==row.second||row.first!==row.expected||row.second!==row.expected),bad=row.fact!=null?Number(row.difference)!==0:roundDifference;
  return `<tr class="${bad?'rv-grid-difference':''}" data-position="${escSafe(row.item_key)}" data-grid-section="${escSafe(row.section_id)}">${firstOfGroup?`<th class="rv-grid-section" scope="rowgroup" rowspan="${counts.get(row.section_id)}"><a href="#s/${escSafe(row.section_id)}?from=worksheets" title="Открыть лист №${row.number}">${row.number}</a></th>`:''}<td class="rv-grid-line">${row.line_number}</td><td class="rv-grid-product"><strong>${escSafe(row.name)}</strong>${row.outside||row.variant?`<small>${escSafe([row.outside?'Вне списка':'',row.variant].filter(Boolean).join(' · '))}</small>`:''}</td><td class="rv-grid-number">${escSafe(appContext.format(row.expected))}</td><td class="rv-grid-number">${quantity(row.first_saved,row.first,row.first_draft)}</td><td class="rv-grid-number">${quantity(row.second_saved,row.second,row.second_draft)}</td><td class="rv-grid-number">${quantity(row.check_saved,row.checked,row.check_draft)}</td><td class="rv-grid-number">${quantity(row.arb_saved,row.arbitration,row.arb_draft)}</td><td class="rv-grid-number">${row.fact==null?'<span class="rv-grid-blank">—</span>':escSafe(appContext.format(row.fact))}</td><td class="rv-grid-address">${escSafe(row.address||'—')}</td><td class="rv-grid-number rv-grid-delta">${row.difference==null?'<span class="rv-grid-blank">—</span>':`${escSafe(appContext.format(row.difference))}${row.fact==null?'<small>2 − 1</small>':''}`}</td><td><span class="rv-grid-status ${tone}">${status}</span></td><td class="rv-grid-group">${escSafe(row.warehouse||'—')}</td></tr>`;
 }).join('');
 return `<div class="rv-position-scroll" tabindex="0" role="region" aria-label="Таблица мониторинга позиций"><table class="rv-position-table"><caption class="sr-only">Учётные и фактические количества по листам ревизии</caption><thead><tr>${['Уч.','№','Номенклатура','Учёт','Круг 1','Круг 2','Проверка','Арбитраж','Факт','Ячейка','Разница','Статус','Группа'].map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div><div class="rv-grid-pages"><button id="rvGridPrev" ${canPrevious?'':'disabled'}>Назад</button><span>${rows.length} строк · листы ${rows[0].number}–${rows.at(-1).number}</span><button id="rvGridNext" ${grid.next?'':'disabled'}>Далее</button></div>`;
}
function nativeResultTable(rows,address,live){
 const headers=rvResultHeaders(address).map(x=>live&&x==='Разница'?'2 − 1 круг':x);
 return `<div class="summary-scroll result-table rv-live-results" tabindex="0"><table class="summary-table"><thead><tr>${headers.map(x=>`<th>${escSafe(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr class="${live||row.difference?'rv-difference-row':''}">${rvResultRow(row,address).map(value=>`<td>${escSafe(value==null||value===''?'—':value)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

async function nativeMonitor(ticket,id,closed=false,initial=null,assignmentQuery=null){
 const base='/revisions/'+id,stats=initial||await appContext.api(base+'/native-stats');if(ticket!==appContext.viewNo)return;
 const nf=x=>Number(x||0).toLocaleString('ru-RU'),num=x=>appContext.format(x||0),pct=(n,d)=>d?Math.round(n/d*100):0;
 const stat=(title,value,cls='')=>`<div class="item-card"><small>${title}</small><strong class="${cls}">${value}</strong></div>`;
 const fullSummary=s=>{const m=s.metrics,st=s.stages;return `${pauseMarkup(s.timing,s.state,s.manages)}<div class="rv-status-grid">${stat('Участков завершено',nf(s.totalDone)+' / '+nf(s.totalSheets))}${stat('Позиций по учёту',nf(s.sourcePositions))}${stat('Проверка',nf(st.check))}${stat('Арбитраж',nf(st.arb))}</div><div class="rv-monitor-bar"><i style="width:${pct(s.totalDone,s.totalSheets)}%"></i></div><p>${pct(s.totalDone,s.totalSheets)}% · ${nf(s.warehouses)} виртуальных складов</p><div class="rv-monitor-timing"><span>Начало <strong>${escSafe(appContext.dateLabel(s.timing?.started))}</strong></span><span>Завершение <strong>${escSafe(appContext.dateLabel(s.timing?.finished))}</strong></span><span>Длительность <strong>${escSafe(appContext.durationLabel(s.timing?.started,s.timing?.finished))}</strong></span></div><div class="rv-status-grid">${stat('Излишки', '+'+num(m.plus_units)+' шт.','rv-positive')}${stat('Недостачи','−'+num(m.minus_units)+' шт.','rv-error')}${stat('Позиций в факте',nf(m.positions))}${stat('Штук в факте',num(m.units))}</div><h2>Ход подсчётов</h2>${['first','second','check','arb'].map(k=>{const a=s.rounds.find(x=>x.slot===k)||{};return `<div class="item-card"><div class="row between"><strong>${k==='first'?'Первый круг':k==='second'?'Второй круг':appContext.slots[k]}</strong><span>${nf(a.sheets)} листов · ${nf(a.positions)} поз. · ${num(a.units)} шт.</span></div>${['first','second'].includes(k)?`<div class="rv-monitor-bar"><i style="width:${pct(a.sheets||0,s.totalSheets)}%"></i></div>`:''}</div>`;}).join('')}<h2>Склады и группы</h2>${appContext.resultTable(['Группа','Листов','Готово','Проверка','Арбитраж'],s.groups.map(g=>[g.name,g.sheets,g.done,g.checks,g.arb]))}<h2>Работа сотрудников</h2><details class="cl-context-info"><summary>Информация</summary><p>Ошибки и точность — по проверенным ведомостям с подтверждённым итогом. Непроверенные листы в точность не входят.</p></details>${appContext.resultTable(rvStaffScreenHeaders,s.staff.map(x=>rvStaffRow(x).map(v=>v===''?'—':v)),'staff')}<div class="rv-status-grid">${stat('Ошибочных листов',nf(s.staff.reduce((a,x)=>a+x.wrong_sheets,0)))}${stat('Ошибочных позиций',nf(s.staff.reduce((a,x)=>a+x.wrong_positions,0)))}${stat('Ошибка, шт.',num(s.staff.reduce((a,x)=>a+x.wrong_units,0)))}</div>${s.possible?`<h2>Возможный пересорт</h2><p>${nf(s.possible.families)} номенклатур · ${num(s.possible.units)} шт. взаимных отклонений характеристик внутри группы. Требует подтверждения руководителем.</p>`:''}${s.stock?`<h2>Неучтённый товар</h2>${appContext.resultTable(['Основание','Позиций','Штук'],[...s.stock.byReason.map(x=>[x.reason,x.items,x.total/1000]),['Всего',s.stock.total.items,s.stock.total.total/1000]])}${appContext.resultTable(['Статус','Позиций','Штук'],s.stock.byStatus.map(x=>[x.status,x.items,x.total/1000]))}`:''}`;};
 const summary=s=>{const html=fullSummary(s),marker='<div class="rv-monitor-timing">',at=html.indexOf(marker);return at<0?html:html.slice(0,at)+`<details class="rv-monitor-detail" ${appContext.$('rvMonitorSummary')?.querySelector('.rv-monitor-detail')?.open?'open':''}><summary>Подробная статистика и сотрудники</summary>${html.slice(at)}</details>`;};
 appContext.layout(`${stats.manages?revisionTabs(id,closed?"r":"progress",true):``}<section class="panel section rv-monitor"><div class="row between"><div><small>${closed?'Итоги ревизии':'Мониторинг ревизии'}</small><h1>${appContext.esc(stats.name)}</h1><p>${appContext.esc(stats.warehouse)}</p></div><div class="row">${closed?'':`<button id="rvMonitorRefresh">Обновить</button>`}</div></div><div id="rvMonitorSummary">${summary(stats)}</div><div id="rvMonitorSync" class="rv-stat-live" role="status"></div></section><section class="panel section rv-monitor rv-position-monitor"><div class="row between rv-position-head"><div><small>Единый лист ревизии</small><h2>Мониторинг по позициям</h2><p class="muted">Лист, номенклатура, оба круга, проверка, арбитраж и факт — в одной таблице.</p></div><label class="rv-grid-filter"><input type="checkbox" id="rvGridDifferences"> Только расхождения</label></div><div class="rv-grid-legend"><span><i class="draft"></i>Черновик — ввод ещё не сдан</span><span><i class="difference"></i>Красная строка — требует сверки</span><span>2 − 1 — разница между кругами до подтверждения факта</span></div><div id="rvPositionGrid">${nativePositionTable(stats.positionGrid)}</div></section><section class="panel section rv-monitor rv-live-monitor"><div class="row between rv-live-head"><div><h2>Ведомости и текущая работа</h2><p class="muted">Кто считает, на каком листе и над какой позицией находится</p></div><label class="lab">Этап<select id="rvMonitorStage"><option value="all">Все ведомости</option><option value="count">Два круга</option><option value="check">Проверка</option><option value="arb">Арбитраж</option><option value="done">Завершено</option></select></label></div><div id="rvWorksheetMonitor">${nativeWorksheetList(stats)}</div>${stats.manages?`<details id="rvAssignmentPanel" class="rv-monitor-detail" ${assignmentQuery?'open':''}><summary>Назначения, фильтры по бригадам и журнал</summary><div id="rvAssignmentHost"></div></details>`:''}</section><section class="panel section rv-found-panel" ${stats.manages?'':'hidden'}><div class="row between rv-found-head"><div><h2>Найденные вне учёта</h2><p class="muted">Сданные позиции по этапам, без суммирования повторных подсчётов.</p></div><div class="row actions"><label class="lab">Вид цены<select id="rvFoundPriceType" disabled><option value="">Загрузка…</option></select></label><button id="rvFoundRefresh">Обновить</button></div></div><div id="rvFoundRows" role="status">Загрузка…</div><div id="rvFoundFinal"></div></section><section class="panel section rv-monitor"><div class="row between"><div><h2>Контроль и выгрузка</h2><p>В Excel попадут все подтверждённые позиции, включая товары вне ведомости.</p></div><div class="row actions"><button id="rvIntegrity">Проверить итоги</button><button id="rvExport" class="primary">Скачать Excel</button></div></div><div id="rvExportStatus" role="status"></div></section>`);
 bindBreak(id);
 const assignmentPanel=appContext.$('rvAssignmentPanel');
 let assignmentLoaded=false;
 const loadAssignments=async()=>{if(!assignmentPanel?.open||assignmentLoaded)return;assignmentLoaded=true;try{await worksheetsView(ticket,id,assignmentQuery||new URLSearchParams(),true);}catch(e){assignmentLoaded=false;const host=appContext.$('rvAssignmentHost');if(host)host.textContent=e.message;}};
 if(assignmentPanel){assignmentPanel.ontoggle=loadAssignments;void loadAssignments();}
 let foundPage=0,foundRequest=0,foundPriceType='';
 async function loadFound(page=0){
  const req=++foundRequest,host=appContext.$('rvFoundRows'),priceSelect=appContext.$('rvFoundPriceType');
  const params=new URLSearchParams({page:String(page)});if(foundPriceType)params.set('priceType',foundPriceType);
  try{
   const d=await appContext.api(base+'/found?'+params);if(ticket!==appContext.viewNo||req!==foundRequest)return;
   foundPage=page;foundPriceType=d.priceType||'';
   priceSelect.innerHTML=d.priceTypes?.length?d.priceTypes.map(type=>`<option value="${escSafe(type.key)}" ${type.key===foundPriceType?'selected':''}>${escSafe(type.name)}</option>`).join(''):'<option value="">Цены не заданы</option>';
   priceSelect.disabled=!d.priceTypes?.length;priceSelect.onchange=()=>{foundPriceType=priceSelect.value;loadFound(0);};
   const money=value=>escSafe(appContext.rub(value==null?null:Number(value)));
   const finalHost=appContext.$('rvFoundFinal');finalHost.innerHTML=d.stockDone?`<div class="row between rv-found-total"><strong>Подтверждённый неучтённый товар: ${escSafe(d.stockTotal?.items||0)} поз. · ${escSafe(appContext.format(d.stockTotal?.total||0))} шт. · ${money(d.stockAmount)}</strong><a class="btn" href="#unreceived/${escSafe(id)}">Итоговый список</a></div>`:'';
   host.innerHTML=(d.rows.length?`<div class="summary-scroll"><table class="summary-table rv-found-table"><thead><tr>${['Источник','Номенклатура','Характеристика / адрес','Этап','Исполнитель','Количество','Цена','Сумма','Статус'].map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${d.rows.map(x=>`<tr>${[x.source,x.name,[x.variant,x.address].filter(Boolean).join(' · '),x.round,x.employee,x.total==null?'—':appContext.format(x.total)].map(v=>`<td>${escSafe(v==null||v===''?'—':v)}</td>`).join('')}<td>${money(x.cents)}</td><td>${money(x.amount)}</td><td>${escSafe(x.status||'—')}</td></tr>`).join('')}</tbody></table></div><p class="muted rv-found-page-total">Сумма позиций на странице: <strong>${money(d.amount)}</strong>${d.priceTypeName?' · '+escSafe(d.priceTypeName):''}</p>`:'<p>Сданных неучтённых позиций нет.</p>')+`<div class="row actions"><button id="rvFoundPrev" ${page?'':'disabled'}>Назад</button><button id="rvFoundNext" ${d.more?'':'disabled'}>Далее</button></div>`;
   appContext.$('rvFoundPrev').onclick=()=>loadFound(page-1);appContext.$('rvFoundNext').onclick=()=>loadFound(page+1);
  }catch(e){if(ticket===appContext.viewNo&&req===foundRequest)host.textContent=e.message;}
 }
 if(stats.manages){appContext.$('rvFoundRefresh').onclick=()=>loadFound(foundPage);void loadFound();}
 let activeStats=stats,refreshing=false,refreshPending=false,monitorStage='all',monitorPage=0,gridAfter='',gridHistory=[],gridDifferences=false;
 let displayedGridKey=JSON.stringify(['',false]),renderedGridMarkup=null;
 const gridKey=()=>JSON.stringify([gridAfter,gridDifferences]);
 const requestKey=()=>JSON.stringify([monitorStage,monitorPage,gridAfter,gridDifferences]);
 const stageFilter=appContext.$('rvMonitorStage'),monitorButton=appContext.$('rvMonitorRefresh'),differenceFilter=appContext.$('rvGridDifferences');
 function bindMonitorPages(){
   const prev=appContext.$('rvLivePrev'),next=appContext.$('rvLiveNext');
   if(prev)prev.onclick=()=>{if(monitorPage>0){monitorPage--;refresh();}};
   if(next)next.onclick=()=>{monitorPage++;refresh();};
 }
 function bindPositionGrid(){
   const host=appContext.$('rvPositionGrid');if(!host)return;
   const key=gridKey(),markup=nativePositionTable(activeStats.positionGrid,gridHistory.length>0),samePage=key===displayedGridKey;
   if(samePage&&markup===renderedGridMarkup)return;
   // Capture at render time, not before the network request: the user may have scrolled while waiting.
   const old=host.querySelector('.rv-position-scroll'),top=old?.scrollTop||0,left=old?.scrollLeft||0;
   const viewportTop=old?old.getBoundingClientRect().top+old.clientTop+(old.querySelector('thead')?.getBoundingClientRect().height||0):0;
   const anchor=samePage&&top>0&&old?[...old.querySelectorAll('tbody tr[data-position]')].find(row=>row.getBoundingClientRect().bottom>viewportTop):null;
   const anchorOffset=anchor?anchor.getBoundingClientRect().top-viewportTop:0;
   const hadFocus=old===document.activeElement;
   host.innerHTML=markup;renderedGridMarkup=markup;displayedGridKey=key;
   const scroller=host.querySelector('.rv-position-scroll');
   if(scroller&&samePage){
     let target=top;
     if(anchor){
       const row=[...scroller.querySelectorAll('tbody tr[data-position]')].find(r=>r.dataset.position===anchor.dataset.position&&r.dataset.gridSection===anchor.dataset.gridSection);
       if(row){const edge=scroller.getBoundingClientRect().top+scroller.clientTop+(scroller.querySelector('thead')?.getBoundingClientRect().height||0);target=scroller.scrollTop+row.getBoundingClientRect().top-edge-anchorOffset;}
     }
     if(hadFocus)scroller.focus({preventScroll:true});
     scroller.scrollTo({top:target,left,behavior:'instant'});
   }
   const prev=appContext.$('rvGridPrev'),next=appContext.$('rvGridNext');
   if(prev)prev.onclick=()=>{if(displayedGridKey!==gridKey()||!gridHistory.length)return;gridAfter=gridHistory.pop();refresh();};
   if(next)next.onclick=()=>{if(displayedGridKey!==gridKey())return;const cursor=activeStats.positionGrid?.next;if(!cursor)return;gridHistory.push(gridAfter);gridAfter=cursor;refresh();};
 }
 async function refresh(){
   if(ticket!==appContext.viewNo)return;
   if(refreshing){refreshPending=true;return;}
   refreshing=true;if(monitorButton){monitorButton.disabled=true;monitorButton.setAttribute('aria-busy','true');}
   try{
     const load=()=>{const params=new URLSearchParams({stage:monitorStage,page:String(monitorPage)});if(gridAfter)params.set('gridAfter',gridAfter);if(gridDifferences)params.set('gridDifferences','1');return appContext.api(base+'/native-stats?'+params);};
     let requested=requestKey(),fresh=await load();if(ticket!==appContext.viewNo||requested!==requestKey())return;
     const pages=Math.max(1,Math.ceil((fresh.worksheets?.total||0)/60));
     if(monitorPage>=pages){monitorPage=pages-1;requested=requestKey();fresh=await load();if(ticket!==appContext.viewNo||requested!==requestKey())return;}
     const roundsChanged=JSON.stringify(activeStats.rounds)!==JSON.stringify(fresh.rounds);
     activeStats=fresh;
     const host=appContext.$('rvMonitorSummary'),offsets=[...host.querySelectorAll('.summary-scroll')].map(x=>x.scrollLeft);
     host.innerHTML=summary(activeStats);bindBreak(id);host.querySelectorAll('.summary-scroll').forEach((x,i)=>{x.scrollLeft=offsets[i]||0;});
     appContext.$('rvWorksheetMonitor').innerHTML=nativeWorksheetList(activeStats);bindMonitorPages();bindPositionGrid();
     if(stats.manages&&roundsChanged)void loadFound(foundPage);
     appContext.$('rvMonitorSync').textContent='Обновлено '+new Date().toLocaleTimeString('ru-RU');
   }catch(e){if(ticket===appContext.viewNo)appContext.$('rvMonitorSync').textContent='Не удалось обновить. '+e.message;}
   finally{refreshing=false;if(monitorButton&&ticket===appContext.viewNo){monitorButton.disabled=false;monitorButton.removeAttribute('aria-busy');}if(refreshPending&&ticket===appContext.viewNo){refreshPending=false;void refresh();}}
 }
 stageFilter.onchange=()=>{monitorStage=stageFilter.value;monitorPage=0;refresh();};bindMonitorPages();bindPositionGrid();
 differenceFilter.onchange=()=>{gridDifferences=differenceFilter.checked;gridAfter='';gridHistory=[];refresh();};
 if(!closed){monitorButton.onclick=refresh;appContext.disconnectChat?.();const watcher=watchRevisionLive(id,refresh,{alive:()=>ticket===appContext.viewNo});appContext.disconnectChat=watcher.dispose;}
 appContext.$('rvIntegrity').onclick=appContext.run(appContext.$('rvIntegrity'),async()=>{const check=await appContext.api(base+'/native-integrity');if(ticket!==appContext.viewNo)return;appContext.$('rvExportStatus').textContent=check.ok?'Контроль пройден · подтверждено участков '+nf(check.completed)+' из '+nf(check.sections):'Итоги не согласованы'+(check.firstInvalid?' · участок №'+check.firstInvalid:'')+'. Выгрузка заблокирована.';});
 appContext.$('rvExport').onclick=appContext.run(appContext.$('rvExport'),async()=>{
  const check=await appContext.api(base+'/native-integrity');
  if(!check.ok)throw Error('Контроль итогов не пройден. Выгрузка заблокирована.');
  if(ticket!==appContext.viewNo)return;
  appContext.$('rvExportStatus').textContent='Контроль пройден. Формируется полный отчёт…';
  let response;
  try{response=await fetch('/api'+base+'/report',{headers:{'X-Cactus-Employee':appContext.user.id}});}
  catch{throw Error('Не удалось связаться с сервером. Отчёт не скачан.');}
  if(!response.ok){
   let message='Не удалось сформировать отчёт.';
   try{const data=await response.json();if(data.error)message=data.error;}catch{}
   throw Error(message);
  }
  const content=await response.arrayBuffer();if(ticket!==appContext.viewNo)return;
  appContext.saveDownload('CACTUS-revision-'+id+'.xlsx',content,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  appContext.$('rvExportStatus').textContent='Отчёт скачан: результаты, ход ревизии и все исполнители.';
 });
}

async function worksheetsView(ticket,id,query,embedded=false,initialProgress=null){
 let progressData=initialProgress;
 if(!embedded){
   const report=initialProgress||await appContext.api('/revisions/'+id+'/progress');if(ticket!==appContext.viewNo)return;
   if(report.native)return nativeMonitor(ticket,id,report.state==='closed',report,query.size?query:null);
   progressData=report;
 }
 const path='worksheets/'+id,apiPath='/revisions/'+id+'/worksheets';
 const crew=query.get('crew'),round=query.get('round'),pending=query.get('status')==='pending',page=Number(query.get('page')||0);
 const params=new URLSearchParams(query);
 const data=await appContext.api(apiPath+'?'+params);
 if(ticket!==appContext.viewNo)return;
 const esc=appContext.esc,rounds=[['first','Первый круг'],['second','Второй круг'],['check','Проверка'],['arb','Арбитраж']];
 const crewName=person=>person?.role==='leader'?'Руководитель · '+person.name:person?.role==='checker'?'Контроль · '+person.name:person?.number?'Бригада №'+person.number+' · '+person.name:person?.name||'Без исполнителя';
 const selected=data.crews.find(x=>x.id===crew);
 const link=(employee,slot,index=0,onlyPending=pending)=>{
   const next=new URLSearchParams();
   if(employee)next.set('crew',employee);
   if(slot)next.set('round',slot);
   if(index)next.set('page',index);
   if(onlyPending)next.set('status','pending');
   return '#'+path+(next.size?'?'+next:'');
 };
 const listTitle=[selected?crewName(selected):null,rounds.find(([slot])=>slot===round)?.[1]].filter(Boolean).join(' · ')||(pending?'Несданные ведомости':'Все ведомости');
 const pages=Math.max(1,Math.ceil(data.total/50));
 if(page>=pages){
   params.set('page',String(pages-1));
   history.replaceState(history.state,'',link(crew,round,pages-1));
   return worksheetsView(ticket,id,params,embedded);
 }
 const listRows=data.rows.map(row=>{
   const assigned=data.crews.find(x=>x.id===row.employee);
   const candidates=(['check','arb'].includes(row.slot)?data.reviewers:data.eligible).filter(x=>![row.employee,row.other,row.checker_id].includes(x.id));
   const detail=new URLSearchParams({round:row.slot});
   if(crew)detail.set('crew',crew);
   if(page)detail.set('page',page);
   if(pending)detail.set('status','pending');
   detail.set('from','worksheets');
   const status=row.submitted?'Сдана':data.state==='draft'?'Черновик ревизии':row.waiting?'Ожидает первый круг':row.has_draft?'Считает':'К подсчёту';
   return `<article class="item-card rv-worksheet" data-worksheet-search="${esc(('№'+row.number+' '+row.number+' '+(assigned?crewName(assigned):row.name||'Без исполнителя')+' '+(row.group_name||'')+' '+appContext.slots[row.slot]).toLocaleLowerCase('ru'))}"><div><h3>Ведомость №${row.number} · ${rounds.find(([k])=>k===row.slot)?.[1]||appContext.slots[row.slot]}</h3>
     <p>${esc(assigned?crewName(assigned):row.name||'Без исполнителя')}${row.group_name?' · '+esc(row.group_name):''}</p>
     ${row.actual_name&&row.actual_name!==row.name?`<small>Фактически сдал: ${esc(row.actual_name)}</small>`:''}
     <span class="flag ${row.submitted?'done':''}">${status}</span>${row.submitted?` <small>${esc(appContext.dateLabel(row.submitted))}</small>`:''}</div>
     <div class="rv-worksheet-actions"><a class="btn" href="#s/${row.id}?${esc(detail)}">Открыть ведомость</a>
      ${row.canAssign&&candidates.length?`<details><summary>Сменить исполнителя</summary><form data-reassign="${row.id}" data-slot="${row.slot}" data-version="${row.version}">
       <label class="lab">Новый исполнитель<select name="employee" required><option value="">Выбери сотрудника</option>${appContext.options(candidates.map(person=>[person.id,crewName(person)]))}</select></label>
       ${row.has_draft?'<p>Введённые значения сохранятся.</p>':''}
       <button type="submit" class="primary">Переназначить</button></form></details>`:''}</div></article>`;
 }).join('');
 const worksheetMarkup=`${embedded?'':revisionTabs(id,"worksheets",!!data.prep)}${!embedded&&data.state==='active'?pauseMarkup(data.timing,data.state):''}
 ${!embedded&&progressData?.totals?`<section class="panel"><h1>Ведомости и мониторинг</h1><div class="stat-band"><span>Сдано<strong>${progressData.totals.submitted} / ${progressData.rows.length}</strong></span><span>Заполнено<strong>${progressData.totals.entered}</strong></span><span>Осталось<strong>${progressData.totals.remaining}</strong></span></div></section>`:''}
 <section class="panel section"><h1>Ведомости по бригадам</h1><p>${esc(data.name)} · ${esc(data.warehouse)}</p>
 <div class="rv-crews">${data.crews.map(person=>`<article class="item-card"><h2 class="rv-crew-title">${person.role==='leader'?'Руководитель':person.role==='checker'?'Контрольный просчёт':person.number?`Бригада №${person.number}`:esc(person.name)}${person.number?`<small>${esc(person.name)}</small>`:''}</h2>
  ${rounds.map(([slot,label])=>{
    const stats=person[slot]??{assigned:0,submitted:0};
    return stats.assigned?`<a class="btn rv-crew-round" ${crew===person.id&&round===slot?'aria-current="true"':''} href="${esc(link(person.id,slot))}"><span>${label}</span><strong>${stats.submitted}/${stats.assigned}</strong></a>`:`<div class="rv-crew-round rv-crew-empty"><span>${label}</span><strong>—</strong></div>`;
  }).join('')}</article>`).join('')||'<p>Бригады появятся после распределения ведомостей.</p>'}</div></section>
 <details class="panel section rv-history"><summary>Журнал назначений</summary><div data-assign-log></div><button type="button" data-assign-more>Показать записи</button></details>
 <section class="panel section" id="rvWorksheets"><div class="row between"><h2>${esc(listTitle)} · ${data.total}</h2>
  ${!pending?`<a class="btn" href="${esc(link(crew,round,0,true))}">Только несданные</a>`:''}
  ${crew||round||pending?`<a class="btn" href="${link(null,null,0,false)}">Все ведомости</a>`:''}</div>
  ${crew&&round&&data.rows.some(row=>row.canAssign&&!row.submitted)?`<details class="section" id="rvTransfer"><summary>Передать незавершённые ведомости</summary>
   <p>Выбери нового исполнителя. Введённые значения сохранятся, сданные листы не изменятся.</p>
   <label class="lab">Новый исполнитель<select id="rvTransferTo"><option value="">Выбрать</option>${appContext.options((['check','arb'].includes(round)?data.reviewers:data.eligible).filter(p=>p.id!==crew).map(p=>[p.id,crewName(p)]))}</select></label><div id="rvTransferList"></div></details>`:''}
  ${data.rows.length?`<div class="rv-worksheet-overview" aria-label="Сводка текущей страницы"><span>На странице<strong>${data.rows.length}</strong></span><span>Не сдано<strong>${data.rows.filter(row=>!row.submitted).length}</strong></span><span>В процессе<strong>${data.rows.filter(row=>row.has_draft).length}</strong></span><span>Без исполнителя<strong>${data.rows.filter(row=>!row.employee).length}</strong></span></div><div class="rv-worksheet-find"><label class="lab">Найти на этой странице<input id="rvWorksheetSearch" type="search" placeholder="Номер, бригада или группа" autocomplete="off"></label><output id="rvWorksheetCount" role="status" aria-live="polite"></output></div>`:''}
  <div id="worksheetFeedback" role="status"></div><div id="rvWorksheetList">${listRows||'<p>Ведомостей пока нет.</p>'}</div><div id="rvWorksheetEmpty" class="rv-cab-empty" hidden><h3>На этой странице ничего не найдено</h3><p>Проверь запрос или перейди на другую страницу.</p><button type="button" id="rvWorksheetReset">Очистить поиск</button></div>
  ${pages>1||page?`<nav class="row actions" aria-label="Страницы ведомостей">${page?`<a class="btn" href="${esc(link(crew,round,page-1))}">Назад</a>`:''}<span>Страница ${page+1} / ${pages}</span>
   ${page+1<pages?`<a class="btn" href="${esc(link(crew,round,page+1))}">Далее</a>`:''}</nav>`:''}</section>`;
 if(embedded){const host=appContext.$('rvAssignmentHost');if(!host)return;host.innerHTML=worksheetMarkup;}else appContext.layout(worksheetMarkup);

 if(!embedded)bindBreak(id);
 const worksheetSearch=appContext.$('rvWorksheetSearch');
 if(worksheetSearch){
   const cards=[...appContext.root.querySelectorAll('[data-worksheet-search]')];
   const filterPage=()=>{const term=String(worksheetSearch.value||'').trim().toLocaleLowerCase('ru');let visible=0;for(const card of cards){card.hidden=!!term&&!String(card.dataset.worksheetSearch||'').includes(term);if(!card.hidden)visible++;}appContext.$('rvWorksheetCount').textContent=term?'Найдено '+visible+' из '+cards.length:'Показаны все '+cards.length;appContext.$('rvWorksheetEmpty').hidden=visible>0;};
   worksheetSearch.oninput=filterPage;appContext.$('rvWorksheetReset').onclick=()=>{worksheetSearch.value='';filterPage();worksheetSearch.focus();};filterPage();
 }
 const transfer=appContext.$('rvTransferTo');
 if(transfer)transfer.onchange=()=>{
   const target=transfer.value,host=appContext.$('rvTransferList');
   const eligible=data.rows.filter(row=>row.canAssign&&row.slot===round&&row.employee===crew&&!row.submitted&&![row.employee,row.other,row.checker_id].includes(target));
   host.innerHTML=!target?'':!eligible.length?'<p>Подходящих ведомостей нет.</p>':`<p>К передаче: ${eligible.length}.</p>${eligible.map(row=>`<label><input type="checkbox" value="${esc(row.id)}" checked> №${row.number}</label>`).join(' ')} <button type="button">Передать выбранные</button>`;
   const apply=host.querySelector('button');
   if(apply)apply.onclick=appContext.run(apply,async()=>{
     const selected=new Set([...host.querySelectorAll('input:checked')].map(x=>x.value));
     const list=eligible.filter(r=>selected.has(r.id));
     if(!list.length||!confirm('Передать '+list.length+' ведомостей в «'+crewName([...data.eligible,...data.reviewers].find(p=>p.id===target))+'»?'))return;
     transfer.disabled=true;
     host.querySelectorAll('input').forEach(el=>el.disabled=true);
     let count=0,reason='';
     for(const row of list){
       if(ticket!==appContext.viewNo)break;
       try{await appContext.api('/sections/'+row.id+(['check','arb'].includes(round)?'/assign-checker':'/assign'),['check','arb'].includes(round)?{employee:target,version:row.version}:{slot:round,user:target,version:row.version});count++;}
       catch(error){reason='Остановлено на №'+row.number+'. '+error.message;break;}
     }
     if(ticket!==appContext.viewNo)return;
     await worksheetsView(ticket,id,params,embedded);
     if(ticket===appContext.viewNo)appContext.$('worksheetFeedback').textContent='Передано: '+count+' из '+list.length+'. '+reason;
   });
 };
 const journal=appContext.root.querySelector('.rv-history'),more=journal.querySelector('[data-assign-more]');
 let before=null,loaded=false;
 const loadHistory=appContext.run(more,async()=>{
   const response=await appContext.api('/revisions/'+id+'/assignment-history'+(before?'?before='+before:''));
   if(ticket!==appContext.viewNo)return;
   const entries=response.rows.map(row=>{
     const change=row.action==='assignment:bulk'?'Распределены участки · '+row.sections:
       'Ведомость №'+row.number+' · '+(appContext.slots[row.slot]||'Проверка')+' · '+(row.previous||'Без назначения')+' → '+(row.employee||'Руководитель');
     return '<li><strong>'+esc(change)+'</strong><small>'+esc(appContext.dateLabel(row.at))+' · '+esc(row.author||'Система')+'</small></li>';
   });
   journal.querySelector('[data-assign-log]').insertAdjacentHTML('beforeend',entries.length?'<ul>'+entries.join('')+'</ul>':'<p>Записей о назначениях пока нет.</p>');
   loaded=true;before=response.before;more.hidden=!before;more.textContent='Показать ещё';
 });
 more.onclick=loadHistory;journal.ontoggle=()=>{if(journal.open&&!loaded)loadHistory();};
 appContext.root.querySelectorAll('[data-reassign]').forEach(form=>{
   form.onsubmit=appContext.run(form.querySelector('button'),async()=>{
     if(!form.reportValidity())return;
     const employee=form.elements.employee.value;
     await appContext.api('/sections/'+form.dataset.reassign+(['check','arb'].includes(form.dataset.slot)?'/assign-checker':'/assign'),['check','arb'].includes(form.dataset.slot)?{employee,version:Number(form.dataset.version)}:{slot:form.dataset.slot,user:employee,version:Number(form.dataset.version)});
     if(ticket!==appContext.viewNo)return;
     await worksheetsView(ticket,id,params,embedded);
     if(ticket===appContext.viewNo)appContext.$('worksheetFeedback').textContent='Ведомость передана. Прогресс обеих бригад обновлён.';
   });
 });
}

async function revisionProgressView(ticket,id){
 const report=await appContext.api('/revisions/'+id+'/progress');
 if(ticket!==appContext.viewNo)return;
 if(report.native)return nativeMonitor(ticket,id,report.state==='closed',report);
 return worksheetsView(ticket,id,new URLSearchParams(),false,report);
}

async function arbitrationView(ticket,id,number){
 const state=await appContext.api('/revisions/'+id+'/arbitration'+(number?'?section='+number:''));
 if(ticket!==appContext.viewNo)return;
 appContext.layout(`<a class="btn" href="#r/${id}">К ревизии</a><section class="panel section">
 <h1>Позиции для арбитража</h1>
 ${number?`<div class="row between"><h2>Участок №${state.number}</h2>${state.manages?`<a class="btn primary" href="#s/${state.sectionId}">Внести результат</a>`:''}</div>
 ${state.items.map(item=>`<article class="item-card"><strong>${appContext.esc(item.name)}</strong><p>${appContext.esc([item.variant,item.address].filter(Boolean).join(' · '))}</p>
 <p>Бригада 1 · ${appContext.format(item.first)} &nbsp; Бригада 2 · ${appContext.format(item.second)} &nbsp; Проверка · ${appContext.format(item.checked)}</p></article>`).join('')}
 <a class="btn" href="#arbitration/${id}">Все участки</a>`:
 state.sections.map(n=>`<a class="item-card" href="#arbitration/${id}/${n}">Участок №${n}</a>`).join('')||'<p>Нет участков для арбитража.</p>'}</section>`);
}

function stockMarkup(stock,id){
 if(!stock)return '';
 const ready=stock.canWrite?'<button type="button" class="primary" data-stock="0">Заполнить бланк</button>':stock.submitted?'<p>Твой бланк принят.</p>':stock.isParticipant?'<p>Бланк откроется после сдачи основных ведомостей.</p>':'';
 return `<section class="panel" id="rvUnreceived"><div class="row between"><h2>Неучтённый товар</h2><span class="flag">Бланки: ${stock.received} из ${stock.total}</span></div>
 ${stock.isControl&&!stock.done?`<p>Каждый участник сдаёт бланк после своих ведомостей, даже если неучтённых товаров нет.</p>${stock.missing?.length?`<p>Ожидаются: ${stock.missing.map(appContext.esc).join(', ')}</p>`:''}`:''}${ready}${stock.done?'<p>Сверка завершена.</p>':''}${stock.done&&stock.isControl?`<a class="btn" href="#unreceived/${id}">Отчёт по неучтённому товару</a>`:''}
 ${stock.groups.filter(g=>g.stage!=='done').map(g=>`<button type="button" class="btn actions" data-stock="${g.number}">Участок №${g.number} · ${appContext.slots[g.stage]}</button>`).join('')}</section>`;
}

async function unreceivedView(ticket,id){
 const report=await appContext.api('/revisions/'+id+'/unreceived-report');
 if(ticket!==appContext.viewNo)return;
 const total=(title,row)=>`<article class="item-card"><strong>${appContext.esc(title)}</strong><p>${row.items} поз. · ${appContext.format(row.total)} шт.</p></article>`;
 appContext.layout(`<a class="btn" href="#r/${id}">К ревизии</a>
 <section class="panel section" id="rvUnreceivedReport"><div class="row between"><h1>Неучтённый товар</h1><a class="btn primary" href="/api/revisions/${id}/unreceived-excel">Скачать Excel</a></div>
 <p>${appContext.esc(report.name)} · ${appContext.esc(report.warehouse)}</p>
 ${total('Всего',report.total)}
 <div class="rv-report-money"><span>Вид цены: <strong>${appContext.esc(report.priceTypeName||'Не выбран')}</strong></span><strong>Общая сумма: ${appContext.esc(appContext.rub(report.amount==null?null:Number(report.amount)))}</strong></div>
 <h2>По основаниям</h2><div class="report-summary">${report.byReason.map(x=>total(x.reason,x)).join('')}</div>
 <h2>По статусам</h2><div class="report-summary">${report.byStatus.map(x=>total(x.status,x)).join('')}</div>
 <h2>Позиции</h2>${report.rows.length?`<div class="summary-scroll"><table class="unreceived-table">
  <thead><tr><th>Номенклатура</th><th>Характеристика</th><th>Откуда</th><th>Статус</th><th>Количество</th><th>Цена</th><th>Сумма</th></tr></thead>
  <tbody>${report.rows.map(row=>`<tr><td>${appContext.esc(row.name)}</td><td>${appContext.esc(row.variant)}</td><td>${appContext.esc(row.reason)}</td><td>${appContext.esc(row.status)}</td><td>${appContext.format(row.total)}</td><td>${appContext.esc(appContext.rub(row.cents))}</td><td>${appContext.esc(appContext.rub(row.amount==null?null:Number(row.amount)))}</td></tr>`).join('')}</tbody></table></div>`:'<p>Позиций нет.</p>'}</section>`);
}

const floatingCalcMarkup=()=>`<button type="button" id="calcOpen" class="rv-floating-calc" aria-label="Калькулятор" title="Калькулятор"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2.5" width="14" height="19" rx="2"/><path d="M8 6h8v3H8zM8 13h1m6 0h1m-8 4h1m6 0h1"/></svg></button>`;

function stockForm(id,stock,group){
 appContext.layout(`<a class="btn" id="stock-back" href="#r/${id}">К ревизии</a>${!group?floatingCalcMarkup():''}<section class="panel"><h1>Неучтённый товар</h1>
 ${group?`<p>Участок №${group.number} · ${appContext.slots[group.stage]}</p>`:'<p>Можно отправить пустой бланк, если таких позиций нет.</p>'}
 <form id="stockForm"><div id="stockRows"></div><div class="row actions">
 ${group?.stage==='arb'?'':'<button type="button" id="stockAdd">＋</button>'}
 <button class="primary" type="submit">Сдать бланк</button></div><p id="stockDraftStatus" role="status"></p></form></section>`,{isolated:!group});
 if(appContext.$('calcOpen'))appContext.$('calcOpen').onclick=e=>appContext.openCalculator(e.currentTarget);
 document.getElementById('stock-back').onclick=e=>{e.preventDefault();appContext.view();};
 const f=document.getElementById('stockForm'), holder=document.getElementById('stockRows'),notice=appContext.$('stockDraftStatus');
 const storage=name=>{try{return window[name];}catch{return null;}};
 const draft=revisionDraftStore('cactus-stock-draft:'+appContext.user.id+':'+id+':'+(group?group.stage+':'+group.number:'personal'),[storage('localStorage'),storage('sessionStorage')],crypto.randomUUID());
 const itemKey=x=>JSON.stringify([x.name,x.variant,x.reason,x.status].map(v=>String(v??'').trim().toLocaleLowerCase('ru')));
 const signature=JSON.stringify((group?.items||[]).map(itemKey));
 const readRows=()=>[...holder.children].map(row=>Object.fromEntries([...row.querySelectorAll('input,select')].map(el=>[el.name,el.value])));
 const preserve=()=>{const result=draft.write({data:{counts:{},extras:readRows(),version:signature}});notice.textContent=result==='durable'?'':result==='session'?'Ввод сохранён до закрытия вкладки.':'Не удалось сохранить ввод на устройстве. Не закрывай вкладку.';};

 const opts=(list,value)=>'<option value="">Выбери</option>'+list.map(x=>`<option value="${appContext.esc(x)}" ${x===value?'selected':''}>${appContext.esc(x)}</option>`).join('');
 const append=(item,locked)=>{
  const row=document.createElement('div');row.className='item-card actions';
  row.innerHTML=`<div class="stock-row"><label class="lab">Номенклатура<input name="name" value="${appContext.esc(item.name)}" required ${locked?'readonly':''}></label>
  <label class="lab">Характеристика<input name="variant" value="${appContext.esc(item.variant)}" ${locked?'readonly':''}></label>
  <label class="lab">Кол-во<input name="qty" type="text" inputmode="decimal" required maxlength="80" value="${appContext.esc(item.qty??'')}"></label>
  <label class="lab">Откуда товар<select name="reason" required ${locked?'disabled':''}>${opts(stock.config.reasons,item.reason)}</select></label>
  <label class="lab">Статус<select name="status" required ${locked?'disabled':''}>${opts(stock.config.statuses,item.status)}</select></label>
  ${locked?'':'<button type="button" aria-label="Убрать позицию">Убрать</button>'}</div>
  ${item.counts?`<p>${item.counts.map((q,i)=>appContext.esc(stock.participants[i])+': '+appContext.format(q)).join(' · ')}${item.checked!=null?' · Проверка: '+appContext.format(item.checked):''}</p>`:''}`;
  const remove=row.querySelector('button');if(remove)remove.onclick=()=>{row.remove();preserve();};
  holder.append(row);
 };
 if(group)for(const item of group.items)append(item,true);
 const add=document.getElementById('stockAdd');if(add)add.onclick=()=>{append({},false);preserve();};
 f.addEventListener('input',preserve);f.addEventListener('change',preserve);
 const pending=draft.list();
 const recover=pending.find(x=>x.value.data.version===signature);
 if(recover){const stored=recover.value.data;holder.replaceChildren();const lockedKeys=new Set((group?.items||[]).map(itemKey));if(group)for(const item of group.items)append({...item,qty:stored.extras.find(x=>itemKey(x)===itemKey(item))?.qty||''},true);if(group?.stage!=='arb')for(const x of stored.extras.filter(x=>!lockedKeys.has(itemKey(x))))append(x,false);draft.adopt(recover);notice.textContent='Незавершённый ввод восстановлен.';}
 f.onsubmit=appContext.run(f.querySelector('[type=submit]'),async()=>{
  const rows=readRows();preserve();f.inert=true;
  try{await appContext.api('/revisions/'+id+(group?'/stock-control':'/stock'),{rows,number:group?.number,stage:group?.stage});draft.clear();await appContext.view();}finally{f.inert=false;}
 });
}

async function form(id,ticket,query=new URLSearchParams()){
 const round=query.get('round');
 const f=await appContext.api('/sections/'+id+(round?'?'+new URLSearchParams({round}):''));if(ticket!==appContext.viewNo)return;
 const draftKey='cactus-revision-draft:'+appContext.user.id+':'+id+':'+f.slot;
 const storage=name=>{try{return window[name];}catch{return null;}};
 const draftStore=revisionDraftStore(draftKey,[storage('localStorage'),storage('sessionStorage')],crypto.randomUUID());
 const persisted=f.draft||f.saved||{counts:{},extras:[]};
 const historical=f.canWrite?draftStore.list():[];
 const recovered=historical[0];
 const buffered=recovered?.value;
 const automatic=!!buffered&&recoverAutomatically(buffered,f)&&historical.every(x=>JSON.stringify(x.value.data)===JSON.stringify(buffered.data));
 if(automatic)draftStore.adopt(recovered);
 const cached=automatic?{
  counts:Object.fromEntries(Object.entries(buffered.data.counts).map(([key,raw])=>[key,{raw}])),
  extras:buffered.data.extras.map(item=>({...item,raw:item.qty}))
 }:persisted;
 const back=new URLSearchParams();
 if(query.has('crew')&&f.assigned)back.set('crew',f.assigned);
 if(query.has('crew')||query.has('status'))back.set('round',f.slot);
 if(query.has('status'))back.set('status',query.get('status'));
 if(query.has('page'))back.set('page',query.get('page'));
 const returnTo=query.get('from')==='cabinet'?'revisionCabinet':round||query.get('from')==='worksheets'?'worksheets/'+f.revision_id+(back.size?'?'+back:''):
   query.get('from')==='cabinet'||appContext.user.role==='employee'?'revisionCabinet':f.slot==='arb'?'revisions/arb':['check','stock-check','stock-arb'].includes(f.slot)||query.get('from')==='control'?'revisions':'revisionCabinet';
 appContext.layout(`<div class="row between"><a class="btn" href="#${appContext.esc(returnTo)}">${query.get('from')!=='cabinet'&&(round||query.get('from')==='worksheets')?'К списку ведомостей':'К кабинету ревизий'}</a>${f.canWrite&&returnTo==='revisionCabinet'?floatingCalcMarkup():''}</div><section class="panel rv-sheet"><div class="row between"><div><small>${appContext.esc(f.slot==='first'?'Первый круг':f.slot==='second'?'Второй круг':appContext.slots[f.slot]||'Ревизия')}</small><h1>Участок №${f.number}</h1>${f.revision_name?'<p>'+appContext.esc(f.revision_name)+'</p>':''}</div>${appContext.flag(f.stage)}</div><dl class="rv-sheet-context"><div><dt>Исполнитель</dt><dd>${appContext.esc(f.executor_name||'Не назначен')}</dd></div><div><dt>Бригада</dt><dd>${f.crew?'№'+f.crew:'Вне нумерации бригад'}</dd></div><div><dt>Участок / лист</dt><dd>№${f.number}</dd></div><div><dt>Склад / группа</dt><dd>${appContext.esc(f.group_name||'Не указан')}</dd></div></dl>
 <div id="rvSheetBreak" class="rv-break-strip" data-paused="true" ${f.timing?.pausedAt?'':'hidden'}><strong>Объявлен перерыв. Черновики сохраняются, сдача после возобновления.</strong></div><form id="count" class="rv-count"><div class="items">${f.items.map(x=>{const difference=x.first!=null&&x.second!=null&&(x.first!==x.second||x.expected!=null&&(x.first!==x.expected||x.second!==x.expected));return `<label class="${difference?'rv-count-difference':''}"><span><strong>${appContext.esc(x.name)}</strong><small>${appContext.esc([x.outside?'Вне списка':x.sku,x.variant].filter(Boolean).join(' · '))}</small>${x.address?`<small class="rv-location">Адрес: ${appContext.esc(x.address)}</small>`:''}${x.expected!=null?`<small>Учёт: ${appContext.format(x.expected)} · Бригада 1: ${appContext.format(x.first)} · Бригада 2: ${appContext.format(x.second)}${f.slot==='arb'?' · Проверка: '+appContext.format(x.checked):''}</small>`:''}</span>
 <input name="${x.id}" data-count type="text" inputmode="decimal" enterkeyhint="next" aria-label="Количество: ${appContext.esc(x.name)}" maxlength="80" autocomplete="off" value="${appContext.esc(cached.counts[x.id]?.raw)}" ${f.canWrite?'required':'readonly'}></label>`;}).join('')}</div>
 ${f.canWrite?`<div id="rvCountProgress" class="rv-count-progress" aria-live="polite"></div><div id="extras"></div><div class="row actions">${f.slot==='arb'?'':'<button type="button" id="addExtra">＋ Позиции нет в списке</button>'}<button type="submit" class="primary">Сдать ведомость</button></div><div id="status" class="notice" role="status"></div><button type="button" id="rvDraftReview" hidden>Восстановить ввод</button>`:`<p>${f.waiting?'Ведомость откроется после предыдущего этапа.':f.saved?'Ведомость сдана.':'Ведомость ещё не сдана.'}</p>${cached.extras.length?`<h2>Вне списка</h2>${cached.extras.map(x=>`<p>${appContext.esc([x.name,x.variant,x.address].filter(Boolean).join(' · '))} · ${appContext.esc(x.raw)}</p>`).join('')}`:''}`}</form></section>`,{isolated:returnTo==='revisionCabinet'});
 if(!f.canWrite)return;
 if(appContext.$('calcOpen'))appContext.$('calcOpen').onclick=e=>appContext.openCalculator(e.currentTarget);
 const el=document.getElementById('count'), extras=document.getElementById('extras'), status=document.getElementById('status');
 const append=x=>{const row=document.createElement('div');row.className='extras-row';row.innerHTML=`<input aria-label="Номенклатура" placeholder="Номенклатура" value="${appContext.esc(x.name)}"><input aria-label="Характеристика" placeholder="Характеристика" value="${appContext.esc(x.variant)}">${f.addressEnabled?`<input aria-label="Адрес" placeholder="Адрес ячейки" value="${appContext.esc(x.address)}">`:''}<input type="text" inputmode="decimal" aria-label="Количество" placeholder="Кол-во" value="${appContext.esc(x.raw)}" maxlength="80"><button type="button" aria-label="Убрать позицию">Убрать</button>`;row.querySelector('button').onclick=()=>{row.remove();queueSave();};extras.append(row);};
 for(const x of cached.extras)append(x);
 if(appContext.$('addExtra'))appContext.$('addExtra').onclick=()=>{if(extras.children.length>=30){status.textContent='До 30 дополнительных позиций на ведомость.';return;}append({});queueSave();};
 let lastCursor=f.draft?.cursor||null;
 const data=()=>{const active=document.activeElement;if(active?.matches?.('[data-count]')&&el.contains(active))lastCursor=active.name;return {slot:f.slot,version:f.version,draftToken:token,cursor:lastCursor,counts:Object.fromEntries([...el.querySelectorAll('[data-count]')].map(x=>[x.name,x.value])),
 extras:[...extras.children].map(row=>{const values=[...row.querySelectorAll('input')].map(x=>x.value);return{name:values[0],variant:values[1],...(f.addressEnabled?{address:values[2]}:{}),qty:values.at(-1)};}).filter(x=>x.name.trim()||x.variant.trim()||x.address?.trim()||x.qty.trim())};}
 let timer,retryTimer,saving=null,revision=0,synchronized=0,token=f.draftToken??null;
 let unresolved=Boolean(buffered&&!automatic),posting=false,sentData=null,failures=0,storageState='durable';
 const review=appContext.$('rvDraftReview'),progress=appContext.$('rvCountProgress');
 const employeeId=appContext.user.id;
 const active=()=>ticket===appContext.viewNo&&appContext.user?.id===employeeId;
 const updateProgress=()=>{
   const values=[...el.querySelectorAll('[data-count]')];
   const entered=values.filter(x=>x.value.trim()).length;
   progress.textContent=`Заполнено ${entered} из ${values.length} · осталось ${values.length-entered}`;
 };
 function say(message){status.textContent=message;}
 function record(force=false){
   const value=data();
   if(!unresolved||force)storageState=draftStore.write({token,data:value,sent:sentData});
   return value;
 }
 function localMessage(){return storageState==='durable'?'Ввод сохранён на устройстве.':storageState==='session'?'Ввод сохранён только до закрытия вкладки.':'Не удалось сохранить на устройстве. Не закрывай вкладку.';}
 function retry(){
   clearTimeout(retryTimer);
   if(!active()||unresolved||posting||navigator.onLine===false)return;
   retryTimer=setTimeout(flush,Math.min(30000,1500*2**Math.min(failures,5)));
 }
 async function saveDraft(){
   clearTimeout(timer);clearTimeout(retryTimer);
   if(appContext.user?.id!==employeeId||posting||unresolved||revision===synchronized)return;
   if(saving)await saving;
   if(appContext.user?.id!==employeeId||posting||unresolved||revision===synchronized)return;
   const pending=data(),sent=revision;
   sentData=pending;record();
   const request=appContext.api('/sections/'+id+'/draft',pending);
   saving=request;
   try{
     const result=await request;
     token=result.draftToken??null;synchronized=sent;sentData=null;failures=0;
     if(sent===revision){draftStore.clear();say('Ввод сохранён на сервере.');}
     else{record();if(active())timer=setTimeout(flush,100);}
   }catch(e){
     failures++;
     if(e.status===409||/Черновик изменён|этап изменились|уже сдана/.test(e.message||'')){
       record();unresolved=true;review.hidden=false;say('Ведомость изменена в другом окне. '+localMessage()+' Восстанови ввод.');
     }else if(e.status>=400&&e.status<500&&e.status!==429){say(localMessage()+' '+e.message);}else{say(localMessage()+' '+(navigator.onLine===false?'Нет сети. Отправим после подключения.':'Не удалось отправить. Повторим автоматически.'));retry();}
     throw e;
   }finally{if(saving===request)saving=null;}
 }
 function flush(){saveDraft().catch(()=>{});}
 function queueSave(){
   revision++;updateProgress();
   // Changes on the visible form are also preserved while resolving a conflict.
   record(true);clearTimeout(timer);clearTimeout(retryTimer);
   if(unresolved){say('Ведомость изменена в другом окне. '+localMessage());return;}
   if(navigator.onLine===false){say(localMessage()+' Нет сети.');return;}
   say('Сохраняем…');timer=setTimeout(flush,600);
 }
 async function compare(){
   const fresh=await appContext.api('/sections/'+id);
   if(!active())return;
   if(!fresh.canWrite||fresh.version!==f.version){say('Назначение или этап изменились. Локальные значения сохранены, но редактирование недоступно.');}
   const records=draftStore.list();
   if(!records.length){say('Локальных черновиков нет. Обнови ведомость.');return;}
   const dialog=document.createElement('dialog');dialog.className='panel workspace-dialog rv-draft-dialog';
   const title=document.createElement('h2');title.textContent='Восстановление ввода';dialog.append(title);
   const help=document.createElement('p');help.textContent='Выбери локальную версию. Значения сервера не заменяются без твоего решения.';dialog.append(help);
   const select=document.createElement('select');select.setAttribute('aria-label','Локальная версия');records.forEach((r,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent='Версия '+(i+1)+(r.value.at?' · '+new Date(r.value.at).toLocaleString('ru-RU'):'');select.append(option);});dialog.append(select);
   const list=document.createElement('div');list.className='rv-draft-diff';dialog.append(list);
   const latest=fresh.draft||fresh.saved||{counts:{},extras:[]};
   function display(){
     list.replaceChildren();const prior=records[Number(select.value)].value.data;
     for(const item of fresh.items){const a=latest.counts[item.id]?.raw||'',b=prior.counts[item.id]||'';if(a===b)continue;const row=document.createElement('p');row.textContent=`${item.name}${item.address?' · '+item.address:''}: сервер «${a||'пусто'}» / локально «${b||'пусто'}»`;list.append(row);}
     for(const [label,items] of [['Сервер, вне списка',latest.extras],['Локально, вне списка',prior.extras]])for(const x of items){const row=document.createElement('p');row.textContent=label+': '+[x.name,x.variant,x.address,x.raw??x.qty].filter(Boolean).join(' · ');list.append(row);}
     if(!list.childElementCount)list.textContent='Различий нет.';
   }
   select.onchange=display;display();
   const actions=document.createElement('div');actions.className='row actions';dialog.append(actions);
   const button=(label,fn,disabled=false)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=disabled;b.onclick=fn;actions.append(b);};
   const canApply=fresh.canWrite&&fresh.version===f.version;
   function resolve(mode){
     const chosen=records[Number(select.value)],prior=chosen.value.data;
     for(const input of el.querySelectorAll('[data-count]')){const a=latest.counts[input.name]?.raw||'',b=prior.counts[input.name]||'';input.value=mode==='local'?b:mode==='merge'?a||b:a;}
     extras.replaceChildren();const chosenExtras=mode==='local'?prior.extras.map(x=>({...x,raw:x.qty})):latest.extras;
     for(const x of chosenExtras)append(x);
     if(mode==='merge')for(const x of prior.extras)if(!data().extras.some(y=>y.name===x.name&&y.variant===x.variant&&y.address===x.address))append({...x,raw:x.qty});
     token=fresh.draftToken??null;sentData=null;unresolved=false;draftStore.adopt(chosen);review.hidden=true;dialog.close();queueSave();
   }
   button('Оставить серверные',()=>resolve('server'),!canApply);
   button('Заполнить пустые поля',()=>resolve('merge'),!canApply);
   button('Использовать локальную версию',()=>resolve('local'),!canApply);
   button('Закрыть',()=>dialog.close());
   document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
 }
 review.onclick=()=>compare().catch(e=>say(e.message));
 if(unresolved){review.hidden=false;say('Есть незавершённый ввод с другого устройства или вкладки. Восстанови нужные значения.');}
 else if(historical.length===0)say('Ввод сохраняется автоматически.');
 updateProgress();
 const countInputs=()=>[...el.querySelectorAll('[data-count]')];
 const normalizeCount=input=>{if(!input.value.trim())return;const result=appContext.arithmetic(input.value),n=result?.scaled(3);if(n!=null&&n>=0&&/[+−×÷*/-]/.test(input.value)){input.value=String(n/1000);queueSave();}};
 // Native inputs: a single tap or click opens editing. Never lock the fields for selection.
 el.addEventListener('focusout',event=>{if(event.target.matches('[data-count]'))normalizeCount(event.target);});
 el.addEventListener('keydown',event=>{
   if(event.key!=='Enter'||event.isComposing||!event.target.matches('[data-count]'))return;
   event.preventDefault();normalizeCount(event.target);
   const fields=countInputs(),next=fields[fields.indexOf(event.target)+1];
   if(next)next.focus();else event.target.blur();
 });
 el.oninput=queueSave;
 if(automatic)queueSave();
 const breakNotice=appContext.$('rvSheetBreak');
 const breakWatch=watchRefresh(async()=>{const t=await appContext.api('/revisions/'+f.revision_id+'/pause');if(active()&&breakNotice)breakNotice.hidden=!t.pausedAt;},{interval:30000,alive:active,acceptPush:k=>k==='notification'});
 const flushVisible=()=>{if(active()){if(revision!==synchronized&&!unresolved)record();flush();}};
 document.addEventListener('visibilitychange',flushVisible);
 window.addEventListener('online',flushVisible);window.addEventListener('pagehide',flushVisible);
 const offline=()=>{if(active()&&revision!==synchronized){record();say(localMessage()+' Нет сети.');}};window.addEventListener('offline',offline);
 window.addEventListener('hashchange',()=>{
   breakWatch.dispose();document.removeEventListener('visibilitychange',flushVisible);window.removeEventListener('online',flushVisible);window.removeEventListener('offline',offline);window.removeEventListener('pagehide',flushVisible);clearTimeout(retryTimer);flush();
 },{once:true});
 el.onsubmit=appContext.run(el.querySelector('[type=submit]'),async()=>{
   if(unresolved)throw Error('Ведомость изменена в другом окне. Восстанови ввод.');
   const missing=countInputs().find(x=>!x.value.trim());if(missing){missing.focus();throw Error('Заполни количество во всех позициях.');}
   if(!confirm('Сдать ведомость?'))return;
   posting=true;el.inert=true;clearTimeout(timer);clearTimeout(retryTimer);
   try{
     if(saving)try{await saving;}catch(e){if(unresolved)throw e;}
     if(unresolved)throw Error('Ведомость изменена в другом окне. Восстанови ввод.');
     await appContext.api('/sections/'+id+'/submit',record());appContext.haptic([16,30,16]);
     synchronized=revision;draftStore.clear();location.hash=returnTo;
   }catch(e){if(/Объявлен перерыв/.test(e.message||'')){if(breakNotice)breakNotice.hidden=false;say('Перерыв. '+localMessage());}else if(e.status===409||/Черновик изменён/.test(e.message||'')){unresolved=true;review.hidden=false;say('Ведомость изменена в другом окне. '+localMessage());}else say(localMessage());throw e;}finally{posting=false;el.inert=false;}
 });
}
return {revisionsView, cabinetEmpty, cabinetHeading, cabPager, cabPageBind, controlCabinetView, revisionCabinetView, newRevision, revisionPreparation, archiveLabels, revisionArchive, revision, rvResultHeaders, rvResultRow, rvStaffHeaders, rvStaffRow, nativeMonitor, revisionProgressView, worksheetsView, arbitrationView, stockMarkup, unreceivedView, stockForm, form};
}
