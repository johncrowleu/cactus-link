import {aiChatView,aiPersonalView} from './views/ai-chat.mjs?v=26.12.65';
import {aiSettingsView} from './views/ai-settings.mjs?v=26.12.65';
import {companyCoursesView} from './views/company-courses.mjs?v=26.12.65';
import {warehouseSpaceView} from './views/warehouse-space.mjs?v=26.12.65';
import {bindCompactNavigation} from './compact-navigation.mjs?v=26.12.20';
import {revisionTabs} from './revision-tabs.mjs?v=26.12.20';
import {applyGraphics} from './hd-graphics.mjs?v=26.12.65';
import {transportView} from './views/transport.mjs?v=26.12.65';
import {passkeysAvailable,createPasskey,loginPasskey} from './passkeys.mjs?v=26.12.20';
import {revisionAnalyticsView,revisionPricesView,revisionStockView} from './views/revision-analytics.mjs?v=26.12.20';
import {announcementsView} from './views/announcements.mjs?v=26.12.20';
import {createNavigation,routeKey,routeLabel,parentRoute} from './navigation.mjs?v=26.12.65';
import {providers as integrationProviders,integrationIcon,credentialFields,centerMarkup,cabinetMarkup,historyMarkup,resultMarkup,keysMarkup} from './views/integrations.mjs?v=26.11.36';
import {analyticsControls,analyticsMarkup,analyticsCSV,previousMonth} from './views/analytics.mjs?v=26.11.04';
import {noticeCategories,noticeStates,noticeMarkup,noticeRows,noticeDate} from './views/notifications.mjs?v=0.3.5';
import {homeMarkup} from './views/home.mjs?v=26.11.36';
import {guideSteps,guideWelcome,guideHelp,createGuide} from './onboarding.mjs?v=0.2.5';
import {createRevisionsViews} from './views/revisions.mjs?v=26.12.65';
import {createTasksViews} from './views/tasks.mjs?v=26.12.20';
import {createAccountingViews} from './views/accounting.mjs?v=26.12.20';
import {createMessengerViews} from './views/messenger.mjs?v=26.12.20';
import {createAdministrationViews} from './views/administration.mjs?v=26.12.65';
import {createDocumentsViews} from './views/documents.mjs?v=26.12.20';
import {createHrWorkflowViews} from './views/hr-workflow.mjs?v=26.12.20';
import {createEducationViews} from './views/education.mjs?v=0.1.5';
import {createReportsViews} from './views/reports.mjs?v=26.11.36';
import {pickerMarkup,bindPeoplePickers,picked} from './people-picker.mjs?v=26.12.20';
import {preparationUI} from './revision-native.mjs?v=26.12.20';
import {arithmetic} from './arithmetic.mjs?v=24.12';
import {wireMentions,mentionHtml,plainMentions} from './discussion.mjs?v=24.11';
import {installMonths} from './month-picker.mjs';
import {coreStages,stagesFor,stageOf,sortTasks} from './task-workflow.mjs';
import {modeLabels,metricLabels,motivationHeader,motivationRows,motivationImport,metricInfo,metricResultInfo} from './payroll-config.mjs?v=26.11.36';
import {installDateControls} from './date-controls.mjs?v=26.12.20';
import {installControls} from './ui-controls.mjs?v=26.11.36';
import {installMobileUI} from './mobile-ui.mjs?v=26.12.20';
import {watchRefresh,refreshIntervals} from './network-refresh.mjs?v=26.12.20';
import {installPrimitives} from './ui-primitives.mjs?v=26.11.36';
import {createWorkspaceBrowser} from './workspace-browser.mjs?v=26.12.65';
import {createSplitController,embeddedWorkspace,memoryStorage} from './workspace-split.mjs?v=26.12.65';

const $=id=>document.getElementById(id);
function signedPayNumber(value){if(value===''||value==null)return 0;const text=String(value).trim(),negative=/^[-−–]/.test(text),r=arithmetic(negative?text.slice(1):text);if(!r)throw Error('Проверь арифметическое выражение: '+value);return negative?-r.value:r.value;}
function payNumber(value){const result=signedPayNumber(value);if(result<0)throw Error('Проверь арифметическое выражение: '+value);return result;}
document.addEventListener('focusout',e=>{if(!e.target.matches('[data-arithmetic]')||!e.target.value.trim())return;try{const parse=e.target.matches('[data-signed-arithmetic]')?signedPayNumber:payNumber;e.target.value=String(parse(e.target.value));e.target.setCustomValidity('');}catch{e.target.setCustomValidity('Некорректное выражение.');}});document.addEventListener('input',e=>{if(e.target.matches('[data-arithmetic]'))e.target.setCustomValidity('');});
// Measure the actual sticky header, including the mobile search row and safe area.
const workspaceHeader=document.querySelector('body > header');
function syncWorkspaceHeader(){document.documentElement.style.setProperty('--workspace-header-height',`${Math.ceil(workspaceHeader.getBoundingClientRect().height)}px`);}
if(workspaceHeader){syncWorkspaceHeader();if(typeof ResizeObserver==='function')new ResizeObserver(syncWorkspaceHeader).observe(workspaceHeader);window.addEventListener('resize',syncWorkspaceHeader,{passive:true});}
const root=document.getElementById('root'), actor=document.getElementById('actor'), logout=document.getElementById('logout');
const test=document.body.dataset.mode==='test';
const passwordMin=4;
let user=null, snapshot=null, topProfile=null, viewNo=0, themeQueue=Promise.resolve(),accountingMonth=null;
let integrationLinks=[],integrationAttempts=new Map();
const navigation=createNavigation();let restoreScroll=null;
const isEmbeddedWorkspace=embeddedWorkspace();
if(isEmbeddedWorkspace)document.documentElement.dataset.workspaceEmbedded='1';
const workspaceLabel=route=>{const key=routeKey(route);if(key==='messages'||key==='groups')return 'Чат';if(key==='tasks'||key==='project'||key==='flow')return 'Задачи';if(['r','s','revisions','revisionCabinet'].includes(key))return 'Ревизия';try{return routeLabel(route,choices().map(([id])=>id));}catch{return 'Раздел';}};
const workspaceBrowser=createWorkspaceBrowser({
 label:workspaceLabel,allowSplit:!isEmbeddedWorkspace,storage:isEmbeddedWorkspace?memoryStorage():null,
 navigate:route=>{closeTop();if(location.hash===route)void view();else location.hash=route;},
 onChange:()=>renderWorkspaceTabs(),focusSplit:()=>splitController.focus(),requestClose:id=>splitController.requestClose(id),requestSplit:(id,side)=>splitController.request(id,side)
});
const splitController=createSplitController({model:workspaceBrowser,renderTabs:renderWorkspaceTabs,label:workspaceLabel,embedded:isEmbeddedWorkspace,beforeMove:async(id,state)=>{
 if(id!==state.active)return true;
 // A live form cannot be reparented into another document. Let normal draft and
 // write guards settle before moving the currently displayed route.
 if(hasPayrollDraft()||hasTimeRecovery()){alert('Сначала сохрани изменения в расчёте или табеле, затем перенеси вкладку.');return false;}
 if(!await waitForTimesheetWrites())return false;
 if(hasTimeRecovery())return false;
 return true;
}});
if(isEmbeddedWorkspace){
 window.cactusPaneCanClose=async()=>confirmPayrollNavigation(null)&&await waitForTimesheetWrites()&&(!hasTimeRecovery()||confirm('Есть неподтверждённые записи табеля. Закрыть второе окно?'));
 window.addEventListener('storage',e=>{if(['cactus-look','cactus-graphics','cactus-motion'].includes(e.key)){
  if(e.key==='cactus-look'&&themes.includes(e.newValue))document.documentElement.dataset.theme=e.newValue;
  if(e.key==='cactus-graphics')document.documentElement.dataset.graphics=e.newValue==='hd'?'hd':'standard';
  if(e.key==='cactus-motion')document.documentElement.dataset.motion=e.newValue==='off'?'off':'on';
 }});
}
function openWorkspaceTab(route){workspaceBrowser.open(route?.startsWith('#')?route:'#'+route);}
function renderWorkspaceTabs(){const host=$('workspaceTabsHost');if(!host)return;if(isEmbeddedWorkspace){host.hidden=true;return;}const previous=host.querySelector('.workspace-browser-tabs')?.scrollLeft||0;host.innerHTML=workspaceBrowser.markup(esc);host.hidden=!user||!host.firstElementChild;workspaceBrowser.bind(host);const list=host.querySelector('.workspace-browser-tabs');if(list)list.scrollLeft=previous;splitController.render();}
let chatUnread=0,navSignature='',avatarSignature='',initialInbox=null;
let sessionGen=0,sessionAbort=new AbortController(),pendingReads=new Map(),writeEpoch=0;
const POCKET_CALC_KEY='crm_pocket_calc_v1';
const PocketCalc={input:'',previous:'',result:null,error:'',done:false};
let pocketTrigger=null,pocketStorageKey=null;
function resetSession(){hrWorkflowDispose?.();navigation.reset();workspaceBrowser.start(null);splitController.destroy();renderWorkspaceTabs();restoreScroll=null;integrationLinks=[];integrationAttempts.clear();initialInbox=null;navSignature='';avatarSignature='';guide.reset();guidePending=null;guideSaving=false;if($('searchDialog'))$('searchDialog').hidden=true;if($('searchInput')){$('searchInput').value='';$('searchInput').setAttribute('aria-expanded','false');}if($('searchResults'))$('searchResults').replaceChildren();$('globalSearch')?.classList.remove('search-active');disconnectChat?.();disconnectChat=null;clearChatDrafts();clearTaskState();chatUnread=0;accountingMonth=null;tasksTab='list';taskContainer=null;taskSort='due';topProfile=null;stopAlerts();sessionGen++;sessionAbort.abort();sessionAbort=new AbortController();pendingReads.clear();viewNo++;themeQueue=Promise.resolve();clearPayrollSession();
 if(documentUrl){URL.revokeObjectURL(documentUrl);documentUrl=null;}
 savePocketCalc();pocketStorageKey=null;Object.assign(PocketCalc,{input:'',previous:'',result:null,error:'',done:false});showPocketCalc();pocketTrigger=null;
 for(const d of document.querySelectorAll('dialog')){
   d.returnValue='';if(d.id==='sectionMenu'||d.id==='calcModal'){if(d.open)d.close();}else{d.onclose=null;d.remove();}
 }
}
// Other tabs share the authentication cookie, but never share pending UI actions.
const sessionSignalKey='cactus-session-change';
function announceSessionChange(){try{localStorage.setItem(sessionSignalKey,crypto.randomUUID());}catch{}}
function endLocalSession(){resetSession();snapshot=null;setUser(null);root.removeAttribute('aria-busy');login();}
window.addEventListener('storage',e=>{if(e.key===sessionSignalKey&&user)endLocalSession();});
function assertSession(g){if(g!==sessionGen)throw new DOMException('Сессия изменилась','AbortError');}
const themes=['night','mint','ocean','dusk','glass'];
const themeLabels=[['night','Dark Cactus'],['mint','Cactus Light'],['ocean','Star Blue'],['dusk','Deep Blue'],['glass','Cactus Glass']];
let themeCurrent=document.documentElement.dataset.theme;
let soundsEnabled=true;
let motionEnabled=true;try{motionEnabled=localStorage.getItem('cactus-motion')!=='off';}catch{}
document.documentElement.dataset.motion=motionEnabled?'on':'off';
try{soundsEnabled=localStorage.getItem('cactus-motion-sound')!=='off';}catch{}
function applyTheme(theme) {
 if(!themes.includes(theme))return;
 themeCurrent=theme;document.documentElement.dataset.theme=theme;
 const menu=document.getElementById('theme');if(menu)menu.value=theme;
 try{localStorage.setItem('cactus-look',theme);}catch{}
}
function appearanceSettings(){return `<section class="panel section appearance-panel"><div><h2>Оформление</h2></div><div class="appearance-grid appearance-grid-single"><label class="lab">Тема<select id="theme">${options(themeLabels,themeCurrent)}</select></label></div><label class="sound-setting"><input type="checkbox" id="motionSound" ${soundsEnabled?'checked':''}> Звуки интерфейса</label><label class="sound-setting"><input type="checkbox" id="motionEnabled" ${motionEnabled?'checked':''}> Анимации интерфейса</label><label class="hd-setting"><span><strong>Режим HD</strong><small>Живые переливы и пульсация · включите «Анимации интерфейса»</small></span><input type="checkbox" id="graphicsHD" role="switch" ${document.documentElement.dataset.graphics==='hd'?'checked':''}></label></section>`;}
// Theme changes must not capture a top-layer select in a view-transition snapshot.
function animateAppearance(update){update();}
function bindAppearance(){
 const hd=document.getElementById('graphicsHD');if(hd)hd.onchange=()=>applyGraphics(hd.checked,hd);
 const themeMenu=document.getElementById('theme'),sound=document.getElementById('motionSound');
 if(themeMenu)themeMenu.onchange=()=>{
   const selected=themeMenu.value;animateAppearance(()=>applyTheme(selected));
   if(user){const g=sessionGen;themeQueue=themeQueue.catch(()=>{}).then(()=>{if(g===sessionGen)return api('/preferences',{theme:selected});}).catch(error);}
 };
 const motion=document.getElementById('motionEnabled');if(motion)motion.onchange=()=>{motionEnabled=motion.checked;document.documentElement.dataset.motion=motionEnabled?'on':'off';try{localStorage.setItem('cactus-motion',motionEnabled?'on':'off');}catch{}};
 if(sound)sound.onchange=()=>{soundsEnabled=sound.checked;try{localStorage.setItem('cactus-motion-sound',soundsEnabled?'on':'off');}catch{}};
}
let audioContext;
function actionSound(){
 if(!soundsEnabled)return;
 try{const A=window.AudioContext||window.webkitAudioContext;if(!A)return;audioContext??=new A();const play=()=>{const t=audioContext.currentTime,o=audioContext.createOscillator(),v=audioContext.createGain();o.type='sine';o.frequency.setValueAtTime(560,t);o.frequency.exponentialRampToValueAtTime(760,t+.055);v.gain.setValueAtTime(.023,t);v.gain.exponentialRampToValueAtTime(.0001,t+.085);o.connect(v);v.connect(audioContext.destination);o.start(t);o.stop(t+.09);};if(audioContext.state==='suspended')audioContext.resume().then(play).catch(()=>{});else play();}catch{}
}
document.addEventListener('click',e=>{const b=e.target.closest('button:not(:disabled),a.btn,a.action-tile,a.kpi,summary');if(b&&!b.closest('#calcModal'))actionSound();});
document.addEventListener('click',e=>{const a=e.target.closest('a[href^="#"]');if(!a||!user||(!e.ctrlKey&&!e.metaKey)||a.dataset.notify!==undefined)return;e.preventDefault();openWorkspaceTab(a.getAttribute('href'));});
document.addEventListener('auxclick',e=>{const a=e.target.closest('a[href^="#"]');if(e.button!==1||!a||!user||a.dataset.notify!==undefined)return;e.preventDefault();openWorkspaceTab(a.getAttribute('href'));});
const flags={draft:'Подготовка',active:'В работе',closed:'Завершена',count:'Подсчёт',check:'Проверка',arb:'Арбитраж',done:'Сдано'};
const slots={stock:'Неучтённый товар','stock-check':'Проверка неучтённого','stock-arb':'Арбитраж неучтённого',first:'Бригада 1',second:'Бригада 2',check:'Проверка',arb:'Арбитраж'};
const numericFormat=new Intl.NumberFormat('ru-RU');const format=n=>n==null?'—':numericFormat.format(n/1000);
const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const field=(label,attrs)=>`<label class="lab">${esc(label)}<input ${attrs}></label>`;
const flag=key=>`<span class="flag ${key}">${flags[key]||key}</span>`;
const navIcons={'accounts':'users','ai-personal':'settings','ai-chat':'ai','ai-demo':'ai','ai-settings':'settings',academy:'graduation','warehouse-space':'warehouse',transport:'truck','revision-reports':'chart',analytics:'list',backups:'settings',announcements:'list',accounting:'doc',reports:'doc',payroll:'doc','payroll-summary':'list','payroll-staff':'users',inventory:'list',library:'doc',timecalendar:'calendar',home:'home',revisions:'list',revisionCabinet:'check',hr:'calendar',timesheet:'calendar',vacation:'calendar','vacation-register':'calendar',summary:'list',salary:'doc',profile:'settings',directory:'users',departments:'users',notifications:'bell',documents:'doc',paperwork:'doc','document-templates':'doc',tasks:'check',events:'calendar',messages:'message',tests:'check',management:'settings',access:'users','login-locks':'users',roles:'users',hrarchive:'doc',audit:'list',maintenance:'settings',diagnostics:'settings',control:'settings',automation:'settings',mailings:'bell',testsAdmin:'check',settings:'settings'};
const navIcon=id=>id.startsWith('integration-')?`<span class="nav-icon integration-nav-icon" aria-hidden="true">${esc(integrationIcon(integrationLinks.find(x=>'integration-'+x.id===id)?.provider))}</span>`:`<svg class="nav-icon" aria-hidden="true"><use href="#i-${navIcons[id]||'more'}"/></svg>`;
const adminLinks=[['ai-settings','Управление ИИ'],['ai-demo','CACTUS AI — демо'],['control','CACTUS CONTROL'],['management','Управление'],['roles','Роли и должности'],['access','Доступ и права'],['accounts','Учётные записи'],['login-locks','Блокировки входа'],['hrarchive','Архив HR'],['sessions','Активные устройства'],['audit','Журнал действий'],['maintenance','Обслуживание'],['diagnostics','Диагностика'],['storage','Файловое хранилище'],['backups','Резервное копирование']];
const canScope=key=>user?.owner||!user?.policy||(user.policy.scopes[key]||'none')!=='none';
const canFeature=key=>user?.owner||!user?.policy||user.policy.switches[key]===true;
const paymentAccess=()=>canScope('payments.read')||canScope('payments.write');
const accountableAccess=()=>canScope('accountable.read')||canScope('accountable.write');
const monthClosingAccess=()=>canScope('payroll.manage')||canScope('time.write')||paymentAccess();
const accountingAccess=()=>monthClosingAccess()||accountableAccess();
const timeAccess=()=>canScope('time.read')||canScope('time.write')||canScope('payroll.manage');
const salaryAccess=()=>canScope('salary.read')||canScope('payroll.manage');
const selectAccess=(state,key)=>state.employees.filter(e=>!state.access||state.access[key].includes(e.id));
function choices(){return [['ai-chat','Чат с ИИ'],['ai-personal','Мой ИИ'],['home','Главная'],['notifications','Уведомления'],['announcements','Оповещения'],...(user.canTransport?[['transport','Транспорт']]:[]),['revisionCabinet','Кабинет ревизий'],...(user.role!=='employee'?[['warehouse-space','Конструктор склада']]:[]),...(user.role!=='employee'?[['revisions','Ревизии'],['revision-reports','Отчёты по ревизиям']]:[]),...(canScope('vacation.read')?[['vacation-register','Табель отпусков'],['vacation','Помесячный график']]:[]),...(timeAccess()&&!accountingAccess()?[['timesheet','Табель']]:[]),...(canScope('summary.read')?[['summary','Общая сводка']]:[]),...(salaryAccess()&&!accountingAccess()?[['salary','Зарплата']]:[]),...(accountingAccess()?[['accounting','Бухгалтерия']]:[]),...(user.canAnalytics?[['analytics','Аналитика']]:[]),...(canFeature('reports.read')?[['reports','Отчёты']]:[]),...(canFeature('library.read')?[['library','Библиотека документов']]:[]),...(user.canDirectory?[['directory','Сотрудники'],['departments','Отделы']]:[]),...(user.canDocs?[['paperwork','Документооборот'],['documents','Оформление документов']]:[]),...(user.canTasks?[['tasks','Задачи']]:[]),...(user.canEvents?[['events','События']]:[]),...(user.canChat?[['messages','Мессенджер']]:[]),['academy','Курсы компании'],...(user.canQuiz?[['tests','Тесты']]:[]),...(user.rootOwner?[['integrations','Интеграции'],...integrationLinks.map(x=>['integration-'+x.id,x.name])]:[]),...(!user.owner&&user.canManageAccess?[['access','Доступ и права']]:[]),...(!user.owner&&user.canManageAccounts?[['accounts','Учётные записи'],['login-locks','Блокировки входа']]:[]),...(user.owner?adminLinks.filter(([id])=>!['management','access','hrarchive','maintenance','diagnostics','storage'].includes(id)&&(!['backups','control'].includes(id)||user.rootOwner)):[])];}
function guideChoices(){const items=choices();if(accountingAccess()){for(const [id,label,allowed] of [['payroll','Расчёт',canScope('payroll.manage')],['payroll-staff','Сотрудники и мотивации',canScope('payroll.manage')],['payroll-summary','Свод',canScope('payroll.manage')],['timesheet','Табель',timeAccess()],['month-closing','Закрытие месяца',monthClosingAccess()],['payments','Выплаты',paymentAccess()],['salary','Личные начисления',salaryAccess()],['accountable','Подотчёт',accountableAccess()]])if(allowed&&!items.some(x=>x[0]===id))items.push([id,label]);}return items;}
function configureDesktopNav(desktop){
 const root=document.documentElement, toggle=document.getElementById('desktopNavToggle');
 let width=260,mode='full';try{const saved=JSON.parse(localStorage.getItem('cactus.desktopNav')||'null');if(saved){width=Math.max(200,Math.min(340,Number(saved.width)||260));if(['full','compact','hidden'].includes(saved.mode))mode=saved.mode;}}catch{}
 let closeFlyout=()=>{};
 const apply=(persist=true)=>{closeFlyout();if(mode!=='compact')desktop.querySelectorAll('summary[aria-expanded]').forEach(s=>s.removeAttribute('aria-expanded'));root.dataset.desktopNavMode=mode;root.style.setProperty('--desktop-nav-width',width+'px');toggle.setAttribute('aria-label',mode==='full'?'Свернуть меню':mode==='compact'?'Скрыть меню':'Развернуть меню');toggle.setAttribute('aria-expanded',String(mode==='full'));toggle.title=toggle.getAttribute('aria-label');toggle.textContent=mode==='full'?'‹':mode==='compact'?'«':'☰';if(persist)try{localStorage.setItem('cactus.desktopNav',JSON.stringify({mode,width}));}catch{}};
 toggle.onclick=()=>{mode=mode==='full'?'compact':mode==='compact'?'hidden':'full';apply();};
 desktop.querySelectorAll('a.btn').forEach(a=>{a.title=a.querySelector('span:not(.nav-icon):not(.chat-nav-badge)')?.textContent||'';a.setAttribute('aria-label',a.title);});
 desktop.querySelectorAll('details>summary').forEach(summary=>{summary.setAttribute('aria-label',summary.textContent.trim());});
 closeFlyout=bindCompactNavigation(desktop,()=>mode);
 const grip=desktop.querySelector('.desktop-nav-grip');grip.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();grip.setPointerCapture(e.pointerId);root.dataset.navDragging='true';};grip.onpointermove=e=>{if(!grip.hasPointerCapture(e.pointerId))return;mode=e.clientX<100?'compact':'full';if(mode==='full')width=Math.max(200,Math.min(340,e.clientX));apply(false);};const end=()=>{delete root.dataset.navDragging;apply();};grip.onlostpointercapture=end;grip.onkeydown=e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();if(mode==='compact'&&e.key==='ArrowRight')mode='full';else if(mode==='full'&&e.key==='ArrowLeft'&&width<=200)mode='compact';else width=Math.max(200,Math.min(340,width+(e.key==='ArrowRight'?20:-20)));apply();};apply(false);
}
function nav(){
 const desktop=document.getElementById('desktopNav'),mobile=document.getElementById('mobileNav'),menu=document.getElementById('sectionMenu');
 desktop.hidden=mobile.hidden=!user;document.getElementById('desktopNavToggle').hidden=!user;
 if(!user){navSignature='';desktop._compactNavClose?.();desktop._compactNavAbort?.abort();document.getElementById('compactNavFlyout')?.remove();desktop.replaceChildren();mobile.replaceChildren();if(menu.open)menu.close();return;}
 const items=choices();
 const page=location.hash.slice(1).split(/[/?]/)[0];
 const signature=JSON.stringify([user.id,items,page]);if(signature===navSignature)return;navSignature=signature;
 const personalSheet=page==='s'&&(user.role==='employee'||new URLSearchParams(location.hash.split('?')[1]||'').get('from')==='cabinet');
 const selected=key=>key==='accounting'&&['month-closing','payroll','payroll-summary','payroll-staff','payments','accountable','timesheet','salary','timecalendar'].includes(page)||key===page||key==='access'&&page==='access' ||key==='home'&&page===''||key==='revisionCabinet'&&(personalSheet||page==='archive'&&user.role==='employee')||key==='revisions'&&['revision-new','r','progress','prep','worksheets','unreceived','arbitration','prices','stock-edit'].includes(page)||key==='revisions'&&(page==='s'&&!personalSheet||page==='archive'&&user.role!=='employee')||key==='messages'&&page==='groups'||key==='tasks'&&['project','flow','task-template'].includes(page);
 const link=([id,label],compact=false,subsection=false)=>`<a class="btn" href="#${id}" ${selected(id)?'aria-current="page"':''}>${navIcon(id)}<span${id==='paperwork'&&!subsection?' data-nav-short="Документы"':''}>${esc(compact&&id==='messages'?'Чаты':label)}</span>${id==='messages'?`<span class="chat-nav-badge" data-chat-badge ${chatUnread?'':'hidden'}>${chatUnread>99?'99+':chatUnread}</span>`:''}</a>`;
 const pinned=['home',...(user.canTasks?['tasks']:[]),...(user.canChat?['messages']:[])];
 for(const key of ['transport','timesheet','vacation','accounting','salary'])if(pinned.length<4&&items.some(([id])=>id===key))pinned.push(key);
 const moreGroups=()=>groups.map(([t,l])=>[t,l.filter(([id])=>!pinned.includes(id))]);
 const more=`<button class="btn" type="button" id="openSections" aria-haspopup="dialog" ${items.some(([id])=>!pinned.includes(id)&&selected(id))?'aria-current="page"':''}>${navIcon('more')}<span>Ещё</span></button>`;
 const desktopPinned=['home','accounting','tasks','messages','directory','paperwork','vacation-register'].filter(k=>items.some(([id])=>id===k)).slice(0,6).filter(k=>k!=='revisions');
 const groupSymbols={'Работа':'work','Финансы':'finance','Транспорт':'truck','Склад':'warehouse','Компания':'company','Управление':'manage','Интеграции':'plug','Система':'settings','Игры':'check','ИИ':'ai'};
 const group=(title,links)=>title==='ИИ'&&links.length===1?link(links[0]):links.length?`<details class="nav-group compact-nav-group" ${links.some(([id])=>selected(id))?'data-active-group="true"':''} ${links.some(([id])=>selected(id))?'open':''}><summary><svg class="nav-icon group-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${groupSymbols[title]}"/></svg><span class="nav-group-name">${esc(title)}</span></summary><div class="compact-nav-links">${links.map(x=>link(x,false,true)).join('')}</div></details>`:'';
 const groups=[['Работа',['home','notifications','announcements','messages','tasks','library','paperwork','documents','vacation-register','vacation','timesheet','salary','reports','events','academy','tests'].flatMap(k=>items.filter(([id])=>id===k))],['Финансы',items.filter(([id])=>id==='accounting')],['Транспорт',items.filter(([id])=>id==='transport')],['Склад',['revisions','revisionCabinet','revision-reports','warehouse-space','inventory'].flatMap(k=>items.filter(([id])=>id===k))],['Компания',items.filter(([id])=>['directory','departments','summary','hrarchive'].includes(id))],['Управление',items.filter(([id])=>['analytics','management','roles','access','testsAdmin','mailings','audit','automation'].includes(id))],['Интеграции',items.filter(([id])=>id==='integrations'||id.startsWith('integration-'))],['ИИ',['ai-chat','ai-personal','ai-settings','ai-demo'].flatMap(k=>items.filter(([id])=>id===k))],['Система',items.filter(([id])=>['control','accounts','login-locks','settings','maintenance','diagnostics','storage','sessions','backups'].includes(id))]];
 desktop.innerHTML=`<a class="brand" href="#home"><span aria-hidden="true"><svg><use href="#i-cactus"/></svg></span><strong><b>CACTUS</b><b>LINK</b></strong></a><nav class="workspace-tabs" aria-label="Разделы">${desktopPinned.map(k=>link(items.find(([id])=>id===k))).join('')}${groups.map(([t,l])=>group(t,l.filter(([id])=>!desktopPinned.includes(id)))).join('')}</nav><div class="desktop-nav-grip" role="separator" aria-label="Ширина бокового меню" aria-orientation="vertical" tabindex="0"></div>`;
 configureDesktopNav(desktop);
 const tabs=pinned.map(id=>items.find(([key])=>key===id)).filter(Boolean);
 mobile.style.setProperty('--mobile-tabs',tabs.length+1);mobile.innerHTML=tabs.map(x=>link(x,true)).join('')+more;
 menu.innerHTML=`<div class="row between"><h2 id="sectionMenuTitle">Другие разделы</h2><form method="dialog"><button aria-label="Закрыть">×</button></form></div>
 <div class="section-scroll">${moreGroups().map(([t,l])=>l.length?`<section class="menu-group"><h3>${esc(t)}</h3><nav class="section-grid" aria-label="${esc(t)}">${l.map(x=>link(x)).join('')}</nav></section>`:'').join('')}</div>`;
 menu.querySelectorAll('a').forEach(a=>a.onclick=()=>menu.close());
 document.getElementById('openSections').onclick=()=>menu.showModal();
}
function setChatUnread(count){chatUnread=count;for(const el of document.querySelectorAll('[data-chat-badge]')){el.hidden=!chatUnread;const text=chatUnread>99?'99+':String(chatUnread);if(el.textContent!==text)el.textContent=text;el.setAttribute('aria-label',chatUnread+' непрочитанных сообщений');}}
function chatBadges(people,groups){setChatUnread([...people,...groups].reduce((sum,x)=>sum+(Number(x.unread)||0),0));}
function accountingTabs(){const current=location.hash.slice(1).split('?')[0];const all=[['payroll','Расчёт',canScope('payroll.manage')],['payroll-summary','Свод',canScope('payroll.manage')],['timesheet','Табель',timeAccess()],['payroll-staff','Сотрудники и мотивации',canScope('payroll.manage')],['month-closing','Закрытие месяца',monthClosingAccess()],['payments','Выплаты',paymentAccess()],['salary','Личные начисления',salaryAccess()],['accountable','Подотчёт',accountableAccess()]].filter(x=>x[2]);if(all.length<2)return '';return `<nav class="account-tabs account-switch" aria-label="Разделы бухгалтерии"><div class="account-tab-links">${all.map(([id,label])=>`<a class="account-tab" href="#${id}" ${id===current?'aria-current="page"':''}>${esc(label)}</a>`).join('')}</div><label class="account-mobile-select"><span class="sr-only">Раздел бухгалтерии</span><select id="accountOther" aria-label="Раздел бухгалтерии">${!all.some(([id])=>id===current)?'<option value="">Бухгалтерия</option>':''}${options(all.map(([id,label])=>[id,label]),current)}</select></label></nav>`;}

function navigationParent(){return parentRoute(location.hash,choices().map(([id])=>id),user.owner);}
function goBack(){if(!user)return;const form=$('newTaskBox');if(form&&!form.hidden&&!new URLSearchParams(location.hash.split('?')[1]||'').has('new')){$('closeNewTask')?.click();return;}const d=[...document.querySelectorAll('dialog[open]')].at(-1);if(d){d.requestClose?.();if(d.open&&!d.requestClose)d.close();return;}const prev=navigation.previous();const parent=navigationParent();if(prev&&prev.route!==navigation.current?.route&&history.state?.cactusNavigation===navigation.current.id){history.back();}else if(parent&&parent!==location.hash){location.hash=parent;}}
function navigationBar(){if(!user)return '';const route=location.hash||'#home',id=navigation.commit(route);history.replaceState({...history.state,cactusNavigation:id},'');const parent=navigationParent(),prev=navigation.previous(),items=choices();const label=routeLabel(route,items);const button=$('workspaceBack');button.hidden=!parent&&!prev;button.title=prev?'Назад: '+routeLabel(prev.route,items):'Назад';button.onclick=goBack;if(routeKey(route)==='home')return '';return `<nav class="workspace-crumbs" aria-label="Путь раздела"><button type="button" id="pageBack" class="workspace-back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>Назад</button><div class="workspace-path"><a href="#home">Главная</a>${parent&&parent!=='#home'?`<span aria-hidden="true">/</span><a href="${esc(parent)}">${esc(routeLabel(parent,items))}</a>`:''}<span aria-hidden="true">/</span><span aria-current="page">${esc(label)}</span></div></nav>`;}
function layout(html,options={}){if(user){workspaceBrowser.sync(location.hash||'#home');if(isEmbeddedWorkspace)window.parent.postMessage({type:'cactus-pane-route',route:location.hash||'#home'},location.origin);}renderWorkspaceTabs();nav();renderTop();const path=location.hash.slice(1),query=new URLSearchParams(path.split('?')[1]||'');const isolated=options.isolated??(/^revisionCabinet(?:\/|$)/.test(path)||path==='archive'&&user?.role==='employee'||/^s\//.test(path)&&(query.get('from')==='cabinet'||user?.role==='employee')||/^r\//.test(path)&&user?.role==='employee');document.body.classList.toggle('cl-isolated-cabinet',!!isolated);$('globalSearch').hidden=!user||!!isolated;if(isolated){$('searchDialog').hidden=true;$('searchInput').blur();$('searchInput').setAttribute('aria-expanded','false');}const breadcrumb=navigationBar(),current=location.hash.slice(1).split('?')[0],accountNav=accountingAccess()&&['accounting','month-closing','payroll','payroll-summary','payroll-staff','timesheet','payments','accountable','salary','timecalendar'].includes(current)?accountingTabs():'';root.innerHTML=`<div class="page" data-route="${esc(routeKey(location.hash))}">${breadcrumb}${accountNav}<div id="error" class="error" role="alert"></div>${html}</div>`;if($('pageBack'))$('pageBack').onclick=goBack;const crumbLinks=new Set([...root.querySelectorAll('.workspace-path a')].map(a=>a.getAttribute('href')));for(const a of root.querySelectorAll('.page > a.btn:not([id]),.page > .section-links > a.btn:not([id])')){if(crumbLinks.has(a.getAttribute('href'))&&/^(?:←\s*)?К\s/iu.test(a.textContent.trim()))a.hidden=true;}if($('accountOther'))$('accountOther').onchange=()=>{const value=$('accountOther').value;if(value)location.hash=value;};installMonths(root);bindPeoplePickers(root);}
function error(err){if(err?.name==='AbortError')return;const el=document.getElementById('error');if(!el)return;
 const previous=el.previousElementSibling,anchor=previous?.getBoundingClientRect().bottom??el.parentElement.getBoundingClientRect().top;const floating=anchor<0||anchor>window.innerHeight-100;
 el.classList.toggle('cl-error-floating',floating);el.textContent=err?.message||String(err);
 if(floating){const close=document.createElement('button');close.type='button';close.className='cl-error-dismiss';close.setAttribute('aria-label','Закрыть сообщение об ошибке');close.textContent='×';close.onclick=()=>{el.replaceChildren();el.classList.remove('cl-error-floating');};el.append(close);}
}
async function api(path,data,expected=user?.id){
  const g=sessionGen, read=data===undefined;
  const timed=(read||(['/plus/time','/hr/time','/tasks'].includes(path)||path.startsWith('/integrations')||path==='/plus/motivation-ai'))&&typeof AbortSignal.any==='function'&&typeof AbortSignal.timeout==='function';
  const signal=timed?AbortSignal.any([sessionAbort.signal,AbortSignal.timeout(path==='/plus/motivation-ai'?120000:read?25000:20000)]):sessionAbort.signal;
  if(!expected&&!['/login','/activate','/passkeys/login-options','/passkeys/login-finish','/bootstrap?compact=1'].includes(path))throw new DOMException('Сессия изменилась','AbortError');
  const identity=expected?{'X-Cactus-Employee':expected}:{};
  if(read&&pendingReads.has(path))return pendingReads.get(path);
  if(!read){writeEpoch++;pendingReads.clear();} // never reuse a read started before a write
  const task=(async()=>{
  let res;try{res=await fetch('/api'+path,read?{signal,headers:identity}:{method:'POST',signal,headers:{...identity,'Content-Type':'application/json'},body:JSON.stringify(data)});}catch(e){if(g!==sessionGen||e.name==='AbortError')throw new DOMException('Сессия изменилась','AbortError');throw Error(read?'Не удалось связаться с сервером. Проверь соединение.':'Ответ сервера не получен. Результат сохранения не подтверждён; проверь данные перед повтором.');}
  const requestId=res.headers.get('x-request-id');
  let out;try{out=await res.json();}catch{throw Object.assign(Error('Сервер вернул некорректный ответ.'+(requestId?' Код: '+requestId:'')),{status:res.status,requestId});}
  if(g!==sessionGen)throw new DOMException('Сессия изменилась','AbortError');
  if(!res.ok){if(res.status===401&&user&&path!=='/login'){endLocalSession();throw new DOMException('Сессия истекла','AbortError');}throw Object.assign(Error((out.error||'Ошибка загрузки.')+(res.status>=500&&out.stage?' Этап: '+out.stage+'.':'')+(res.status>=500&&requestId?' Код: '+requestId:'')),{status:res.status,requestId});}
  if(!read){writeEpoch++;pendingReads.clear();} // also invalidate reads overlapping a completed mutation
  if(snapshot&&data!==undefined){const group=path.split('/')[1];if(['sections','revisions'].includes(group))delete snapshot.revisions;else if(group==='quizzes')delete snapshot.quizzes;else if(group==='chat'){delete snapshot.chat;delete snapshot.chatGroups;}else if(group==='hr')delete snapshot.hr;else if(group==='tasks')delete snapshot.tasks;else if(group==='events')delete snapshot.events;else if(group==='profile'&&path!=='/profile/onboarding')delete snapshot.profile;else if(group==='directory'){delete snapshot.staffDirectory;delete snapshot.hr;}else if(group==='admin'){delete snapshot.staffDirectory;delete snapshot.hr;delete snapshot.revisions;delete snapshot.profile;delete snapshot.adminDocuments;} if(group==='plus'){delete snapshot.hr;delete snapshot.library;delete snapshot.adminDocuments;}if(['events','tasks','hr','quizzes','notifications'].includes(group))delete snapshot.notifications;if(['events','tasks','hr','quizzes','notifications','chat','revisions','sections'].includes(group))alertWatcher?.request();}
  return out;
  })();
  if(read)pendingReads.set(path,task);
  try{return await task;}finally{if(read&&pendingReads.get(path)===task)pendingReads.delete(path);}
}
function renderTop(){
 const box=$('accountTop');if(!box)return;box.hidden=!user;if(!user){$('workspaceBack').hidden=true;closeTop();$('topPopover').replaceChildren();$('topAvatar').replaceChildren();actor.textContent='';return;}
 if(snapshot?.profile)topProfile=snapshot.profile;const p=topProfile||{},name=[p.surname,p.first_name,p.patronymic].filter(Boolean).join(' ')||p.name||user.name;
 actor.textContent=name;const avatarKey=JSON.stringify([user.id,p.avatar_version||null,name]);if(avatarSignature!==avatarKey){avatarSignature=avatarKey;$('topAvatar').innerHTML=p.avatar_version?`<img alt="" src="/api/profile/avatar?v=${encodeURIComponent(p.avatar_version)}">`:esc(name?.[0]?.toUpperCase()||'К');}
 const known=Number.isInteger(snapshot?.notifications?.unread),n=known?snapshot.notifications.unread:0,failed=!!snapshot?.unavailable?.includes('notifications');$('bellCount').textContent=failed?'!':n>99?'99+':n;$('bellCount').hidden=!failed&&!n;$('bellToggle').title=failed?'Не удалось загрузить уведомления. Нажми для повтора.':'Уведомления';$('bellToggle').setAttribute('aria-label',$('bellToggle').title);
}
function noticeAvailability(failed){if(!snapshot)return;const keys=new Set(snapshot.unavailable||[]);if(failed)keys.add('notifications');else keys.delete('notifications');snapshot.unavailable=[...keys];}
async function loadHomeBadges(){try{const data=await api('/notifications/badges');if(!Number.isInteger(data?.unread))throw Error('Некорректный ответ уведомлений');return data;}catch(e){if(e.name==='AbortError')throw e;const data=await api('/notifications?limit=1');if(!Number.isInteger(data?.unread))throw Error('Некорректный ответ уведомлений');return data;}}
function setUser(value){user=value;document.body.classList.toggle('signed-in',!!user);if(user?.theme)applyTheme(user.theme);logout.hidden=!user;$('globalSearch').hidden=!user||document.body.classList.contains('cl-isolated-cabinet');renderTop();if(!user){const search=$('searchDialog');if(search)search.hidden=true;const field=$('searchInput');if(field)field.value='';}}
let topMode='';
function closeTop(){topMode='';$('topPopover').hidden=true;for(const id of ['accountToggle','bellToggle'])$(id).setAttribute('aria-expanded','false');}
function accountMenu(){if(topMode==='account'){closeTop();return;}closeTop();topMode='account';const pop=$('topPopover');pop.hidden=false;$('accountToggle').setAttribute('aria-expanded','true');pop.innerHTML=`<div class="top-menu"><a href="#profile">${navIcon('profile')} Мой профиль</a><a href="#settings">${navIcon('settings')} Настройки</a><a href="#help">${navIcon('tests')} Знакомство с Линком</a>${user.owner?`<a href="#management">${navIcon('management')} Управление</a>`:''}<button type="button" id="menuLogout">Выйти</button></div>`;pop.querySelectorAll('a').forEach(a=>a.onclick=closeTop);$('menuLogout').onclick=()=>{closeTop();logout.click();};}
async function showInbox(force=false){if(!user)return;if(topMode==='inbox'&&!force){closeTop();return;}closeTop();topMode='inbox';const pop=$('topPopover'),g=sessionGen;pop.hidden=false;$('bellToggle').setAttribute('aria-expanded','true');pop.innerHTML='<p class="top-pop-message">Загрузка уведомлений…</p>';try{const data=await api('/notifications?limit=8');if(g!==sessionGen||topMode!=='inbox')return;snapshot.notifications=data;noticeAvailability(false);renderTop();pop.innerHTML=`<div class="row between inbox-head"><h2>Уведомления</h2><button type="button" id="topRefresh">Обновить</button></div><div class="top-inbox">${data.items.length?data.items.map(i=>`<a class="inbox-item ${i.read_at?'':'unread'}" href="#${esc(i.destination)}" data-notify="${esc(i.key)}"><strong>${esc(i.title)}</strong><small>${esc(i.label)}${i.timestamp?' · '+esc(noticeDate(i.timestamp)):''}</small></a>`).join(''):'<p class="top-pop-message">Новых событий нет.</p>'}</div><div class="notice-pop-footer"><span>${data.unread||0} непрочитанных</span><a class="btn primary" href="#notifications" id="openNoticeCenter">Все уведомления</a></div>`;$('openNoticeCenter').onclick=()=>{closeTop();if(location.hash==='#notifications')void view();};$('topRefresh').onclick=()=>showInbox(true);pop.querySelectorAll('[data-notify]').forEach(a=>a.onclick=async e=>{e.preventDefault();try{await api('/notifications/read',{key:a.dataset.notify});snapshot.notifications=await loadHomeBadges();noticeAvailability(false);renderTop();closeTop();openWorkspaceTab(a.hash);}catch(err){error(err);}});}catch(err){if(g===sessionGen&&topMode==='inbox'){noticeAvailability(true);renderTop();pop.innerHTML=`<p class="top-pop-message" role="alert">Не удалось загрузить уведомления.</p><button id="retryInbox">Повторить</button><details><summary>Информация</summary><p>${esc(err.message)}</p></details>`;}if($('retryInbox'))$('retryInbox').onclick=()=>showInbox(true);}}
$('accountToggle').onclick=accountMenu;$('bellToggle').onclick=()=>showInbox();document.addEventListener('click',e=>{if(!e.composedPath().includes($('accountTop'))&&!$('topPopover').hidden)closeTop();});document.addEventListener('keydown',e=>{if(e.key==='Escape')closeTop();});window.addEventListener('hashchange',closeTop);

function run(button,fn){return async e=>{e?.preventDefault();if(button?.disabled)return;if(button)button.disabled=true;const g=sessionGen;try{await fn(e);}catch(err){if(g===sessionGen||!user&&button?.closest('#login'))error(err);}finally{if(button)button.disabled=false;}};}
async function enter(expected) {
 root.setAttribute('aria-busy','true');
 let state;try{state=await api('/bootstrap?compact=1',undefined,expected);}finally{root.removeAttribute('aria-busy');}
 snapshot=state;if(Number.isInteger(state.notifications?.chatUnread))setChatUnread(state.notifications.chatUnread);if(['','#home'].includes(location.hash))initialInbox=state.notifications;integrationLinks=state.user.rootOwner&&Array.isArray(state.integrations)?state.integrations:[];setUser(state.user);workspaceBrowser.start(state.user.id);const restored=workspaceBrowser.restore(location.hash);if(restored!==location.hash)history.replaceState(history.state,'',location.pathname+location.search+restored);const g=sessionGen;await view();if(g!==sessionGen||!user)return;if(isEmbeddedWorkspace)return;startAlerts();
 const offer=state.notifications?.items?.find(item=>item.label==='Ревизия'&&!item.read_at);
 if(!['','#home'].includes(location.hash))return;
 if(!offer){if(snapshot.onboarding?.status==='new')guide.open();return;}
 const dialog=document.createElement('dialog');dialog.className='panel workspace-dialog revision-prompt';
 dialog.innerHTML=`<form method="dialog"><h1>Ревизия началась</h1><p>${esc(offer.title)}</p>
   <div class="revision-prompt-actions"><button value="later">Позже</button><button class="primary" value="open">${state.user.role==='employee'?'Начать':'Открыть кабинет'}</button></div></form>`;
 dialog.onclose=async()=>{
   const open=dialog.returnValue==='open';dialog.remove();
   if(!open)return;
   try{await api('/notifications/read',{key:offer.key});location.hash='revisionCabinet';}
   catch(e){error(e);}
 };
 document.body.append(dialog);dialog.showModal();
}
function login(){
 const canPasskey=passkeysAvailable();
 const inviteCode=location.hash.match(/^#invite\/([a-f0-9]{64})$/i)?.[1]||'';
 layout(`<section class="panel login"><div class="auth-logo" aria-hidden="true"><svg><use href="#i-cactus"/></svg></div><h1 id="authHeading">${inviteCode?'Создай пароль':'Вход в Линк'}</h1><p class="muted">${inviteCode?'Тебе открыт доступ к CACTUS LINK. Установи пароль для входа.':'CACTUS LINK · 26.12.65'}</p>${canPasskey&&!inviteCode?'<div class="passkey-entry"><button id="passkeyLogin" type="button" class="primary">Войти по Face ID / отпечатку</button><button id="passwordLogin" type="button">Войти с паролем</button></div>':''}<form id="login" ${inviteCode||canPasskey?'hidden':''}>
 ${field('Логин или почта','name="email" autocomplete="username" required')}
 ${field('Пароль','name="password" type="password" autocomplete="current-password" required')}
 <button type="submit" class="primary actions">Войти</button></form>
 <details class="actions" id="activateDetails" ${inviteCode?'open':''}><summary>${inviteCode?'Настройка доступа':'У меня есть код приглашения'}</summary><form id="activateAccount">
  <label class="lab" ${inviteCode?'hidden':''}>Код<input name="code" required minlength="64" maxlength="64" autocomplete="off" value="${esc(inviteCode)}"></label>
  <label class="lab">Новый пароль<input name="password" type="password" required minlength="${passwordMin}" maxlength="200" autocomplete="new-password"><small class="muted">Не менее ${passwordMin} символов.</small></label>
  <button type="submit" class="primary">Сохранить пароль</button><output id="activationResult"></output>
 </form></details>${inviteCode?'<a class="auth-login-link" href="#home">Уже есть аккаунт? Войти</a>':''}</section>`);
 const form=document.getElementById('login'), submit=form.querySelector('button');
 if($('passwordLogin'))$('passwordLogin').onclick=()=>{form.hidden=false;$('passwordLogin').hidden=true;form.querySelector('input').focus();};
 if($('passkeyLogin'))$('passkeyLogin').onclick=run($('passkeyLogin'),async()=>{const b=$('passkeyLogin');b.textContent='Подтвердите вход…';try{resetSession();const logged=await loginPasskey(api);announceSessionChange();await enter(logged.user?.id);}catch(e){if(b.isConnected)error(e);}finally{b.textContent='Войти по Face ID / отпечатку';}});

 form.onsubmit=run(submit,async()=>{
   submit.textContent='Входим…';
   try{resetSession();const logged=await api('/login',Object.fromEntries(new FormData(form)));announceSessionChange();await enter(logged.user?.id);}
   finally{submit.textContent='Войти';}
 });
 attachForm('activateAccount',async values=>{
   const activated=await api('/activate',values);if(inviteCode)history.replaceState(null,'',location.pathname+location.search);document.getElementById('activateAccount').reset();document.querySelector('#login input[name=email]').value=activated.login||'';
   $('authHeading').textContent='Пароль сохранён. Войди в Линк';form.hidden=false;if($('passwordLogin'))$('passwordLogin').hidden=true;$('activateDetails').open=false;document.getElementById('activationResult').textContent='Пароль сохранён. Теперь войдите.';
   document.querySelector('#login input[name=password]').focus();
 });
 if(inviteCode)document.querySelector('#activateAccount input[name=password]').focus();
}
function csv(value){
 const header=['участок','артикул','номенклатура','характеристика','адрес','по учёту'];
 const source=value.trim().replace(/^\uFEFF/,'');
 const separator=source.split(/\r?\n/,1)[0].includes('\t')?'\t':';';
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<source.length;i++){
  const ch=source[i];
  if(ch==='"'){if(quoted&&source[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
  else if(!quoted&&ch===separator){row.push(cell);cell='';}
  else if(!quoted&&(ch==='\n'||ch==='\r')){if(ch==='\r'&&source[i+1]==='\n')i++;rows.push([...row,cell]);row=[];cell='';}
  else cell+=ch;
 }
 if(quoted)throw Error('Незакрытая кавычка в файле.');
 rows.push([...row,cell]);
 if(rows[0].map(x=>x.trim().toLowerCase()).join('|')!==header.join('|'))throw Error('Проверь заголовки и порядок колонок CSV.');
 return rows.slice(1).filter(r=>r.some(x=>x.trim())).map(r=>{if(r.length!==6)throw Error('В каждой строке нужно 6 полей.');const [section,sku,name,variant,address,expected]=r.map(s=>s.trim());return{section,sku,name,variant,address,expected};});
}
async function integrationsView(ticket,path){
 const base='/integrations';let nonce=crypto.randomUUID();
 const active=()=>ticket===viewNo;const val=id=>$(id)?.value||'';
 const refreshLinks=async()=>{const d=await api(base);if(!active())return;integrationLinks=d.connections.filter(x=>x.enabled);nav();return d;};
 layout('<section class="panel"><h1>Интеграции</h1><p>Загрузка…</p></section>');
 if(path==='integrations'){
  const data=await refreshLinks();if(!active())return;layout(centerMarkup(data,esc));
  root.querySelectorAll('[data-provider-select]').forEach(b=>b.onclick=()=>{const provider=b.dataset.providerSelect;nonce=crypto.randomUUID();$('integrationProvider').value=provider;$('integrationProviderTitle').textContent='Подключить '+integrationProviders[provider].label;$('integrationName').value=integrationProviders[provider].label;$('integrationCredentials').innerHTML=credentialFields(provider,esc);$('integrationConnect').hidden=false;$('integrationName').focus();});
  const drawKeys=async(issued)=>{const keys=await api(base+'/keys');if(!active())return;const host=$('integrationKeyPanel');host.hidden=false;host.innerHTML=keysMarkup(keys,esc);if(issued){const el=$('intKeyIssued');el.innerHTML='<p>Скопируй ключ сейчас. Повторно он не показывается.</p><input id="intOneTimeKey" readonly aria-label="Новый API-ключ"><button type="button" id="intCopyKey">Скопировать</button>';$('intOneTimeKey').value=issued;$('intCopyKey').onclick=async()=>{try{await navigator.clipboard.writeText(issued);$('intCopyKey').textContent='Скопировано';}catch{$('intOneTimeKey').select();}};}const form=$('intKeyForm');form.onsubmit=run(form.querySelector('button'),async()=>{if(!confirm('Выдать внешней системе доступ на чтение всех складских остатков?'))return;const out=await api(base+'/keys',{name:val('intKeyName'),days:Number(val('intKeyDays'))});if(active())await drawKeys(out.token);});host.querySelectorAll('[data-int-revoke]').forEach(b=>b.onclick=run(b,async()=>{if(confirm('Отозвать API-ключ?')){await api(base+'/keys',{revoke:b.dataset.intRevoke});if(active())await drawKeys();}}));};$('integrationKeys').onclick=run($('integrationKeys'),()=>drawKeys());
  $('integrationCancel').onclick=()=>{$('integrationConnect').reset();$('integrationCredentials').replaceChildren();$('integrationConnect').hidden=true;};
  $('integrationConnect').onsubmit=run($('integrationConnect').querySelector('.primary'),async()=>{const data=await api(base,{id:nonce,provider:val('integrationProvider'),name:val('integrationName'),address:val('integrationAddress'),secret:val('integrationSecret')});if(!active())return;$('integrationSecret').value='';await refreshLinks();if(active())location.hash='integration-'+data.connection.id;});return;
 }
 const endpoint=base+'/'+path.slice(12),data=await api(endpoint);if(!active())return;const r=data.connection;layout(cabinetMarkup(data,esc));
 const update=async(part,values)=>{await api(endpoint+'/'+part,values);if(active()){await refreshLinks();if(active())await view();}};
 $('intCheck').onclick=run($('intCheck'),()=>update('check',{revision:r.revision}));$('intToggle').onclick=run($('intToggle'),()=>update('enabled',{revision:r.revision,enabled:!r.enabled}));$('intRefresh').onclick=run($('intRefresh'),()=>view());$('intForget').onclick=run($('intForget'),()=>{if(confirm('Удалить ключ из Линка? История сохранится. Внешняя операция, уже начатая, может завершиться. Для полного отзыва ключа отзови его и в самом сервисе.'))return update('forget',{revision:r.revision,confirm:true});});$('intRotate').onclick=()=>{$('intRotateForm').hidden=!$('intRotateForm').hidden;if($('intRotateForm').hidden)$('integrationSecret').value='';};$('intRotateForm').onsubmit=run($('intRotateForm').querySelector('button'),()=>update('rotate',{revision:r.revision,address:val('integrationAddress'),secret:val('integrationSecret')}));
 // Keep the operation ID if transport fails; never silently repeat a side effect with a new ID.
 const attempts=integrationAttempts;let actionBusy=false;
 const perform=async(part,values)=>{if(actionBusy)return;const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([endpoint,part,values])));const k=Array.from(new Uint8Array(h),b=>b.toString(16).padStart(2,'0')).join('');if(actionBusy||!active())return;const nonce=attempts.get(k)||crypto.randomUUID();attempts.set(k,nonce);actionBusy=true;try{const out=await api(endpoint+'/'+part,{...values,nonce});if(!active())return;$('intOutcome').textContent=(out.state==='success'?'Операция подтверждена.':out.state==='failed'?'Операция отклонена.':'Результат не подтверждён. Проверь внешний сервис перед новой отправкой.')+(out.message?' '+out.message:'')+(out.replayed?' Повтор не отправлен.':'');$('intResult').innerHTML=resultMarkup(out.data,esc);if(out.data?.commands&&$('intCommandText'))$('intCommandText').value=out.data.commands.map(c=>c.command+' | '+c.description).join('\n');if(out.state==='success'||out.state==='failed')attempts.delete(k);const latest=await api(endpoint);if(active())$('intHistory').innerHTML=historyMarkup(latest.history,esc);}finally{actionBusy=false;}};
 if($('intSend'))$('intSend').onsubmit=run($('intSend').querySelector('button'),()=>{if(confirm('Отправить сообщение указанному получателю Telegram?'))return perform('action',{action:'send',chatId:val('intChat'),message:val('intMessage')});});
 if($('intCommands'))$('intCommands').onsubmit=run($('intCommands').querySelector('button'),()=>{const commands=val('intCommandText').split('\n').filter(x=>x.trim()).map(x=>{const [command,...rest]=x.split('|');return {command:command.trim(),description:rest.join('|').trim()};});if(confirm('Заменить список команд бота?'))return perform('action',{action:'setCommands',commands});});
 if($('intPreview'))$('intPreview').onsubmit=run($('intPreview').querySelector('button'),()=>perform('action',{action:'preview',range:val('intRange').trim()}));
 root.querySelectorAll('[data-int-action]').forEach(b=>b.onclick=run(b,()=>perform('action',{action:b.dataset.intAction})));
 const ruleId=crypto.randomUUID();if($('intRule'))$('intRule').onsubmit=run($('intRule').querySelector('button'),()=>update('rules',{id:ruleId,title:val('intRuleTitle'),eventType:val('intRuleEvent'),chatId:val('intRuleChat'),message:val('intRuleMessage')}));
 root.querySelectorAll('[data-int-rule]').forEach(b=>b.onclick=run(b,()=>{if(confirm('Запустить сценарий и отправить сообщение?'))return perform('run-rule',{ruleId:b.dataset.intRule});}));
 root.querySelectorAll('[data-int-remove]').forEach(b=>b.onclick=run(b,()=>{if(confirm('Удалить сценарий?'))return update('rules',{id:b.dataset.intRemove,remove:true});}));
}
async function analyticsView(ticket,params){
 const valid=m=>/^20\d\d-(0[1-9]|1[0-2])$/.test(m||'');
 const month=params.get('month')||monthNow();if(!valid(month))throw Error('Выбери корректный месяц.');const compare=params.get('compare')||previousMonth(month);
 if(!valid(month)||!valid(compare)||month===compare)throw Error('Выбери два разных месяца с 2000 по 2099 год.');
 layout(analyticsControls(month,compare,esc));
 const form=$('analyticsPeriods');form.onsubmit=e=>{e.preventDefault();const m=$('analyticsMonth').value,c=$('analyticsCompare').value;if(!valid(m)||!valid(c)||m===c){error(Error('Выбери два разных месяца.'));return;}const next='#analytics?'+new URLSearchParams({month:m,compare:c});if(location.hash===next)void view();else location.hash=next;};
 $('analyticsResults').innerHTML='<p class="muted">Загрузка показателей…</p>';
 try{const data=await api('/analytics?'+new URLSearchParams({month,compare}));if(ticket!==viewNo)return;
 let selected='all';const draw=()=>{if(ticket!==viewNo)return;const host=$('analyticsResults');host.innerHTML=analyticsMarkup(data,esc,selected);$('analyticsDepartment').onchange=e=>{selected=e.target.value;draw();$('analyticsDepartment').focus();};$('analyticsExport').onclick=()=>saveDownload('CACTUS-analytics-'+month+'-'+compare+'.csv',safeCSV(analyticsCSV(data,selected)));};draw();
 }catch(e){if(ticket!==viewNo)return;$('analyticsResults').innerHTML='<p role="alert">Не удалось загрузить аналитику. Проверь соединение и нажми «Показать».</p>';error(e);}
}
async function home(ticket){
 const canControl=['admin','manager'].includes(user.role);
 const firstInbox=initialInbox;initialInbox=null;
 const jobs=await Promise.allSettled([api('/home'),api((canControl?'/revisions/control-cabinet':'/revisions/cabinet')+'?summary=1'),Number.isInteger(firstInbox?.unread)?Promise.resolve(firstInbox):loadHomeBadges(),canControl?api('/revisions/cabinet?summary=1'):Promise.resolve(null)]);
 if(ticket!==viewNo||!user)return;
 const get=i=>jobs[i].status==='fulfilled'?jobs[i].value:null;
 const overview=get(0),revision=get(1),inbox=get(2),personal=get(3);
 if(Number.isInteger(inbox?.unread)){snapshot.notifications={...snapshot.notifications,...inbox};noticeAvailability(false);}else noticeAvailability(true);
 if(Number.isInteger(inbox?.chatUnread))setChatUnread(inbox.chatUnread);
 const firstSteps=user.owner&&overview?.setup?.hasDepartment===false?`<section class="panel section"><h2>Начни работу</h2><a class="btn primary" href="#directory?new=1">Добавить сотрудника</a></section>`:'';
 layout(homeMarkup({user,profile:snapshot.profile,overview,revision,personal,inbox,closingMonth:monthClosingAccess()?monthNow():null,links:guideChoices(),esc,icon:navIcon,guide:(snapshot.onboarding?guideWelcome(snapshot.onboarding):'')+guideStatus(),firstSteps}));
 if(monthClosingAccess()){
   const month=monthNow(),link=root.querySelector('[data-home-closing]');
   if(link)api('/plus/month-closing?summary=1&month='+month).then(state=>{
     if(ticket!==viewNo||!Number.isInteger(state.pending))return;
     link.textContent=state.pending?'Закрытие месяца · требуют действия: '+state.pending:'Закрытие месяца · всё проверено';
   }).catch(()=>{});
 }
 root.querySelectorAll('[data-home-refresh]').forEach(b=>b.onclick=()=>{root.querySelectorAll('[data-home-refresh]').forEach(x=>x.disabled=true);void view();});
}
























// Optimize only profile pictures. Never re-encode documents or chat/task attachments.
async function optimizeAvatar(file){
 if(file.size<1024*1024||file.size>5*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type)||typeof createImageBitmap!=='function')return file;
 let bitmap;try{bitmap=await createImageBitmap(file);const scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext('2d');if(!ctx)return file;ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);const blob=await new Promise(resolve=>canvas.toBlob(resolve,file.type,.85));return blob&&blob.type===file.type&&blob.size>0&&blob.size<file.size?new File([blob],file.name,{type:file.type,lastModified:file.lastModified}):file;}catch{return file;}finally{bitmap?.close();}
}
async function uploadFile(file,purpose){
 if(!file?.size)throw Error('Выбери файл.');
 const g=sessionGen,employee=user?.id,signal=sessionAbort.signal;
 if(!employee)throw new DOMException('Сессия изменилась','AbortError');
 if(purpose==='avatar')file=await optimizeAvatar(file);
 assertSession(g);
 if(file.size>(purpose==='transport'?1000000:(purpose==='avatar'?5:50)*1024*1024))throw Error('Размер файла превышает лимит.');
 let r;try{r=await fetch(purpose==='transport'?'/api/transport/upload':(purpose==='academy'?'/api/academy/upload?':'/api/storage/upload?')+new URLSearchParams({purpose,name:file.name}),{method:'POST',body:file,headers:{'Content-Type':'application/octet-stream','X-Cactus-Employee':employee},signal});}catch(e){if(g!==sessionGen||e.name==='AbortError')throw new DOMException('Сессия изменилась','AbortError');throw Error('Нет ответа при загрузке файла. Сохранение не подтверждено.');}
 const requestId=r.headers.get('x-request-id');let x;try{x=await r.json();}catch{throw Error('Сервер вернул некорректный ответ при загрузке файла (HTTP '+r.status+').'+(requestId?' Код: '+requestId:''));}if(g!==sessionGen)throw new DOMException('Сессия изменилась','AbortError');if(!r.ok)throw Error((x.error||'Не удалось загрузить файл.')+(requestId?' Код: '+requestId:''));if(!x.id)throw Error('Сервер не подтвердил сохранение файла.');return {objectId:x.id};
}
async function encodeChatFile(file){if(file?.size)return uploadFile(file,'chat');}
let disconnectChat=null;








const taskStatus=['Новая','В работе','На проверке','Готово','Отменена'];
const eventTheme={mint:'Мятная',forest:'Лесная',gold:'Золотая',sky:'Небесная',rose:'Розовая'};
const eventFont={system:'Основной',serif:'С засечками',round:'Округлый'};
const options=(items,value)=>items.map(([id,title])=>`<option value="${esc(id)}" ${id===value?'selected':''}>${esc(title)}</option>`).join('');
const formValues=form=>Object.fromEntries(new FormData(form));
function attachForm(id,callback){
 const form=document.getElementById(id);
 if(form)form.onsubmit=run(form.querySelector('button[type=submit]'),()=>callback(formValues(form)));
}
const priorities=['Низкий','Обычный','Высокий','Срочно'];
const choose=(label,name,items,value='',empty='— Не выбрано —')=>`<label class="lab">${esc(label)}<select name="${name}"><option value="">${esc(empty)}</option>${options(items,value||'')}</select></label>`;
const listPairs=items=>items.map(x=>[x.id,x.title||x.name]);
const checkLines=text=>String(text||'').split('\n').map(x=>x.trim()).filter(Boolean);




let tasksTab='list',taskContainer=null,taskSort='due';






async function eventsView(ticket,selected=null,focus=null){
 const data=focus?await api('/events?focus='+encodeURIComponent(focus)):await api('/events');if(ticket!==viewNo)return;
 const t=data.events.find(event=>event.id===selected);
 layout(`<h1>События компании</h1>
 ${data.canWrite?`<details class="panel section" ${t?'open':''}><summary>${t?'Редактировать событие':'Новое событие'}</summary><form id="saveEvent">
  <label class="lab">Название<input name="title" maxlength="120" required value="${esc(t?.title)}"></label>
  <label class="lab">Описание<textarea name="description" maxlength="2000">${esc(t?.description)}</textarea></label>
  <div class="row"><label class="lab">Начало<input name="start" type="date" required value="${esc(t?.start)}"></label><label class="lab">Окончание<input name="end" type="date" required value="${esc(t?.end)}"></label></div>
  <div class="row"><label class="lab">Тема<select name="theme">${options(Object.entries(eventTheme),t?.theme??'mint')}</select></label><label class="lab">Шрифт<select name="font">${options(Object.entries(eventFont),t?.font??'system')}</select></label></div>
  <label class="row"><input style="width:auto" name="active" type="checkbox" ${t?.active===false?'':'checked'}>Показывать сотрудникам</label>
  <button type="submit" class="primary">Сохранить</button> ${t?'<button type="button" id="eventCancel">Отмена</button>':''}
 </form></details>`:''}
 <section class="panel section">${data.events.length?data.events.map(e=>`<article class="item-card event-card ${focus===e.id?'notice-focus':''}" data-event-id="${esc(e.id)}" data-event-theme="${esc(e.theme)}" data-event-font="${esc(e.font)}">
 <div class="row between"><h2>${esc(e.title)}</h2>${data.canWrite?`<button data-event="${esc(e.id)}">Редактировать</button>`:''}</div>
 <p>${esc(e.start)} — ${esc(e.end)} ${e.active?'':'· Скрыто'}</p><p class="content-text">${esc(e.description)}</p>
 </article>`).join(''):'<p>Событий нет.</p>'}</section>`);
 attachForm('saveEvent',async values=>{await api('/events',{...values,active:values.active==='on',...(t?{id:t.id,version:t.version}:{})});await view();});
 if(document.getElementById('eventCancel')) document.getElementById('eventCancel').onclick=()=>view();
 for(const b of root.querySelectorAll('[data-event]'))b.onclick=()=>eventsView(ticket,b.dataset.event).catch(error);
 if(focus)root.querySelector('.notice-focus')?.scrollIntoView({block:'center'});
}


let documentUrl;





async function profileView(ticket){
 const g=sessionGen;const [data,directory]=await Promise.all([api('/profile'),user.owner?api('/directory'):Promise.resolve(null)]);if(g!==sessionGen||ticket!==viewNo)return;if(directory)snapshot.staffDirectory=directory;snapshot.profile=data;
 const years=(date)=>{if(!date)return '';const a=date.split('-').map(Number),b=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Vladivostok'}).format(new Date()).split('-').map(Number),n=b[0]-a[0]-(b[1]<a[1]||b[1]===a[1]&&b[2]<a[2]?1:0);return n>=0?n+' лет':'';};
 const detail=(name,value)=>`<div><small>${esc(name)}</small><strong>${esc(value||'Не указано')}</strong></div>`;
 layout(`<h1>Профиль</h1><section class="panel section">
  <div class="row"><div class="profile-image">${data.avatar_version?`<img alt="" src="/api/profile/avatar?v=${encodeURIComponent(data.avatar_version)}">`:`<span aria-hidden="true">${esc(([data.surname,data.first_name,data.patronymic].filter(Boolean).join(' ')||data.name||'К')[0].toUpperCase())}</span>`}</div>
  <div class="profile-title"><h2>${esc([data.surname,data.first_name,data.patronymic].filter(Boolean).join(' ')||data.name)}</h2><p>${[data.department,data.position_title].filter(Boolean).map(esc).join(' · ')||'Личный профиль'}</p></div></div>
  <div class="profile-details">${detail('ФИО',[data.surname,data.first_name,data.patronymic].filter(Boolean).join(' ')||data.name)}${detail('Должность',data.position_title)}${detail('Возраст',years(data.birthday))}${detail('Стаж',years(data.hired))}${detail('Отдел',data.department)}${detail('Электронная почта',data.email?.endsWith('@example.invalid')?'':data.email)}${detail('Телефон',data.phone)}${detail('Дата приёма',data.hired)}${detail('Дата рождения',data.birthday)}</div><div class="row form-buttons profile-actions"><button id="editProfile" type="button" class="primary">Редактировать профиль</button><button id="editPhoto" type="button">Изменить фото</button><button id="editPassword" type="button">Сменить пароль</button><a class="btn" href="#help">Знакомство с Линком</a></div></section><section id="profileEditPanel" class="panel section" hidden><div class="row between"><h2>Редактирование профиля</h2><button data-close-profile="profileEditPanel" type="button">Отмена</button></div><form id="profileName" class="actions"><label class="lab">Логин для входа
  <input name="username" required maxlength="25" value="${esc(data.username??'')}" autocomplete="off"></label>
  ${user.owner?field('ФИО, если кадровые поля не заполнены','name="displayName" required maxlength="160" value="'+esc(data.name)+'"'):''}${field('Контактный телефон','name="phone" type="tel" maxlength="35" value="'+esc(data.phone)+'"')}${user.owner?`<div class="plus-grid">${[['surname','Фамилия'],['first_name','Имя'],['patronymic','Отчество'],['position_title','Должность'],['birthday','Дата рождения'],['hired','Дата приёма']].map(([k,label])=>field(label,`name="${k}" ${['birthday','hired'].includes(k)?'type="date"':'maxlength="100"'} value="${esc(data[k]||'')}"`)).join('')}<label class="lab">Отдел<select name="departmentId"><option value="">Без отдела</option>${options((snapshot.staffDirectory?.departments||[]).filter(d=>d.active).map(d=>[d.id,d.name]),data.department_id)}</select></label></div>`:''}<button type="submit" class="primary">Сохранить профиль</button></form>
  </section><section id="profilePhotoPanel" class="panel section" hidden><div class="row between"><h2>Фото профиля</h2><button data-close-profile="profilePhotoPanel" type="button">Отмена</button></div><form id="profilePhoto" class="actions">
    <label class="lab">Фото профиля<input type="file" name="picture" accept="image/png,image/jpeg,image/webp" required></label>
    <button type="submit" class="primary">Загрузить фото</button>
    ${data.avatar_version?'<button type="button" id="deleteProfilePhoto">Удалить фото</button>':''}
  </form>
  </section><section id="profilePasswordPanel" class="panel section" hidden><div class="row between"><h2>Смена пароля</h2><button data-close-profile="profilePasswordPanel" type="button">Отмена</button></div><form id="passwordChange">
    <label class="lab">Текущий пароль<input type="password" name="current" required autocomplete="current-password"></label>
    <label class="lab">Новый пароль<input type="password" name="password" minlength="${passwordMin}" maxlength="200" required autocomplete="new-password"></label>
    <button type="submit">Сменить пароль</button>
  </form>
 </section>`);
 const profilePanels=['profileEditPanel','profilePhotoPanel','profilePasswordPanel'];function openProfilePanel(id){for(const name of profilePanels)$(name).hidden=name!==id;if(id){$(id).scrollIntoView({block:'start'});$(id).querySelector('input')?.focus();}}$('editProfile').onclick=()=>openProfilePanel('profileEditPanel');$('editPhoto').onclick=()=>openProfilePanel('profilePhotoPanel');$('editPassword').onclick=()=>openProfilePanel('profilePasswordPanel');root.querySelectorAll('[data-close-profile]').forEach(b=>b.onclick=()=>openProfilePanel(null));
 attachForm('passwordChange',async values=>{
   await api('/profile/password',values);announceSessionChange();endLocalSession();
 });
 attachForm('profileName',async values=>{
   snapshot.profile=await api('/profile',values);delete snapshot.staffDirectory;setUser({...user,name:snapshot.profile.name,warehouse:snapshot.profile.warehouse});await view();
 });
 attachForm('profilePhoto',async ({picture})=>{snapshot.profile=await api('/profile/avatar',await uploadFile(picture,'avatar'));await view();});
 const remove=document.getElementById('deleteProfilePhoto');
 if(remove)remove.onclick=run(remove,async()=>{snapshot.profile=await api('/profile/avatar',{remove:true});await view();});
}

async function notificationsView(ticket,params=new URLSearchParams()){
 let category=Object.hasOwn(noticeCategories,params.get('category'))?params.get('category'):'all',state=Object.hasOwn(noticeStates,params.get('state'))?params.get('state'):'active',data=null,serial=0;const g=sessionGen;
 const valid=()=>ticket===viewNo&&g===sessionGen;
 async function load(append=false){const n=++serial;const q=new URLSearchParams({category,state,limit:'25'});if(append&&data?.next)q.set('after',data.next);const result=await api('/notifications?'+q);if(!valid()||n!==serial)return;
  if(append){const seen=new Set(data.items.map(x=>x.key));result.items=[...data.items,...result.items.filter(x=>!seen.has(x.key))];}data=result;snapshot.notifications={...snapshot.notifications,unread:data.unread};noticeAvailability(false);renderTop();draw();}
 function draw(){if(!valid())return;layout(noticeMarkup({category,state,data,esc}));
  $('noticeCategory').onchange=()=>{category=$('noticeCategory').value;load().catch(error);};$('noticeState').onchange=()=>{state=$('noticeState').value;load().catch(error);};
  $('refreshNotifications').onclick=run($('refreshNotifications'),()=>load());$('noticeMore').onclick=run($('noticeMore'),()=>load(true));
  $('noticeReadAll').disabled=!(category==='all'?data.unread:data.categories?.[category]?.unread);
  $('noticeReadAll').onclick=run($('noticeReadAll'),async()=>{await api('/notifications/read',{all:true,category});await load();});
  root.querySelectorAll('[data-mark-notice]').forEach(b=>b.onclick=run(b,async()=>{await api('/notifications/read',{key:b.dataset.markNotice});await load();}));
  root.querySelectorAll('[data-notify]').forEach(a=>a.onclick=run(a,async()=>{await api('/notifications/read',{key:a.dataset.notify});const counts=await loadHomeBadges();if(!valid())return;snapshot.notifications=counts;noticeAvailability(false);renderTop();openWorkspaceTab(a.hash);}));
 }
 try{await load();}catch(e){if(!valid()||e.name==='AbortError')return;noticeAvailability(true);renderTop();layout(pageTitle('Уведомления')+`<section class="panel section" role="status"><p>Не удалось загрузить уведомления.</p><button type="button" id="noticeRetry">Повторить</button><details><summary>Информация</summary><p>${esc(e.message)}</p></details></section>`);$('noticeRetry').onclick=()=>void view();}
}

















function pageTitle(title){return `<div class="page-heading"><h1>${esc(title)}</h1></div>`;}




function bindGlobalSearch(){
 const trigger=$('globalSearch'),dialog=$('searchDialog'),input=$('searchInput'),results=$('searchResults');let seq=0,timer,offset=0,remote=[],hasMore=false,partial=false;
 const norm=x=>String(x||'').trim().toLocaleLowerCase('ru').replaceAll('ё','е');
 const names={employee:'Сотрудник',department:'Подразделение',revision:'Ревизия',task:'Задача',project:'Проект',flow:'Поток',template:'Шаблон задачи',document:'Документ',documentTemplate:'Шаблон документа',event:'Событие',peer:'Чат',group:'Группа',directMessage:'Сообщение',groupMessage:'Сообщение в группе',quiz:'Тест'};
 const destination=x=>({employee:'directory/'+x.id,department:'departments/'+x.id,revision:'r/'+x.id,task:'tasks/'+x.id,project:'project/'+x.id,flow:'flow/'+x.id,template:'task-template/'+x.id,documentTemplate:'documents/'+x.id,event:'events',peer:'messages/'+x.id,group:'groups/'+x.id,directMessage:'messages/'+x.id,groupMessage:'groups/'+x.id,quiz:'tests/'+x.id})[x.type];
 const close=()=>{++seq;clearTimeout(timer);dialog.hidden=true;input.setAttribute('aria-expanded','false');trigger.classList.remove('search-active');};
 const draw=(busy=false,failed=false)=>{const term=norm(input.value);if(!term){dialog.hidden=true;input.setAttribute('aria-expanded','false');return;}
  const sections=[...choices(),['profile','Мой профиль'],['settings','Настройки'],['help','Знакомство с Линком'],...(user.owner?[['management','Управление'],['hrarchive','Архив HR'],['maintenance','Обслуживание'],['diagnostics','Диагностика'],['storage','Хранилище']]:[]),...(accountingAccess()?[['payroll','Расчёт показателей'],['payroll-summary','Свод зарплаты'],['payroll-staff','Сотрудники и мотивации'],['timesheet','Табель'],['payments','Выплаты'],['accountable','Подотчёт'],['salary','Начисления']].filter(([k])=>({payroll:canScope('payroll.manage'),'payroll-summary':canScope('payroll.manage'),'payroll-staff':canScope('payroll.manage'),timesheet:timeAccess(),payments:paymentAccess(),accountable:accountableAccess(),salary:salaryAccess()})[k]):[])].filter(([id,label])=>norm(label).includes(term));
  const unique=[...new Map(sections.map(x=>[x[0],x])).values()];
  const row=(href,label,type,detail='',external=false)=>`<a class="search-hit" href="${esc(href)}" ${external?'target="_blank" rel="noopener"':''}><span><strong>${esc(label||'Без названия')}</strong>${detail?`<small>${esc(detail)}</small>`:''}</span><span class="search-type">${esc(type)}</span></a>`;
  results.innerHTML=unique.map(([id,label])=>row('#'+id,label,'Раздел')).join('')+remote.map(x=>x.type==='document'?row('#library/'+encodeURIComponent(x.id),x.label,names[x.type],x.detail):destination(x)?row('#'+destination(x),x.label,names[x.type],x.detail):'').join('')+(!busy&&(failed||partial)?'<p class="search-hint search-unavailable" role="status">'+(unique.length||remote.length?'Часть результатов недоступна':'Поиск временно недоступен')+'</p>':!busy&&!unique.length&&!remote.length?'<p class="search-hint">Ничего не найдено</p>':!busy&&hasMore?'<button type="button" id="searchMore">Показать ещё</button>':'');
  dialog.hidden=!results.innerHTML;input.setAttribute('aria-expanded',String(!dialog.hidden));
  results.querySelectorAll('a').forEach(a=>a.onclick=e=>{const same=a.getAttribute('href')===location.hash;close();if(same){e.preventDefault();void view();}});if($('searchMore'))$('searchMore').onclick=()=>load(true);
 };
 async function load(append=false){if(!user||!input.value.trim())return;const n=++seq,g=sessionGen,term=input.value.trim();if(!append){remote=[];offset=0;hasMore=false;partial=false;}draw(true);try{const r=await api('/search?'+new URLSearchParams({q:term,offset}));if(n!==seq||g!==sessionGen||input.value.trim()!==term)return;remote=remote.concat(r.items);offset+=r.items.length;hasMore=r.more;partial=!!r.partial;draw();}catch(e){if(n===seq&&g===sessionGen)draw(false,true);}}
 const onInput=()=>{clearTimeout(timer);++seq;remote=[];offset=0;hasMore=false;partial=false;if(!input.value.trim()){dialog.hidden=true;input.setAttribute('aria-expanded','false');return;}draw(true);timer=setTimeout(()=>void load(),150);};
 input.oninput=onInput;input.onfocus=()=>{if(!user)return;trigger.classList.add('search-active');if(input.value.trim())onInput();};
 trigger.querySelector('svg').onclick=()=>input.focus();document.addEventListener('pointerdown',e=>{if(!trigger.contains(e.target)&&!dialog.contains(e.target))close();});window.addEventListener('hashchange',close);
 document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&user&&!trigger.hidden&&!document.body.classList.contains('cl-isolated-cabinet')){e.preventDefault();input.focus();input.select();}else if(e.key==='Escape'&&(!dialog.hidden||document.activeElement===input)){close();input.blur();}else if(e.key==='Enter'&&document.activeElement===input&&!dialog.hidden){e.preventDefault();results.querySelector('a')?.click();}else if(e.key==='ArrowDown'&&document.activeElement===input&&!dialog.hidden){e.preventDefault();results.querySelector('a')?.focus();}});
}

const release='26.12.65';
const monthNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Vladivostok',year:'numeric',month:'2-digit'}).format(new Date());
const currencyFormat=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});const rub=c=>c==null?'—':currencyFormat.format(c/100);
const dateLabel=s=>s?new Date(s).toLocaleString('ru-RU',{timeZone:'Asia/Vladivostok'}):'Не зафиксировано';
const durationLabel=(start,end)=>{if(!start||!end)return 'Не зафиксировано';const m=Math.max(0,Math.floor((Date.parse(end)-Date.parse(start))/60000));return `${Math.floor(m/60)} ч ${m%60} мин`;};
function resultTable(columns,rows,variant=""){return `<div class="summary-scroll plus-table result-table ${variant==='staff'?'rv-staff-table':''}" tabindex="0" role="region" aria-label="Таблица: ${esc(columns.join(', '))}. Доступна горизонтальная прокрутка"><table class="summary-table"><thead><tr>${columns.map(c=>`<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(v=>`<td>${esc(v==null?'—':v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;}
function saveDownload(name,text,type='text/csv;charset=utf-8'){const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function safeCSV(rows){return '\uFEFF'+rows.map(row=>row.map(v=>{let s=String(v??'');if(typeof v==='string'&&/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}).join(';')).join('\r\n');}
async function downloadXlsx(name,tab,rows){const {reportWorkbook}=await import('/report-workbook.mjs');saveDownload(name,reportWorkbook([[tab,rows]]),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');}





const inventoryCols=['Участок','Артикул','Номенклатура','Характеристика','Адрес','По учёту'];const inventoryKeys=['section','sku','name','variant','address','expected'];
const inventoryCSV=rows=>[inventoryCols.join(';'),...rows.map(r=>inventoryKeys.map(k=>'"'+String(r[k]??'').replaceAll('"','""')+'"').join(';'))].join('\n');
async function inventoryView(ticket,warehouse=''){
 const {books}=await api('/plus/inventory');if(ticket!==viewNo)return;let data=warehouse?await api('/plus/inventory?warehouse='+encodeURIComponent(warehouse)):{warehouse:'',version:null,rows:[]};if(ticket!==viewNo)return;let rows=data.rows.map(r=>({...r})),page=0,dirty=false;
 layout(pageTitle('Сохранённые остатки','Необязательный справочник для повторного использования выгрузок учётной системы при создании ревизии.')+'<a class="btn" href="#revisions">← К ревизиям</a>'+`<section class="panel section"><div class="plus-grid"><label class="lab">Сохранённые склады<select id="bookSelect"><option value="">Выбрать склад</option>${options(books.map(b=>[b.warehouse,b.warehouse+' · '+b.count+' поз.']),warehouse)}</select></label>${user.owner?'<form id="newBook" class="row">'+field('Новый склад','name="warehouse" required maxlength="120"')+'<button type="submit">Открыть таблицу</button></form>':''}</div></section>${warehouse?`<section class="panel section"><div class="row between"><h2>${esc(warehouse)}</h2><span id="bookCount" class="muted"></span></div>${user.owner?`<details><summary>Вставить остатки целиком</summary><label class="lab">Таблица TSV или CSV с заголовками<textarea id="bookPaste" rows="5" placeholder="${esc(inventoryCols.join('\t'))}"></textarea></label><button id="bookPasteBtn">Заменить строки в редакторе</button><label class="lab">Excel / CSV<input id="bookFile" type="file" accept=".xlsx,.xls,.csv,.tsv,.txt"></label><details class="cl-context-info"><summary>Информация</summary><p>Файл не требуется: можно вставить данные прямо в ячейки. При сохранении проверяются количество и участки.</p></details></details><div class="row form-buttons"><button id="bookAdd">Добавить строку</button><button id="bookSave" class="primary">Сохранить остатки</button></div>`:''}<div class="summary-scroll plus-table inventory-grid"><table class="summary-table"><thead><tr><th>№</th>${inventoryCols.map(c=>`<th>${c}</th>`).join('')}${user.owner?'<th></th>':''}</tr></thead><tbody id="bookRows"></tbody></table></div><div class="row form-buttons"><button id="bookPrev">Назад</button><span id="bookPage"></span><button id="bookNext">Далее</button><button id="bookDownload">Скачать CSV</button></div></section>`:''}`);
 const navigate=w=>{if(dirty&&!confirm('Несохранённые изменения будут потеряны. Продолжить?'))return;inventoryView(++viewNo,w).catch(error);};$('bookSelect').onchange=()=>navigate($('bookSelect').value);attachForm('newBook',d=>navigate(d.warehouse.trim()));if(!warehouse)return;
 const size=80,body=$('bookRows');function draw(){const max=Math.max(0,Math.ceil(rows.length/size)-1);page=Math.min(max,page);body.innerHTML=rows.slice(page*size,(page+1)*size).map((r,i)=>`<tr><td>${page*size+i+1}</td>${inventoryKeys.map(k=>`<td>${user.owner?`<input data-row="${page*size+i}" data-col="${k}" aria-label="${esc(k)} ${page*size+i+1}" value="${esc(r[k])}">`:esc(r[k])}</td>`).join('')}${user.owner?`<td><button class="danger" data-remove="${page*size+i}" aria-label="Удалить строку">×</button></td>`:''}</tr>`).join('');$('bookCount').textContent=rows.length+' позиций'+(dirty?' · не сохранено':'');$('bookPage').textContent=`${page+1} / ${max+1}`;$('bookPrev').disabled=page===0;$('bookNext').disabled=page===max;body.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{rows.splice(+b.dataset.remove,1);dirty=true;draw();});}draw();$('bookPrev').onclick=()=>{page--;draw();};$('bookNext').onclick=()=>{page++;draw();};$('bookDownload').onclick=()=>saveDownload('CACTUS-stock.csv',safeCSV([inventoryCols,...rows.map(r=>inventoryKeys.map(k=>k==='expected'||k==='section'?Number(r[k]):r[k]))]));
 if(!user.owner)return;const blank=()=>Object.fromEntries(inventoryKeys.map(k=>[k,'']));body.oninput=e=>{const a=e.target;if(a.dataset.col){rows[+a.dataset.row][a.dataset.col]=a.value;dirty=true;$('bookCount').textContent=rows.length+' позиций · не сохранено';}};body.onpaste=e=>{const a=e.target;if(!a.dataset.col)return;const text=e.clipboardData.getData('text/plain');if(!/[\t\n]/.test(text))return;e.preventDefault();const from=+a.dataset.row,col=inventoryKeys.indexOf(a.dataset.col),matrix=text.trimEnd().split(/\r?\n/).map(r=>r.split('\t'));if(from+matrix.length>12000){error(Error('До 12 000 позиций.'));return;}matrix.forEach((cells,i)=>{rows[from+i]??=blank();cells.forEach((v,j)=>{if(inventoryKeys[col+j])rows[from+i][inventoryKeys[col+j]]=v;});});dirty=true;draw();};$('bookAdd').onclick=()=>{if(rows.length>=12000)return;rows.push(blank());dirty=true;page=Math.floor((rows.length-1)/size);draw();body.querySelector('tr:last-child input')?.focus();};$('bookPasteBtn').onclick=run($('bookPasteBtn'),()=>{if(rows.length&&!confirm('Заменить текущие строки в редакторе?'))return;rows=csv($('bookPaste').value);dirty=true;page=0;draw();});$('bookFile').onchange=async()=>{try{const f=$('bookFile').files[0];if(!f)return;if(f.size>8*1024*1024)throw Error('Файл до 8 МБ.');if(/\.xlsx?$/i.test(f.name)){const mod=await import('/inventory-import.mjs'),w=mod.openInventoryWorkbook(await f.arrayBuffer());let sheet=w.SheetNames[0];if(w.SheetNames.length>1){sheet=prompt('Выбери лист: '+w.SheetNames.join(', '),sheet);if(!sheet)return;}rows=await mod.importInventorySheet(w,sheet);}else rows=csv(await f.text());if(ticket!==viewNo)return;dirty=true;page=0;draw();}catch(e){error(e);}};$('bookSave').onclick=run($('bookSave'),async()=>{const result=await api('/plus/inventory',{warehouse,version:data.version,rows});data.version=result.version;dirty=false;draw();$('bookCount').textContent=result.count+' позиций · сохранено';});}

let alertWatcher=null,alertCursor=null,alertBusy=false;const systemAlerts=new Set();
const localGet=(k,d)=>{try{return localStorage.getItem(k)??d;}catch{return d;}};
const localSet=(k,v)=>{try{localStorage.setItem(k,v);}catch{}};
const alertKinds={task:'Задачи',notification:'Уведомления',message:'Сообщения'};
const alertBits={task:1,message:2,notification:4};
const alertKey=(kind,channel)=>`cactus-alert:${user?.id}:${channel}:${kind}`;
const alertOn=(kind,channel)=>localGet(alertKey(kind,channel),channel==='sound'?localGet('cactus-alert-'+kind,'on'):'on')!=='off';
const pushPrefs=()=>({mask:Object.keys(alertBits).reduce((n,k)=>n+(alertOn(k,'push')?alertBits[k]:0),0),vibrate:localGet(`cactus-push-vibrate:${user?.id}`,'on')!=='off'});
async function claimAlertEvents(events,employee){const k=`cactus-alert-seen:${employee}`;const claim=()=>{let seen=[];try{seen=JSON.parse(localGet(k,'[]'));if(!Array.isArray(seen))seen=[];}catch{}const existing=new Set(seen),fresh=[];for(const event of events){const key=`${event.cursor}:${event.created}:${event.kind}`;if(!existing.has(key)){existing.add(key);seen.push(key);fresh.push(event);}}localSet(k,JSON.stringify(seen.slice(-300)));return fresh;};
 if(navigator.locks?.request){try{return await navigator.locks.request(k,claim);}catch{}}return claim();}
function alertVibration(kind){if(!alertOn(kind,'vibrate')||!matchMedia('(pointer:coarse)').matches)return;try{navigator.vibrate?.(({task:[80,50,100],message:[45],notification:[70,70,70]})[kind]||[50]);}catch{}}

function haptic(pattern){if(localGet('cactus-haptic','on')!=='off'&&matchMedia('(pointer:coarse)').matches)try{navigator.vibrate?.(pattern);}catch{}}
function alertSound(kind,preview=false){if(!preview&&!alertOn(kind,'sound'))return;try{const A=window.AudioContext||window.webkitAudioContext;if(!A)return;audioContext??=new A();const notes={task:[440,660,880],notification:[620,820],message:[980,740]}[kind];if(!notes)return;const play=()=>{const volume=Math.max(0,Math.min(100,Number(localGet('cactus-alert-volume','80'))||0));if(!volume)return;const start=audioContext.currentTime;notes.forEach((freq,i)=>{const t=start+i*.13,o=audioContext.createOscillator(),v=audioContext.createGain();o.type='sine';o.frequency.value=freq;v.gain.setValueAtTime(.001,t);v.gain.linearRampToValueAtTime(.24*volume/100,t+.015);v.gain.exponentialRampToValueAtTime(.001,t+.115);o.connect(v);v.connect(audioContext.destination);o.start(t);o.stop(t+.12);});};if(audioContext.state==='suspended'){if(preview)audioContext.resume().then(play).catch(()=>{});}else play();}catch{}}
document.addEventListener('pointerdown',()=>{try{const A=window.AudioContext||window.webkitAudioContext;if(A){audioContext??=new A();if(audioContext.state==='suspended')audioContext.resume().catch(()=>{});}}catch{}},{passive:true});
function toastAlert(kind,path){let area=$('alertToasts');if(!area){area=document.createElement('div');area.id='alertToasts';area.className='alert-toasts';area.setAttribute('role','status');document.body.append(area);}const a=document.createElement('a');a.className='alert-toast';const safe=typeof path==='string'&&((kind==='notification'&&/^\/#announcements\?id=[a-f0-9-]{36}$/.test(path))||(kind==='task'&&/^\/#tasks\/task_[a-f0-9-]{36}$/.test(path))||(kind==='message'&&(/^\/#messages\/[-_a-zA-Z0-9]{1,128}$/.test(path)||/^\/#groups\/group_[a-f0-9-]{36}$/.test(path))));a.href=safe?path:'#'+({task:'tasks',message:'messages',notification:'notifications'})[kind];a.textContent=({task:'Изменения в задачах',message:'Новое сообщение',notification:'Новое уведомление'})[kind];area.append(a);while(area.children.length>3)area.firstChild.remove();setTimeout(()=>a.remove(),4800);}
let presenceWatcher=null;
function stopAlerts(){presenceWatcher?.dispose();presenceWatcher=null;alertWatcher?.dispose();alertWatcher=null;alertCursor=null;alertBusy=false;systemAlerts.clear();$('alertToasts')?.remove();}
async function pollAlerts(){if(!user||document.hidden||navigator.onLine===false||alertBusy)return;const g=sessionGen,employee=user.id;alertBusy=true;try{
 const old=alertCursor,epoch=writeEpoch,r=await api('/push/feed?badges=1'+(old===null?'':'&after='+old));if(g!==sessionGen)return;alertCursor=r.cursor;
 const fresh=await claimAlertEvents(r.events,employee);if(g!==sessionGen)return;
 const kinds=[...new Set(fresh.map(x=>x.kind))].filter(k=>Object.hasOwn(alertKinds,k));
 for(const kind of kinds){const list=fresh.filter(x=>x.kind===kind),last=list.at(-1);if(list.some(x=>!systemAlerts.has(x.cursor))){alertSound(kind);alertVibration(kind);toastAlert(kind,last?.path);if(last?.path?.startsWith('/#announcements?id=')){const id=last.path.split('=')[1];api('/notifications/announcements').then(r=>{if(g!==sessionGen)return;const a=r.received.find(x=>x.id===id);if(!a)return;const area=$('alertToasts'),link=area?.lastElementChild;if(link?.getAttribute('href')===last.path){link.textContent=a.title+' — '+a.message;link.classList.add('ann-toast');}}).catch(()=>{});}}}
 const n=r.badges;if(g===sessionGen&&epoch===writeEpoch&&n){const previous=snapshot.notifications?.unread;if(Number.isInteger(n.unread)){snapshot.notifications={...snapshot.notifications,unread:n.unread};noticeAvailability(false);renderTop();}if(Number.isInteger(n.chatUnread))setChatUnread(n.chatUnread);if(topMode==='inbox'&&(r.events.length||Number.isInteger(n.unread)&&n.unread!==previous))showInbox(true);if(location.hash==='#notifications'&&(r.events.length||Number.isInteger(n.unread)&&n.unread!==previous))$('refreshNotifications')?.classList.add('notice-focus');}
 }catch{}finally{if(g===sessionGen)alertBusy=false;}}
const pushSupported=()=>isSecureContext&&'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window;
const pushKey=()=>`cactus-push-enabled:${user?.id}`;
const appleMobile=()=>/iPhone|iPad|iPod/i.test(navigator.userAgent)||(/Mac/i.test(navigator.platform||'')&&navigator.maxTouchPoints>1);
const installedWebApp=()=>navigator.standalone===true||matchMedia('(display-mode: standalone)').matches||matchMedia('(display-mode: fullscreen)').matches;
function pushSetupHint(){if(appleMobile()&&!installedWebApp())return 'На iPhone: открой Линк в Safari → Поделиться → На экран «Домой». Запусти с иконки, войди и включи push (iOS 16.4+).';if(!pushSupported())return 'Открой Линк в Chrome на Android или Safari на iPhone, а не во встроенном браузере мессенджера.';return '';}
// Prepare the subscription before the tap, so Safari can subscribe from a user gesture.
let applePushReady=null;
async function prepareApplePush(){const generation=sessionGen;applePushReady=null;const config=await api('/push/config');if(!config.available)throw Error('Облачные push ещё не настроены.');const raw=pushKeyBytes(config.publicKey),reg=await pushRegistration();const sub=await reg.pushManager.getSubscription();assertSession(generation);const old=sub?.options?.applicationServerKey?new Uint8Array(sub.options.applicationServerKey):null;applePushReady={generation,raw,reg,sub,stale:!!(old&&(old.length!==raw.length||old.some((v,i)=>v!==raw[i])))};return applePushReady;}

async function pushRegistration(){
 try{
  const registration=await navigator.serviceWorker.register('/sw.js',{scope:'/'});
  return await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('timeout')),15000))]);
 }catch{throw Error('Браузер не запустил фоновый обработчик уведомлений. Обнови страницу и проверь, не заблокированы ли service worker.');}
}
function pushKeyBytes(value){try{const raw=Uint8Array.from(atob(String(value).replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-String(value).length%4)%4)),c=>c.charCodeAt(0));if(raw.length!==65||raw[0]!==4)throw Error('invalid');return raw;}catch{throw Error('Сервер вернул некорректный публичный ключ push. Обнови конфигурацию VAPID.');}}
async function savePushSubscription(sub,reg,raw,g){
 assertSession(g);const save=async value=>{const keys=value.toJSON().keys;if(!keys?.p256dh||!keys?.auth)throw Error('Браузер вернул неполную push-подписку.');await api('/push/device',{endpoint:value.endpoint,p256dh:keys.p256dh,auth:keys.auth,...pushPrefs()});assertSession(g);return value;};
 try{return await save(sub);}catch(e){if(e?.status!==410)throw e;assertSession(g);await sub.unsubscribe();assertSession(g);applePushReady=null;let replacement;try{replacement=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:raw});}catch{throw Error('Старая push-подписка удалена. Открой настройки и нажми «Включить push», чтобы создать новую.');}return save(replacement);}
}
async function enablePush({ask=true}={}){
 const hint=pushSetupHint();if(hint)throw Error(hint);
 const g=sessionGen,k=pushKey();
 if(ask&&appleMobile()){
  if(Notification.permission==='denied')throw Error('Уведомления заблокированы. Разреши CACTUS LINK уведомления в настройках iPhone.');
  let ready=applePushReady;if(!ready||ready.generation!==g){await prepareApplePush();throw Error('Устройство подготовлено. Нажми «Включить push» ещё раз.');}
  if(ready.stale){await ready.sub.unsubscribe();await prepareApplePush();throw Error('Старая подписка удалена. Нажми «Включить push» ещё раз.');}
  let sub;try{sub=ready.sub||await ready.reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:ready.raw});}catch(e){throw Error(e?.name==='NotAllowedError'?'Уведомления не разрешены. Проверь настройки iPhone и повтори.':'Не удалось подключить системные уведомления. Повтори подключение.');}
  sub=await savePushSubscription(sub,ready.reg,ready.raw,g);ready.sub=sub;applePushReady=ready;localSet(k,'on');return sub;
 }
 if(ask){let permission;try{permission=await Notification.requestPermission();}catch{throw Error('Браузер не смог запросить разрешение на уведомления. Открой настройки сайта и разреши уведомления.');}if(permission!=='granted')throw Error(permission==='denied'?'Уведомления заблокированы. Разреши их в настройках сайта в браузере, затем повтори подключение.':'Разрешение не выдано. Нажми «Включить push» и подтверди системный запрос.');}
 if(Notification.permission!=='granted')throw Error('Разреши системные уведомления в настройках сайта.');
 assertSession(g);const config=await api('/push/config');if(!config.available)throw Error('Облачные push ещё не настроены.');const raw=pushKeyBytes(config.publicKey),reg=await pushRegistration();if(g!==sessionGen)return;
 let sub;try{sub=await reg.pushManager.getSubscription();}catch{throw Error('Браузер не смог прочитать push-подписку. Обнови страницу и повтори.');}assertSession(g);
 const oldKey=sub?.options?.applicationServerKey?new Uint8Array(sub.options.applicationServerKey):null;
 if(oldKey&&(oldKey.length!==raw.length||oldKey.some((x,i)=>x!==raw[i]))){await sub.unsubscribe();assertSession(g);sub=null;}
 if(!sub){try{sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:raw});}catch(e){throw Error(e?.name==='NotAllowedError'?'Браузер запретил push-подписку. Разреши уведомления в настройках сайта и повтори.':'Браузер не смог создать push-подписку. Проверь соединение, затем нажми «Включить push» ещё раз.');}}
 if(g!==sessionGen)return;sub=await savePushSubscription(sub,reg,raw,g);localSet(k,'on');return sub;
}
async function disablePush(){applePushReady=null;const k=pushKey(),g=sessionGen;if(pushSupported()){const reg=await navigator.serviceWorker.getRegistration('/');const sub=await reg?.pushManager.getSubscription();assertSession(g);if(sub){await api('/push/device',{endpoint:sub.endpoint,remove:true});assertSession(g);await sub.unsubscribe();}}assertSession(g);localSet(k,'off');}
async function testPush(){
 const g=sessionGen;let sub=await enablePush();assertSession(g);if(!sub)throw Error('Подписка не получена.');
 try{return await api('/push/test',{endpoint:sub.endpoint});}
 catch(e){
  if(e?.status!==410)throw e;
  const g=sessionGen,reg=await pushRegistration(),stale=await reg.pushManager.getSubscription();assertSession(g);if(stale)await stale.unsubscribe();applePushReady=null;localSet(pushKey(),'off');
  sub=await enablePush({ask:false});assertSession(g);if(!sub)throw Error('Не удалось перерегистрировать устройство.');
  return api('/push/test',{endpoint:sub.endpoint});
 }
}
function startAlerts(){stopAlerts();const g=sessionGen;presenceWatcher=watchRefresh(()=>api('/presence'),{interval:60000,alive:()=>!!user&&g===sessionGen,initial:true});alertWatcher=watchRefresh(pollAlerts,{interval:refreshIntervals.alerts,alive:()=>!!user&&g===sessionGen,initial:true});if(pushSupported()&&localGet(pushKey(),'auto')!=='off'&&Notification.permission==='granted')enablePush({ask:false}).catch(e=>{console.warn('Push:',e.message);});}
if('serviceWorker'in navigator)navigator.serviceWorker.addEventListener('message',e=>{if(e.data?.type==='cactus-push'){if(Number.isSafeInteger(e.data.cursor)){systemAlerts.add(e.data.cursor);if(systemAlerts.size>300)systemAlerts.delete(systemAlerts.values().next().value);}if(!e.data.test)alertWatcher?.request();}});
function alertSettings(){return `<section class="panel section" id="notificationSettings"><h2>Уведомления и отклик</h2><details class="cl-context-info"><summary>Информация</summary><p>Настройки действуют на этом устройстве. Звук и вибрация внутри Линка независимы от системных push. На iPhone добавь Линк на экран «Домой».</p></details><div class="notice-settings-grid"><div class="notice-setting-columns"><span>Тип сигнала</span><small>Звук</small><small>Вибрация</small><small>Push</small></div>${Object.entries(alertKinds).map(([k,t])=>`<div class="notice-setting-columns"><span>${t}</span>${['sound','vibrate','push'].map(channel=>`<input type="checkbox" data-alert-kind="${k}" data-alert-channel="${channel}" aria-label="${t}: ${{sound:'звук',vibrate:'вибрация',push:'системный push'}[channel]}" ${alertOn(k,channel)?'checked':''}>`).join('')}</div>`).join('')}</div><div class="row form-buttons">${Object.entries(alertKinds).map(([k,t])=>`<button type="button" data-alert-preview="${k}"><span class="sound-preview-icon" aria-hidden="true">▶</span> Звук: ${t.toLowerCase()}</button>`).join('')}</div><label class="sound-setting"><input type="checkbox" id="hapticEnabled" ${localGet('cactus-haptic','on')==='on'?'checked':''}> Виброотклик калькулятора и подтверждений</label><label class="sound-setting"><input type="checkbox" id="pushVibrate" ${pushPrefs().vibrate?'checked':''}> Вибрация системных push (если поддерживается)</label><label class="lab">Громкость сигналов <input type="range" id="alertVolume" min="0" max="100" value="${esc(localGet('cactus-alert-volume','80'))}"></label><div class="row form-buttons"><button type="button" id="pushSave">Сохранить настройки push</button><button type="button" id="pushTest">Проверить системный push</button><button type="button" class="primary" id="pushOn">Включить push на этом устройстве</button><button type="button" id="pushOff">Отключить push</button></div><p id="pushStatus" class="muted" aria-live="polite">${localGet(pushKey(),'off')==='on'?'Подписка сохранена на этом устройстве':'Подписка ещё не подтверждена'}.</p><details class="cl-context-info"><summary>Информация</summary><p class="muted">Системные звуки выбирает ОС; при изменении категорий push старые накопленные сигналы не доставляются повторно. Сами записи остаются в центре уведомлений.</p></details></section>`;}
function bindAlertSettings(){const status=$('pushStatus'),volume=$('alertVolume');if(volume)volume.oninput=()=>localSet('cactus-alert-volume',volume.value);const g=sessionGen;let statusTouched=false;
 const say=txt=>{if(g===sessionGen&&status.isConnected)status.textContent=pushSetupHint()||txt;},actionSay=txt=>{statusTouched=true;say(txt);};
 const hint=pushSetupHint();if(hint){say(hint);$('pushOn').disabled=true;$('pushTest').disabled=true;}else if(appleMobile()){const on=$('pushOn'),test=$('pushTest');on.disabled=test.disabled=true;say('Подготавливаю устройство…');prepareApplePush().catch(e=>actionSay(e.message)).finally(()=>{if(g===sessionGen&&on.isConnected)on.disabled=test.disabled=false;});}
 api('/push/status').then(r=>{if(g!==sessionGen||!status.isConnected||statusTouched)return;const d=r.devices?.[0],delivery=['404','410'].includes(d?.delivery_status)?'подписка истекла — нажми «Включить push» для восстановления':d?.delivery_status==='network_error'?'последняя доставка не удалась: нет связи с push-сервисом':d?.delivery_status==='preparation_error'?'последняя доставка не удалась: проверь VAPID-ключи':d?.delivery_status||'ожидает проверки';say(!r.available?'Серверные ключи push не настроены.':d?'Подписка активна. Последний ответ: '+delivery:'Включи системные уведомления на этом устройстве.');}).catch(()=>{});
 root.querySelectorAll('[data-alert-kind]').forEach(x=>x.onchange=()=>{localSet(alertKey(x.dataset.alertKind,x.dataset.alertChannel),x.checked?'on':'off');if(x.dataset.alertChannel==='push')actionSay('Настройки push изменены. Нажми «Сохранить настройки push».');});
 root.querySelectorAll('[data-alert-preview]').forEach(b=>b.onclick=()=>{alertSound(b.dataset.alertPreview,true);alertVibration(b.dataset.alertPreview);});
 $('hapticEnabled').onchange=()=>localSet('cactus-haptic',$('hapticEnabled').checked?'on':'off');$('pushVibrate').onchange=()=>{localSet(`cactus-push-vibrate:${user?.id}`,$('pushVibrate').checked?'on':'off');actionSay('Настройки push изменены. Нажми «Сохранить настройки push».');};
 $('pushSave').onclick=run($('pushSave'),async()=>{if(!pushSupported()||localGet(pushKey(),'off')==='off'){actionSay('Настройки сохранены на устройстве и применятся при включении push.');return;}const reg=await navigator.serviceWorker.getRegistration('/'),sub=await reg?.pushManager.getSubscription();assertSession(g);if(!sub)throw Error('Сначала включи push на устройстве.');await api('/push/preferences',{endpoint:sub.endpoint,...pushPrefs()});actionSay('Настройки push применены.');});
 $('pushTest').onclick=run($('pushTest'),async()=>{const r=await testPush();actionSay('Push-сервис принял тест: HTTP '+r.status+'. Проверь системный центр уведомлений.');});$('pushOn').onclick=run($('pushOn'),async()=>{await enablePush();actionSay('Push включены для этого устройства.');});$('pushOff').onclick=run($('pushOff'),async()=>{await disablePush();actionSay('Push отключены.');});}
const byteLabel=n=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(n>=1e9?n/1e9:n>=1e6?n/1e6:n/1e3)+(n>=1e9?' ГБ':n>=1e6?' МБ':' КБ');
async function storageView(ticket){const d=await api('/storage/stats');if(ticket!==viewNo)return;const pct=100*d.bytes/d.limit;layout(pageTitle('Файловое хранилище','Документы, фотографии и вложения хранятся отдельно от базы данных.')+`<section class="panel section"><div class="stat-band"><span>Занято<strong>${byteLabel(d.bytes)}</strong></span><span>Лимит приложения<strong>${byteLabel(d.limit)}</strong></span><span>Файлы<strong>${d.objects}</strong></span></div><progress class="task-progress ${pct>=90?'storage-danger':''}" max="100" value="${Math.min(100,pct)}"></progress><p>${pct.toFixed(1)}% · ${pct>=90?'Место заканчивается':pct>=80?'Заполнение выше 80%':'Места достаточно'}</p><div class="stat-band">${d.by.map(x=>`<span>${esc(({document:'Документы',chat:'Мессенджер',avatar:'Аватары',task:'Задачи'})[x.purpose])}<strong>${byteLabel(x.bytes)}</strong><small>${x.objects} файлов</small></span>`).join('')}</div><details class="cl-context-info"><summary>Информация</summary><p class="muted">До 50 МиБ на файл, до 5 МиБ на фото профиля. Лимит приложения 9 ГБ оставляет запас до бесплатных 10 ГБ. Лимит Линка не заменяет контроль тарифа всего аккаунта Backblaze.</p></details></section><section class="panel section"><h2>Проверка подключения</h2><p class="muted">Проверка из Worker: запись, чтение и удаление маленького тестового файла. Не затрагивает документы.</p><button type="button" id="probeStorage">Проверить хранилище</button><p id="probeStorageResult" role="status"></p></section><section class="panel section"><h2>Файлы предыдущих версий</h2><p>Осталось в базе D1: ${d.legacy}. Старые документы доступны без переноса. Переносить можно порциями; ссылки и права сохраняются.</p><button type="button" id="migrateFiles" ${d.legacy?'':'disabled'}>Перенести до 20 файлов</button><output id="moveProgress"></output></section>`);$('probeStorage').onclick=run($('probeStorage'),async()=>{const out=$('probeStorageResult');out.textContent='Проверяю…';try{const r=await api('/storage/probe',{});out.textContent=r.message;}catch(e){out.textContent=e.message||'Проверка не удалась.';}});$('migrateFiles').onclick=run($('migrateFiles'),async()=>{let n=0;for(let i=0;i<20;i++){const r=await api('/storage/migrate',{});if(!r.more)break;if(r.migrated)n++;$('moveProgress').textContent='Перенесено: '+n;}await storageView(++viewNo);});}
function bindPasskeySettings(){
 const g=sessionGen, list=$('passkeyList'), status=$('passkeyStatus'), form=$('passkeyEnroll'), add=$('addPasskey');if(!list)return;
 const valid=()=>g===sessionGen&&list.isConnected;
 async function refresh(){const data=await api('/passkeys');if(!valid())return;list.innerHTML=data.keys.map(k=>`<div class="row between passkey-item"><span>${esc(k.label)} · ${esc(new Date(k.created_at).toLocaleDateString('ru-RU'))}</span><button type="button" data-remove-key="${esc(k.id)}">Удалить</button></div>`).join('');list.querySelectorAll('[data-remove-key]').forEach(b=>b.onclick=run(b,async()=>{if(!confirm('Удалить этот ключ доступа?'))return;await api('/passkeys/delete',{id:b.dataset.removeKey});await refresh();}));}
 if(!passkeysAvailable()){add.disabled=true;status.textContent='Открой LINK в Safari или Chrome по HTTPS.';}else add.onclick=()=>{form.hidden=!form.hidden;if(!form.hidden)form.querySelector('input').focus();};
 form.onsubmit=run(form.querySelector('button'),async()=>{try{await createPasskey(api,new FormData(form).get('password'));if(!valid())return;form.reset();form.hidden=true;status.textContent='Ключ доступа подключён.';await refresh();}finally{form.querySelector('input').value='';}});
 refresh().catch(e=>{if(valid())status.textContent=e.message;});
}
function settingsView(){layout(pageTitle('Настройки','Оформление, звуки и информация о версии.')+appearanceSettings()+alertSettings()+`<section class="panel section"><h2>Безопасность</h2><a class="btn" href="#my-devices">Мои активные устройства</a><div id="passkeySettings" class="actions"><h3>Вход по Face ID / отпечатку</h3><button id="addPasskey" type="button">Подключить ключ доступа</button><form id="passkeyEnroll" hidden><label class="lab">Текущий пароль<input type="password" name="password" autocomplete="current-password" required></label><button class="primary" type="submit">Подключить</button></form><div id="passkeyList"></div><p id="passkeyStatus" role="status"></p></div></section><section class="panel section"><h2>О приложении</h2><p>Версия интерфейса: ${release}</p></section>`);bindAppearance();bindAlertSettings();bindPasskeySettings();}













async function view(){
 hrWorkflowDispose?.();
 disconnectChat?.();disconnectChat=null;
 if(documentUrl){URL.revokeObjectURL(documentUrl);documentUrl=null;}
 const ticket=++viewNo;
 if(hasTimesheetWrites()){
   await waitForTimesheetWrites();
   if(ticket!==viewNo)return;
 }
 if(!user){root.removeAttribute('aria-busy');login();return;}
 if(/^#invite\/[a-f0-9]{64}$/i.test(location.hash)){layout('<section class="panel narrow"><h1>Приглашение</h1><p>Ты уже вошёл в Линк. Выйди из текущего аккаунта, чтобы принять приглашение.</p></section>');return;}
 root.setAttribute('aria-busy','true');
 const revisionMatch=location.hash.slice(1).match(/^r\/([a-f0-9-]{36})$/);
 try{
 const path=location.hash.slice(1);
 const analyticsContext={api,layout,esc,alive:()=>ticket===viewNo,run,error,openWorkspaceTab};
 if(path==='academy'||path.startsWith('academy/'))return await companyCoursesView({...analyticsContext,user,uploadFile},path);
 if(path==='mini-games'||path.startsWith('mini-games?')){location.replace('#home');return;}
 if(path==='warehouse-space'){return await warehouseSpaceView({layout,user,alive:()=>ticket===viewNo});}
 if(path==='transport'||path.startsWith('transport?'))return await transportView({api,layout,esc,alive:()=>ticket===viewNo,run,upload:uploadFile,user,refresh:view},new URLSearchParams(path.split('?')[1]||'').get('month')||'',new URLSearchParams(path.split('?')[1]||'').get('driver')||'');
 if(path==='revision-reports'||/^revision-reports\/[a-f0-9-]{36}$/.test(path)){const id=path.split('/')[1]||'';let tabs='';if(id){try{const d=await api('/revisions/'+id);if(d.manages)tabs=revisionTabs(id,'revision-reports',!!d.prep);}catch{}}if(ticket!==viewNo)return;return await revisionAnalyticsView({...analyticsContext,layout:html=>layout(tabs+html)},id);}
 const editor=path.match(/^(prices|stock-edit)\/([a-f0-9-]{36})$/);if(editor)return await (editor[1]==='prices'?revisionPricesView:revisionStockView)({...analyticsContext,id:editor[2],layout:html=>layout(revisionTabs(editor[2],editor[1],true)+html)});
 const revisionPage=path.match(/^(worksheets|s)\/([a-f0-9-]{36})(?:\?(.*))?$/);
 if(revisionPage?.[1]==='worksheets')return await worksheetsView(ticket,revisionPage[2],new URLSearchParams(revisionPage[3]));
 if(revisionPage?.[1]==='s')return await form(revisionPage[2],ticket,new URLSearchParams(revisionPage[3]));
 if((['salary'].includes(path)&&!salaryAccess())||(['timesheet','timecalendar'].includes(path)&&!timeAccess())||(path==='vacation'&&!canScope('vacation.read'))||(path==='summary'&&!canScope('summary.read'))||(path==='reports'&&!canFeature('reports.read'))||(path==='library'&&!canFeature('library.read'))){layout(pageTitle('Доступ ограничен')+'<p>У твоей учётной записи нет этого разрешения.</p>');return;}
 if(path==='messages'||path.startsWith('messages/'))return await chat(ticket,path.split('/')[1]||'');
 const prep=path.match(/^prep\/([a-f0-9-]{36})$/);if(prep)return await revisionPreparation(prep[1],ticket);
 const progress=path.match(/^progress\/([a-f0-9-]{36})$/);
 if(progress)return await revisionProgressView(ticket,progress[1]);
 const arb=path.match(/^arbitration\/([a-f0-9-]{36})(?:\/(\d+))?$/);
 if(arb)return await arbitrationView(ticket,arb[1],arb[2]);
 const unreceived=path.match(/^unreceived\/([a-f0-9-]{36})$/);
 if(unreceived)return await unreceivedView(ticket,unreceived[1]);
 if(path==='revision-new'){if(user.role==='employee'){layout(pageTitle('Доступ ограничен'));return;}return await newRevision(ticket);}
 if(['revisions','revisions/arb','revisions/catalog'].includes(path)){if(user.role==='employee'){history.replaceState(history.state,'','#revisionCabinet');return await revisionCabinetView(ticket);}if(path==='revisions/catalog')return await revisionsView(ticket);return await controlCabinetView(ticket,0,path==='revisions/arb'?'arb':'check');}
 if(path==='revisionCabinet')return await revisionCabinetView(ticket);
 if(path==='revisionCabinet/personal'){history.replaceState(history.state,'','#revisionCabinet');return await revisionCabinetView(ticket);}
 if(path==='revisionCabinet/arb'){const target=user.role==='employee'?'revisionCabinet':'revisions/arb';history.replaceState(history.state,'','#'+target);return await (user.role==='employee'?revisionCabinetView(ticket):controlCabinetView(ticket,0,'arb'));}
 if(path==='archive')return await revisionArchive(ticket);
 if(path==='integrations'||/^integration-[a-f0-9-]{36}$/.test(path)){if(!user.rootOwner){layout(pageTitle('Доступ ограничен')+'<p>Интеграции доступны только владельцу.</p>');return;}return await integrationsView(ticket,path);}
 if(path==='analytics'||path.startsWith('analytics?')){if(!user.canAnalytics){layout(pageTitle('Доступ ограничен')+'<p>У твоей учётной записи нет этого разрешения.</p>');return;}return await analyticsView(ticket,new URLSearchParams(path.split('?')[1]||''));}
 if(path==='reports')return await reportsView(ticket);
 if(path==='accounting'){if(!accountingAccess())throw Error('Нет доступа к бухгалтерии.');const next=monthClosingAccess()?'month-closing':'accountable';history.replaceState(history.state,'','#'+next);return view();}
 const [financePage,financeQuery]=path.split('?',2);
 if(['month-closing','payments','payroll','payroll-summary','payroll-staff','timesheet','timecalendar'].includes(financePage)){
   const params=new URLSearchParams(financeQuery),month=params.get('month')||accountingMonth||monthNow(),employee=params.get('employee');
   if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))throw Error('Выбери корректный месяц.');
   if(financePage==='month-closing'){
     if(!monthClosingAccess())throw Error('Нет доступа к закрытию месяца.');
     return await monthClosingView(ticket,month,['pending','paid'].includes(params.get('filter'))?params.get('filter'):'all');
   }
   if(financePage==='payments')return await paymentsView(ticket,month,params.get('department')||'',employee);
   if(['payroll','payroll-summary','payroll-staff'].includes(financePage)){
     const requested=['motivation','facts','metrics','history','salary'].includes(params.get('tab'))?params.get('tab'):null;
     const tab=financePage==='payroll-staff'?'motivation':requested||(financePage==='payroll-summary'||employee?'salary':'facts');
     return await payrollView(ticket,month,employee,tab,params.get('department'),financePage==='payroll-staff'||tab==='motivation');
   }
   if(!timeAccess())throw Error('Нет доступа к табелю.');
   accountingMonth=month;
   if(financePage==='timesheet')return await timeGridView(ticket,month);
   return await hr(ticket,month,null,employee);
 }
 if(path==='accountable')return await accountableView(ticket);
 if(path==='inventory')return await inventoryView(ticket);
 if(path==='library')return await libraryView(ticket);
 const libraryRoute=path.match(/^library\/([a-zA-Z0-9_-]{1,128})$/);if(libraryRoute){if(!canFeature('library.read'))throw Error('Нет доступа к библиотеке.');return await libraryView(ticket,libraryRoute[1]);}
 if(path.startsWith('salary?')){if(!salaryAccess())throw Error('Нет доступа к зарплате.');const m=new URLSearchParams(path.split('?')[1]).get('month');if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(m||''))throw Error('Выбери корректный месяц.');return await hr(ticket,m);}
 if(path.startsWith('vacation?')){if(!canScope('vacation.read'))throw Error('Нет доступа к отпускам.');const m=new URLSearchParams(path.split('?')[1]).get('month');if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(m||''))throw Error('Выбери корректный месяц.');return await hr(ticket,m);}
 if(['hr','vacation','salary'].includes(path))return await hr(ticket,['salary','timecalendar'].includes(path)&&accountingAccess()?accountingMonth:null);
 if(path==='summary')return await summaryView(ticket);
 if(path==='profile')return await profileView(ticket);
 if(path==='access'&&!user.owner)return await adminView(ticket,path);
 if(path==='access')return await directoryView(ticket);
 if(['directory','directory?new=1','departments'].includes(path))return await directoryView(ticket);
 const deptRoute=path.match(/^departments\/([a-zA-Z0-9_-]{1,128})$/);if(deptRoute)return await directoryView(ticket,null,deptRoute[1]);
 const empRoute=path.match(/^directory\/([a-zA-Z0-9_-]{1,128})$/);if(empRoute)return await directoryView(ticket,empRoute[1]);
 if(path==='settings'||path==='settings?alerts=1'){settingsView();if(path.includes('?'))$('pushOn')?.closest('section')?.scrollIntoView({block:'start'});return;}
 if(path==='sessions'||path==='my-devices')return await adminView(ticket,path);
 if(path.startsWith('sessions?'))return await adminView(ticket,'sessions',new URLSearchParams(path.split('?')[1]).get('employee'));
 if(path==='help')return layout(pageTitle('Знакомство с Линком','Короткие подсказки по твоим рабочим разделам.')+guideStatus()+guideHelp(guideSteps(guideChoices(),user))); 
 if(path==='storage')return await storageView(ticket);
 if(path==='testsAdmin'&&user.owner){history.replaceState(history.state,'','#tests');return await quizList(ticket);}
 if(path==='ai-personal')return await aiPersonalView({...analyticsContext,user});
 if(path==='ai-chat'||path==='ai-demo'){if(path==='ai-demo'&&!user.owner)throw Error('Нет доступа к демо ИИ.');return await aiChatView({...analyticsContext,user},path==='ai-demo'?'demo':'chat');}
 if(path==='ai-settings'){if(!user.owner)throw Error('Нет доступа к настройкам ИИ.');return await aiSettingsView({api,layout,esc,alive:()=>ticket===viewNo});}
 if(adminLinks.some(([id])=>id===path))return await adminView(ticket,path);
 if(path==='announcements'||path.startsWith('announcements?'))return announcementsView({api,layout,esc,run,alive:()=>ticket===viewNo,id:new URLSearchParams(path.split('?')[1]).get('id')});
 if(path==='notifications'||path.startsWith('notifications?'))return await notificationsView(ticket,new URLSearchParams(path.split('?')[1]));
 if(path.startsWith('tasks?')){const p=new URLSearchParams(path.split('?')[1]);const tab=['list','board','project','flow','template'].includes(p.get('tab'))?p.get('tab'):'list';return await tasksView(ticket,tab,['list','board'].includes(tab)?{mine:p.get('mine')==='1',overdue:p.get('overdue')==='1',today:p.get('today')==='1',review:p.get('review')==='1',newTask:p.get('new')==='1'}:null,null);}
 if(path==='tasks')return await tasksView(ticket,'list',null,null);
 const boardRoute=path.match(/^(project|flow)\/((?:project|flow)_[a-f0-9-]{36})$/);if(boardRoute)return await tasksView(ticket,'board',null,{kind:boardRoute[1],id:boardRoute[2]});
 const templateRoute=path.match(/^task-template\/(template_[a-f0-9-]{36})$/);if(templateRoute){const cat=await api('/tasks/catalogue');if(ticket!==viewNo)return;return await tasksView(ticket,'template',cat.templates.find(t=>t.id===templateRoute[1])||null,null);}
 if(path==='events')return await eventsView(ticket);
 const eventRoute=path.match(/^events\/([a-zA-Z0-9_-]{1,128})$/);if(eventRoute)return await eventsView(ticket,null,eventRoute[1]);
 const vacationRegisterRoute=path.match(/^vacation-register(?:\?(.*))?$/);if(vacationRegisterRoute){if(!canScope('vacation.read'))throw Error('Нет доступа к отпускам.');return await vacationRegisterView(ticket,vacationRegisterRoute[1]||'');}
 if(path==='paperwork')return await paperworkView(ticket);
 const paperworkRoute=path.match(/^paperwork\/(hrdoc_[a-f0-9-]{36})$/);if(paperworkRoute)return await documentCaseView(ticket,paperworkRoute[1]);
 const templateManagerRoute=path.match(/^document-templates(?:\/([a-zA-Z0-9_-]{1,128}))?$/);if(templateManagerRoute)return await documentTemplatesView(ticket,templateManagerRoute[1]||'');
 const composerRoute=path.match(/^documents(?:\/([a-zA-Z0-9_-]{1,128}))?(?:\?(.*))?$/);if(composerRoute)return await documentComposerView(ticket,composerRoute[1]||'',composerRoute[2]||'');
 if(path==='groups'){history.replaceState(history.state,'','#messages');return await chat(ticket,'');}
 const group=path.match(/^groups\/(group_[a-f0-9-]{36})$/);
 if(group)return await groupView(ticket,group[1]);
 const task=path.match(/^tasks\/(task_[a-f0-9-]{36})$/);
 if(task)return await taskView(ticket,task[1]);
 if(path==='tests')return await quizList(ticket);
 const job=path.match(/^tests\/([a-f0-9-]{36})$/);
 if(job)return await quizPlay(ticket,job[1]);
 if(revisionMatch)await revision(revisionMatch[1],ticket);else await home(ticket);}
 catch(e){if(ticket===viewNo){layout('<a class="btn" href="#home">На главную</a>');error(e);}}
 finally{if(ticket===viewNo){root.removeAttribute('aria-busy');if(restoreScroll!==null){const y=restoreScroll;restoreScroll=null;requestAnimationFrame(()=>{if(ticket===viewNo)window.scrollTo({top:y,behavior:'instant'});});}}}
}

// Compose independent view modules before starting the application.
const {revisionsView, cabinetEmpty, cabinetHeading, cabPager, cabPageBind, controlCabinetView, revisionCabinetView, newRevision, revisionPreparation, archiveLabels, revisionArchive, revision, rvResultHeaders, rvResultRow, rvStaffHeaders, rvStaffRow, nativeMonitor, revisionProgressView, worksheetsView, arbitrationView, stockMarkup, unreceivedView, stockForm, form} = createRevisionsViews({
  get disconnectChat() { return disconnectChat; }, set disconnectChat(value) { disconnectChat=value; },
  get $() { return $; },
  get api() { return api; },
  get arithmetic() { return arithmetic; },
  get dateLabel() { return dateLabel; },
  get durationLabel() { return durationLabel; },
  get error() { return error; },
  get esc() { return esc; },
  get field() { return field; },
  get flag() { return flag; },
  get flags() { return flags; },
  get format() { return format; },
  get haptic() { return haptic; },
  get layout() { return layout; },
  get navIcon() { return navIcon; },
  get openCalculator() { return openCalculator; },
  get options() { return options; },
  get preparationUI() { return preparationUI; },
  get reportFields() { return reportFields; },
  get resultTable() { return resultTable; },
  get root() { return root; },
  get rub() { return rub; },
  get run() { return run; },
  get saveDownload() { return saveDownload; },
  get slots() { return slots; },
  get snapshot() { return snapshot; }, set snapshot(value) { snapshot=value; },
  get user() { return user; }, set user(value) { user=value; },
  get view() { return view; },
  get viewNo() { return viewNo; }, set viewNo(value) { viewNo=value; }
});
const {clearTaskState,taskMemberEditor, selectedTaskMembers, taskFields, stagesEditor, stageEditorRow, tasksView, todayTask, taskView, bindDiscussion} = createTasksViews({
  get $() { return $; },
  get api() { return api; },
  get attachForm() { return attachForm; },
  get chatMedia() { return chatMedia; },
  get checkLines() { return checkLines; },
  get choose() { return choose; },
  get copyMessage() { return copyMessage; },
  get disconnectChat() { return disconnectChat; }, set disconnectChat(value) { disconnectChat=value; },
  get error() { return error; },
  get esc() { return esc; },
  get field() { return field; },
  get haptic() { return haptic; },
  get layout() { return layout; },
  get listPairs() { return listPairs; },
  get mentionHtml() { return mentionHtml; },
  get motionEnabled() { return motionEnabled; }, set motionEnabled(value) { motionEnabled=value; },
  get options() { return options; },
  get pageTitle() { return pageTitle; },
  get picked() { return picked; },
  get pickerMarkup() { return pickerMarkup; },
  get plainMentions() { return plainMentions; },
  get priorities() { return priorities; },
  get root() { return root; },
  get run() { return run; },
  get sortTasks() { return sortTasks; },
  get stageOf() { return stageOf; },
  get stagesFor() { return stagesFor; },
  get taskContainer() { return taskContainer; }, set taskContainer(value) { taskContainer=value; },
  get taskSort() { return taskSort; }, set taskSort(value) { taskSort=value; },
  get taskStatus() { return taskStatus; },
  get tasksTab() { return tasksTab; }, set tasksTab(value) { tasksTab=value; },
  get uploadFile() { return uploadFile; },
  get user() { return user; }, set user(value) { user=value; },
  get view() { return view; },
  get viewNo() { return viewNo; }, set viewNo(value) { viewNo=value; },
  get wireMentions() { return wireMentions; }
});
const {monthClosingView,payrollView, clearPayrollSession, hasTimeRecovery, hasPayrollDraft, confirmPayrollNavigation, hasTimesheetWrites, waitForTimesheetWrites, timeGridView, paymentRow, bindPaymentRows, paymentsView, accountableView, hr, summaryView} = createAccountingViews({
  get $() { return $; },
  get accountableAccess() { return accountableAccess; },
  get accountingMonth() { return accountingMonth; }, set accountingMonth(value) { accountingMonth=value; },
  get api() { return api; },
  get attachForm() { return attachForm; },
  get canScope() { return canScope; },
  get error() { return error; },
  get esc() { return esc; },
  get field() { return field; },
  get layout() { return layout; },
  get metricInfo() { return metricInfo; },
  get metricLabels() { return metricLabels; },
  get metricResultInfo() { return metricResultInfo; },
  get modeLabels() { return modeLabels; },
  get monthNow() { return monthNow; },
  get motivationHeader() { return motivationHeader; },
  get motivationImport() { return motivationImport; },
  get motivationRows() { return motivationRows; },
  get options() { return options; },
  get pageTitle() { return pageTitle; },
  get payNumber() { return payNumber; },
  get signedPayNumber() { return signedPayNumber; },
  get paymentAccess() { return paymentAccess; },
  get resultTable() { return resultTable; },
  get root() { return root; },
  get rub() { return rub; },
  get run() { return run; },
  get saveDownload() { return saveDownload; },
  get selectAccess() { return selectAccess; },
  get snapshot() { return snapshot; }, set snapshot(value) { snapshot=value; },
  get user() { return user; }, set user(value) { user=value; },
  get viewNo() { return viewNo; }, set viewNo(value) { viewNo=value; }
});
const {watchChat, chat, chatGroupsView, groupView, chatContactList, bindChatFilter, groupDialog, chatMedia, copyMessage, renderPin, forwardDialog, clearChatDrafts} = createMessengerViews({
  get chatBadges() { return chatBadges; },
  get $() { return $; },
  get api() { return api; },
  get attachForm() { return attachForm; },
  get bindPeoplePickers() { return bindPeoplePickers; },
  get disconnectChat() { return disconnectChat; }, set disconnectChat(value) { disconnectChat=value; },
  get encodeChatFile() { return encodeChatFile; },
  get error() { return error; },
  get esc() { return esc; },
  get field() { return field; },
  get layout() { return layout; },
  get mentionHtml() { return mentionHtml; },
  get options() { return options; },
  get picked() { return picked; },
  get pickerMarkup() { return pickerMarkup; },
  get plainMentions() { return plainMentions; },
  get root() { return root; },
  get run() { return run; },
  get snapshot() { return snapshot; }, set snapshot(value) { snapshot=value; },
  get user() { return user; }, set user(value) { user=value; },
  get view() { return view; },
  get viewNo() { return viewNo; }, set viewNo(value) { viewNo=value; },
  get wireMentions() { return wireMentions; }
});
const {taskActionGroups, taskActionLabels, actionEditor, bindAcl, policyFromForm, applyAcl, aclEditor, invitationDialog, directoryView, adminTiles, permissionBoxes, adminView, auditView, accessRoleLabels, permissionLabels, aclGroups, aclScopeOptions, aclSwitchLabels, staffFields} = createAdministrationViews({
  get $() { return $; },
  get adminLinks() { return adminLinks; },
  get api() { return api; },
  get attachForm() { return attachForm; },
  get error() { return error; },
  get esc() { return esc; },
  get field() { return field; },
  get layout() { return layout; },
  get navIcon() { return navIcon; },
  get options() { return options; },
  get pageTitle() { return pageTitle; },
  get passwordMin() { return passwordMin; },
  get root() { return root; },
  get run() { return run; },
  get snapshot() { return snapshot; }, set snapshot(value) { snapshot=value; },
  get uploadFile() { return uploadFile; },
  get user() { return user; }, set user(value) { user=value; },
  get viewNo() { return viewNo; }, set viewNo(value) { viewNo=value; }
});
const {documentsView, libraryView, documentLabels} = createDocumentsViews({
  get $() { return $; },
  get api() { return api; },
  get documentUrl() { return documentUrl; }, set documentUrl(value) { documentUrl=value; },
  get error() { return error; },
  get esc() { return esc; },
  get field() { return field; },
  get formValues() { return formValues; },
  get layout() { return layout; },
  get options() { return options; },
  get pageTitle() { return pageTitle; },
  get root() { return root; },
  get run() { return run; },
  get sessionAbort() { return sessionAbort; }, set sessionAbort(value) { sessionAbort=value; },
  get sessionGen() { return sessionGen; }, set sessionGen(value) { sessionGen=value; },
  get snapshot() { return snapshot; }, set snapshot(value) { snapshot=value; },
  get uploadFile() { return uploadFile; },
  get user() { return user; }, set user(value) { user=value; },
  get viewNo() { return viewNo; }, set viewNo(value) { viewNo=value; }
});
const {composerView:documentComposerView,paperworkView,caseView:documentCaseView,vacationRegisterView,templatesView:documentTemplatesView,dispose:hrWorkflowDispose}=createHrWorkflowViews({
  get $(){return $;},get api(){return api;},get documentUrl(){return documentUrl;},set documentUrl(value){documentUrl=value;},
  get error(){return error;},get esc(){return esc;},get formValues(){return formValues;},get layout(){return layout;},get options(){return options;},
  get pageTitle(){return pageTitle;},get root(){return root;},get run(){return run;},get sessionAbort(){return sessionAbort;},get sessionGen(){return sessionGen;},
  get snapshot(){return snapshot;},set snapshot(value){snapshot=value;},get uploadFile(){return uploadFile;},get user(){return user;},get viewNo(){return viewNo;}
});
const {quizList, quizBuilder, quizPlay} = createEducationViews({
  get $() { return $; },
  get api() { return api; },
  get esc() { return esc; },
  get field() { return field; },
  get layout() { return layout; },
  get root() { return root; },
  get run() { return run; },
  get snapshot() { return snapshot; }, set snapshot(value) { snapshot=value; },
  get view() { return view; },
  get viewNo() { return viewNo; }, set viewNo(value) { viewNo=value; }
});
const {reportsView, reportTypes, reportFields} = createReportsViews({
  get $() { return $; },
  get api() { return api; },
  get dateLabel() { return dateLabel; },
  get downloadXlsx() { return downloadXlsx; },
  get error() { return error; },
  get esc() { return esc; },
  get flags() { return flags; },
  get layout() { return layout; },
  get options() { return options; },
  get pageTitle() { return pageTitle; },
  get resultTable() { return resultTable; },
  get run() { return run; },
  get safeCSV() { return safeCSV; },
  get salaryAccess() { return salaryAccess; },
  get saveDownload() { return saveDownload; },
  get timeAccess() { return timeAccess; },
  get user() { return user; }, set user(value) { user=value; },
  get viewNo() { return viewNo; }, set viewNo(value) { viewNo=value; }
});
logout.onclick=run(logout,async()=>{const g=sessionGen;if(!confirmPayrollNavigation(null)||!await waitForTimesheetWrites()||hasTimeRecovery()&&!confirm('Есть неподтверждённые записи табеля. При выходе черновики этой вкладки будут удалены. Выйти?'))return;assertSession(g);const leaving=user?.id,invitation=/^#invite\/[a-f0-9]{64}$/i.test(location.hash)?location.hash:'';await api('/logout',{});announceSessionChange();try{for(const storage of [sessionStorage,localStorage])for(const key of Object.keys(storage)){if(key.startsWith('cactus-revision-draft:'+leaving+':'))storage.removeItem(key);}}catch{}location.hash=invitation;endLocalSession();});
window.addEventListener('hashchange',async event=>{
 guide.reset();
 const target=location.hash;
 if(!confirmPayrollNavigation(target)){
   history.replaceState({...history.state,cactusNavigation:navigation.current?.id},'',event.oldURL);
   return;
 }
 if(hasTimesheetWrites()){
   const saved=await waitForTimesheetWrites();
   if(location.hash!==target)return;
   if(!saved){history.replaceState({...history.state,cactusNavigation:navigation.current?.id},'',event.oldURL);return;}
 }
 if(!user){void view();return;}
 const next=navigation.accept(target,history.state,window.scrollY);history.replaceState({...history.state,cactusNavigation:next.id},'');restoreScroll=next.restore||null;
 for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
 window.scrollTo({top:0,behavior:'instant'});
 void view();
});
window.addEventListener('beforeunload',event=>{
 if(!hasPayrollDraft()&&!hasTimesheetWrites()&&!hasTimeRecovery())return;
 event.preventDefault();
 event.returnValue='';
});
let guidePending=null,guideSaving=false;
const guide=createGuide({document,sections:guideChoices,user:()=>user,onDecision:status=>{
 if(!user||!snapshot)return;
 const existing=snapshot.onboarding;
 if(existing?.status==='completed'||existing?.status==='skipped'&&status==='skipped')return;
 // Do not guess the server's guide version when using a legacy/mocked response.
 if(!Number.isInteger(existing?.version))return;
 guidePending={version:existing.version,status};
 snapshot.onboarding={...existing,status};
 root.querySelector('[data-guide-welcome]')?.remove();
 void saveGuideDecision();
}});
function guideStatus(){return guidePending?`<div class="panel guide-save-status" data-guide-save-status role="status"><span>${guideSaving?'Сохраняем знакомство…':'Не удалось сохранить результат знакомства.'}</span><button type="button" data-guide-retry ${guideSaving?'disabled':''}>Повторить</button></div>`:'';}
function refreshGuideStatus(){
 const current=root.querySelector('[data-guide-save-status]');
 const html=guideStatus();
 if(current){if(html)current.outerHTML=html;else current.remove();}
 else if(html&&['','#home','#help'].includes(location.hash))root.querySelector('.page')?.insertAdjacentHTML('afterbegin',html);
}
async function saveGuideDecision(){
 if(guideSaving||!guidePending||!user)return;
 const g=sessionGen,pending=guidePending;guideSaving=true;refreshGuideStatus();
 try{const state=await api('/profile/onboarding',pending);if(g!==sessionGen)return;if(state?.version!==pending.version||!['skipped','completed'].includes(state.status))throw Error('Не удалось сохранить знакомство.');if(guidePending===pending){snapshot.onboarding=state;guidePending=null;}}
 catch{}finally{if(g===sessionGen){guideSaving=false;refreshGuideStatus();if(guidePending&&guidePending!==pending)void saveGuideDecision();}}
}
document.addEventListener('click',event=>{if(event.target.closest('[data-guide-start]'))guide.open();else if(event.target.closest('[data-guide-retry]'))void saveGuideDecision();});
installControls();installDateControls();installPrimitives();installMobileUI({haptic});bindGlobalSearch();
try{await enter();}catch(e){if(e.status===401){clearPayrollSession();snapshot=null;setUser(null);await view();}else{login();error(e);}}
function pocketMath(input){
 const text=String(input).replace(/,/g,'.');
 if(text.length>80||!/^-?\d+(?:\.\d+)?(?:[+*/-]-?\d+(?:\.\d+)?)*$/.test(text))return null;

 const factor=/-?\d+(?:\.\d+)?/y;
 let i=0,total=0,term=0,op='+';
 while(i<text.length){
   factor.lastIndex=i;
   const match=factor.exec(text);
   if(!match)return null;
   const n=Number(match[0]);
   if(op==='*')term*=n;
   else if(op==='/')term/=n;
   else {total+=term;term=op==='-'?-n:n;}
   i=factor.lastIndex;
   op=text[i++];
 }
 const answer=total+term;
 return Number.isFinite(answer)&&Math.abs(answer)<=1e9?Number(answer.toFixed(12)):null;
}
function pocketSpaced(s){return String(s).replace(/[*/+.-]/g,ch=>({'.':',','-':' − ','*':' × ','/':' ÷ ','+':' + '})[ch]).trim();}
function showPocketCalc(){
 $('calcResult').textContent=PocketCalc.error||(PocketCalc.done?String(PocketCalc.result).replace('.',','):pocketSpaced(PocketCalc.input)||'0');
 $('calcTrail').textContent=PocketCalc.previous?pocketSpaced(PocketCalc.previous)+' =':'';
 $('calcResult').classList.toggle('pocket-error',!!PocketCalc.error);
}
function savePocketCalc(){try{if(pocketStorageKey)localStorage.setItem(pocketStorageKey,JSON.stringify(PocketCalc));}catch{}}
function openCalculator(trigger){
 pocketTrigger=trigger||document.activeElement;
 pocketStorageKey=user?POCKET_CALC_KEY+':'+user.id:null;
 Object.assign(PocketCalc,{input:'',previous:'',result:null,error:'',done:false});
 try{
   localStorage.removeItem(POCKET_CALC_KEY);
   const saved=JSON.parse((pocketStorageKey?localStorage.getItem(pocketStorageKey):null)||'null');
   if(saved&&typeof saved.input==='string')Object.assign(PocketCalc,saved);
 }catch(e){}
 const dialog=$('calcModal');
 if(!dialog.open){
  pocketTrigger?.focus({preventScroll:true});
  dialog.showModal();
 }
 showPocketCalc();
 $('calcClose').focus({preventScroll:true});
}
function pocketKey(key){
 const calc=PocketCalc;
 const isOperator=/^[+*/-]$/.test(key);
 if(key==='clear'){Object.assign(calc,{input:'',previous:'',result:null,error:'',done:false});}
 else if(key==='back'){
   if(calc.done||calc.error){calc.done=false;calc.error='';calc.previous='';}
   calc.input=calc.input.slice(0,-1);
 }else if(key==='='){
   if(calc.input&&!calc.done){
     const answer=pocketMath(calc.input);
     if(answer===null)calc.error='Ошибка';
     else{calc.previous=calc.input;calc.input=String(answer).includes('e')?answer.toFixed(12).replace(/0+$/,'').replace(/\.$/,''):String(answer);calc.result=answer;calc.error='';calc.done=true;}
   }
 }else if(isOperator||key==='.'||/^\d$/.test(key)){
   if(calc.done||calc.error){
     if(!isOperator||calc.error)calc.input='';
     calc.done=false;calc.previous='';calc.error='';
   }
   if(calc.input.length<80){
     if(isOperator){
       if(/\d$/.test(calc.input))calc.input+=key;
       else if(/\d[+*/-]$/.test(calc.input))calc.input=calc.input.slice(0,-1)+key;
       else if(!calc.input&&key==='-')calc.input='-';
     }else if(key==='.'){
       const term=calc.input.split(/[+*/-]/).at(-1);
       if(!term.includes('.'))calc.input+=(term?'':'0')+'.';
     }else calc.input+=key;
   }
 }
 showPocketCalc();savePocketCalc();
}
$('calcClose').addEventListener('click',()=>$('calcModal').close());
$('calcModal').addEventListener('close',()=>{savePocketCalc();if(pocketTrigger?.isConnected)pocketTrigger.focus({preventScroll:true});});
const pocketPressTimers = new WeakMap();
function pocketFeedback(button,tactile=true){
 if(!button)return;
 clearTimeout(pocketPressTimers.get(button));
 button.classList.add('pocket-pressed');
 pocketPressTimers.set(button,setTimeout(()=>{button.classList.remove('pocket-pressed');pocketPressTimers.delete(button);},105));
 if(tactile)haptic(9);
}
$('calcModal').addEventListener('click',event=>{
 const button=event.target.closest('[data-calc-key]');
 if(!button)return;
 pocketFeedback(button);
 pocketKey(button.dataset.calcKey);
});
document.addEventListener('keydown',event=>{
 if(!$('calcModal').open||event.ctrlKey||event.metaKey||event.altKey)return;
 const key=({Enter:'=',Backspace:'back',Delete:'clear',',':'.'})[event.key]||event.key;
 if(!/^[\d.+*/=-]$/.test(key)&&!['back','clear'].includes(key))return;
 event.preventDefault();
 const button=Array.from($('calcModal').querySelectorAll('[data-calc-key]')).find(element=>element.dataset.calcKey===key);
 pocketFeedback(button,!event.repeat);
 pocketKey(key);
});


