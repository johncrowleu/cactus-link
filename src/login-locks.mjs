import {RequestError} from './core/http.mjs';
import {employeeScope} from './access-policy.mjs';
import {sha256} from './legacy-password.mjs';
function admin(user){if(!user.owner&&!user.canManageAccounts)throw new RequestError(403,'Доступ запрещён.');}
export function accountScope(user,col='e.id',role='a.role_key',permission='accounts.manage'){
 if(user.owner)return {sql:`(?=1 OR ${role} NOT IN ('owner','administrator') OR ${col}=?)`,args:[+!!user.rootOwner,user.id]};
 const s=employeeScope(user,user.policy?permission:'directory.read',col);return {sql:`(${s.sql}) AND ${role} NOT IN ('owner','administrator') AND ${col}<>? AND (${role}<>'manager' OR EXISTS(SELECT 1 FROM departments d WHERE d.active=1 AND d.leader_id=${col} AND d.id IN (SELECT value FROM json_each(?))))`,args:[...s.args,user.id,JSON.stringify(user.managedDepartments||[])]};
}
export async function listLoginLocks(db,user){
 admin(user);const s=accountScope(user);
 const rows=(await db.prepare(`SELECT e.id,e.display_name AS name,a.username,CASE WHEN a.email LIKE '%@no-email.cactus.invalid' THEN NULL ELSE a.email END AS email,a.role_key,l.failures,l.locked_at
 FROM account_login_locks l JOIN accounts a ON a.id=l.account_id JOIN employees e ON e.id=a.employee_id
 WHERE l.locked_at IS NOT NULL AND ${s.sql} ORDER BY l.locked_at DESC`).bind(...s.args).all()).results;
 return {rows};
}
export async function unlockLogin(db,user,input){
 admin(user);
 const id=typeof input.employeeId==='string'?input.employeeId:'';
 const s=accountScope(user,'a.employee_id');
 const row=await db.prepare(`SELECT a.id,a.username,a.email,a.role_key FROM accounts a WHERE a.employee_id=? AND ${s.sql}`).bind(id,...s.args).first();
 if(!row)throw new RequestError(404,'Учётная запись недоступна.');
 const keys=await Promise.all([row.username,row.email].filter(Boolean).map(x=>sha256('login:account:'+x.trim().toLowerCase())));
 const [changed]=await db.batch([
 db.prepare(`DELETE FROM account_login_locks WHERE account_id=? AND locked_at IS NOT NULL AND EXISTS(SELECT 1 FROM accounts a WHERE a.id=? AND ${s.sql}) RETURNING account_id`).bind(row.id,row.id,...s.args),
 db.prepare(`INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) SELECT ?,?,?,?,?,? WHERE changes()=1`).bind(crypto.randomUUID(),user.id,'account.login_unlock',id,Date.now(),'{}'),
 ...keys.map(key=>db.prepare('DELETE FROM login_limits WHERE key=?').bind(key))]);
 if(!changed.results.length)throw new RequestError(409,'Блокировка уже снята.');
 return {ok:true};
}
export async function listManagedAccounts(db,user){
 if(!user.owner&&!user.canManageAccounts&&!user.canManageAccess)throw new RequestError(403,'Доступ запрещён.');const s=accountScope(user),r=accountScope(user,'e.id','a.role_key','access.manage');
 const rows=(await db.prepare(`SELECT (${s.sql}) account_allowed,(${r.sql}) rights_allowed,e.id,e.display_name AS name,a.username,CASE WHEN a.email LIKE '%@no-email.cactus.invalid' THEN NULL ELSE a.email END AS email,a.role_key,a.active,e.active AS employee_active,EXISTS(SELECT 1 FROM password_records p WHERE p.account_id=a.id) AS has_password,l.failures,l.locked_at FROM accounts a JOIN employees e ON e.id=a.employee_id LEFT JOIN account_login_locks l ON l.account_id=a.id WHERE (${s.sql}) OR (${r.sql}) ORDER BY e.display_name,e.id`).bind(...s.args,...r.args,...s.args,...r.args).all()).results;
 return {rows:rows.map(r=>({...r,canEditAccess:!!r.rights_allowed&&r.id!==user.id&&r.role_key!=='owner'&&(r.role_key!=='administrator'||user.rootOwner),canUnlock:!!r.account_allowed,canInvite:!user.owner&&!!r.account_allowed&&!!r.active&&!!r.employee_active,canReset:!!user.owner&&r.id!==user.id&&r.role_key!=='owner'&&!!r.active&&!!r.employee_active}))};
}
