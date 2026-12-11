import {encryptPush,subscriptionKeys,from64} from './web-push-crypto.mjs';
import {RequestError, body, json} from './core/http.mjs';
import {notificationBadges} from './profile-inbox.mjs';
import {sha256} from './legacy-password.mjs';
const q=(db,s,...v)=>db.prepare(s).bind(...v);
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const encode=v=>b64(new TextEncoder().encode(JSON.stringify(v)));
// Only push-service hosts used by mainstream browsers. No arbitrary HTTP targets or redirects.
export function pushEndpoint(value){if(typeof value!=='string'||value.length>2000)throw new RequestError(422,'Некорректное устройство.');let u;try{u=new URL(value);}catch{throw new RequestError(422,'Некорректное устройство.');}const h=u.hostname;const allowed=h==='fcm.googleapis.com'||h==='android.googleapis.com'||h==='webpush.fcm.googleapis.com'||h==='updates.push.services.mozilla.com'||h==='push.services.mozilla.com'||h==='web.push.apple.com'||h.endsWith('.push.apple.com')||h.endsWith('.notify.windows.com')||h==='wns.notify.windows.com';if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||!allowed||u.pathname==='/')throw new RequestError(422,'Push-сервис браузера не поддерживается.');return u.href;}
function keysAvailable(env){return typeof env.VAPID_PUBLIC==='string'&&/^[\w-]{87}$/.test(env.VAPID_PUBLIC)&&typeof env.VAPID_PRIVATE==='string';}
// A public key and its private key must be a real, matching P-256 pair.
export async function pushConfiguration(env){
 if(!keysAvailable(env))return {status:'missing'};
 try{const j=JSON.parse(env.VAPID_PRIVATE),raw=from64(env.VAPID_PUBLIC),x=from64(j.x),y=from64(j.y);if(raw.length!==65||raw[0]!==4||x.length!==32||y.length!==32||!j.d||j.kty!=='EC'||j.crv!=='P-256'||x.some((v,i)=>v!==raw[i+1])||y.some((v,i)=>v!==raw[i+33]))return {status:'mismatch'};await crypto.subtle.importKey('jwk',j,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);return {status:'configured'};}catch{return {status:'invalid'};}
}
// Resolve the destination against current membership, not against untrusted notification data.
// No message body or employee name leaves the application in a system notification.
const messageDestination=`CASE WHEN p.kind='message' THEN CASE
 WHEN g.id IS NOT NULL AND g.deleted_at IS NULL AND EXISTS(SELECT 1 FROM chat_group_members gm JOIN users u ON u.id=gm.employee_id WHERE gm.group_id=g.group_id AND gm.employee_id=p.employee_id AND u.active=1 AND u.can_chat=1) THEN '/#groups/'||g.group_id
 WHEN dm.id IS NOT NULL AND dm.deleted_at IS NULL AND dm.recipient=p.employee_id AND EXISTS(SELECT 1 FROM users u WHERE u.id=dm.recipient AND u.active=1 AND u.can_chat=1) AND EXISTS(SELECT 1 FROM users u WHERE u.id=dm.sender AND u.active=1 AND u.can_chat=1) THEN '/#messages/'||dm.sender
 ELSE NULL END END`;
const messageJoins=`LEFT JOIN chat_messages dm ON p.kind='message' AND dm.id=substr(p.id,5,36) LEFT JOIN chat_group_messages g ON p.kind='message' AND g.id=substr(p.id,5,36)`;
const taskAllowed=`EXISTS(SELECT 1 FROM users u WHERE u.id=p.employee_id AND u.active=1 AND u.can_tasks=1) AND (p.target_task IS NULL OR (t.id IS NOT NULL AND t.deleted_at IS NULL AND (p.employee_id IN(t.creator_id,t.assignee_id) OR EXISTS(SELECT 1 FROM accounts a WHERE a.employee_id=p.employee_id AND a.active=1 AND a.role_key IN('owner','administrator')) OR EXISTS(SELECT 1 FROM task_members m WHERE m.task_id=t.id AND m.employee_id=p.employee_id) OR EXISTS(SELECT 1 FROM task_project_members m WHERE m.project_id=t.project_id AND m.employee_id=p.employee_id))))`;
const targetJoins=messageJoins+` LEFT JOIN company_tasks t ON p.kind='task' AND t.id=p.target_task`;
const validEvent=`(p.kind='notification' OR (p.kind='task' AND ${taskAllowed}) OR (p.kind='message' AND (${messageDestination}) IS NOT NULL))`;
const eventPath=`CASE WHEN p.kind='task' AND t.id IS NOT NULL AND ${taskAllowed} THEN '/#tasks/'||t.id WHEN p.kind='notification' AND (p.target_path IS NULL OR (p.target_path LIKE '/#announcements?id=________-____-____-____-____________' OR p.target_path LIKE '/#paperwork/hrdoc_%' OR p.target_path LIKE '/#vacation-register?year=____&vacation=________-____-____-____-____________')) THEN p.target_path ELSE ${messageDestination} END`;
const maskCondition=`(d.kind_mask & CASE p.kind WHEN 'task' THEN 1 WHEN 'message' THEN 2 ELSE 4 END)<>0`;
export function pushPreferences(input){const mask=input.mask??7,vibrate=input.vibrate??true;if(!Number.isInteger(mask)||mask<0||mask>7||typeof vibrate!=='boolean')throw new RequestError(422,'Проверь настройки уведомлений.');return {mask,vibrate:+vibrate};}
export async function pushRoute(req,env,u){const db=env.DB,path=new URL(req.url).pathname;
 if(path==='/api/push/config'&&req.method==='GET')return json({available:keysAvailable(env),publicKey:keysAvailable(env)?env.VAPID_PUBLIC:null});
 if(path==='/api/push/status'&&req.method==='GET'){const devices=await q(db,'SELECT delivery_status,delivered_at,last_error_at,updated,kind_mask,vibrate FROM push_devices WHERE employee_id=? AND session_hash=? ORDER BY updated DESC',u.id,u.sessionHash).all();return json({available:keysAvailable(env),devices:devices.results});}
 if(path==='/api/push/test'&&req.method==='POST'){const d=await body(req),endpoint=pushEndpoint(d.endpoint),id=await sha256(endpoint);const device=await q(db,'SELECT * FROM push_devices WHERE id=? AND employee_id=? AND session_hash=?',id,u.id,u.sessionHash).first();if(!device||!device.p256dh||!keysAvailable(env))throw new RequestError(409,'Сначала включи системные уведомления на устройстве.');if(['404','410'].includes(device.delivery_status))throw pushDeliveryError(410);const result=await sendPush(env,device,{kind:'notification',test:true,vibrate:!!device.vibrate},Date.now());if(!result.ok)throw pushDeliveryError(result.status);await q(db,'UPDATE push_devices SET sending_until=0 WHERE id=? AND session_hash=? AND sending_until>?',id,u.sessionHash,Date.now()+30000).run();return json({ok:true,status:result.status});}
 if(path==='/api/push/feed'&&req.method==='GET'){const cursor=Number(new URL(req.url).searchParams.get('after'));if(!Number.isSafeInteger(cursor)||cursor<0)throw new RequestError(422,'Некорректный указатель.');const head=await db.prepare("SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name='push_queue'),0) cursor").first();const rows=new URL(req.url).searchParams.has('after')? (await q(db,`SELECT p.rowid cursor,p.kind,p.created,CASE WHEN p.kind='task' AND p.notice_type IN ('changed','comment') THEN 'updated' WHEN p.kind='notification' AND p.id LIKE 'vac-reminder:%' THEN 'reminder' ELSE p.kind END cue,${eventPath} path FROM push_queue p ${targetJoins} WHERE p.employee_id=? AND p.rowid>? AND p.created>? AND ${validEvent} ORDER BY p.rowid LIMIT 100`,u.id,cursor,Date.now()-86400000).all()).results:[];return json({cursor:rows.length?rows.at(-1).cursor:Math.max(cursor,head.cursor),events:rows,...(new URL(req.url).searchParams.get('badges')==='1'?{badges:await notificationBadges(db,u)}:{})});}
 if(path==='/api/push/preferences'&&req.method==='POST'){const d=await body(req),pref=pushPreferences(d),id=await sha256(pushEndpoint(d.endpoint));const updated=await q(db,`UPDATE push_devices SET kind_mask=?,vibrate=?,last_delivered=CASE WHEN kind_mask<>? THEN max(last_delivered,(SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name='push_queue'),0))) ELSE last_delivered END WHERE id=? AND employee_id=? AND session_hash=? RETURNING kind_mask,vibrate`,pref.mask,pref.vibrate,pref.mask,id,u.id,u.sessionHash).first();if(!updated)throw new RequestError(404,'Устройство недоступно.');return json({ok:true,...updated});}
 if(path==='/api/push/device' &&req.method==='POST'){const d=await body(req);const endpoint=pushEndpoint(d.endpoint);const id=await sha256(endpoint);if(d.remove===true){await q(db,'DELETE FROM push_devices WHERE id=? AND employee_id=? AND session_hash=?',id,u.id,u.sessionHash).run();return json({ok:true});}if(!keysAvailable(env))throw new RequestError(503,'Push ещё не настроен.');try{await subscriptionKeys(d.p256dh,d.auth);}catch{throw new RequestError(422,'Нужны ключи подписки браузера. Переподключи уведомления.');}const expired=await q(db,"SELECT 1 AS expired FROM push_devices WHERE id=? AND employee_id=? AND p256dh=? AND auth_secret=? AND delivery_status IN ('404','410')",id,u.id,d.p256dh,d.auth).first();if(expired)throw pushDeliveryError(410);const origin=new URL(req.url).origin,pref=pushPreferences(d);await db.batch([q(db,'DELETE FROM push_devices WHERE employee_id=? AND session_hash=? AND id<>?',u.id,u.sessionHash,id),q(db,`INSERT INTO push_devices(id,employee_id,session_hash,endpoint,app_origin,created,updated,last_delivered,p256dh,auth_secret,kind_mask,vibrate) VALUES(?,?,?,?,?,?,?,(SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name='push_queue'),0)),?,?,?,?) ON CONFLICT(id) DO UPDATE SET employee_id=excluded.employee_id,session_hash=excluded.session_hash,app_origin=excluded.app_origin,updated=excluded.updated,p256dh=excluded.p256dh,auth_secret=excluded.auth_secret,kind_mask=excluded.kind_mask,vibrate=excluded.vibrate,sending_until=CASE WHEN push_devices.session_hash<>excluded.session_hash OR push_devices.p256dh IS NOT excluded.p256dh OR push_devices.auth_secret IS NOT excluded.auth_secret THEN 0 ELSE push_devices.sending_until END,delivery_status=CASE WHEN push_devices.session_hash<>excluded.session_hash OR push_devices.p256dh IS NOT excluded.p256dh OR push_devices.auth_secret IS NOT excluded.auth_secret THEN NULL ELSE push_devices.delivery_status END,last_error_at=CASE WHEN push_devices.session_hash<>excluded.session_hash OR push_devices.p256dh IS NOT excluded.p256dh OR push_devices.auth_secret IS NOT excluded.auth_secret THEN NULL ELSE push_devices.last_error_at END,last_delivered=CASE WHEN push_devices.session_hash=excluded.session_hash AND push_devices.p256dh IS NOT NULL AND push_devices.kind_mask=excluded.kind_mask THEN push_devices.last_delivered ELSE excluded.last_delivered END`,id,u.id,u.sessionHash,endpoint,origin,Date.now(),Date.now(),d.p256dh,d.auth,pref.mask,pref.vibrate)]);return json({ok:true});}
 throw new RequestError(404,'Раздел недоступен.');}
export async function enqueueMessage(db,id,sender,group=null){if(group){await q(db,`INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created) SELECT 'msg:'||?||':'||m.employee_id,m.employee_id,'message',? FROM chat_group_members m JOIN users u ON u.id=m.employee_id WHERE group_id=? AND employee_id<>? AND u.active=1 AND u.can_chat=1`,id,Date.now(),group,sender).run();}else await q(db,`INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created) SELECT 'msg:'||id,recipient,'message',? FROM chat_messages WHERE id=? AND sender=?`,Date.now(),id,sender).run();}
export async function enqueueRevision(db,id,actor){await q(db,`INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created) SELECT 'revision:'||?||':'||e.id,e.id,'notification',? FROM employees e WHERE e.active=1 AND e.id<>? AND (EXISTS(SELECT 1 FROM sections s WHERE s.revision_id=? AND e.id IN (s.worker_1,s.worker_2,s.checker_id)) OR EXISTS(SELECT 1 FROM revision_preparation p,json_each(p.roster) m WHERE p.revision_id=? AND m.value=e.id))`,id+':'+Date.now(),Date.now(),actor,id,id).run();}
export async function vapidHeader(env,endpoint,subject,time=Date.now()){const audience=new URL(pushEndpoint(endpoint)).origin;const jwk=JSON.parse(env.VAPID_PRIVATE);const key=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);const jwt=encode({typ:'JWT',alg:'ES256'})+'.'+encode({aud:audience,exp:Math.floor(time/1000)+3600,sub:subject});const signature=new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,new TextEncoder().encode(jwt)));return 'vapid t='+jwt+'.'+b64(signature)+', k='+env.VAPID_PUBLIC;}
function pushDeliveryError(status){
 const classified=(http,message,kind)=>Object.assign(new RequestError(http,message),{controlKind:kind});
 if(status===404||status===410)return new RequestError(410,'Подписка устарела. Линк перерегистрирует устройство и повторит проверку.');
 if(status==='network_error')return classified(502,'Серверу не удалось связаться с push-сервисом. Повторная попытка не удалась. Проверь состояние Push в CACTUS CONTROL.','push-network');
 if(status==='preparation_error')return classified(500,'Сервер не смог подготовить push. Проверь пару серверных VAPID-ключей и переподключи устройство.','push-preparation');
 if(typeof status==='number'&&status>=300&&status<400)return classified(502,'Push-сервис вернул перенаправление (HTTP '+status+'). Переход заблокирован; переподключи устройство.','push-provider');
 if(status===429)return new RequestError(429,'Push-сервис временно ограничил частоту запросов. Повтори проверку через минуту.');
 if(status===400||status===401||status===403)return classified(502,'Push-сервис отклонил запрос (HTTP '+status+'). Переподключи устройство; если ошибка повторится, проверь серверные VAPID-ключи.','push-provider');
 return classified(502,'Push-сервис временно недоступен (HTTP '+status+'). Повтори проверку через несколько секунд.','push-provider');
}
const retryPush=status=>status==='network_error'||status===408||status===425||status===429||typeof status==='number'&&status>=500;
const pushPause=()=>new Promise(resolve=>setTimeout(resolve,250));
async function sendPush(env,d,payload,now){
 let bytes,authorization;
 // Preparation failures are configuration/crypto faults, not network failures.
 try{bytes=await encryptPush(d.p256dh,d.auth_secret,payload);authorization=await vapidHeader(env,d.endpoint,d.app_origin,now);}
 catch{await q(env.DB,"UPDATE push_devices SET delivery_status='preparation_error',last_error_at=?,updated=? WHERE id=? AND session_hash=?",now,now,d.id,d.session_hash).run();return {ok:false,status:'preparation_error'};}
 let status='network_error';
 for(let attempt=0;attempt<2;attempt++){
  try{
   const r=await fetch(pushEndpoint(d.endpoint),{method:'POST',redirect:'manual',signal:AbortSignal.timeout(6000),headers:{Authorization:authorization,TTL:'86400',Urgency:'high','Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream'},body:bytes});
   // Older Workers reject redirect error before sending. Manual never follows redirects.
   status=r.status;await r.body?.cancel().catch(()=>{});
   if(status===404||status===410)break; // Keep a short-lived marker so the browser can replace the stale subscription on next launch.
  }catch{status='network_error';}
  if(retryPush(status)&&attempt===0){await pushPause();continue;}
  break;
 }
 await q(env.DB,'UPDATE push_devices SET delivery_status=?,delivered_at=CASE WHEN ?=1 THEN ? ELSE delivered_at END,last_error_at=CASE WHEN ?=0 THEN ? ELSE NULL END,updated=? WHERE id=? AND session_hash=?',String(status),+(status>=200&&status<300),now,+(status>=200&&status<300),now,now,d.id,d.session_hash).run();
 return {ok:status>=200&&status<300,status};
}
// Clean only expired/invalid technical records, in bounded batches. Never change active sessions.
export async function prunePush(db,now=Date.now()){
 const monthStart=new Date(now+10*3600000),first=Date.UTC(monthStart.getUTCFullYear(),monthStart.getUTCMonth(),1)-10*3600000;
 const devices=await q(db,`DELETE FROM push_devices WHERE id IN (SELECT d.id FROM push_devices d WHERE (d.delivery_status IN ('404','410') AND d.last_error_at<?) OR NOT EXISTS(SELECT 1 FROM sessions s JOIN accounts a ON a.id=s.account_id JOIN employees e ON e.id=a.employee_id WHERE s.token_hash=d.session_hash AND a.employee_id=d.employee_id AND s.revoked=0 AND s.auth_version=a.auth_version AND s.expires_at>? AND s.issued_at>=? AND a.active=1 AND e.active=1) LIMIT 100)`,now-7*86400000,now,first).run();
 const queue=await q(db,'DELETE FROM push_queue WHERE rowid IN (SELECT rowid FROM push_queue WHERE created<? ORDER BY created LIMIT 500)',now-2*86400000).run();
 return {devices:devices.meta?.changes??null,queue:queue.meta?.changes??null};
}
export function pushRetryDelay(status){return status===429?15*60000:status==='preparation_error'||(typeof status==='number'&&status>=300&&status<400)||[400,401,403].includes(status)?60*60000:5*60000;}
export async function drainPush(env,{limit=3,now=Date.now()}={}){
 const report={configured:keysAvailable(env),selected:0,accepted:0,failed:0,expired:0,skipped:0};if(!report.configured)return report;
 const db=env.DB;await prunePush(db,now);
 const monthStart=new Date(now+10*3600000),first=Date.UTC(monthStart.getUTCFullYear(),monthStart.getUTCMonth(),1)-10*3600000;
 // Re-check the session in the SELECT: cleanup is bounded and may leave more invalid devices.
 const rows=(await q(db,`SELECT d.*,(SELECT max(p.rowid) FROM push_queue p ${targetJoins} WHERE p.employee_id=d.employee_id AND p.created>? AND p.rowid>d.last_delivered AND ${maskCondition} AND ${validEvent}) head FROM push_devices d JOIN sessions s ON s.token_hash=d.session_hash JOIN accounts a ON a.id=s.account_id JOIN employees e ON e.id=a.employee_id WHERE d.p256dh IS NOT NULL AND coalesce(d.delivery_status,'') NOT IN ('404','410') AND d.sending_until<? AND d.kind_mask>0 AND a.employee_id=d.employee_id AND s.revoked=0 AND s.auth_version=a.auth_version AND s.expires_at>? AND s.issued_at>=? AND a.active=1 AND e.active=1 AND EXISTS(SELECT 1 FROM push_queue p ${targetJoins} WHERE p.employee_id=d.employee_id AND p.created>? AND p.rowid>d.last_delivered AND ${maskCondition} AND ${validEvent}) ORDER BY d.updated LIMIT ?`,now-86400000,now,now,first,now-86400000,Math.max(1,Math.min(3,Number(limit)||3))).all()).results;
 report.selected=rows.length;
 const settled=await Promise.allSettled(rows.map(async d=>{
  const lease=now+30000;
  const claimed=await q(db,'UPDATE push_devices SET sending_until=? WHERE id=? AND session_hash=? AND sending_until<? AND last_delivered<? RETURNING id',lease,d.id,d.session_hash,now,d.head).first();if(!claimed)return 'skipped';
  let next=0;
  try{
   const event=await q(db,`SELECT p.kind,${eventPath} path,d.vibrate FROM push_queue p ${targetJoins} JOIN push_devices d ON d.id=? AND d.session_hash=? AND d.employee_id=p.employee_id JOIN sessions s ON s.token_hash=d.session_hash JOIN accounts a ON a.id=s.account_id JOIN employees e ON e.id=a.employee_id WHERE p.rowid=? AND p.employee_id=? AND ${validEvent} AND ${maskCondition} AND a.employee_id=d.employee_id AND a.active=1 AND e.active=1 AND s.revoked=0 AND s.auth_version=a.auth_version AND s.expires_at>? AND s.issued_at>=?`,d.id,d.session_hash,d.head,d.employee_id,now,first).first();if(!event)return 'skipped';
   const announcement=event.path?.startsWith('/#announcements?id=')?await q(db,'SELECT n.title,n.message,n.important FROM announcements n JOIN announcement_recipients r ON r.announcement_id=n.id WHERE n.id=? AND r.employee_id=? AND n.publish_at<=?',event.path.split('=')[1],d.employee_id,now).first():null;
   const r=await sendPush(env,d,{...(announcement?{title:announcement.title.slice(0,100),text:announcement.message.slice(0,500),important:!!announcement.important}:{}),kind:event.kind,cursor:d.head,vibrate:!!event.vibrate,...(event.path?{path:event.path}:{})},now);
   if(r.ok){await q(db,'UPDATE push_devices SET last_delivered=max(last_delivered,?) WHERE id=? AND session_hash=?',d.head,d.id,d.session_hash).run();return 'accepted';}
   if(r.status===404||r.status===410)return 'expired';next=now+pushRetryDelay(r.status);return 'failed';
  }catch(e){next=now+pushRetryDelay('network_error');throw e;}
  finally{await q(db,'UPDATE push_devices SET sending_until=? WHERE id=? AND session_hash=? AND sending_until=?',next,d.id,d.session_hash,lease).run();}
 }));
 for(const r of settled){if(r.status==='rejected'){report.failed++;console.warn('CACTUS push device dispatch failed');}else report[r.value]++;}
 return report;
}
