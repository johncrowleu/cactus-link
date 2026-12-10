import {RequestError} from './core/http.mjs';

const direct=/^p:[a-zA-Z0-9_-]{1,128}$/;
const group=/^g:group_[a-f0-9-]{36}$/;
const fail=(status,message)=>{throw new RequestError(status,message)};

async function destination(db,user,key){
 if(!user.canChat)fail(403,'Чат недоступен.');
 if(typeof key!=='string'||key.length>140||(!direct.test(key)&&!group.test(key)))fail(422,'Проверь чат черновика.');
 if(direct.test(key)){
  const peer=key.slice(2);
  if(peer===user.id||!await db.prepare('SELECT 1 FROM users WHERE id=? AND active=1 AND can_chat=1').bind(peer).first())fail(404,'Собеседник недоступен.');
 }else if(!await db.prepare('SELECT 1 FROM chat_group_members WHERE group_id=? AND employee_id=?').bind(key.slice(2),user.id).first())fail(404,'Группа недоступна.');
 return key;
}

export async function chatDrafts(db,user){
 if(!user.canChat)fail(403,'Чат недоступен.');
 const rows=await db.prepare('SELECT destination_key,content,updated_at,revision FROM chat_drafts WHERE employee_id=? ORDER BY updated_at DESC LIMIT 200').bind(user.id).all();
 return {drafts:rows.results.map(row=>({destinationKey:row.destination_key,content:row.content,updatedAt:row.updated_at,revision:row.revision}))};
}

export async function saveChatDraft(db,user,input){
 const key=await destination(db,user,input?.destinationKey);
 if(typeof input.content!=='string'||input.content.length>200000)fail(422,'Черновик слишком длинный.');
 if(input.content){try{JSON.parse(input.content);}catch{fail(422,'Некорректный черновик.');}}
 const now=Date.now();
 if(!input.content){
  await db.prepare('DELETE FROM chat_drafts WHERE employee_id=? AND destination_key=?').bind(user.id,key).run();
  return {ok:true,destinationKey:key,content:'',updatedAt:now};
 }
 const count=await db.prepare('SELECT count(*) n FROM chat_drafts WHERE employee_id=?').bind(user.id).first();
 if(count.n>=200&&!await db.prepare('SELECT 1 FROM chat_drafts WHERE employee_id=? AND destination_key=?').bind(user.id,key).first())fail(409,'Сохранено максимум 200 черновиков.');
 const rows=await db.prepare(`INSERT INTO chat_drafts(employee_id,destination_key,content,updated_at,revision) VALUES(?,?,?,?,1)
  ON CONFLICT(employee_id,destination_key) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at,revision=chat_drafts.revision+1
  RETURNING content,updated_at,revision`).bind(user.id,key,input.content,now).all();
 const row=rows.results[0];
 return {ok:true,destinationKey:key,content:row.content,updatedAt:row.updated_at,revision:row.revision};
}
