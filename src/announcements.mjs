import {RequestError,body,json} from './core/http.mjs';
const q=(db,s,...v)=>db.prepare(s).bind(...v);
const all=async(db,s,...v)=>(await q(db,s,...v).all()).results;
const bad=(s,m)=>{throw new RequestError(s,m);};
const admin=u=>u.role==='admin';
const active=`FROM employees e JOIN accounts a ON a.employee_id=e.id WHERE e.active=1 AND a.active=1`;
const checked=(v,max,label)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v))bad(422,'Проверь '+label);return v.trim();};
const ids=v=>{if(!Array.isArray(v)||v.length>1000||v.some(x=>typeof x!=='string'||!x||x.length>128))bad(422,'Проверь получателей');return [...new Set(v)];};
// One durable queue row per recipient, including after scheduled publication. No repeat after queue retention.
export async function enqueueAnnouncements(db,now=Date.now()){
 await q(db,`INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created,target_path)
 SELECT 'announcement:'||n.id||':'||r.employee_id,r.employee_id,'notification',?, '/#announcements?id='||n.id
 FROM announcements n JOIN announcement_recipients r ON r.announcement_id=n.id JOIN employees e ON e.id=r.employee_id
 WHERE n.publish_at<=? AND n.publish_at>? AND e.active=1 AND r.read_at IS NULL`,now,now,now-86400000).run();
}
export async function announcementRoute(req,db,u,url){const path=url.pathname,method=req.method,now=Date.now();
 if(path==='/api/notifications/announcements/recipients'&&method==='GET'){
  if(!admin(u))bad(403,'Рассылки доступны администраторам.');
  return json({employees:await all(db,`SELECT e.id,e.display_name name,e.department_id ${active} ORDER BY e.display_name`),departments:await all(db,'SELECT id,name FROM departments WHERE active=1 ORDER BY name')});
 }
 if(path==='/api/notifications/announcements'&&method==='GET'){
  const received=await all(db,`SELECT n.*,r.read_at,r.ack_at,e.display_name sender_name FROM announcement_recipients r JOIN announcements n ON n.id=r.announcement_id JOIN employees e ON e.id=n.sender WHERE r.employee_id=? AND n.publish_at<=? ORDER BY n.publish_at DESC LIMIT 200`,u.id,now);
  const sent=admin(u)?await all(db,`SELECT n.*,count(r.employee_id) recipients,count(r.read_at) read_count,count(r.ack_at) ack_count FROM announcements n LEFT JOIN announcement_recipients r ON r.announcement_id=n.id WHERE n.sender=? GROUP BY n.id ORDER BY n.created DESC LIMIT 200`,u.id):[];
  return json({received,sent,canSend:admin(u)});
 }
 if(path==='/api/notifications/announcements'&&method==='POST'){
  if(!admin(u))bad(403,'Рассылки доступны администраторам.');const d=await body(req),title=checked(d.title,120,'заголовок'),message=checked(d.message,2000,'сообщение');
  const mode=d.mode;if(!['all','department','people'].includes(mode))bad(422,'Выбери получателей.');
  const chosen=mode==='all'?[]:ids(d.recipients);if(mode!=='all'&&!chosen.length)bad(422,'Выбери получателей.');
  const recipients=await all(db,`SELECT DISTINCT e.id ${active} AND (?='all' OR (?='people' AND e.id IN(SELECT value FROM json_each(?))) OR (?='department' AND e.department_id IN(SELECT value FROM json_each(?)) AND EXISTS(SELECT 1 FROM departments dep WHERE dep.id=e.department_id AND dep.active=1)))`,mode,mode,JSON.stringify(chosen),mode,JSON.stringify(chosen));
  if(!recipients.length)bad(422,'Нет действующих получателей.');
  const when=d.publishAt==null||d.publishAt===''?now:Number(d.publishAt);if(!Number.isSafeInteger(when)||when<now-60000||when>now+366*86400000)bad(422,'Проверь время отправки.');
  const id=crypto.randomUUID();await db.batch([q(db,'INSERT INTO announcements VALUES(?,?,?,?,?,?,?,?)',id,u.id,title,message,+!!d.important,+!!d.requireAck,now,Math.max(now,when)),q(db,'INSERT INTO announcement_recipients(announcement_id,employee_id) SELECT ?,value FROM json_each(?)',id,JSON.stringify(recipients.map(r=>r.id)))]);
  await enqueueAnnouncements(db,now).catch(()=>console.warn('Announcement queue pending scheduled retry'));return json({id,recipients:recipients.length,scheduled:when>now},201);
 }
 const m=path.match(/^\/api\/notifications\/announcements\/([a-f0-9-]{36})\/(read|ack|stats)$/);if(!m)bad(404,'Оповещение не найдено.');
 if(m[2]==='stats'&&method==='GET'){if(!admin(u)||!await q(db,'SELECT 1 FROM announcements WHERE id=? AND sender=?',m[1],u.id).first())bad(404,'Оповещение не найдено.');return json(await all(db,'SELECT e.display_name name,r.read_at,r.ack_at FROM announcement_recipients r JOIN employees e ON e.id=r.employee_id WHERE r.announcement_id=? ORDER BY e.display_name',m[1]));}
 if(method==='POST'&&['read','ack'].includes(m[2])){const r=await q(db,`UPDATE announcement_recipients SET read_at=coalesce(read_at,?),ack_at=CASE WHEN ?='ack' THEN coalesce(ack_at,?) ELSE ack_at END WHERE announcement_id=? AND employee_id=? AND EXISTS(SELECT 1 FROM announcements n WHERE n.id=announcement_id AND n.publish_at<=? AND (?='read' OR n.require_ack=1)) RETURNING announcement_id`,now,m[2],now,m[1],u.id,now,m[2]).first();if(!r)bad(404,'Оповещение не найдено.');return json({ok:true});}
 bad(404,'Операция недоступна.');
}
