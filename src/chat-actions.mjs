import {RequestError} from './core/http.mjs';
const q=(db,s,...a)=>db.prepare(s).bind(...a),fail=(s,m)=>{throw new RequestError(s,m)};
export const directKey=(a,b)=>JSON.stringify([a,b].sort());
export async function room(db,u,d){
 if(!u.canChat)fail(403,'Чат недоступен.');
 if(d.group){if(typeof d.group!=='string'||!await q(db,'SELECT 1 FROM chat_group_members WHERE group_id=? AND employee_id=?',d.group,u.id).first())fail(404,'Группа недоступна.');return {key:d.group,group:d.group};}
 if(typeof d.peer!=='string'||d.peer===u.id||!await q(db,'SELECT 1 FROM users WHERE id=? AND active=1 AND can_chat=1',d.peer).first())fail(404,'Собеседник недоступен.');return {key:directKey(u.id,d.peer),peer:d.peer};
}
export async function sourceMessage(db,r,id){
 if(typeof id!=='string'||!/^[-a-f0-9]{36}$/.test(id))fail(422,'Некорректное сообщение.');
 const row=r.group?await q(db,`SELECT id,sender_id sender,content text,sticker_id,file_name,file_mime,file_hash,file_content,object_id FROM chat_group_messages WHERE id=? AND group_id=? AND deleted_at IS NULL`,id,r.key).first():await q(db,`SELECT m.id,m.sender,m.text,m.sticker_id,f.file_name,f.file_mime,f.file_hash,f.file_content,f.object_id FROM chat_messages m LEFT JOIN chat_direct_files f ON f.message_id=m.id WHERE m.id=? AND m.thread=? AND m.deleted_at IS NULL`,id,r.key).first();
 if(!row)fail(404,'Сообщение недоступно.');return row;
}
export async function roomPin(db,r){return r.group?await q(db,`SELECT m.id,m.seq,m.content text,m.sticker_id,m.file_name FROM chat_pins p JOIN chat_group_messages m ON m.id=p.message_id AND m.group_id=p.room WHERE p.room=? AND m.deleted_at IS NULL`,r.key).first():await q(db,`SELECT m.id,m.seq,m.text,m.sticker_id,f.file_name FROM chat_pins p JOIN chat_messages m ON m.id=p.message_id AND m.thread=p.room LEFT JOIN chat_direct_files f ON f.message_id=m.id WHERE p.room=? AND m.deleted_at IS NULL`,r.key).first();}
export const reactionEmoji=Object.freeze(['👍','❤️','😂','🔥','😢','😡','accepted','important','seen']);
// Only load reactions for a page already authorised by the conversation reader (max 40 IDs).
export async function pageReactions(db,user,page,kind){
 const ids=page.messages.filter(m=>!m.deleted_at).map(m=>m.id);
 if(!ids.length)return page;
 const rows=(await q(db,`SELECT message_id,emoji,count(*) count,max(CASE WHEN employee_id=? THEN 1 ELSE 0 END) mine FROM chat_reactions WHERE room_kind=? AND message_id IN (${ids.map(()=>'?').join(',')}) GROUP BY message_id,emoji`,user.id,kind,...ids).all()).results;
 const byId=new Map();for(const row of rows){if(!byId.has(row.message_id))byId.set(row.message_id,[]);byId.get(row.message_id).push({emoji:row.emoji,count:row.count,mine:!!row.mine});}
 return {...page,messages:page.messages.map(m=>({...m,reactions:byId.get(m.id)||[]}))};
}
export async function chatAction(db,u,d){
 const r=await room(db,u,d);
 if(d.action==='reaction'){
  if(typeof d.id!=='string'||!/^[-a-f0-9]{36}$/.test(d.id))fail(422,'Некорректное сообщение.');
  const m=await q(db,r.group?'SELECT id FROM chat_group_messages WHERE id=? AND group_id=? AND deleted_at IS NULL':'SELECT id FROM chat_messages WHERE id=? AND thread=? AND deleted_at IS NULL',d.id,r.key).first();
  if(!m)fail(404,'Сообщение недоступно.');
  if(d.emoji!==null&&!reactionEmoji.includes(d.emoji))fail(422,'Неизвестная реакция.');
  const kind=r.group?'group':'direct';
  if(d.emoji===null)await q(db,'DELETE FROM chat_reactions WHERE room_kind=? AND message_id=? AND employee_id=?',kind,m.id,u.id).run();
  else {
   // Verify membership and message existence again atomically with the write.
   const guard=r.group?'SELECT 1 FROM chat_group_messages m JOIN chat_group_members g ON g.group_id=m.group_id WHERE m.id=? AND m.group_id=? AND g.employee_id=? AND m.deleted_at IS NULL':'SELECT 1 FROM chat_messages m WHERE m.id=? AND m.thread=? AND (m.sender=? OR m.recipient=?) AND m.deleted_at IS NULL';
   const args=r.group?[m.id,r.key,u.id]:[m.id,r.key,u.id,u.id];
   const result=await q(db,`INSERT INTO chat_reactions(room_kind,message_id,employee_id,emoji) SELECT ?,?,?,? WHERE EXISTS(${guard}) ON CONFLICT(room_kind,message_id,employee_id) DO UPDATE SET emoji=excluded.emoji RETURNING message_id`,kind,m.id,u.id,d.emoji,...args).first();
   if(!result)fail(404,'Сообщение недоступно.');
  }
  return {ok:true};
 }

 const m=await sourceMessage(db,r,d.id);
 if(d.action==='pin'){await q(db,`INSERT INTO chat_pins VALUES(?,?,?,?) ON CONFLICT(room) DO UPDATE SET message_id=excluded.message_id,pinned_by=excluded.pinned_by,pinned_at=excluded.pinned_at`,r.key,m.id,u.id,Date.now()).run();return {ok:true};}
 if(d.action==='unpin'){await q(db,'DELETE FROM chat_pins WHERE room=? AND message_id=?',r.key,m.id).run();return {ok:true};}
 if(d.action==='delete'&&r.group){if(m.sender!==u.id)fail(403,'Удалять можно только свои сообщения.');await db.batch([q(db,"UPDATE chat_group_messages SET deleted_at=?,content='' WHERE group_id=? AND id=? AND sender_id=? AND deleted_at IS NULL",new Date().toISOString(),r.key,m.id,u.id),q(db,'DELETE FROM chat_pins WHERE room=? AND message_id=?',r.key,m.id)]);return {ok:true};}
 if(d.action==='forward'){
  const dest=await room(db,u,d.destination||{}),id=crypto.randomUUID(),nonce=d.nonce;
  if(typeof nonce!=='string'||!/^[-\w]{12,80}$/.test(nonce))fail(422,'Некорректный номер отправки.');
  const existing=async()=>dest.group?await q(db,`SELECT id,group_id room,content text,sticker_id,file_name,file_hash,forwarded,deleted_at FROM chat_group_messages WHERE sender_id=? AND nonce=?`,u.id,nonce).first():await q(db,`SELECT m.id,m.thread room,m.text,m.sticker_id,f.file_name,f.file_hash,m.forwarded,m.deleted_at FROM chat_messages m LEFT JOIN chat_direct_files f ON f.message_id=m.id WHERE m.sender=? AND m.nonce=?`,u.id,nonce).first();
  const same=row=>row&&row.room===dest.key&&row.forwarded===1&&!row.deleted_at&&row.text===m.text&&row.sticker_id===(m.sticker_id??null)&&row.file_name===(m.file_name??null)&&row.file_hash===(m.file_hash??null);
  const old=await existing();if(old){if(!same(old))fail(409,'Номер отправки занят.');return {ok:true,id:old.id,destination:dest,duplicate:true};}
  const sent=new Date().toISOString(),file=m.file_name?m.file_content instanceof ArrayBuffer?m.file_content:Uint8Array.from(m.file_content):null;
  if(dest.group){const out=await q(db,`INSERT INTO chat_group_messages(id,group_id,sender_id,nonce,content,sent,file_name,file_mime,file_hash,file_content,object_id,sticker_id,forwarded) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,1 WHERE EXISTS(SELECT 1 FROM chat_group_members WHERE group_id=? AND employee_id=?) ON CONFLICT(sender_id,nonce) DO NOTHING RETURNING id`,id,dest.key,u.id,nonce,m.text,sent,m.file_name??null,m.file_mime??null,m.file_hash??null,file,m.object_id??null,m.sticker_id??null,dest.key,u.id).first();if(!out){const old=await existing();if(same(old))return {ok:true,id:old.id,destination:dest,duplicate:true};fail(409,'Группа или номер отправки изменились.');}}
  else {const add=q(db,`INSERT INTO chat_messages(id,thread,sender,recipient,nonce,text,forwarded,sticker_id,sent_at) VALUES(?,?,?,?,?,?,1,?,?) ON CONFLICT(sender,nonce) DO NOTHING RETURNING id`,id,dest.key,u.id,dest.peer,nonce,m.text,m.sticker_id??null,sent);const out=file?await db.batch([add,q(db,`INSERT INTO chat_direct_files(message_id,file_name,file_mime,file_hash,file_content,object_id) SELECT id,?,?,?,?,? FROM chat_messages WHERE id=?`,m.file_name,m.file_mime,m.file_hash,file,m.object_id??null,id)]):[{results:(await add.all()).results}];if(!out[0].results.length){const old=await existing();if(same(old))return {ok:true,id:old.id,destination:dest,duplicate:true};fail(409,'Номер отправки занят.');}}
  return {ok:true,id,destination:dest};
 }
 fail(422,'Неизвестное действие.');
}
