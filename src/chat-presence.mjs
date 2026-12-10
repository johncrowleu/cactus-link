import {RequestError} from './core/http.mjs';
import {monthStart} from './session-management.mjs';
export const ONLINE_WINDOW=150000;
// Expose no session identifiers, device data or activity history. Match chat's existing peer visibility.
export async function chatPresence(db,user,peer,now=Date.now()){
 if(!user?.canChat)throw new RequestError(403,'Чат недоступен.');
 if(typeof peer!=='string'||!/^[-\w]{1,128}$/.test(peer)||peer===user.id)throw new RequestError(422,'Выбери собеседника.');
 const row=await db.prepare(`SELECT p.last_seen, EXISTS(
 SELECT 1 FROM accounts a JOIN sessions s ON s.account_id=a.id JOIN session_devices d ON d.token_hash=s.token_hash
 WHERE a.employee_id=u.id AND a.active=1 AND s.revoked=0 AND s.auth_version=a.auth_version
 AND s.issued_at>=? AND s.issued_at<=? AND s.expires_at>? AND d.last_seen>=? AND d.last_seen<=?
 AND EXISTS(SELECT 1 FROM password_records w WHERE w.account_id=a.id)
 ) AS online FROM users u LEFT JOIN employee_presence p ON p.employee_id=u.id
 WHERE u.id=? AND u.active=1 AND u.can_chat=1`).bind(monthStart(now),now,now,now-ONLINE_WINDOW,now,peer).first();
 if(!row)throw new RequestError(404,'Собеседник недоступен.');
 return {online:!!row.online,last_seen:row.last_seen??null,server_now:now};
}
