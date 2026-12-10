import {chatPage,chatPageResult} from './domain/chat-page.mjs';
import {groupPeople,normalizeMentions,mentionStatements} from './mentions.mjs';
import {roomPin,sourceMessage,pageReactions} from './chat-actions.mjs';
import {RequestError} from './core/http.mjs';
import {fileData,attachmentResponse} from './chat-files.mjs';
import {resolveSticker} from './chat-stickers.mjs';

function query(db,sql,...values){
  return db.prepare(sql).bind(...values);
}
function allowed(user){
  if(!user.canChat)throw new RequestError(403,'Чат недоступен.');
}
function validId(value){
  if(typeof value!=='string'||!/^[-_a-zA-Z0-9]{1,128}$/.test(value))throw new RequestError(422,'Проверь идентификатор участника.');
  return value;
}
function text(value,limit,required=false){
  const trimmed=typeof value==='string'?value.trim():'';
  if(trimmed.length>limit||(!trimmed&&required)||/[\u0000-\u0008\u000b-\u001f]/.test(trimmed))throw new RequestError(422,'Проверь текст.');
  return trimmed;
}
async function membership(db,user,id,requireOwner=false){
  allowed(user);
  const row=await query(db,`SELECT g.id,g.title,g.owner_id,m.last_read_seq FROM chat_groups g
    JOIN chat_group_members m ON m.group_id=g.id WHERE g.id=? AND m.employee_id=?`,id,user.id).first();
  if(!row)throw new RequestError(404,'Группа недоступна.');
  if(requireOwner&&row.owner_id!==user.id)throw new RequestError(403,'Состав меняет создатель группы.');
  return row;
}

export async function groups(db,user){
  allowed(user);
  const rows=await query(db,`SELECT g.id,g.title,g.owner_id, v.seq last_seq,v.sent last_at,v.content last_text,v.sender_id last_sender,v.sticker_id last_sticker,v.file_name last_file,
    (SELECT count(*) FROM chat_group_messages x WHERE x.group_id=g.id AND x.seq>m.last_read_seq AND x.sender_id<>? AND x.deleted_at IS NULL) AS unread
    FROM chat_group_members m JOIN chat_groups g ON g.id=m.group_id LEFT JOIN chat_group_messages v ON v.seq=(SELECT max(seq) FROM chat_group_messages WHERE group_id=g.id AND deleted_at IS NULL) WHERE m.employee_id=?
    ORDER BY (v.seq IS NOT NULL) DESC,v.seq DESC,g.title COLLATE NOCASE,g.id LIMIT 300`,user.id,user.id).all();
  return rows.results;
}

export async function createGroup(db,user,input){
  allowed(user);
  const title=text(input.title,100,true);
  if(!Array.isArray(input.members)||input.members.length>49)throw new RequestError(422,'В группе может быть до 50 участников.');
  const ids=Array.from(new Set([user.id,...input.members.map(validId)]));
  if(ids.length<2)throw new RequestError(422,'Добавь минимум одного собеседника.');
  const id='group_'+crypto.randomUUID();
  const binding=ids.map(()=>'?').join(',');
  const [valid]=await db.batch([
    query(db,`INSERT INTO chat_groups(id,title,owner_id,created) SELECT ?,?,?,?
      WHERE (SELECT count(*) FROM users WHERE id IN (${binding}) AND active=1 AND can_chat=1)=?
      RETURNING id`,id,title,user.id,new Date().toISOString(),...ids,ids.length),
    query(db,`INSERT INTO chat_group_members(group_id,employee_id) SELECT ?,u.id FROM users u
      WHERE u.id IN (${binding}) AND EXISTS(SELECT 1 FROM chat_groups WHERE id=?)`,id,...ids,id)
  ]);
  if(!valid.results.length)throw new RequestError(422,'Один из сотрудников недоступен для чата.');
  return {id};
}

export async function groupThread(db,user,id,search){
  const group=await membership(db,user,id);
  const {before,after,ascending}=chatPage(search);
  const [messages,members]=await db.batch([
    query(db,`SELECT m.seq,m.id,m.sender_id,m.content,m.sent,m.forwarded,m.deleted_at,CASE WHEN m.deleted_at IS NULL THEN m.sticker_id END sticker_id,CASE WHEN m.deleted_at IS NULL THEN m.file_name END file_name, CASE WHEN m.deleted_at IS NULL THEN m.file_mime END file_mime, CASE WHEN q.deleted_at IS NULL AND q.group_id=m.group_id THEN coalesce(nullif(q.content,''),q.file_name,CASE WHEN q.sticker_id IS NOT NULL THEN 'Стикер' END,'Вложение') END reply, CASE WHEN q.deleted_at IS NULL AND q.group_id=m.group_id THEN q.seq END reply_seq FROM chat_group_messages m LEFT JOIN chat_group_messages q ON q.id=m.quote_id
      WHERE m.group_id=? AND m.seq<? AND m.seq>? ORDER BY m.seq ${ascending?'ASC':'DESC'} LIMIT 41`,id,before,after),
    query(db,`SELECT u.id,u.name,m.last_read_seq,(SELECT v.updated FROM employee_avatars v WHERE v.employee_id=u.id) avatar_version FROM chat_group_members m JOIN users u ON u.id=m.employee_id
      WHERE m.group_id=? AND u.active=1 AND u.can_chat=1 ORDER BY u.name`,id)
  ]);
  return {group,pin:await roomPin(db,{key:id,group:id}),...await pageReactions(db,user,chatPageResult(messages.results,ascending),'group'),members:members.results};
}

export async function sendGroupMessage(db,user,id,input){
  await membership(db,user,id);
  const people=await groupPeople(db,id);const content=text(normalizeMentions(input.content,people,user.id),2000);
  if(typeof input.nonce!=='string'||!/^[-_a-zA-Z0-9]{12,80}$/.test(input.nonce))throw new RequestError(422,'Проверь номер отправки.');
  const quote=input.quote?await sourceMessage(db,{key:id,group:id},input.quote):null;
  const file=await fileData(input.file,db,user),sticker=await resolveSticker(db,user,input.sticker);
  if(sticker&&(content||file))throw new RequestError(422,'Стикер отправляется отдельным сообщением.');
  if(!content&&!file&&!sticker)throw new RequestError(422,'Добавь текст, стикер или вложение.');
  const messageId=crypto.randomUUID();
  const row=await query(db,`INSERT INTO chat_group_messages
    (id,group_id,sender_id,nonce,content,sent,file_name,file_mime,file_hash,file_content,object_id,quote_id,sticker_id)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM chat_group_members WHERE group_id=? AND employee_id=?)
    ON CONFLICT(sender_id,nonce) DO UPDATE SET nonce=excluded.nonce
    WHERE chat_group_messages.group_id=excluded.group_id AND chat_group_messages.content=excluded.content
      AND chat_group_messages.quote_id IS excluded.quote_id AND chat_group_messages.sticker_id IS excluded.sticker_id AND chat_group_messages.deleted_at IS NULL AND chat_group_messages.file_hash IS excluded.file_hash AND chat_group_messages.file_name IS excluded.file_name
    RETURNING id,seq`,messageId,id,user.id,input.nonce,content,new Date().toISOString(),
    file?.fileName??null,file?.mime??null,file?.hash??null,file?.buffer??null,file?.objectId??null,quote?.id??null,sticker,id,user.id).first();
  if(!row)throw new RequestError(409,'Группа или номер отправки изменились.');
  const mentions=mentionStatements(db,'group',row.id,content,people,user.id);if(mentions.length)await db.batch(mentions);return {...row,duplicate:row.id!==messageId};
}

export async function changeGroup(db,user,id,input){
  if(input.operation==='read'){
    const row=await membership(db,user,id);
    if(!Number.isSafeInteger(input.through)||input.through<0)throw new RequestError(422,'Проверь номер сообщения.');
    if(row.last_read_seq>=input.through)return {ok:true};
    await query(db,`UPDATE chat_group_members SET last_read_seq=max(last_read_seq,min(?,
      coalesce((SELECT max(seq) FROM chat_group_messages WHERE group_id=?),0)))
      WHERE group_id=? AND employee_id=?`,input.through,id,id,user.id).run();
    return {ok:true};
  }
  await membership(db,user,id,true);
  const target=validId(input.employeeId);
  if(target===user.id)throw new RequestError(422,'Создатель должен оставаться в группе.');
  if(input.operation==='add'){
    const added=await query(db,`INSERT INTO chat_group_members(group_id,employee_id)
      SELECT ?,id FROM users WHERE id=? AND active=1 AND can_chat=1 AND (
        (SELECT count(*) FROM chat_group_members WHERE group_id=?)<50 OR EXISTS(
          SELECT 1 FROM chat_group_members WHERE group_id=? AND employee_id=?))
      ON CONFLICT(group_id,employee_id) DO UPDATE SET employee_id=excluded.employee_id RETURNING employee_id`,id,target,id,id,target).first();
    if(!added)throw new RequestError(422,'Сотрудник недоступен или группа заполнена.');
  }else if(input.operation==='remove'){
    await query(db,'DELETE FROM chat_group_members WHERE group_id=? AND employee_id=?',id,target).run();
  }else throw new RequestError(422,'Неизвестное действие.');
  return {ok:true};
}

export async function groupFile(db,user,id,messageId,bucket){
  allowed(user);
  const file=await query(db,`SELECT x.file_name,x.file_mime,x.file_content,x.object_id FROM chat_group_messages x
    JOIN chat_group_members m ON m.group_id=x.group_id WHERE x.id=? AND x.group_id=? AND m.employee_id=?
      AND x.file_content IS NOT NULL AND x.deleted_at IS NULL`,messageId,id,user.id).first();
  if(!file)throw new RequestError(404,'Вложение недоступно.');
  return attachmentResponse(file,bucket);
}
