import {objectRef,objectResponse} from './storage.mjs';
import {taskPeople,normalizeMentions,mentionIds,mentionStatements} from './mentions.mjs';
import {taskAction,assertTask,taskMembers,normalizeMembers,capabilities} from './task-access.mjs';
import {employeeScope,requireEmployee} from './access-policy.mjs';
import {normalizeChecklist,validateTaskLinks,stageForTask,authorizeTaskLinks} from './tasks-plus.mjs';
import {RequestError} from './core/http.mjs';

const taskStatuses = ['Новая','В работе','На проверке','Готово','Отменена'];
const taskPriorities = ['Низкий','Обычный','Высокий','Срочно'];
const eventThemes = ['mint','forest','gold','sky','rose'];
const eventFonts = ['system','serif','round'];
const taskColumns = `id,title,description,creator_id AS creatorId,assignee_id AS assigneeId,
  status,priority,due,result,created,updated,version,project_id AS projectId,flow_id AS flowId,stage_id AS stageId,started,finished,require_approval AS requireApproval`;
const eventColumns = `id,title,description,starts AS start,ends AS end,theme,font,
  author_id AS authorId,active,version`;

function query(db,sql,...bindings) {
  const prepared=db.prepare(sql);
  return bindings.length ? prepared.bind(...bindings) : prepared;
}
function clean(value,max,min=0){
  const trimmed=typeof value==='string'?value.trim():'';
  if(trimmed.length<min||trimmed.length>max||/[\u0000-\u0008\u000b-\u001f]/.test(trimmed)) {
    throw new RequestError(422,'Проверь длину и содержимое поля.');
  }
  return trimmed;
}
function calendarDate(value,optional=false){
  if(optional&&(value===''||value==null))return null;
  const date=typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)?new Date(value):null;
  if(!date||!Number.isFinite(date.valueOf())||date.toISOString().slice(0,10)!==value){
    throw new RequestError(422,'Проверь дату.');
  }
  return value;
}
function ensure(flag){
  if(!flag)throw new RequestError(403,'Раздел недоступен.');
}
function cursor(value){
  if(!Number.isSafeInteger(value)||value<1)throw new RequestError(422,'Обнови карточку перед сохранением.');
  return value;
}

export function visibleTasks(user){
  if(user.owner)return {condition:'deleted_at IS NULL',bindings:[]};
  return {condition:`(deleted_at IS NULL AND (creator_id=? OR assignee_id=? OR EXISTS(SELECT 1 FROM task_members m WHERE m.task_id=company_tasks.id AND m.employee_id=?) OR EXISTS(SELECT 1 FROM task_project_members m WHERE m.project_id=company_tasks.project_id AND m.employee_id=?)))`,bindings:[user.id,user.id,user.id,user.id]};
}

export async function readTasks(db,user,params){
  ensure(user.canTasks);
  const {condition,bindings}=visibleTasks(user);
  const project=params?.get('project'),flow=params?.get('flow'),role=params?.get('role')||'all';
  const more=project?' AND project_id=?':flow?' AND flow_id=?':'';
  const values=project?[project]:flow?[flow]:[];
  const roles={
    all:['',[]],
    mine:[` AND status NOT IN ('Готово','Отменена') AND (assignee_id=? OR EXISTS(
      SELECT 1 FROM task_members m WHERE m.task_id=company_tasks.id AND m.employee_id=? AND m.kind='coexecutor'))`,[user.id,user.id]],
    review:[" AND status='На проверке' AND require_approval=1 AND ?=1 AND (?=1 OR creator_id=?)",[+(taskAction(user,'task.planning.approve')&&taskAction(user,'task.stage')),+!!user.owner,user.id]],
    assignee:[' AND assignee_id=?',[user.id]],
    creator:[' AND creator_id=?',[user.id]],
    coexecutor:[" AND EXISTS(SELECT 1 FROM task_members m WHERE m.task_id=company_tasks.id AND m.employee_id=? AND m.kind='coexecutor')",[user.id]],
    observer:[" AND EXISTS(SELECT 1 FROM task_members m WHERE m.task_id=company_tasks.id AND m.employee_id=? AND m.kind='observer')",[user.id]]
  };
  if(!Object.hasOwn(roles,role))throw new RequestError(422,'Проверь фильтр участия.');
  const [participation,roleArgs]=roles[role];
  const overdue=params?.get('overdue')==='1';
  const dueToday=params?.get('today')==='1';
  const dueFilter=overdue?" AND due<? AND status NOT IN ('Готово','Отменена')":dueToday?" AND due=? AND status NOT IN ('Готово','Отменена')":'';
  const today=(overdue||dueToday)?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Vladivostok'}).format(new Date()):null;
  const staffScope=user.policy?.custom?employeeScope(user,'tasks.scope','u.id'):{sql:'1',args:[]};
  const [tasks,staff]=await db.batch([
    query(db,`SELECT ${taskColumns} FROM company_tasks WHERE ${condition}${more}${participation}${dueFilter} ORDER BY updated DESC,id LIMIT 501`,...bindings,...values,...roleArgs,...((overdue||dueToday)?[today]:[])),
    query(db,`SELECT u.id,u.name,v.updated AS avatarVersion FROM users u LEFT JOIN employee_avatars v ON v.employee_id=u.id WHERE u.active=1 AND u.can_tasks=1 AND ${staffScope.sql} ORDER BY u.name LIMIT 300`,...staffScope.args)
  ]);
  const rows=tasks.results.slice(0,500), members=rows.length?(await query(db,`SELECT task_id,employee_id AS id,kind FROM task_members WHERE task_id IN (SELECT value FROM json_each(?))`,JSON.stringify(rows.map(t=>t.id))).all()).results:[];const grouped=new Map();for(const m of members){if(!grouped.has(m.task_id))grouped.set(m.task_id,[]);grouped.get(m.task_id).push(m);}return {tasks:rows.map(t=>({...t,myParticipation:grouped.get(t.id)?.find(m=>m.id===user.id)?.kind||null,canStage:capabilities(user,t,grouped.get(t.id)||[]).canStage,canApprove:(user.owner||user.id===t.creatorId)&&taskAction(user,'task.planning.approve')})),truncated:tasks.results.length>500,staff:staff.results,canCreate:taskAction(user,'task.create'),canSetApproval:taskAction(user,'task.planning.approval'),canSchedule:taskAction(user,'task.schedule.manage')&&taskAction(user,'task.create')};
}

export async function readTask(db,user,id,before=null){
  ensure(user.canTasks);
  const {condition,bindings}=visibleTasks(user);
  const task=await query(db,`SELECT ${taskColumns} FROM company_tasks WHERE id=? AND ${condition}`,id,...bindings).first();
  if(!task)throw new RequestError(404,'Задача не найдена.');
  let anchor=null;if(before){anchor=await query(db,'SELECT id,created FROM company_task_comments WHERE task_id=? AND id=?',id,before).first();if(!anchor)throw new RequestError(404,'Страница обсуждения недоступна.');}
  const comments=await query(db,`SELECT c.id,c.author_id AS authorId,c.message AS text,c.created,e.display_name AS authorName,v.updated AS avatarVersion,c.reply_id AS replyId,r.message AS replyText,o.filename AS file_name,o.mime AS file_mime
    FROM company_task_comments c JOIN employees e ON e.id=c.author_id LEFT JOIN employee_avatars v ON v.employee_id=c.author_id LEFT JOIN company_task_comments r ON r.id=c.reply_id AND r.task_id=c.task_id LEFT JOIN storage_objects o ON o.id=c.object_id WHERE c.task_id=? ${anchor?'AND (c.created<? OR (c.created=? AND c.id<?))':''} ORDER BY c.created DESC,c.id DESC LIMIT 101`,id,...(anchor?[anchor.created,anchor.created,anchor.id]:[])).all();
  const members=await taskMembers(db,id),rights=capabilities(user,task,members),rows=comments.results.slice(0,100).reverse();
  return {task:{...task,members},comments:rows.map(c=>rights.canReadFile?c:{...c,file_name:null,file_mime:null}),before:comments.results.length>100?rows[0].id:null,...rights,canWrite:rights.canStage||rights.canResult||rights.canEdit||rights.canCancel};
}

// Canonical JSON ensures that object key order does not affect the receipt.
function canonicalRequest(value){
 if(Array.isArray(value))return '['+value.map(canonicalRequest).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonicalRequest(value[k])).join(',')+'}';
 return JSON.stringify(value);
}
async function taskReceipt(db,user,nonce,hash){
 const row=await query(db,'SELECT id,request_hash,deleted_at FROM company_tasks WHERE creator_id=? AND request_nonce=?',user.id,nonce).first();
 if(!row)return null;
 if(row.request_hash!==hash||row.deleted_at)throw new RequestError(409,'Номер отправки уже использован. Обнови список задач.');
 const {condition,bindings}=visibleTasks(user);
 if(!await query(db,`SELECT id FROM company_tasks WHERE id=? AND ${condition}`,row.id,...bindings).first())throw new RequestError(403,'Задача недоступна.');
 return {id:row.id,duplicate:true};
}
export async function createTask(db,user,input,execution=null){
  ensure(user.canTasks);assertTask(taskAction(user,'task.create'));
  let nonce=null,requestHash=null;
  if(!execution&&Object.hasOwn(input,'requestNonce')){
    nonce=input.requestNonce;if(typeof nonce!=='string'||!/^[-_a-zA-Z0-9]{16,80}$/.test(nonce))throw new RequestError(422,'Проверь номер отправки задачи.');
    const {requestNonce,...payload}=input;
    requestHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonicalRequest(payload)))),x=>x.toString(16).padStart(2,'0')).join('');
    const receipt=await taskReceipt(db,user,nonce,requestHash);if(receipt)return receipt;
  }
  const id=execution?.taskId||'task_'+crypto.randomUUID(),stamp=new Date().toISOString();
  if(input.requireApproval!==undefined&&typeof input.requireApproval!=='boolean')throw new RequestError(422,'Проверь настройку согласования.');
  if(input.requireApproval===true)assertTask(taskAction(user,'task.planning.approval'));
  const parent=execution?.parent,repeat=execution&&!parent;
  const gate=parent?" AND EXISTS(SELECT 1 FROM company_tasks parent WHERE parent.id=? AND parent.version=? AND parent.deleted_at IS NULL AND parent.status NOT IN ('Готово','Отменена'))":repeat?' AND EXISTS(SELECT 1 FROM task_recurrences WHERE id=? AND active=1 AND version=? AND next_date=?)':'',gateArgs=parent?[parent.id,parent.version]:repeat?[execution.id,execution.version,execution.date]:[];
  const links=await validateTaskLinks(db,user,input), checklist=normalizeChecklist(input.checklist);await authorizeTaskLinks(db,user,links);
  if(checklist.length)assertTask(taskAction(user,'task.check.add'));
  const stage=await stageForTask(db,links.projectId,input.stageId,'Новая');
  const priority=taskPriorities.includes(input.priority)?input.priority:'Обычный';
  const assignee=clean(input.assigneeId||links.flowManager,128,1);
  if(user.policy?.custom)await requireEmployee(db,user,'tasks.scope',assignee);
  const members=await normalizeMembers(db,input.members,[user.id,assignee])||[];if(members.length){assertTask(taskAction(user,'task.members'));if(user.policy?.custom)for(const m of members)await requireEmployee(db,user,'tasks.scope',m.id);}
  const [createdResult]=await db.batch([query(db,`INSERT INTO company_tasks
    (id,title,description,creator_id,assignee_id,status,priority,due,created,updated,project_id,flow_id,stage_id,require_approval,last_actor_id,request_nonce,request_hash)
    SELECT ?,?,?,?,id,'Новая',?,?,?,?,?,?,?,?,?,?,? FROM users WHERE id=? AND active=1 AND can_tasks=1${gate} RETURNING id`,
    id,clean(input.title,160,3),clean(input.description,4000),user.id,priority,calendarDate(input.due,true),stamp,stamp,links.projectId,links.flowId,stage,+!!input.requireApproval,user.id,nonce,requestHash,assignee,...gateArgs),
    query(db,`INSERT INTO task_checklist(id,task_id,title,ordinal) SELECT 'check_'||lower(hex(randomblob(16))),t.id,x.value,CAST(x.key AS INTEGER) FROM company_tasks t CROSS JOIN json_each(?) x WHERE t.id=?${gate}`,JSON.stringify(checklist),id,...gateArgs),
    query(db,`INSERT INTO task_members(task_id,employee_id,kind) SELECT t.id,json_extract(j.value,'$.id'),json_extract(j.value,'$.kind') FROM company_tasks t CROSS JOIN json_each(?) j WHERE t.id=?${gate}`,JSON.stringify(members),id,...gateArgs),
    query(db,`INSERT INTO push_queue(id,employee_id,kind,created,target_task,notice_type) SELECT ?||':'||m.employee_id,m.employee_id,'task',?,m.task_id,'assigned' FROM task_members m WHERE m.task_id=?${gate}`,crypto.randomUUID(),Date.now(),id,...gateArgs),
    query(db,`INSERT INTO push_queue(id,employee_id,kind,created,target_task) SELECT ?,assignee_id,'task',?,id FROM company_tasks WHERE id=? AND assignee_id<>?${gate}`,crypto.randomUUID(),Date.now(),id,user.id,...gateArgs),
    ...(repeat?[query(db,`UPDATE task_recurrences SET next_date=?,last_date=?,error=NULL,version=version+1 WHERE id=? AND version=? AND next_date=? AND active=1 AND EXISTS(SELECT 1 FROM company_tasks WHERE id=?)`,execution.next,execution.date,execution.id,execution.version,execution.date,id)]:[]),
    ...(parent?[
      query(db,`INSERT INTO task_relations(task_id,required_id,kind) SELECT ?,id,'subtask' FROM company_tasks WHERE id=?${gate}`,parent.id,id,...gateArgs),
      query(db,`UPDATE company_tasks SET version=version+1,updated=?,last_actor_id=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM company_tasks WHERE id=?)`,stamp,user.id,parent.id,parent.version,id)
    ]:[])]).catch(async e=>{if(nonce){const receipt=await taskReceipt(db,user,nonce,requestHash);if(receipt)return [{results:[receipt]}];}if(String(e).includes('task_relation_limit'))throw new RequestError(422,'Не более 100 связанных задач.');throw e;});
  const created=createdResult.results[0];
  if(!created)throw new RequestError(execution?409:422,parent?'Родительская задача изменилась или исполнитель недоступен.':repeat?'Расписание изменилось.':'Исполнитель недоступен.');
  return created;
}

export async function changeTask(db,user,id,input){
  ensure(user.canTasks);
  const visible=await readTask(db,user,id);
  ensure(visible.canWrite);
  if(!taskStatuses.includes(input.status))throw new RequestError(422,'Проверь статус задачи.');
  const t=visible.task,meta=input.meta,version=cursor(input.version);
  if(t.version!==version)throw new RequestError(409,'Задача изменилась. Обнови карточку.');
  if(input.status!==t.status||(input.stageId!==undefined&&input.stageId!==t.stageId))assertTask(input.status==='Отменена'?visible.canCancel:visible.canStage);
  if(input.status==='Отменена'&&t.status!==input.status)assertTask(visible.canCancel);
  if(input.status==='Готово'&&t.status!==input.status){
    if(t.requireApproval&&(!user.owner&&user.id!==t.creatorId||t.status!=='На проверке'))throw new RequestError(409,'Сначала отправь задачу на проверку. Завершает постановщик или администратор.');
    if(t.requireApproval)assertTask(taskAction(user,'task.planning.approve'));
    if(await query(db,"SELECT 1 FROM task_relations r JOIN company_tasks x ON x.id=r.required_id WHERE r.task_id=? AND (x.deleted_at IS NOT NULL OR x.status<>'Готово') LIMIT 1",id).first())throw new RequestError(409,'Сначала заверши все подзадачи и зависимости.');
  }
  if(t.status==='Готово'&&input.status!==t.status&&await query(db,"SELECT 1 FROM task_relations r JOIN company_tasks x ON x.id=r.task_id WHERE r.required_id=? AND x.deleted_at IS NULL AND x.status='Готово' LIMIT 1",id).first())throw new RequestError(409,'Сначала открой зависимую завершённую задачу.');
  const resultText=input.result===undefined?(t.result||''):clean(input.result,3000);if(resultText!==(t.result||''))assertTask(visible.canResult);
  if(t.requireApproval&&t.status==='Готово'&&(input.status!==t.status||resultText!==(t.result||''))){
    if(!user.owner&&user.id!==t.creatorId)throw new RequestError(403,'Открыть согласованную задачу может только постановщик или администратор.');
    assertTask(taskAction(user,'task.planning.approve'));
    if(resultText!==(t.result||''))throw new RequestError(409,'Сначала верни согласованную задачу в работу.');
  }
  if(t.requireApproval&&t.status==='На проверке'&&input.status==='Готово'&&resultText!==(t.result||''))throw new RequestError(409,'Результат изменился. Верни задачу в работу перед повторным согласованием.');
  let members;
  let props=[t.title,t.description,t.assigneeId,t.priority,t.due,t.projectId,t.flowId];
  if(meta!==undefined){assertTask(visible.canEdit);const links=await validateTaskLinks(db,user,meta);if(links.projectId!==t.projectId||links.flowId!==t.flowId)await authorizeTaskLinks(db,user,links);const assignee=clean(meta.assigneeId||links.flowManager,128,1);if(user.policy?.custom&&assignee!==t.assigneeId)await requireEmployee(db,user,'tasks.scope',assignee);if(assignee!==t.assigneeId&&!await query(db,'SELECT id FROM users WHERE id=? AND active=1 AND can_tasks=1',assignee).first())throw new RequestError(422,'Исполнитель недоступен.');props=[clean(meta.title,160,3),clean(meta.description,4000),assignee,taskPriorities.includes(meta.priority)?meta.priority:'Обычный',calendarDate(meta.due,true),links.projectId,links.flowId];const keys=['title','description','assigneeId','priority','due','projectId','flowId'];keys.forEach((k,i)=>{if(props[i]!==t[k])assertTask(visible.fields[k]);});if(meta.members!==undefined){members=await normalizeMembers(db,meta.members,[t.creatorId,assignee]);if(JSON.stringify([...members].sort((a,b)=>a.id.localeCompare(b.id)))!==JSON.stringify(t.members.map(({id,kind})=>({id,kind})).sort((a,b)=>a.id.localeCompare(b.id)))){assertTask(visible.fields.members);if(user.policy?.custom)for(const m of members)await requireEmployee(db,user,'tasks.scope',m.id);}else members=undefined;}else if(assignee!==t.assigneeId&&t.members.some(m=>m.id===assignee)){assertTask(visible.fields.members);members=t.members.filter(m=>m.id!==assignee);}}
  const stage=await stageForTask(db,props[5],input.stageId??(props[5]===t.projectId&&input.status===t.status?t.stageId:null),input.status).catch(async e=>{if(input.stageId!==undefined)throw e;return stageForTask(db,props[5],null,input.status);});
  const at=new Date().toISOString(),stamp=Date.now(),change=crypto.randomUUID();
  const applied='EXISTS(SELECT 1 FROM audit_events WHERE id=?)';
  const [result]=await db.batch([query(db,`UPDATE company_tasks SET status=?,result=?,updated=?,version=version+1,
    title=?,description=?,assignee_id=?,priority=?,due=?,project_id=?,flow_id=?,stage_id=?,last_actor_id=?,
    started=CASE WHEN ?='В работе' THEN coalesce(started,?) ELSE started END, finished=CASE WHEN ?='Готово' THEN coalesce(finished,?) ELSE NULL END
    WHERE id=? AND deleted_at IS NULL AND version=? RETURNING version`,input.status,resultText,at,...props,stage,user.id,input.status,at,input.status,at,id,version),
    query(db,`INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json)
      SELECT ?,?,'task.update',?,?,? WHERE changes()=1`,change,user.id,id,stamp,JSON.stringify({version:version+1})),
    ...(members===undefined?[]:[
      query(db,`DELETE FROM task_members WHERE task_id=? AND ${applied}`,id,change),
      query(db,`INSERT INTO task_members(task_id,employee_id,kind)
        SELECT ?,json_extract(j.value,'$.id'),json_extract(j.value,'$.kind') FROM json_each(?) j WHERE ${applied}`,
        id,JSON.stringify(members),change)
    ]),
    query(db,`INSERT INTO push_queue(id,employee_id,kind,created,target_task,notice_type)
      SELECT ?||':'||recipient,recipient,'task',?,id,'changed' FROM (
      SELECT creator_id recipient,id FROM company_tasks UNION SELECT assignee_id,id FROM company_tasks UNION SELECT employee_id,task_id FROM task_members)
      WHERE id=? AND recipient<>? AND ${applied}`,change,stamp,id,user.id,change)
  ]).catch(e=>{if(/task_(unfinished_requirements|approval_required|required_by_other)/.test(String(e)))throw new RequestError(409,'Связанная задача изменилась. Обнови карточку.');throw e;});
  const updated=result.results[0];
  if(!updated)throw new RequestError(409,'Задача изменилась. Обнови карточку.');
  return updated;
}

export async function taskParticipantAvatar(db,user,id,employeeId,bucket){
 ensure(user.canTasks);
 const {condition,bindings}=visibleTasks(user);
 if(!await query(db,`SELECT id FROM company_tasks WHERE id=? AND ${condition}`,id,...bindings).first())throw new RequestError(404,'Задача не найдена.');
 if(!(await taskPeople(db,id)).some(p=>p.id===employeeId))throw new RequestError(404,'Фото профиля отсутствует.');
 const avatar=await query(db,'SELECT mime,image,object_id FROM employee_avatars WHERE employee_id=?',employeeId).first();
 if(!avatar)throw new RequestError(404,'Фото профиля отсутствует.');
 if(avatar.object_id)return objectResponse(bucket,avatar.object_id,'avatar',avatar.mime,true);
 const bytes=avatar.image instanceof ArrayBuffer?new Uint8Array(avatar.image):Uint8Array.from(avatar.image);
 return new Response(bytes,{headers:{'content-type':avatar.mime,'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
}
export async function taskDiscussion(db,user,id,before=null){const d=await readTask(db,user,id,before);return {comments:d.comments,before:d.before,people:await taskPeople(db,id),canComment:d.canComment,canAttach:d.canAttach,canReadFile:d.canReadFile};}
export async function taskCommentFile(db,user,id,comment,bucket){const d=await readTask(db,user,id);assertTask(d.canReadFile);const r=await query(db,`SELECT o.id,o.filename,o.mime FROM company_task_comments c JOIN storage_objects o ON o.id=c.object_id WHERE c.id=? AND c.task_id=? AND o.state='ready'`,comment,id).first();if(!r)throw new RequestError(404,'Вложение недоступно.');return objectResponse(bucket,r.id,r.filename,r.mime,/^(image|video|audio)\//.test(r.mime));}
export async function commentTask(db,user,id,input){
  ensure(user.canTasks);
  const visible=await readTask(db,user,id);assertTask(visible.canComment);
  const people=await taskPeople(db,id),text=clean(normalizeMentions(input.text,people,user.id),1800,0);
  const file=input.objectId?(assertTask(visible.canAttach),await objectRef(db,user,input.objectId,'task')):null;
  if(!text&&!file)throw new RequestError(422,'Добавь сообщение или вложение.');
  const reply=input.replyId||null;if(reply&&!await query(db,'SELECT id FROM company_task_comments WHERE id=? AND task_id=?',reply,id).first())throw new RequestError(404,'Ответ недоступен.');
  const nonce=input.nonce??null;if(nonce!==null&&(typeof nonce!=='string'||!/^[-\w]{12,80}$/.test(nonce)))throw new RequestError(422,'Некорректный номер отправки.');
  if(nonce){const old=await query(db,'SELECT id,message,object_id,reply_id FROM company_task_comments WHERE task_id=? AND author_id=? AND nonce=?',id,user.id,nonce).first();if(old){if(old.message!==text||old.object_id!==(file?.id??null)||old.reply_id!==reply)throw new RequestError(409,'Номер отправки занят.');return {id:old.id,duplicate:true};}}
  const stamp=new Date().toISOString(),comment='com_'+crypto.randomUUID(),recipients=[...new Set([visible.task.creatorId,visible.task.assigneeId,...visible.task.members.map(m=>m.id),...mentionIds(text)])].filter(p=>p!==user.id&&people.some(x=>x.id===p));
  await db.batch([
    query(db,'INSERT INTO company_task_comments(id,task_id,author_id,message,created,object_id,reply_id,nonce) VALUES (?,?,?,?,?,?,?,?)',comment,id,user.id,text,stamp,file?.id??null,reply,nonce),
    query(db,'UPDATE company_tasks SET updated=? WHERE id=?',stamp,id),
    ...mentionStatements(db,'task',comment,text,people,user.id),
    query(db,"INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created,target_task,notice_type) SELECT ?||':'||value,value,'task',?,?,'comment' FROM json_each(?)",'discussion:'+comment,Date.now(),id,JSON.stringify(recipients))
  ]);
  return {id:comment};
}

export async function deleteTask(db,user,id,input){const d=await readTask(db,user,id);assertTask(d.canDelete);const r=await query(db,'UPDATE company_tasks SET deleted_at=?,updated=?,last_actor_id=?,version=version+1 WHERE id=? AND deleted_at IS NULL AND version=? RETURNING id',new Date().toISOString(),new Date().toISOString(),user.id,id,cursor(input.version)).first().catch(e=>{if(String(e).includes('task_required_by_other'))throw new RequestError(409,'Задача связана с другой. Сначала убери связь.');throw e;});if(!r)throw new RequestError(409,'Задача изменилась.');return {ok:true};}

export async function readEvents(db,user,params){
  ensure(user.canEvents);
  const focus=params?.get("focus");if(focus&&!/^[-\w]{1,128}$/.test(focus))throw new RequestError(422,"Некорректное событие.");
  const rows=await query(db,`SELECT ${eventColumns} FROM company_events WHERE ?=1 OR active=1 ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END,starts,id LIMIT 200`,+user.owner,focus??null).all();
  if(focus&&!rows.results.some(r=>r.id===focus))throw new RequestError(404,"Событие недоступно.");
  return {events:rows.results.map(event=>({...event,active:!!event.active})),canWrite:user.owner};
}

export async function writeEvent(db,user,input){
  ensure(user.owner);
  const from=calendarDate(input.start),to=calendarDate(input.end);
  if(from>to)throw new RequestError(422,'Дата окончания раньше начала.');
  const values=[clean(input.title,120,1),clean(input.description,2000),from,to,
    eventThemes.includes(input.theme)?input.theme:'mint',eventFonts.includes(input.font)?input.font:'system',
    user.id,new Date().toISOString(),+(input.active!==false)];
  if(!input.id){
    const id='evt_'+crypto.randomUUID();
    await query(db,'INSERT INTO company_events(id,title,description,starts,ends,theme,font,author_id,updated,active) VALUES (?,?,?,?,?,?,?,?,?,?)',id,...values).run();
    return {id,version:1};
  }
  const row=await query(db,`UPDATE company_events SET title=?,description=?,starts=?,ends=?,theme=?,font=?,
    author_id=?,updated=?,active=?,version=version+1 WHERE id=? AND version=? RETURNING id,version`,
    ...values,clean(input.id,128,1),cursor(input.version)).first();
  if(!row)throw new RequestError(409,'Событие изменилось или удалено.');
  return row;
}
