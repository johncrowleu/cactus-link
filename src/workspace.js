import {chatPage,chatPageResult} from './domain/chat-page.mjs';
import {normalizeMentions,mentionStatements} from './mentions.mjs';
import {roomPin,pageReactions} from './chat-actions.mjs';
import {fileData,attachmentResponse} from './chat-files.mjs';
import {resolveSticker} from './chat-stickers.mjs';

function workspace({text,fail,first,all,stmt,now,body}) {
const THEMES = ['night','mint','ocean','dusk','glass'];

function threadKey(a,b) { return JSON.stringify([a,b].sort()); }
async function chatPeer(db, user, value) {
  const id=text(value,'собеседник',128);
  if (id===user.id) fail(422,'Выбери другого сотрудника.');
  const peer=await first(db,'SELECT id,name,(SELECT v.updated FROM employee_avatars v WHERE v.employee_id=users.id) AS avatar_version FROM users WHERE id=? AND active=1 AND can_chat=1',id);
  if(!peer) fail(404,'Собеседник недоступен.');
  return peer;
}
async function chatList(db,user) {
  return all(db,`SELECT u.id,u.name,(SELECT v.updated FROM employee_avatars v WHERE v.employee_id=u.id) AS avatar_version,coalesce(x.unread,0) AS unread,
    m.seq AS last_seq,m.sent_at AS last_at,m.text AS last_text,m.sender AS last_sender,m.sticker_id AS last_sticker,f.file_name AS last_file
    FROM users u LEFT JOIN (
      SELECT sender,count(*) AS unread FROM chat_messages WHERE recipient=? AND read_at IS NULL AND deleted_at IS NULL GROUP BY sender
    ) x ON x.sender=u.id LEFT JOIN chat_messages m ON m.seq=(SELECT max(v.seq) FROM chat_messages v
      WHERE v.thread=json_array(min(u.id,?),max(u.id,?)) AND v.deleted_at IS NULL)
    LEFT JOIN chat_direct_files f ON f.message_id=m.id
    WHERE u.active=1 AND u.can_chat=1 AND u.id<>? ORDER BY (m.seq IS NOT NULL) DESC,m.seq DESC,u.name,u.id LIMIT 300`,user.id,user.id,user.id,user.id);
}
async function chatThread(db,user,peerId,params) {
  const peer=await chatPeer(db,user,peerId);
  const {before,after,ascending}=chatPage(params);
  const messages=await all(db,`SELECT m.seq,m.id,m.sender,m.recipient,
    CASE WHEN m.deleted_at IS NULL THEN m.text ELSE '' END AS body,
    m.sent_at,m.read_at,m.edited_at,m.deleted_at,m.forwarded,
    CASE WHEN m.deleted_at IS NULL THEN m.sticker_id END AS sticker_id,
    CASE WHEN m.deleted_at IS NULL THEN f.file_name END AS file_name, CASE WHEN m.deleted_at IS NULL THEN f.file_mime END AS file_mime,
    CASE WHEN q.thread=m.thread AND q.deleted_at IS NULL THEN coalesce(nullif(q.text,''),qf.file_name,CASE WHEN q.sticker_id IS NOT NULL THEN 'Стикер' END,'Вложение') END AS reply,
    CASE WHEN q.thread=m.thread AND q.deleted_at IS NULL THEN q.seq END AS reply_seq
    FROM chat_messages m LEFT JOIN chat_messages q ON q.id=m.quote_id LEFT JOIN chat_direct_files f ON f.message_id=m.id LEFT JOIN chat_direct_files qf ON qf.message_id=q.id
    WHERE m.thread=? AND m.seq<? AND m.seq>? ORDER BY m.seq ${ascending?'ASC':'DESC'} LIMIT 41`,threadKey(user.id,peer.id),before,after);
  return {peer,pin:await roomPin(db,{key:threadKey(user.id,peer.id)}),...await pageReactions(db,user,chatPageResult(messages,ascending),'direct')};
}
function chatText(value){
  const s=typeof value==='string'?value.replace(/\r\n/g,'\n').trim():'';
  if(!s||s.length>2000||/[\u0000-\u0008\u000b-\u001f]/.test(s))fail(422,'Нужно сообщение от 1 до 2000 символов.');
  return s;
}
async function chatSend(db,user,req) {
  const input=await body(req);
  const peer=await chatPeer(db,user,input.peer);
  const nonce=text(input.nonce,'номер отправки',80);
  if(!/^[\w-]{12,80}$/.test(nonce)) fail(422,'Некорректный номер отправки.');
  const forward=input.forward===true;
  const thread=threadKey(user.id,peer.id);
  let original=null;
  if(input.quote || forward) {
    original=await first(db,`SELECT * FROM chat_messages WHERE id=? AND deleted_at IS NULL AND (sender=? OR recipient=?)`,
      text(input.quote,'сообщение'),user.id,user.id);
    if(!original || (!forward && original.thread!==thread)) fail(404,'Исходное сообщение недоступно.');
  }
  const textValue=typeof input.message==='string'?input.message.trim():'';
  if(forward&&(input.file!=null||input.sticker!=null))fail(422,'Пересылаемое содержимое нельзя заменить.');
  const file=forward?await first(db,'SELECT file_name AS fileName,file_mime AS mime,file_hash AS hash,file_content AS buffer,object_id AS objectId FROM chat_direct_files WHERE message_id=?',original.id):await fileData(input.file,db,user);
  const sticker=forward?original.sticker_id??null:await resolveSticker(db,user,input.sticker);
  const message=forward?original.text:textValue?chatText(normalizeMentions(input.message,[peer],user.id)):'';
  if(!forward&&sticker&&(file||message))fail(422,'Стикер отправляется отдельным сообщением.');
  if(!message&&!file&&!sticker)fail(422,'Добавь текст, стикер или вложение.');
  const id=crypto.randomUUID();
  const confirmation=`SELECT m.id,m.recipient,m.text,m.quote_id,m.forwarded,m.edited_at,m.deleted_at,m.sticker_id,f.file_hash,f.file_name
    FROM chat_messages m LEFT JOIN chat_direct_files f ON f.message_id=m.id WHERE m.sender=? AND m.nonce=?`;
  function matches(row){
    return row&&row.recipient===peer.id&&row.quote_id===(original?.id??null)&&row.forwarded===Number(forward)
      &&(row.edited_at||row.deleted_at||row.text===message)&&row.sticker_id===sticker&&row.file_hash===(file?.hash??null)&&row.file_name===(file?.fileName??null);
  }
  const previous=await first(db,confirmation,user.id,nonce);
  if(previous){
    if(!matches(previous))fail(409,'Номер отправки уже занят.');
    if(!forward){const mentions=mentionStatements(db,'direct',previous.id,message,[peer],user.id);if(mentions.length)await db.batch(mentions);}
    return {id:previous.id,duplicate:true,peer:peer.id};
  }
  const insert=stmt(db,`INSERT INTO chat_messages(id,thread,sender,recipient,nonce,text,quote_id,forwarded,sticker_id,sent_at)
    VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(sender,nonce) DO NOTHING`,id,thread,user.id,peer.id,nonce,message,original?.id??null,Number(forward),sticker,now());
  if(file){
    const buffer=file.buffer instanceof ArrayBuffer?file.buffer:Uint8Array.from(file.buffer);
    await db.batch([insert,stmt(db,`INSERT INTO chat_direct_files(message_id,file_name,file_mime,file_hash,file_content,object_id)
      SELECT id,?,?,?,?,? FROM chat_messages WHERE id=?`,file.fileName,file.mime,file.hash,buffer,file.objectId??null,id)]);
  }else await insert.run();
  const saved=await first(db,confirmation,user.id,nonce);
  if(!matches(saved))fail(409,'Номер отправки уже занят.');
  if(!forward){const mentions=mentionStatements(db,'direct',saved.id,message,[peer],user.id);if(mentions.length)await db.batch(mentions);}
  return {id:saved.id,duplicate:saved.id!==id,peer:peer.id};
}
async function chatChange(db,user,req,action) {
  const d=await body(req);
  if(action==='read'){
    const peer=await chatPeer(db,user,d.peer);
    if (!Number.isSafeInteger(d.through)||d.through<0)fail(422,'Некорректная отметка прочтения.');
    const changed=await stmt(db,'UPDATE chat_messages SET read_at=? WHERE recipient=? AND sender=? AND seq<=? AND read_at IS NULL RETURNING recipient',now(),user.id,peer.id,d.through).first();
    return {ok:true,peer:changed?peer.id:null};
  }
  const id=text(d.id,'сообщение');
  let changed;
  if(action==='edit'){
    const row=await first(db,'SELECT recipient,sticker_id FROM chat_messages WHERE id=? AND sender=? AND deleted_at IS NULL AND forwarded=0',id,user.id);if(!row)fail(404,'Сообщение недоступно для изменения.');if(row.sticker_id)fail(422,'Стикер нельзя редактировать.');const peer=await chatPeer(db,user,row.recipient);const message=chatText(normalizeMentions(d.message,[peer],user.id));
    changed=await stmt(db,'UPDATE chat_messages SET text=?,edited_at=? WHERE id=? AND sender=? AND deleted_at IS NULL AND forwarded=0 RETURNING id,recipient',message,now(),id,user.id).first();
    if(changed)await db.batch([stmt(db,"DELETE FROM discussion_mentions WHERE kind='direct' AND message_id=?",id),...mentionStatements(db,'direct',id,message,[peer],user.id)]);
  } else {
    changed=await stmt(db,'UPDATE chat_messages SET deleted_at=?,text=\'\' WHERE id=? AND sender=? AND deleted_at IS NULL RETURNING id,recipient',now(),id,user.id).first();
  }
  if(!changed)fail(404,'Сообщение недоступно для изменения.');
  if(action==='delete')await stmt(db,'DELETE FROM chat_pins WHERE room=? AND message_id=?',threadKey(user.id,changed.recipient),id).run();return {ok:true,peer:changed.recipient};
}
async function chatFile(db,user,id,bucket){
  const file=await first(db,`SELECT f.file_name,f.file_mime,f.file_content,f.object_id FROM chat_direct_files f
    JOIN chat_messages m ON m.id=f.message_id WHERE f.message_id=? AND m.deleted_at IS NULL
      AND (m.sender=? OR m.recipient=?)`,id,user.id,user.id);
  if(!file)fail(404,'Вложение недоступно.');
  return attachmentResponse(file,bucket);
}
return {THEMES,chatList,chatThread,chatSend,chatChange,chatFile};
}
export {workspace};
