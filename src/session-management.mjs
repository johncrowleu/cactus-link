import {RequestError} from './core/http.mjs';
const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
const vlMonth=new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',timeZone:'Asia/Vladivostok'});
export function monthStart(now){return Date.parse(vlMonth.format(now)+'-01T00:00:00+10:00');}
export function deviceLabel(request){
 const ua=(request.headers.get('user-agent')||'').slice(0,1024);
 const system=/iPad/i.test(ua)?'iPadOS':/iPhone|iPod/i.test(ua)?'iOS':/Android/i.test(ua)?'Android':/Windows/i.test(ua)?'Windows':/CrOS/i.test(ua)?'ChromeOS':/Macintosh|Mac OS/i.test(ua)?'macOS':/Linux/i.test(ua)?'Linux':'Не определено';
 const browser=/Edg(?:e|A|iOS)?\//i.test(ua)?'Edge':/OPR\/|Opera/i.test(ua)?'Opera':/Firefox\/|FxiOS\//i.test(ua)?'Firefox':/YaBrowser\//i.test(ua)?'Яндекс Браузер':/Chrome\/|CriOS\//i.test(ua)?'Chrome':/Safari\//i.test(ua)?'Safari':'Браузер';
 return `${system} · ${browser}`;
}
const active=`s.revoked=0 AND s.issued_at>=? AND s.issued_at<=? AND s.expires_at>? AND s.auth_version=a.auth_version AND a.active=1 AND e.active=1 AND EXISTS(SELECT 1 FROM password_records w WHERE w.account_id=a.id)`;
const joins=`sessions s JOIN session_devices d ON d.token_hash=s.token_hash JOIN accounts a ON a.id=s.account_id JOIN employees e ON e.id=a.employee_id`;
const scope=`(e.id=? OR ?=1 OR (?=1 AND a.role_key NOT IN ('owner','administrator')))`;
const scopeArgs=u=>[u.id,+!!u.rootOwner,+!!u.owner];
function target(u,id){if(id&&(typeof id!=='string'||!/^[-\w]{1,128}$/.test(id)))throw new RequestError(422,'Некорректный сотрудник.');if(!u.owner&&id&&id!==u.id)throw new RequestError(403,'Можно управлять только своими устройствами.');return id||(!u.owner?u.id:'');}
export async function listSessions(db,u,params,now=Date.now()){
 const employee=target(u,params.get('employee')||''),before=params.get('before')||'',cursor=params.get('cursor')||'';
 if(before&&(!/^\d{1,16}$/.test(before)||!/^[a-f0-9]{32}$/.test(cursor)))throw new RequestError(422,'Некорректная страница.');
 const rows=(await q(db,`SELECT d.public_id id,d.device,d.last_seen,s.issued_at,s.expires_at,e.id employeeId,e.display_name name,a.role_key role,(s.token_hash=?) current FROM ${joins} WHERE ${active} AND ${scope} AND (?='' OR e.id=?) AND (?=0 OR d.last_seen<? OR (d.last_seen=? AND d.public_id<?)) ORDER BY d.last_seen DESC,d.public_id DESC LIMIT 101`,u.sessionHash,monthStart(now),now,now,...scopeArgs(u),employee,employee,+before,+before,+before,cursor).all()).results;
 return {items:rows.slice(0,100).map(r=>({...r,current:!!r.current})),more:rows.length>100};
}
export async function revokeSessions(db,u,input,now=Date.now()){
 if(!input||typeof input!=='object')throw new RequestError(422,'Проверь действие.');
 const all=input.all===true, employee=target(u,input.employeeId||'');
 if(all?(!employee||input.id!==undefined||input.confirm!==employee):(!/^[a-f0-9]{32}$/.test(input.id||'')||input.all!==undefined))throw new RequestError(422,'Подтверди завершение сессий.');
 const find=`SELECT s.token_hash FROM ${joins} WHERE ${active} AND ${scope} AND s.token_hash<>? AND (?='' OR e.id=?) AND (?=1 OR d.public_id=?)`;
 const args=[monthStart(now),now,now,...scopeArgs(u),u.sessionHash,employee,employee,+all,all?'':input.id];
 const [result]=await db.batch([
 q(db,`UPDATE sessions SET revoked=1 WHERE token_hash IN (${find}) RETURNING account_id`,...args),
 q(db,`INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) SELECT ?,?,?,?,?,json_object('count',changes(),'actorRole',?,'employeeId',CASE WHEN ?=1 THEN ? ELSE (SELECT a.employee_id FROM sessions s JOIN session_devices d ON d.token_hash=s.token_hash JOIN accounts a ON a.id=s.account_id WHERE d.public_id=?) END) WHERE changes()>0`,crypto.randomUUID(),u.id,all?'session.revoke_all':'session.revoke',all?employee:input.id,now,u.roleKey||(u.rootOwner?'owner':u.owner?'administrator':'employee'),+all,employee,all?'':input.id)
 ]);
 if(!result.results.length&&!all)throw new RequestError(404,'Сессия недоступна, уже завершена или является текущей.');
 return {revoked:result.results.length};
}
