import {RequestError} from './core/http.mjs';
import {diagnostics,RELEASE} from './diagnostics.mjs';
import {backupStatus} from './backup-status.mjs';
import {pruneExpiredAuth} from './core/maintenance.mjs';
import {pushConfiguration,prunePush} from './push.mjs';
import {routeFamily} from './core/telemetry.mjs';
const prefix='control.v1.';
const q=(db,s,...v)=>db.prepare(s).bind(...v);
const families=['transport','health','login','logout','activate','me','bootstrap','hr','revisions','sections','chat','quizzes','preferences','tasks','events','documents','profile','notifications','directory','admin','plus','storage','push','search','sessions','home','analytics','integrations','integration-api','rpc','passkeys','other'];
const jobs=['push','recurrences','deadlines','vacations','integrations','announcements','auth','storage'];
const kinds=['push-network','push-preparation','push-provider','password-kdf','schema','sql-limit','sql-auth','sql-bind','timeout','database','range','type','other','http-500'];
function owner(u){if(!u?.rootOwner)throw new RequestError(403,'CACTUS CONTROL доступен только владельцу системы.');}
// Fixed keys, one snapshot per family/job. No payloads, names, credentials, endpoints, or SQL text.
export async function recordControl(db,key,value,{interval=0}={}){
 if(!db||!([...jobs.map(x=>'job.'+x),...families.map(x=>'error.'+x),'repair','repair.auto','health'].includes(key)))return;
 const at=Number.isSafeInteger(value.at)?value.at:Date.now();
 await q(db,`INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CASE WHEN json_valid(app_meta.value) THEN coalesce(json_extract(app_meta.value,'$.at'),0) ELSE 0 END<=?`,prefix+key,JSON.stringify({...value,at}),at-interval).run();
}
export async function recordFailure(db,path,id,kind,stage){
 if(!db)return;const family=routeFamily(path);const safeId=/^[a-f0-9-]{36}$/i.test(id||'')?id:null;
 const route=['/api/activate','/api/login','/api/notifications','/api/notifications/badges','/api/push/feed','/api/push/config','/api/push/status','/api/push/test','/api/push/device','/api/admin/control','/api/admin/control/repair','/api/bootstrap','/api/health','/api/storage/probe'].includes(path)?path:'/api/'+family;
 await recordControl(db,'error.'+family,{at:Date.now(),route,kind:kinds.includes(kind)?kind:'other',stage:['request.guard','session','dispatch','bootstrap.identity','wrapper'].includes(stage)?stage:'dispatch',requestId:safeId},{interval:60000});
}
export async function controlJob(db,name,fn,at=Date.now(),{snapshot=true}={}){
 try{const result=await fn();const failed=name==='push'?(result?.failed>0||result?.expired>0||result?.configured===false):result?.status==='warning'||result?.failed?.length>0;if(snapshot||failed)await recordControl(db,'job.'+name,{at,status:failed?'warning':'ok',...(name==='push'?{report:result}: {})}).catch(()=>{});return result;}
 catch(e){await recordControl(db,'job.'+name,{at,status:'error'}).catch(()=>{});console.warn('CACTUS background job failed',name);return null;}
}
async function readState(db){const rows=(await q(db,"SELECT key,value FROM app_meta WHERE key LIKE ?",prefix+'%').all()).results;const out={};for(const r of rows){try{const v=JSON.parse(r.value);if(v&&Number.isSafeInteger(v.at))out[r.key.slice(prefix.length)]=v;}catch{}}return out;}
const probes=[['transport','SELECT (SELECT count(*) FROM transport_shifts WHERE 0)+(SELECT count(*) FROM transport_fuel WHERE 0)+(SELECT count(*) FROM transport_shift_history WHERE 0)+(SELECT count(*) FROM transport_fuel_history WHERE 0) AS ok'],['database','SELECT 1 AS ok'],['authorization','SELECT 1 FROM accounts LIMIT 1'],['passkeys','SELECT 1 FROM passkey_credentials LIMIT 1'],['payroll','SELECT 1 FROM payroll_calculations LIMIT 1'],['timesheet','SELECT 1 FROM time_entries LIMIT 1'],['revisions','SELECT 1 FROM revisions LIMIT 1'],['tasks','SELECT 1 FROM company_tasks LIMIT 1'],['messenger','SELECT 1 FROM chat_messages LIMIT 1'],['notifications','SELECT 1 FROM push_queue LIMIT 1'],['documents','SELECT 1 FROM hr_document_versions LIMIT 1']];
async function inspectSystem(env){
 const db=env.DB;let basic;try{basic=await diagnostics(db,{owner:true},!!env.FILES);}catch{basic={schema:null,checks:[{key:'structure',status:'warning'}]};}
 let modules;try{await db.batch(probes.map(([,sql])=>db.prepare(sql)));modules=probes.map(([key])=>({key,status:'ok'}));}catch{modules=[];for(const [key,sql] of probes){try{await db.prepare(sql).first();modules.push({key,status:'ok'});}catch{modules.push({key,status:'error'});}}}
 return {basic,modules};
}
// Separate, sparse background health check: no live user data or expensive file round-trip.
export async function controlHealth(env,now=Date.now()){
 const {basic,modules}=await inspectSystem(env),push=await pushConfiguration(env);
 const warnings=[...basic.checks,...modules].filter(x=>['warning','error'].includes(x.status)).map(x=>x.key);
 if(push.status!=='configured')warnings.push('push');
 const report={at:now,status:warnings.length?'warning':'ok',warnings,checks:basic.checks,modules,push:push.status};await recordControl(env.DB,'health',report);return report;
}
export async function controlOverview(env,u,now=Date.now()){
 owner(u);const db=env.DB;const state=await readState(db);const {basic,modules}=await inspectSystem(env);
 const push=await pushConfiguration(env);let delivery=null,deliveryReasons=[],storage=null,backup=null;
 try{delivery=await q(db,`SELECT count(*) devices,coalesce(sum(CASE WHEN delivery_status BETWEEN '200' AND '299' AND length(delivery_status)=3 THEN 1 ELSE 0 END),0) accepted,coalesce(sum(CASE WHEN last_error_at IS NOT NULL THEN 1 ELSE 0 END),0) errors,coalesce(sum(CASE WHEN delivery_status IN ('404','410') THEN 1 ELSE 0 END),0) expired,coalesce(sum(CASE WHEN sending_until>? AND last_error_at IS NOT NULL THEN 1 ELSE 0 END),0) deferred,max(delivered_at) lastAccepted FROM push_devices`,now).first();}catch{}
 try{const rows=(await db.prepare("SELECT delivery_status AS status,count(*) AS devices FROM push_devices WHERE last_error_at IS NOT NULL GROUP BY delivery_status ORDER BY devices DESC LIMIT 12").all()).results;deliveryReasons=rows.map(x=>({status:/^(?:[345][0-9]{2}|network_error|preparation_error)$/.test(x.status||'')?x.status:'other',devices:x.devices}));}catch{}
 try{storage=await db.prepare('SELECT count(*) objects,coalesce(sum(bytes),0) bytes FROM storage_objects').first();}catch{}
 try{backup=await backupStatus(db,u,now);}catch{}
 const background=jobs.map(key=>{const r=state['job.'+key];return {key,status:r?(now-r.at> (['auth','storage'].includes(key)?25:15)*60000?'stale':r.status):'unknown',at:r?.at??null,...(key==='push'&&r?.report?{report:r.report}:{})};});
 const errors=families.map(family=>({family,...state['error.'+family]})).filter(x=>x.at).sort((a,b)=>b.at-a.at);
 return {release:RELEASE,schema:basic.schema,checkedAt:now,checks:basic.checks,modules,background,errors,push:{configuration:push,delivery,deliveryReasons},storage,backup:backup?{stale:backup.stale,lastAttempt:backup.lastAttempt,lastResult:backup.lastResult}:null,repair:state.repair??null,autoRepair:state['repair.auto']??null,autoHealth:state.health??null};
}
// Explicit repair uses the same bounded technical cleanup as scheduled maintenance.
// Never modifies payroll, revision results, permissions, active sessions, or VAPID keys.
export async function safeRepair(env,now=Date.now(),automatic=false){
 const db=env.DB,report={at:now,status:'ok',auth:null,push:null,failed:[]};
 try{report.auth=await pruneExpiredAuth(db,now);}catch{report.failed.push('auth');}
 try{report.push=await prunePush(db,now);}catch{report.failed.push('push');}
 if(report.failed.length)report.status='warning';
 await recordControl(db,automatic?'repair.auto':'repair',report);return report;
}
export async function controlRepair(env,u,now=Date.now()){owner(u);return safeRepair(env,now);}

