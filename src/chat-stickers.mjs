import {RequestError} from './core/http.mjs';
import {objectRef,objectResponse} from './storage.mjs';

const q=(db,sql,...values)=>db.prepare(sql).bind(...values);
const fail=(status,message)=>{throw new RequestError(status,message);};
const builtIn=[
  ['hello','Привет'],['like','Отлично'],['love','С любовью'],['laugh','Смеюсь'],['think','Думаю'],
  ['work','Работаю'],['celebrate','Празднуем'],['sleep','Сплю'],['hug','Обнимаю']
];
const builtInIds=new Set(builtIn.map(([id])=>`cactus:${id}`));

function allowed(user){if(!user.canChat)fail(403,'Чат недоступен.');}
function clean(value,label,max=80){
  const result=typeof value==='string'?value.trim():'';
  if(!result||result.length>max||/[\u0000-\u0008\u000b-\u001f]/.test(result))fail(422,`Проверь: ${label}.`);
  return result;
}
function builtInPack(){return {id:'cactus-moods',title:'Кактус: настроения',builtIn:true,archived:false,stickers:builtIn.map(([id,label])=>({id:`cactus:${id}`,label,url:`/stickers/cactus-${id}.webp`}))};}

export async function stickerCatalog(db,user){
  allowed(user);
  const packs=(await q(db,`SELECT id,title,created FROM chat_sticker_packs WHERE owner_id=? AND archived=0 ORDER BY created,id`,user.id).all()).results;
  const stickers=packs.length?(await q(db,`SELECT s.id,s.pack_id,s.label,s.ordinal FROM chat_stickers s JOIN chat_sticker_packs p ON p.id=s.pack_id WHERE p.owner_id=? AND p.archived=0 ORDER BY s.pack_id,s.ordinal,s.created,s.id`,user.id).all()).results:[];
  return {packs:[builtInPack(),...packs.map(pack=>({...pack,builtIn:false,archived:false,stickers:stickers.filter(s=>s.pack_id===pack.id).map(s=>({id:s.id,label:s.label,url:`/api/chat/stickers/image/${s.id}`}))}))],limits:{packs:20,stickers:60,bytes:2*1024*1024}};
}

export async function resolveSticker(db,user,value){
  if(value==null||value==='')return null;
  const id=clean(value,'стикер',80);
  if(builtInIds.has(id))return id;
  if(!/^stk_[a-f0-9-]{36}$/.test(id))fail(422,'Стикер недоступен.');
  const row=await q(db,`SELECT s.id FROM chat_stickers s JOIN chat_sticker_packs p ON p.id=s.pack_id
    WHERE s.id=? AND p.owner_id=? AND p.archived=0`,id,user.id).first();
  if(!row)fail(404,'Стикер недоступен.');
  return id;
}

export async function createStickerPack(db,user,input){
  allowed(user);
  const title=clean(input.title,'название пакета',60),id='pack_'+crypto.randomUUID();
  const row=await q(db,`INSERT INTO chat_sticker_packs(id,owner_id,title,created)
    SELECT ?,?,?,? WHERE (SELECT count(*) FROM chat_sticker_packs WHERE owner_id=? AND archived=0)<20
    RETURNING id,title`,id,user.id,title,new Date().toISOString(),user.id).first();
  if(!row)fail(409,'Можно создать не больше 20 активных пакетов.');
  return row;
}

async function ownPack(db,user,id){
  allowed(user);
  if(typeof id!=='string'||!/^pack_[a-f0-9-]{36}$/.test(id))fail(422,'Пакет недоступен.');
  const pack=await q(db,'SELECT id,title,archived FROM chat_sticker_packs WHERE id=? AND owner_id=?',id,user.id).first();
  if(!pack)fail(404,'Пакет недоступен.');
  return pack;
}

export async function addSticker(db,user,packId,input){
  const pack=await ownPack(db,user,packId);
  if(pack.archived)fail(409,'Архивный пакет нельзя изменять.');
  const label=clean(input.label,'подпись стикера',80),file=await objectRef(db,user,input.objectId,'chat');
  if(!['image/png','image/webp','image/gif','image/jpeg'].includes(file.mime))fail(422,'Стикер должен быть PNG, WebP, GIF или JPEG.');
  if(file.bytes>2*1024*1024)fail(413,'Изображение стикера должно быть не больше 2 МБ.');
  const id='stk_'+crypto.randomUUID();
  const row=await q(db,`INSERT INTO chat_stickers(id,pack_id,object_id,label,ordinal,created)
    SELECT ?,?,?,?,coalesce((SELECT max(ordinal)+1 FROM chat_stickers WHERE pack_id=?),0),?
    WHERE (SELECT count(*) FROM chat_stickers WHERE pack_id=?)<60 RETURNING id,label`,id,pack.id,file.id,label,pack.id,new Date().toISOString(),pack.id).first();
  if(!row)fail(409,'В одном пакете может быть не больше 60 стикеров.');
  return {...row,url:`/api/chat/stickers/image/${id}`};
}

export async function archiveStickerPack(db,user,packId,input){
  const pack=await ownPack(db,user,packId);
  if(input.archived!==true)fail(422,'Поддерживается только архивирование пакета.');
  await q(db,'UPDATE chat_sticker_packs SET archived=1 WHERE id=? AND owner_id=?',pack.id,user.id).run();
  return {ok:true,id:pack.id,archived:true};
}

export async function stickerImage(db,user,id,bucket){
  allowed(user);
  if(typeof id!=='string'||!/^stk_[a-f0-9-]{36}$/.test(id))fail(404,'Стикер недоступен.');
  const row=await q(db,`SELECT s.id,o.id object_id,o.filename,o.mime,p.owner_id,
    EXISTS(SELECT 1 FROM chat_messages m WHERE m.sticker_id=s.id AND m.deleted_at IS NULL AND (m.sender=? OR m.recipient=?)) OR
    EXISTS(SELECT 1 FROM chat_group_messages m JOIN chat_group_members gm ON gm.group_id=m.group_id AND gm.employee_id=? WHERE m.sticker_id=s.id AND m.deleted_at IS NULL) AS shared
    FROM chat_stickers s JOIN chat_sticker_packs p ON p.id=s.pack_id JOIN storage_objects o ON o.id=s.object_id
    WHERE s.id=? AND o.state='ready'`,user.id,user.id,user.id,id).first();
  if(!row||(row.owner_id!==user.id&&!row.shared))fail(404,'Стикер недоступен.');
  return objectResponse(bucket,row.object_id,row.filename,row.mime,true);
}

export async function chatParticipantAvatar(db,user,employeeId,bucket){
  allowed(user);
  if(typeof employeeId!=='string'||!/^[-_a-zA-Z0-9]{1,128}$/.test(employeeId))fail(404,'Фото профиля отсутствует.');
  const avatar=await q(db,`SELECT a.mime,a.image,a.object_id FROM employee_avatars a
    JOIN users u ON u.id=a.employee_id WHERE a.employee_id=? AND u.active=1 AND u.can_chat=1`,employeeId).first();
  if(!avatar)fail(404,'Фото профиля отсутствует.');
  if(avatar.object_id)return objectResponse(bucket,avatar.object_id,'avatar',avatar.mime,true);
  const bytes=avatar.image instanceof ArrayBuffer?new Uint8Array(avatar.image):Uint8Array.from(avatar.image);
  return new Response(bytes,{headers:{'content-type':avatar.mime,'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
}
