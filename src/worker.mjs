import {hostRoute} from './ai-host.mjs';
import {trainingAdminRoute} from './ai-training.mjs';
import {aiChatRoute} from './ai-chat.mjs';
import {aiSettingsRoute} from './ai-context.mjs';
import {academyRoute,materializeAcademy} from './academy.mjs';
import {warehouseSpaceRoute} from './warehouse-space.mjs';
import {chatPresence} from './chat-presence.mjs';
import {transportRoute} from './transport.mjs';
import {transportSheetsRoute,drainTransportSheets} from './transport-sheets.mjs';
import {motivationAIRoute} from './motivation-ai.mjs';
import {announcementRoute,enqueueAnnouncements} from './announcements.mjs';
import {integrationMenu,integrationRoute,drainIntegrationJobs,externalIntegrationAPI} from './integrations.mjs';
import {analyticsOverview,analyticsAllowed} from './analytics.mjs';
import {backupStatus} from './backup-status.mjs';
import {homeOverview} from './home.mjs';
import {listSessions,revokeSessions} from './session-management.mjs';
import {taskPlanning,configureTask,taskWorkload,bulkTaskStatus,recurrenceList,saveRecurrence,runRecurrences,enqueueDeadlineNotices} from './task-planning.mjs';
import {apiTrace,apiFailure} from './core/telemetry.mjs';
import {diagnostics,RELEASE} from './diagnostics.mjs';
import {controlOverview,controlRepair,controlJob,recordFailure,controlHealth,safeRepair} from './control.mjs';
import {onboardingState,saveOnboarding} from './onboarding.mjs';
import {globalSearch} from './search.mjs';
import {taskDiscussion,taskCommentFile,taskParticipantAvatar} from './corporate.mjs';
import {enabled,feature} from './access-policy.mjs';
import {withFileStorage} from './b2-storage.mjs';
import {uploadRequest,storageStats,sweepStorage,migrateLegacy,storageProbe} from './storage.mjs';
import {taskCatalogue,saveTaskCatalogue,taskDetails,setChecklist,attachTask,taskFile,copyTask} from './tasks-plus.mjs';
import {pushRoute,drainPush,enqueueMessage,enqueueRevision} from './push.mjs';
import {workspacePlus} from './workspace-plus.mjs';
import {rolesList,saveRole,savePosition,terminate,deleteEmployee,moveEmployee,documentsList,uploadDocument,downloadDocument,documentStatus,adminInfo,cleanupDemo,auditPage} from './admin.mjs';
import {ChatChannel,openLiveChat,openLiveRevision,signalChat,signalRevision,directRoom,groupRoom} from './chat-live.mjs';
import {decideTransfer} from './employee-transfers.mjs';
export {ChatChannel};
import {directory,writeEmployee,employeePermissions,setEmployeeAccess,writeDepartment,issueInvite,redeemInvite,changePassword,adminResetPassword} from './directory.mjs';
import {ownProfile,updateOwnProfile,ownAvatar,changeOwnAvatar,inbox,markInbox,notificationBadges} from './profile-inbox.mjs';
import {accountingRoute} from './accounting.mjs';
import {chatAction} from './chat-actions.mjs';
import {chatDrafts,saveChatDraft} from './chat-drafts.mjs';
import {stickerCatalog,createStickerPack,addSticker,archiveStickerPack,stickerImage,chatParticipantAvatar} from './chat-stickers.mjs';
import {groups,createGroup,groupThread,sendGroupMessage,changeGroup,groupFile} from './group-chat.mjs';
import {documentCatalogue,getDocument,prefillDocument,saveTemplate,templateDetails,templateCatalogue} from './documents.mjs';
import {documentCases,createDocumentCase,documentCaseDetails,printDocumentCase,addDocumentScan,documentVersion,sendDocumentCase,documentCaseAction,commentDocumentCase} from './hr-documents.mjs';
import {vacationRegister,saveVacationEntitlement,enqueueVacationReminders} from './vacation-register.mjs';
import {readTasks,readTask,createTask,changeTask,commentTask,deleteTask,readEvents,writeEvent} from './corporate.mjs';
import {signedIn, signIn, signOut,attemptBudget} from './auth.mjs';
import * as passkeys from './passkeys.mjs';
import {listLoginLocks,unlockLogin,listManagedAccounts} from './login-locks.mjs';
import {registry} from './rpc-registry.mjs';
import {RequestError, body, json} from './core/http.mjs';
import {person, route, listRevisions, quizzes, services} from './operations.js';
import {currentMonth, hrMonth, setTime, setMonthLock, requestVacation, decideVacation} from './hr.mjs';
import {cdnOrigin} from './cdn-access.mjs';

const localHost = new Set(['127.0.0.1','localhost','[::1]']);
const allowedMethods = new Set(['GET','HEAD','POST']);
const legacyPasswords = 'Требуется вход в CACTUS LINK.';

function localPreview(env,url) {
  return env.LOCAL_PREVIEW==='on' && localHost.has(url.hostname);
}
function manualPreview(env,url){
  return env.APP_ENV==='test' && env.SYNTHETIC_TEST==='on' && url.protocol==='https:' && /^cactus-link-v24-manual-test\.[a-z0-9-]+\.workers\.dev$/.test(url.hostname);
}
// Optional standalone HTTPS entry. It is valid only on the exact configured origin;
// loopback HTTP exists solely for the local automated transport test.
function directPreview(env,url){
  if(env.APP_ENV!=='test'||env.SYNTHETIC_TEST!=='on'||env.DIRECT_ACCESS!=='on'||typeof env.PUBLIC_ORIGIN!=='string')return false;
  try{
    const origin=new URL(env.PUBLIC_ORIGIN);
    if(origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)return false;
    return url.origin===origin.origin&&(url.protocol==='https:'||url.protocol==='http:'&&localHost.has(url.hostname));
  }catch{return false;}
}
async function manualDatabase(db){
  const row=await db.prepare(`SELECT
    (SELECT value FROM app_meta WHERE key='schema_version') AS schema,
    (SELECT value FROM app_meta WHERE key='manual_synthetic_test') AS marker,
    (SELECT value FROM app_meta WHERE key='workspace_release') AS release,
    EXISTS(SELECT 1 FROM accounts WHERE substr(id,1,9)<>'demo-v24-' OR substr(employee_id,1,9)<>'demo-v24-') AS bad_accounts,
    EXISTS(SELECT 1 FROM employees WHERE substr(id,1,9)<>'demo-v24-') AS bad_employees,
    EXISTS(SELECT 1 FROM import_runs) AS imported`).first();
  return row?.schema==='58'&&row.marker==='manual-v1'&&(row.release==='0.1'||(!row.bad_accounts&&!row.bad_employees&&!row.imported));
}
function demoPreview(env,url){
  return env.APP_ENV==='test' && typeof env.DEMO_HOST==='string' &&
    url.protocol==='https:' && url.host===env.DEMO_HOST && Date.now()<Date.parse(env.DEMO_UNTIL);
}

async function limited(jobs,width){
  const results=new Array(jobs.length);let next=0;
  await Promise.all(Array.from({length:Math.min(width,jobs.length)},async()=>{
    while(next<jobs.length){const i=next++;results[i]=await jobs[i]();}
  }));
  return results;
}
function clientUser(user){return {...person(user),owner:user.owner,rootOwner:user.rootOwner,canTransport:user.canTransport||user.owner||user.role==='manager',canManageAccounts:user.canManageAccounts,canManageAccess:user.canManageAccess,departmentId:user.departmentId,canAnalytics:analyticsAllowed(user),canChat:user.canChat,canQuiz:user.canQuiz,canTasks:user.canTasks,canEvents:user.canEvents,canDocs:user.canDocs,canDirectory:enabled(user,'directory.read'),policy:user.policy};}
async function syncEmployeeDisplayNames(db){
  await db.prepare(`WITH names AS (
    SELECT e.id,CASE
      WHEN trim(coalesce(p.surname,'')||' '||coalesce(p.first_name,'')||' '||coalesce(p.patronymic,''))<>''
        THEN trim(coalesce(p.surname,'')||' '||coalesce(p.first_name,'')||' '||coalesce(p.patronymic,''))
      WHEN lower(trim(coalesce(a.username,'')))=lower(trim(e.display_name)) THEN 'ФИО не указано'
      ELSE e.display_name END AS display_name
    FROM employees e LEFT JOIN employee_personnel p ON p.employee_id=e.id
    LEFT JOIN accounts a ON a.employee_id=e.id
  )
  UPDATE employees SET display_name=(SELECT names.display_name FROM names WHERE names.id=employees.id)
  WHERE display_name IS NOT (SELECT names.display_name FROM names WHERE names.id=employees.id)`).run();
}
async function bootstrap(db,user,compact=false,requestId) {
  await syncEmployeeDisplayNames(db);
  if(compact){
    // The authenticated principal is mandatory; optional dashboard data is not.
    const identity=clientUser(user);
    const jobs={profile:()=>ownProfile(db,user),notifications:()=>notificationBadges(db,user),onboarding:()=>onboardingState(db,user),integrations:()=>integrationMenu(db,user)};
    const entries=Object.entries(jobs),results=await Promise.allSettled(entries.map(([,load])=>Promise.resolve().then(load)));
    const result={user:identity},unavailable=[];
    for(let i=0;i<entries.length;i++){
      const key=entries[i][0],item=results[i];
      if(item.status==='fulfilled')result[key]=item.value;
      else{result[key]=key==='integrations'?[]:null;unavailable.push(key);apiFailure(requestId,'bootstrap.'+key,item.reason);}
    }
    if(unavailable.length)result.unavailable=unavailable;
    return result;
  }
  const [hr,revisions,chat,tests,tasks,events,documents,chatGroups,profile,notifications,staffDirectory,onboarding] = await limited([
    ()=>hrMonth(db,user,currentMonth()), ()=>listRevisions(db,user),
    ()=>user.canChat ? services.chatList(db,user) : null,
    ()=>user.canQuiz ? quizzes.list(db,user) : null,
    ()=>user.canTasks ? readTasks(db,user) : null,
    ()=>user.canEvents ? readEvents(db,user) : null,
    ()=>user.canDocs ? documentCatalogue(db,user) : null,
    ()=>user.canChat ? groups(db,user) : null,
    ()=>ownProfile(db,user),()=>inbox(db,user),()=>enabled(user,'directory.read')?directory(db,user):null,()=>onboardingState(db,user),
  ],3);
  return {user:clientUser(user),hr,revisions,chat,quizzes:tests,tasks,events,documents,chatGroups,profile,notifications,staffDirectory,onboarding};
}
async function staticRequest(req,env,url,local,demo,manual) {
  if(['/', '/index.html', '/preview','/preview.html'].includes(url.pathname)){
    if(!local&&!demo&&!manual){
      if(url.pathname!=='/'&&url.pathname!=='/index.html')return new Response(null,{status:404});
      return env.ASSETS.fetch(new Request(new URL('/status.html',url),req));
    }
    if(url.pathname==='/preview.html'&&!manual&&!local)return new Response(null,{status:404});
    const response=await env.ASSETS.fetch(new Request(new URL(demo&&!manual?'/preview.html':'/index.html',url),req));
    if(url.searchParams.get('workspacePane')==='1'&&req.method==='GET'&&req.headers.get('sec-fetch-dest')==='iframe'&&req.headers.get('sec-fetch-site')==='same-origin'&&response.ok){
      const headers=new Headers(response.headers);
      headers.set('x-frame-options','SAMEORIGIN');
      const policy=headers.get('content-security-policy')||"frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'";
      headers.set('content-security-policy',policy.replace(/frame-ancestors[^;]*/gi,"frame-ancestors 'self'"));
      headers.set('cache-control','no-store');
      return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
    }
    return response;
  }
  return env.ASSETS.fetch(req);
}

async function auditRequest(db,user,path,method,status){
 if(!user||!user.id)return;
 const background=path.startsWith('/api/push/')||path==='/api/preferences'||path==='/api/notifications/read'||path==='/api/chat/read'||path.endsWith('/presence');
 // Skip periodic reads and device maintenance; actual read actions are retained separately below.
 const read=method==='GET'&&(/^\/api\/(?:admin\/documents|plus\/library)\/[\w-]+$/.test(path)||(/\/files\/[\w-]+$/.test(path)||/\/discussion\/[\w-]+\/file$/.test(path)));
 if(!(method==='POST'&&(!background||path==='/api/notifications/read'||path==='/api/preferences'))&&!read)return;
 try{await db.prepare('INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) VALUES (?,?,?,?,?,?)').bind(crypto.randomUUID(),user.id,'api.'+method.toLowerCase(),path.slice(5,255),Date.now(),JSON.stringify({status,actorRole:user.roleKey||(user.rootOwner?'owner':user.owner?'administrator':'employee')})).run();}
 catch(e){console.error('CACTUS audit write failed',e?.name||'Error');}
}

const worker={async scheduled(controller,env,ctx){
 if(env.APP_ENV!=='test'||env.SYNTHETIC_TEST!=='on'||!await manualDatabase(env.DB))return;
 const at=controller.scheduledTime||Date.now(),minute=new Date(at).getUTCMinutes(),db=env.DB;
 // Separate Cron invocations to avoid sharing D1/CPU budgets with other jobs.
 if(!controller.cron||controller.cron==='* * * * *'){await controlJob(db,'push',()=>drainPush(env),at,{snapshot:minute%5===0});if(env.TRANSPORT_GOOGLE_SERVICE_ACCOUNT)await drainTransportSheets(env).catch(()=>console.warn('Transport Sheets queue unavailable'));}
 if(!controller.cron||controller.cron==='*/2 * * * *'){
  const job=(name,fn)=>controlJob(db,name,fn,at,{snapshot:minute%10===0});
  await job('recurrences',()=>runRecurrences(db,at));
  await job('deadlines',()=>enqueueDeadlineNotices(db,at));
  await job('vacations',()=>enqueueVacationReminders(db,at));
  await job('integrations',()=>drainIntegrationJobs(env));
  await job('announcements',()=>enqueueAnnouncements(db,at));
  if(minute%10===0){await job('auth',()=>safeRepair(env,at,true));await job('storage',()=>sweepStorage(withFileStorage(env,true)));}
 }
 if((!controller.cron&&minute%15===0)||controller.cron==='*/15 * * * *'){try{await controlHealth(withFileStorage(env,true),at);}catch{console.warn('CACTUS health snapshot failed');}}
},async fetch(request,env,context,requestId) {
  const url=new URL(request.url), path=url.pathname;
  const cdn=cdnOrigin(request,env), accessUrl=cdn?new URL(url.pathname+url.search,cdn):url;
  const local=localPreview(env,url), demo=demoPreview(env,url), manual=manualPreview(env,url)||directPreview(env,url)||cdn!==null;
  if(manual)env=withFileStorage(env,true);
  if(!path.startsWith('/api/')) return staticRequest(request,env,url,local,demo,manual);
  if(env.APP_ENV!=='test') return json({ok:false,error:'ENV_NOT_TEST'},503);
  if(path==='/api/health'&&request.method==='GET') {
    try {
      const row=await env.DB.prepare('SELECT value FROM app_meta WHERE key=?').bind('schema_version').first();
      if(row?.value!=='58') return json({ok:false,error:'MIGRATIONS_REQUIRED'},503);
      if(manual&&!await manualDatabase(env.DB))return json({ok:false,error:'SYNTHETIC_DB_REQUIRED'},503);
      const released=manual&&((await env.DB.prepare("SELECT value FROM app_meta WHERE key='workspace_release'").first())?.value==='0.1');
      return json({ok:true,release:RELEASE,schema:row.value,environment:released?'work':'test',database:'ready',port:released?'work':manual?'synthetic-test':demo?'synthetic-preview':local?'local-test':'incomplete'});
    } catch { return json({ok:false,error:'DATABASE_UNAVAILABLE'},503); }
  }
  // Machine-to-machine route: dedicated bearer authentication, no employee cookies or CORS.
  if(path.startsWith('/api/ai/host/')){
    if(!manual&&!local)return json({error:'NOT_FOUND'},404);
    try{return await hostRoute(request,env);}catch(e){if(e instanceof RequestError)return json({error:e.message},e.status);return json({error:'Host transport unavailable'},503);}
  }
  // AI chat must reach the authenticated dispatcher; never bypass session or origin checks.
  const known=path==='/api/rpc'||path==='/api/ai/chat'||path.startsWith('/api/ai/chat/')||/^\/api\/(academy|warehouse-space|presence|transport|passkeys|login|logout|me|bootstrap|hr|revisions|sections|chat|quizzes|preferences|tasks|events|documents|profile|notifications|directory|activate|admin|plus|storage|push|search|sessions|home|analytics|integrations|integration-api)(?:\/|$)/.test(path);
  if(!known) return json({ok:false,error:'NOT_FOUND'},404);
  if((!local&&!demo&&!manual)||((demo||manual)&&path==='/api/rpc')) return json({ok:false,error:'PORT_NOT_READY',registered:registry.names().length},503);
  if(!allowedMethods.has(request.method)) return json({error:'Метод недоступен.'},405);
  if(request.method==='POST'&&request.headers.get('origin')!==accessUrl.origin) return json({error:'Запрос отклонён.'},403);
  let stage='request.guard';
  try {
    const db=env.DB;
    const legacyEnvironment=manual||(local&&await manualDatabase(db));
    const live=legacyEnvironment&&(await db.prepare("SELECT value FROM app_meta WHERE key='workspace_release'").first())?.value==='0.1';
    const passwordOptions={cloud:manualPreview(env,accessUrl),pepper:env.AUTH_PASSWORD_PEPPER,synthetic:legacyEnvironment&&!live};
    const testPasswordMin=async()=>4;
    if(manual&&!await manualDatabase(db))return json({error:'Рабочая база недоступна или не прошла проверку.'},503);
    if(demo&&await db.prepare("SELECT 1 FROM accounts WHERE substr(id,1,9)<>'demo-v24-' LIMIT 1").first()){
      return json({error:'Вход недоступен.'},503);
    }
    if(path.startsWith('/api/integration-api/'))return await externalIntegrationAPI(request,env);
    if(path==='/api/login'&&request.method==='POST') {
      const result=await signIn(request,db,await body(request),Date.now(),legacyEnvironment,passwordOptions);
      if(result.error) return json({error:result.error},result.status);
      await auditRequest(db,result.user,path,'POST',200);return json({user:person(result.user)},200,{'set-cookie':result.cookie});
    }
    if(path==='/api/passkeys/login-options'&&request.method==='POST')return json(await passkeys.loginOptions(request,db,accessUrl.origin));
    if(path==='/api/passkeys/login-finish'&&request.method==='POST'){
      const result=await passkeys.loginFinish(request,db,await body(request,64000),accessUrl.origin);
      if(result.error)return json({error:result.error},result.status);
      await auditRequest(db,result.user,path,'POST',200);return json({user:person(result.user)},200,{'set-cookie':result.cookie});
    }
    if(path==='/api/activate'&&request.method==='POST'){
      const input=await body(request);
      const key=typeof input.code==='string'?input.code.trim().toLowerCase().slice(0,64):'invalid';
      const budget=await attemptBudget(request,db,'activate',key);
      return budget.allowed?json(await redeemInvite(db,input,await testPasswordMin(),passwordOptions)):json({error:'Слишком много попыток.'},429);
    }
    const expectedEmployee=request.headers.get('x-cactus-employee');
    if(path==='/api/logout'&&request.method==='POST'){const leaving=await signedIn(request,db,Date.now(),0);if(expectedEmployee&&leaving&&expectedEmployee!==leaving.id)return json({error:'Учётная запись изменилась. Войди заново.'},401);const cookie=await signOut(request,db);await auditRequest(db,leaving,path,'POST',200);return json({ok:true},200,{'set-cookie':cookie});}
    stage='session';
    const user=await signedIn(request,db,Date.now(),path==='/api/presence'?45000:300000);
    if(expectedEmployee&&expectedEmployee!==user?.id)return json({error:'Учётная запись изменилась. Войди заново.'},401);
    if(path==='/api/me'&&request.method==='GET') return json({user:user?person(user):null});
    if(!user||((demo||manual&&!live)&&!user.id.startsWith('demo-v24-'))) return json({error:legacyPasswords},401);
    stage=path==='/api/bootstrap'?'bootstrap.identity':'dispatch';
    const dispatch=async()=>{
    const family=path.split('/')[2];
    if(family==='chat'&&!user.canChat||family==='tasks'&&!user.canTasks||family==='events'&&!user.canEvents)
      throw new RequestError(403,'Раздел недоступен.');
    if(path==='/api/academy'||path.startsWith('/api/academy/'))return await academyRoute(request,env,user);
    if(path==='/api/warehouse-space')return await warehouseSpaceRoute(request,db,user);
    if(path==='/api/presence'&&request.method==='GET')return json({ok:true});
    if(path==='/api/chat/presence'&&request.method==='GET')return json(await chatPresence(db,user,url.searchParams.get('peer')));
    if(path==='/api/transport/google'||path.startsWith('/api/transport/google/'))return await transportSheetsRoute(request,env,user);
    if(path==='/api/transport'||path.startsWith('/api/transport/')){const response=await transportRoute(request,env,user);if(response.ok&&request.method==='POST'&&env.TRANSPORT_GOOGLE_SERVICE_ACCOUNT&&context?.waitUntil&&/^\/api\/transport\/(start|finish|delegate|edit|fuel(?:\/edit)?)$/.test(path))context.waitUntil(drainTransportSheets(env).catch(()=>console.warn('Transport Sheets queue unavailable')));return response;}
    if(path==='/api/passkeys'&&request.method==='GET')return json(await passkeys.listKeys(db,user,accessUrl.origin));
    if(path==='/api/passkeys/register-options'&&request.method==='POST')return json(await passkeys.registerOptions(request,db,user,await body(request,4096),accessUrl.origin,legacyEnvironment,passwordOptions));
    if(path==='/api/passkeys/register-finish'&&request.method==='POST')return json(await passkeys.registerFinish(request,db,user,await body(request,64000),accessUrl.origin));
    if(path==='/api/passkeys/delete'&&request.method==='POST')return json(await passkeys.deleteKey(db,user,await body(request,4096),accessUrl.origin));
    if(path==='/api/search'&&request.method==='GET')return json(await globalSearch(db,user,url.searchParams));
    if(path.startsWith('/api/notifications/announcements'))return await announcementRoute(request,db,user,url);
    if(path.startsWith('/api/push/'))return await pushRoute(request,env,user);
    if(path==='/api/storage/upload'&&request.method==='POST')return json(await uploadRequest(request,env,user),201);
    if(path==='/api/storage/probe'&&request.method==='POST')return json(await storageProbe(env,user));
    if(path==='/api/storage/stats'&&request.method==='GET')return json(await storageStats(db,user));
    if(path==='/api/storage/migrate'&&request.method==='POST')return json(await migrateLegacy(env,user));
    if(path==='/api/plus/motivation-ai')return await motivationAIRoute(request,db,user,env);
    if(path.startsWith('/api/plus/')){const accounting=await accountingRoute(request,db,user);return accounting??await workspacePlus(request,db,user,env.FILES);}
    if(path==='/api/profile/onboarding'&&request.method==='POST')return json(await saveOnboarding(db,user,await body(request,1024)));
    if(path==='/api/integrations'||path.startsWith('/api/integrations/'))return await integrationRoute(request,env,user);
    if(path==='/api/analytics'&&request.method==='GET')return json(await analyticsOverview(db,user,url.searchParams));
    if(path==='/api/home'&&request.method==='GET')return json(await homeOverview(db,user));
    if(path==='/api/bootstrap'&&request.method==='GET') return json(await bootstrap(db,user,url.searchParams.get('compact')==='1',requestId));
    if(path==='/api/hr'&&request.method==='GET') return json(await hrMonth(db,user,url.searchParams.get('month')||currentMonth()));
    if(path==='/api/hr/lock'&&request.method==='POST')return json(await setMonthLock(db,user,await body(request)));
    if(path==='/api/hr/time'&&request.method==='POST') return json(await setTime(db,user,await body(request)));
    if(path==='/api/hr/vacation-register'&&request.method==='GET')return json(await vacationRegister(db,user,url.searchParams.get('year')||currentMonth().slice(0,4)));
    if(path==='/api/hr/vacation-entitlement'&&request.method==='POST')return json(await saveVacationEntitlement(db,user,await body(request)));
    if(path==='/api/hr/vacations'&&request.method==='POST') return json(await requestVacation(db,user,await body(request)),201);
    const vacation=path.match(/^\/api\/hr\/vacations\/([a-f0-9-]{36})$/);
    if(vacation&&request.method==='POST') return json(await decideVacation(db,user,vacation[1],await body(request)));
    if(path==='/api/sessions'&&request.method==='GET')return json(await listSessions(db,user,url.searchParams));
    if(path==='/api/sessions/revoke'&&request.method==='POST')return json(await revokeSessions(db,user,await body(request)));
    if(path==='/api/admin/accounts'&&request.method==='GET')return json(await listManagedAccounts(db,user));
    if(path==='/api/admin/login-locks'&&request.method==='GET')return json(await listLoginLocks(db,user));
    if(path==='/api/admin/login-locks/unlock'&&request.method==='POST')return json(await unlockLogin(db,user,await body(request)));
    if(path==='/api/admin/roles'&&request.method==='GET')return json(await rolesList(db,user));
    if(path==='/api/admin/roles'&&request.method==='POST')return json(await saveRole(db,user,await body(request)));
    if(path==='/api/admin/positions'&&request.method==='POST')return json(await savePosition(db,user,await body(request)));
    if(path==='/api/ai/chat'||path.startsWith('/api/ai/chat/'))return await aiChatRoute(request,env,user);
    if(path==='/api/admin/ai-training')return await trainingAdminRoute(request,env,user);
    if(path==='/api/admin/ai-settings')return await aiSettingsRoute(request,env,user);
    if(path==='/api/admin/audit'&&request.method==='GET')return json(await auditPage(db,user,url.searchParams));
    if(path==='/api/admin/backups'&&request.method==='GET')return json(await backupStatus(db,user));
    if(path==='/api/admin/control'&&request.method==='GET')return json(await controlOverview(env,user));
    if(path==='/api/admin/control/repair'&&request.method==='POST')return json(await controlRepair(env,user));
    if(path==='/api/admin/diagnostics'&&request.method==='GET')return json(await diagnostics(db,user,!!env.FILES));
    if(path==='/api/admin/info'&&request.method==='GET')return json(await adminInfo(db,user));
    if(path==='/api/admin/documents'&&request.method==='GET')return json(await documentsList(db,user));
    if(path==='/api/admin/documents'&&request.method==='POST')return json(await uploadDocument(db,user,await body(request,1450000)),201);
    if(path==='/api/admin/cleanup'&&request.method==='POST')return json(await cleanupDemo(db,user,await body(request)));
    const adoc=path.match(/^\/api\/admin\/documents\/([a-zA-Z0-9_-]{1,128})$/);
    if(adoc&&request.method==='GET')return await downloadDocument(db,user,adoc[1],env.FILES);
    if(adoc&&request.method==='POST')return json(await documentStatus(db,user,adoc[1],await body(request)));
    const personnel=path.match(/^\/api\/admin\/employees\/([a-zA-Z0-9_-]{1,128})\/(terminate|delete|move)$/);
    if(personnel&&request.method==='POST'){
      const data=await body(request);
      return json(await ({terminate,delete:deleteEmployee,move:moveEmployee}[personnel[2]])(db,user,personnel[1],data));
    }
    const transferDecision=path.match(/^\/api\/directory\/transfers\/([a-zA-Z0-9_-]{1,128})$/);
    if(transferDecision&&request.method==='POST')return json(await decideTransfer(db,user,transferDecision[1],await body(request)));
    if(path==='/api/directory'&&request.method==='GET')return json(await directory(db,user));
    if(path==='/api/directory/employees'&&request.method==='POST')return json(await writeEmployee(db,user,await body(request)));
    if(path==='/api/directory/departments'&&request.method==='POST')return json(await writeDepartment(db,user,await body(request)));
    const account=path.match(/^\/api\/directory\/employees\/([a-zA-Z0-9_-]{1,128})\/(access|invite|password)$/);
    if(account&&account[2]==='access'&&request.method==='GET')return json(await employeePermissions(db,user,account[1]));
    if(account&&account[2]==='access'&&request.method==='POST')return json(await setEmployeeAccess(db,user,account[1],await body(request)));
    if(account&&account[2]==='password'&&request.method==='POST')return json(await adminResetPassword(db,user,account[1],await body(request),await testPasswordMin(),passwordOptions));
    if(account&&account[2]==='invite'&&request.method==='POST')return json(await issueInvite(db,user,account[1]),201);
    if(path==='/api/profile/password'&&request.method==='POST') {
      if(!(await attemptBudget(request,db,'password',user.id)).allowed)return json({error:'Слишком много попыток.'},429);
      await changePassword(db,user,await body(request),await testPasswordMin(),legacyEnvironment,passwordOptions);
      return json({ok:true},200,{'set-cookie':await signOut(request,db)});
    }
    if(path==='/api/profile'&&request.method==='GET')return json(await ownProfile(db,user));
    if(path==='/api/profile'&&request.method==='POST')return json(await updateOwnProfile(db,user,await body(request)));
    if(path==='/api/profile/avatar'&&request.method==='GET')return await ownAvatar(db,user,env.FILES);
    if(path==='/api/profile/avatar'&&request.method==='POST')return json(await changeOwnAvatar(db,user,await body(request)));
    if(path==='/api/notifications/badges'&&request.method==='GET'){await materializeAcademy(db,user.id);return json(await notificationBadges(db,user));}
    if(path==='/api/notifications'&&request.method==='GET'){await materializeAcademy(db,user.id);return json(await inbox(db,user,url.searchParams));}
    if(path==='/api/notifications/read'&&request.method==='POST')return json(await markInbox(db,user,await body(request)));
    if(path==='/api/tasks/catalogue'&&request.method==='GET')return json({...await taskCatalogue(db,user),schedules:await recurrenceList(db,user)});
    if(path==='/api/tasks/workload'&&request.method==='GET')return json(await taskWorkload(db,user,url.searchParams));
    if(path==='/api/tasks/bulk-status'&&request.method==='POST')return json(await bulkTaskStatus(db,user,await body(request)));
    if(path==='/api/tasks/schedules'&&request.method==='POST')return json(await saveRecurrence(db,user,await body(request)));
    const planning=path.match(/^\/api\/tasks\/(task_[a-f0-9-]{36})\/planning$/);
    if(planning&&request.method==='POST')return json(await configureTask(db,user,planning[1],await body(request)));
    const taskCat=path.match(/^\/api\/tasks\/catalogue\/(project|flow|template)$/);
    if(taskCat&&request.method==='POST')return json(await saveTaskCatalogue(db,user,taskCat[1],await body(request)),201);
    const taskExtra=path.match(/^\/api\/tasks\/(task_[a-f0-9-]{36})\/(checklist|files)(?:\/(file_[a-f0-9-]{36}))?$/);
    if(taskExtra&&request.method==='POST'&&!taskExtra[3])return json(await (taskExtra[2]==='checklist'?setChecklist:attachTask)(db,user,taskExtra[1],await body(request)));
    if(taskExtra&&request.method==='GET'&&taskExtra[2]==='files'&&taskExtra[3])return await taskFile(db,user,taskExtra[1],taskExtra[3],env.FILES);
    const copy=path.match(/^\/api\/tasks\/(task_[a-f0-9-]{36})\/copy$/);if(copy&&request.method==='POST')return json(await copyTask(db,user,copy[1],await body(request)),201);
    if(path==='/api/tasks'&&request.method==='GET')return json(await readTasks(db,user,url.searchParams));
    if(path==='/api/tasks'&&request.method==='POST')return json(await createTask(db,user,await body(request)),201);
    const discussion=path.match(/^\/api\/tasks\/(task_[a-f0-9-]{36})\/discussion(?:\/(com_[a-f0-9-]{36})\/file)?$/);
    if(discussion&&request.method==='GET')return discussion[2]?await taskCommentFile(db,user,discussion[1],discussion[2],env.FILES):json(await taskDiscussion(db,user,discussion[1],url.searchParams.get('before')));
    const taskAvatar=path.match(/^\/api\/tasks\/(task_[a-f0-9-]{36})\/people\/([a-zA-Z0-9_-]{1,128})\/avatar$/);
    if(taskAvatar&&request.method==='GET')return await taskParticipantAvatar(db,user,taskAvatar[1],taskAvatar[2],env.FILES);
    const task=path.match(/^\/api\/tasks\/(task_[a-f0-9-]{36})(?:\/(comments|delete))?$/);
    if(task&&request.method==='GET'&&!task[2]){const detail=await taskDetails(db,user,task[1]);return json({...detail,planning:await taskPlanning(db,user,task[1],detail)});}
    if(task&&request.method==='POST'&&task[2]==='delete')return json(await deleteTask(db,user,task[1],await body(request)));
    if(task&&request.method==='POST')return task[2]
      ?json(await commentTask(db,user,task[1],await body(request)),201)
      :json(await changeTask(db,user,task[1],await body(request)));
    if(path==='/api/events'&&request.method==='GET')return json(await readEvents(db,user,url.searchParams));
    if(path==='/api/events'&&request.method==='POST')return json(await writeEvent(db,user,await body(request)));
    if(path==='/api/documents'&&request.method==='GET')return json(await documentCatalogue(db,user));
    if(path==='/api/documents/prefill'&&request.method==='GET')return json(await prefillDocument(db,user,Object.fromEntries(url.searchParams)));
    if(path==='/api/documents/cases'&&request.method==='GET')return json(await documentCases(db,user));
    if(path==='/api/documents/cases'&&request.method==='POST')return json(await createDocumentCase(db,user,await body(request)),201);
    const caseFile=path.match(/^\/api\/documents\/cases\/(hrdoc_[a-f0-9-]{36})\/versions\/(hrv_[a-f0-9-]{36})$/);
    if(caseFile&&request.method==='GET')return await documentVersion(db,user,caseFile[1],caseFile[2],env.FILES);
    const casePrint=path.match(/^\/api\/documents\/cases\/(hrdoc_[a-f0-9-]{36})\/print$/);
    if(casePrint&&request.method==='GET')return await printDocumentCase(db,user,casePrint[1],url.searchParams.get('format'));
    const caseAction=path.match(/^\/api\/documents\/cases\/(hrdoc_[a-f0-9-]{36})(?:\/(scan|send|action|comment))?$/);
    if(caseAction&&request.method==='GET'&&!caseAction[2])return json(await documentCaseDetails(db,user,caseAction[1]));
    if(caseAction&&request.method==='POST'&&caseAction[2]){const input=await body(request);const fn={scan:addDocumentScan,send:sendDocumentCase,action:documentCaseAction,comment:commentDocumentCase}[caseAction[2]];return json(await fn(db,user,caseAction[1],input,env.FILES),caseAction[2]==='comment'||caseAction[2]==='scan'?201:200);}
    if(path==='/api/documents/templates'&&request.method==='GET')return json(await templateCatalogue(db,user));
    if(path==='/api/documents/templates'&&request.method==='POST')return json(await saveTemplate(db,user,await body(request),env.FILES));
    const template=path.match(/^\/api\/documents\/templates\/([a-zA-Z0-9_-]{1,128})$/);if(template&&request.method==='GET')return json(await templateDetails(db,user,template[1]));
    const document=path.match(/^\/api\/documents\/([a-zA-Z0-9_-]{1,128})\/generate$/);
    if(document&&request.method==='POST')return await getDocument(db,user,document[1],await body(request));
    if(path==='/api/chat/stickers'&&request.method==='GET')return json(await stickerCatalog(db,user));
    if(path==='/api/chat/stickers/packs'&&request.method==='POST')return json(await createStickerPack(db,user,await body(request)),201);
    const stickerPack=path.match(/^\/api\/chat\/stickers\/packs\/(pack_[a-f0-9-]{36})\/(items|archive)$/);
    if(stickerPack&&request.method==='POST')return json(await (stickerPack[2]==='items'?addSticker:archiveStickerPack)(db,user,stickerPack[1],await body(request)),stickerPack[2]==='items'?201:200);
    const stickerAsset=path.match(/^\/api\/chat\/stickers\/image\/(stk_[a-f0-9-]{36})$/);
    if(stickerAsset&&request.method==='GET')return await stickerImage(db,user,stickerAsset[1],env.FILES);
    const chatAvatar=path.match(/^\/api\/chat\/people\/([a-zA-Z0-9_-]{1,128})\/avatar$/);
    if(chatAvatar&&request.method==='GET')return await chatParticipantAvatar(db,user,chatAvatar[1],env.FILES);
    const directFile=path.match(/^\/api\/chat\/files\/([a-f0-9-]{36})$/);
    if(directFile&&request.method==='GET'){
      if(!user.canChat)throw new RequestError(403,'Чат недоступен.');
      return await services.chatFile(db,user,directFile[1],env.FILES);
    }
    if(path==='/api/chat/action'&&request.method==='POST'){const data=await body(request), result=await chatAction(db,user,data);const dest=result.destination||data;if(dest.group)signalChat(context,env,groupRoom(dest.group));else signalChat(context,env,directRoom(user.id,dest.peer));if(result.destination&&!result.duplicate)await enqueueMessage(db,result.id,user.id,dest.group).catch(()=>{});return json(result);}
    if(path==='/api/chat/drafts'&&request.method==='GET')return json(await chatDrafts(db,user));
    if(path==='/api/chat/drafts'&&request.method==='POST')return json(await saveChatDraft(db,user,await body(request)));
    if(path==='/api/chat/live'&&request.method==='GET')return await openLiveChat(request,env,user,accessUrl);
    if(path==='/api/revisions/live'&&request.method==='GET')return await openLiveRevision(request,env,user,accessUrl);
    if(path==='/api/chat'&&request.method==='POST'){
      if(!user.canChat)throw new RequestError(403,'Чат недоступен.');
      const {peer,...result}=await services.chatSend(db,user,request);
      if(!result.duplicate){signalChat(context,env,directRoom(user.id,peer));await enqueueMessage(db,result.id,user.id).catch(()=>{});}
      return json(result,201);
    }
    const chatChange=path.match(/^\/api\/chat\/(read|edit|delete)$/);
    if(chatChange&&request.method==='POST'){
      if(!user.canChat)throw new RequestError(403,'Чат недоступен.');
      const {peer,...result}=await services.chatChange(db,user,request,chatChange[1]);
      if(peer)signalChat(context,env,directRoom(user.id,peer));
      return json(result);
    }
    if(path==='/api/chat/groups'&&request.method==='GET')return json(await groups(db,user));
    if(path==='/api/chat/groups'&&request.method==='POST')return json(await createGroup(db,user,await body(request)),201);
    const group=path.match(/^\/api\/chat\/groups\/(group_[a-f0-9-]{36})(?:\/(messages|members|files)(?:\/([a-f0-9-]{36}))?)?$/);
    if(group){
      if(request.method==='GET'&&!group[2])return json(await groupThread(db,user,group[1],url.searchParams));
      if(request.method==='GET'&&group[2]==='files'&&group[3])return await groupFile(db,user,group[1],group[3],env.FILES);
      if(request.method==='POST'&&group[2]==='members'&&!group[3]){
        const data=await body(request), result=await changeGroup(db,user,group[1],data);
        if(data.operation!=='read')signalChat(context,env,groupRoom(group[1]));
        return json(result);
      }
      if(request.method==='POST'&&group[2]==='messages'&&!group[3]){
        const result=await sendGroupMessage(db,user,group[1],await body(request));
        if(!result.duplicate){signalChat(context,env,groupRoom(group[1]));await enqueueMessage(db,result.id,user.id,group[1]).catch(()=>{});}
        return json(result,201);
      }
    }
    const response=await route(request,env,user);const revNotice=path.match(/^\/api\/revisions\/([a-f0-9-]{36})\/(start|close)$/);if(revNotice&&response.ok&&request.method==='POST')await enqueueRevision(db,revNotice[1],user.id).catch(()=>{});if(response.ok&&request.method==='POST'&&/^\/api\/(revisions|sections)\b/.test(path))signalRevision(context,env);return response;
    };
    try{const result=await dispatch();await auditRequest(db,user,path,request.method,result.status);if(manual&&request.method==='POST'&&result.ok&&(/^(\/api\/(tasks|chat|quizzes|revisions|sections|hr|documents)\b)/.test(path)||path==='/api/notifications/announcements')&&context?.waitUntil)context.waitUntil(controlJob(db,'push',()=>drainPush(env,{limit:1}),Date.now(),{snapshot:false}));return result;}catch(e){await auditRequest(db,user,path,request.method,e instanceof RequestError?e.status:500);throw e;}
  } catch (error) {
    if(String(error?.message).includes('paid_salary_locked'))return json({error:'Зарплата уже выдана. Администратор должен открыть выплату для исправления.'},409);
    if(!(error instanceof RequestError)||error.status>=500){const kind=apiFailure(requestId,stage,error);if(manual){const pending=recordFailure(env.DB,path,requestId,kind,stage).catch(()=>{});if(context?.waitUntil)context.waitUntil(pending);else await pending;}}
    return json({error:error instanceof RequestError?error.message:'Ошибка сервера. Повтори запрос.',...(!(error instanceof RequestError)&&path==='/api/bootstrap'?{stage}: {})},error instanceof RequestError?error.status:500);
  }
}};

export default {scheduled:worker.scheduled,async fetch(request,env,context){
  if(!new URL(request.url).pathname.startsWith('/api/'))return worker.fetch(request,env,context);
  const id=crypto.randomUUID(),start=Date.now();
  let result;
  try{result=await worker.fetch(request,env,context,id);}catch(error){apiFailure(id,'wrapper',error);result=json({error:'Ошибка сервера. Повтори запрос.'},500);}
  return apiTrace(request,result,id,Date.now()-start);
}};
