import {RequestError} from './core/http.mjs';
import {readTask,visibleTasks,createTask,changeTask} from './corporate.mjs';
import {taskAction,assertTask} from './task-access.mjs';
import {employeeScope,requireEmployee} from './access-policy.mjs';
import {activePrincipal} from './auth.mjs';
import {validateTaskLinks,authorizeTaskLinks} from './tasks-plus.mjs';
const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
const all=async(db,sql,...args)=>(await q(db,sql,...args).all()).results;
const fail=(code,msg)=>{throw new RequestError(code,msg);};
const taskId=/^task_[a-f0-9-]{36}$/;
const localDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Vladivostok'});
export const taskDay=(now=Date.now())=>localDay.format(new Date(now));
export function isDay(day){return typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;}
export function addDays(day,n){if(!isDay(day)||!Number.isInteger(n))fail(422,'Некорректная дата.');const d=new Date(day);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
const mayConfigure=(u,d,key)=>!!((u.owner||u.id===d.task.creatorId)&&taskAction(u,key));
export async function taskPlanning(db,u,id,detail){
 const d=detail||await readTask(db,u,id),v=visibleTasks(u);
 // Do not expose the title, ID or assignee of a linked task unless independently visible.
 const related=await all(db,`SELECT r.kind,r.task_id=? AS outgoing,t.id,t.title,t.status,t.due FROM task_relations r JOIN company_tasks t ON t.id=CASE WHEN r.task_id=? THEN r.required_id ELSE r.task_id END WHERE (r.task_id=? OR r.required_id=?) AND t.id IN (SELECT id FROM company_tasks WHERE ${v.condition}) ORDER BY r.kind,t.title,t.id`,id,id,id,id,...v.bindings);
 const hidden=await q(db,`SELECT count(*) n FROM task_relations r JOIN company_tasks t ON t.id=r.required_id WHERE r.task_id=? AND (t.status<>'Готово' OR t.deleted_at IS NOT NULL) AND t.id NOT IN (SELECT id FROM company_tasks WHERE ${v.condition})`,id,...v.bindings).first();
 const history=await all(db,`SELECT h.version,h.at,h.kind,h.changes,e.display_name AS actor FROM task_history h LEFT JOIN employees e ON e.id=h.actor_id WHERE h.task_id=? ORDER BY h.version DESC LIMIT 100`,id);
 return {related,hiddenBlockers:hidden.n,history:history.map(h=>{const {assignee,assigneeBefore,...changes}=JSON.parse(h.changes);return {...h,changes:{...changes,assigneeChanged:assigneeBefore!==undefined&&assigneeBefore!==assignee}};}),canConfigure:mayConfigure(u,d,'task.planning.links')||mayConfigure(u,d,'task.planning.approval'),canLink:mayConfigure(u,d,'task.planning.links'),canSetApproval:mayConfigure(u,d,'task.planning.approval'),canCreateSubtask:mayConfigure(u,d,'task.planning.links')&&taskAction(u,'task.create'),canApprove:mayConfigure(u,d,'task.planning.approve')&&d.canStage,requiresApproval:!!d.task.requireApproval};
}
export async function configureTask(db,u,id,input){
 const d=await readTask(db,u,id);assertTask(mayConfigure(u,d,input.action==='approval'?'task.planning.approval':'task.planning.links'));
 if(!Number.isSafeInteger(input.version)||input.version!==d.task.version)fail(409,'Задача изменилась. Обнови карточку.');
 const action=input.action,other=input.otherId,kind=input.kind;
 const closed=['Готово','Отменена'].includes(d.task.status);
 let statement;
 if(action==='createSubtask'){
  if(closed)fail(409,'Сначала открой родительскую задачу.');
  return createTask(db,u,{title:input.title,description:input.description,assigneeId:input.assigneeId,due:input.due,priority:input.priority||d.task.priority,projectId:d.task.projectId,flowId:d.task.flowId,requireApproval:input.requireApproval===true},{parent:{id,version:d.task.version}});
 }
 if(action==='approval'){
  if(typeof input.enabled!=='boolean'||closed||d.task.status==='На проверке')fail(422,'Согласование можно изменить только до отправки на проверку.');
  const r=await q(db,`UPDATE company_tasks SET require_approval=?,updated=?,last_actor_id=?,version=version+1 WHERE id=? AND version=? AND deleted_at IS NULL RETURNING version`,+input.enabled,new Date().toISOString(),u.id,id,input.version).first();if(!r)fail(409,'Задача изменилась.');return r;
 }
 if(!['link','unlink'].includes(action)||!taskId.test(other||'')||other===id||!['dependency','subtask'].includes(kind))fail(422,'Проверь связанную задачу.');
 const target=await readTask(db,u,other); // independent permission, also on unlink
 if(closed)fail(409,'Сначала открой задачу для редактирования.');
 if(action==='link'){
  // A parent can only claim a subtask it can edit. Dependencies are references, not transfers of rights.
  if(kind==='subtask')assertTask(mayConfigure(u,target,'task.planning.links'));
  if(await q(db,'SELECT 1 FROM task_relations WHERE task_id=? AND required_id=?',id,other).first())fail(409,'Связь уже существует.');
  if((await q(db,'SELECT count(*) n FROM task_relations WHERE task_id=?',id).first()).n>=100)fail(422,'Не более 100 связанных задач.');
  statement=q(db,`INSERT INTO task_relations(task_id,required_id,kind) SELECT ?,?,? WHERE changes()=1`,id,other,kind);
 }else{
  if(!await q(db,'SELECT 1 FROM task_relations WHERE task_id=? AND required_id=? AND kind=?',id,other,kind).first())fail(404,'Связь не найдена.');
  statement=q(db,'DELETE FROM task_relations WHERE task_id=? AND required_id=? AND kind=? AND changes()=1',id,other,kind);
 }
 try{
  const [r]=await db.batch([q(db,'UPDATE company_tasks SET version=version+1,last_actor_id=?,updated=? WHERE id=? AND version=? AND deleted_at IS NULL RETURNING version',u.id,new Date().toISOString(),id,input.version),statement]);
  if(!r.results.length)fail(409,'Задача изменилась.');return r.results[0];
 }catch(e){if(/task_relation_|UNIQUE constraint failed: task_relations/.test(String(e)))fail(409,'Нельзя создать циклическую связь или назначить подзадаче второго родителя.');throw e;}
}
export async function taskWorkload(db,u,params){
 if(!u.canTasks)fail(403,'Раздел недоступен.');const v=visibleTasks(u),scope=u.policy?.custom?employeeScope(u,'tasks.scope','e.id'):{sql:'1',args:[]};
 const project=params?.get('project'),flow=params?.get('flow'),filter=project?' AND project_id=?':flow?' AND flow_id=?':'',args=project?[project]:flow?[flow]:[];
 return {rows:await all(db,`WITH visible AS (SELECT id,assignee_id,status,due FROM company_tasks WHERE ${v.condition}${filter}) SELECT e.id,e.display_name AS name,count(*) AS open,sum(CASE WHEN v.due<? THEN 1 ELSE 0 END) AS overdue,sum(CASE WHEN v.due=? THEN 1 ELSE 0 END) AS today,sum(CASE WHEN v.status='На проверке' THEN 1 ELSE 0 END) AS review FROM visible v JOIN employees e ON e.id=v.assignee_id WHERE v.status NOT IN ('Готово','Отменена') AND ${scope.sql} GROUP BY e.id,e.display_name ORDER BY overdue DESC,open DESC,e.display_name LIMIT 501`,...v.bindings,...args,taskDay(),taskDay(),...scope.args)};
}
export async function bulkTaskStatus(db,u,input){
 if(!u.canTasks||!Array.isArray(input.tasks)||!input.tasks.length||input.tasks.length>30||!['В работе','На проверке','Готово','Отменена'].includes(input.status))fail(422,'Выбери от 1 до 30 задач и статус.');
 const seen=new Set();for(const item of input.tasks){if(!taskId.test(item?.id||'')||!Number.isSafeInteger(item.version)||seen.has(item.id))fail(422,'Некорректный список задач.');seen.add(item.id);}
 const results=[];for(const item of input.tasks){try{const d=await readTask(db,u,item.id);if(d.task.version!==item.version)fail(409,'Задача изменилась.');if(d.task.status!==input.status)await changeTask(db,u,item.id,{version:item.version,status:input.status});results.push({id:item.id,ok:true});}catch(e){if(!(e instanceof RequestError))throw e;results.push({id:item.id,ok:false,error:e.status===404||e.status===403?'Недоступно':e.message});}}
 return {results};
}
const intervals=[1,7,14,28];
async function usableTemplate(db,u,templateId){
 if(!u?.canTasks)fail(403,'Нет доступа к задачам.');assertTask(taskAction(u,'task.create'));assertTask(taskAction(u,'task.schedule.manage'));
 const t=await q(db,'SELECT * FROM task_templates WHERE id=? AND active=1',templateId).first();if(!t||!u.owner&&t.creator_id!==u.id)fail(404,'Шаблон недоступен.');
 const links=await validateTaskLinks(db,u,{projectId:t.project_id,flowId:t.flow_id});await authorizeTaskLinks(db,u,links);
 const assignee=t.assignee_id||links.flowManager;if(!assignee||!await q(db,'SELECT 1 FROM users WHERE id=? AND active=1 AND can_tasks=1',assignee).first())fail(422,'Укажи действующего исполнителя в шаблоне.');
 if(u.policy?.custom)await requireEmployee(db,u,'tasks.scope',assignee);
 const checklist=JSON.parse(t.checklist);if(checklist.length)assertTask(taskAction(u,'task.check.add'));
 return {title:t.title,description:t.description,priority:t.priority,assigneeId:assignee,projectId:links.projectId,flowId:links.flowId,checklist};
}
export async function recurrenceList(db,u){if(!u.canTasks)fail(403,'Раздел недоступен.');return all(db,'SELECT r.id,r.template_id,r.interval_days,r.due_days,r.next_date,r.last_date,r.active,r.version,r.error,(r.creator_id=? AND ?=1) AS can_edit FROM task_recurrences r WHERE (?=1 OR r.creator_id=?) ORDER BY r.next_date,r.id LIMIT 300',u.id,+taskAction(u,'task.schedule.manage'),+!!u.owner,u.id);}
export async function saveRecurrence(db,u,input){
 if(!u.canTasks)fail(403,'Раздел недоступен.');const old=input.id?await q(db,'SELECT * FROM task_recurrences WHERE id=? AND (?=1 OR creator_id=?)',input.id,+!!u.owner,u.id).first():null;
 if(input.id&&!old)fail(404,'Расписание не найдено.');
 if(old&&old.version!==input.version)fail(409,'Расписание изменилось.');
 if(old&&input.active===false){const r=await q(db,'UPDATE task_recurrences SET active=0,version=version+1,error=NULL WHERE id=? AND version=? RETURNING id',old.id,old.version).first();if(!r)fail(409,'Расписание изменилось.');return r;}
 if(!intervals.includes(input.intervalDays)||!Number.isInteger(input.dueDays)||input.dueDays<0||input.dueDays>90||!isDay(input.nextDate)||input.nextDate<taskDay()||input.nextDate>addDays(taskDay(),366))fail(422,'Проверь дату запуска, период и срок выполнения.');
 if(old?.last_date&&input.nextDate<=old.last_date)fail(422,'Дата запуска должна быть позже предыдущего запуска.');
 const creator=old?.creator_id||u.id;if(old&&creator!==u.id)fail(403,'Изменить расписание может его автор. Администратор может остановить его.');
 await usableTemplate(db,u,input.templateId);
 if(old){const r=await q(db,'UPDATE task_recurrences SET template_id=?,interval_days=?,due_days=?,next_date=?,active=1,version=version+1,error=NULL WHERE id=? AND version=? RETURNING id',input.templateId,input.intervalDays,input.dueDays,input.nextDate,old.id,old.version).first();if(!r)fail(409,'Расписание изменилось.');return r;}
 const id='repeat_'+crypto.randomUUID();await q(db,'INSERT INTO task_recurrences(id,template_id,creator_id,interval_days,next_date,due_days) VALUES(?,?,?,?,?,?)',id,input.templateId,creator,input.intervalDays,input.nextDate,input.dueDays).run();return {id};
}
// One occurrence per schedule per run; missed dates are skipped rather than emitting a backlog.
async function occurrenceId(id,day){const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id+':'+day)));const h=Array.from(hash.slice(0,16),x=>x.toString(16).padStart(2,'0')).join('');return 'task_'+h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);}
export async function runRecurrences(db,now=Date.now()){
 const today=taskDay(now),rows=await all(db,'SELECT * FROM task_recurrences WHERE active=1 AND next_date<=? ORDER BY next_date,id LIMIT 3',today);let created=0,paused=0;
 for(const r of rows){try{const u=await activePrincipal(db,r.creator_id),t=await usableTemplate(db,u,r.template_id);let next=addDays(r.next_date,r.interval_days);if(next<=today){const elapsed=Math.floor((Date.parse(today)-Date.parse(r.next_date))/86400000);next=addDays(r.next_date,(Math.floor(elapsed/r.interval_days)+1)*r.interval_days);}await createTask(db,u,{...t,due:addDays(today,r.due_days)},{taskId:await occurrenceId(r.id,r.next_date),id:r.id,version:r.version,date:r.next_date,next});created++;}catch(e){if(e instanceof RequestError&&e.status===409)continue;if(e instanceof RequestError){await q(db,'UPDATE task_recurrences SET active=0,error=?,version=version+1 WHERE id=? AND version=?',e.message,r.id,r.version).run();paused++;}else{console.warn('Task schedule execution failed');}}}return {created,paused};
}
export async function enqueueDeadlineNotices(db,now=Date.now()){
 const today=taskDay(now),candidates=await all(db,`SELECT t.id,t.due,t.assignee_id AS employee FROM company_tasks t JOIN users u ON u.id=t.assignee_id AND u.active=1 AND u.can_tasks=1 WHERE t.deleted_at IS NULL AND t.status NOT IN ('Готово','Отменена') AND t.due<=? AND t.due>=? AND NOT EXISTS(SELECT 1 FROM task_deadline_notices n WHERE n.task_id=t.id AND n.due=t.due AND n.employee_id=t.assignee_id) ORDER BY t.due,t.id LIMIT 10`,today,addDays(today,-7));
 for(const r of candidates)await db.batch([q(db,`INSERT OR IGNORE INTO task_deadline_notices SELECT id,due,assignee_id FROM company_tasks WHERE id=? AND due=? AND assignee_id=? AND deleted_at IS NULL AND status NOT IN ('Готово','Отменена')`,r.id,r.due,r.employee),q(db,`INSERT INTO push_queue(id,employee_id,kind,created,target_task) SELECT ?,?,'task',?,? WHERE changes()=1`,crypto.randomUUID(),r.employee,now,r.id)]);return candidates.length;
}
