import {objectRef,objectResponse} from './storage.mjs';
import {RequestError} from './core/http.mjs';
import {taskAction} from './task-access.mjs';

const reserved=new Set(['admin','administrator','root','system','support','cactus','cactuslink','telegram','deleted','everyone']);
const prepare=(db,sql,...values)=>db.prepare(sql).bind(...values);

export async function ownProfile(db,user){
  const profile=await prepare(db,`SELECT e.id,coalesce(nullif(trim(coalesce(t.surname,'')||' '||coalesce(t.first_name,'')||' '||coalesce(t.patronymic,'')),''),e.display_name) AS name,e.warehouse,e.department,e.department_id,e.position_genitive AS position,
    a.username,CASE WHEN a.email LIKE '%@no-email.cactus.invalid' THEN NULL ELSE a.email END AS email,a.role_key,r.name AS role_label,p.theme,v.updated AS avatar_version,t.surname,t.first_name,t.patronymic,t.position_title,t.phone,t.birthday,t.hired,t.probation_months,t.probation_ends
    FROM employees e JOIN accounts a ON a.employee_id=e.id
    LEFT JOIN role_presets r ON r.id=a.role_preset_id LEFT JOIN preferences p ON p.user_id=e.id LEFT JOIN employee_avatars v ON v.employee_id=e.id
    LEFT JOIN employee_personnel t ON t.employee_id=e.id
    WHERE e.id=?`,user.id).first();
  if(!profile)throw new RequestError(404,'Профиль недоступен.');
  return profile;
}

export async function updateOwnProfile(db,user,input){
  if(typeof input.username!=='string')throw new RequestError(422,'Укажи имя пользователя.');
  const name=input.username.trim().toLowerCase().replace(/^@/,'');
  if(!/^[a-z][a-z0-9_]{3,23}$/.test(name))throw new RequestError(422,'Имя пользователя содержит от 4 до 24 латинских букв, цифр или подчёркиваний и начинается с буквы.');
  if(reserved.has(name))throw new RequestError(422,'Имя зарезервировано.');
  const phone=input.phone===undefined?undefined:typeof input.phone==='string'&&input.phone.length<=35&&!/[\u0000-\u001f]/.test(input.phone)?input.phone.trim():null;
  if(phone===null)throw new RequestError(422,'Проверь номер телефона.');
  const displayName=input.displayName===undefined?undefined:typeof input.displayName==='string'&&input.displayName.trim()&&input.displayName.length<=160&&!/[\u0000-\u001f]/.test(input.displayName)?input.displayName.trim():null;
  if(displayName===null)throw new RequestError(422,'Проверь имя.');
  if(displayName!==undefined&&!user.owner)throw new RequestError(403,'ФИО меняет администратор.');
  const personnelKeys=['surname','first_name','patronymic','position_title','birthday','hired','warehouse','departmentId'];
  const editing=personnelKeys.some(k=>input[k]!==undefined);let personal=[];let department=null;
  if(editing){
    if(!user.owner)throw new RequestError(403,'Кадровые данные меняет владелец.');
    const old=await ownProfile(db,user);const field=(k,max)=>{const v=input[k]===undefined?old[k]??'':input[k];if(typeof v!=='string'||v.length>max||/[\u0000-\u001f]/.test(v))throw new RequestError(422,'Проверь кадровые поля.');return v.trim();};
    const day=k=>{const d=field(k,10);if(!d)return null;if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d||d>new Date().toISOString().slice(0,10))throw new RequestError(422,'Проверь дату.');return d;};
    const birth=day('birthday'),hired=day('hired');if(birth&&hired&&birth>hired)throw new RequestError(422,'Дата приёма раньше рождения.');
    personal=[field('surname',100),field('first_name',100),field('patronymic',100),field('position_title',160),birth,hired,field('warehouse',120)];
    const departmentId=input.departmentId===undefined?old.department_id:input.departmentId;
    if(departmentId){department=await prepare(db,'SELECT id,name FROM departments WHERE id=? AND active=1',departmentId).first();if(!department)throw new RequestError(422,'Отдел недоступен.');}
  }
  if(await prepare(db,'SELECT id FROM accounts WHERE username=? AND employee_id<>?',name,user.id).first())throw new RequestError(409,'Имя уже занято.');
  const [updated]=await db.batch([prepare(db,`UPDATE accounts SET username=? WHERE employee_id=? AND active=1
    AND NOT EXISTS(SELECT 1 FROM accounts WHERE username=? AND employee_id<>?) RETURNING username`,name,user.id,name,user.id),
    ...(phone===undefined?[]:[prepare(db,`INSERT INTO employee_personnel(employee_id,phone) SELECT ?,? WHERE EXISTS(SELECT 1 FROM accounts WHERE employee_id=? AND username=? AND active=1) ON CONFLICT(employee_id) DO UPDATE SET phone=excluded.phone`,user.id,phone,user.id,name)]),
    ...(displayName!==undefined&&!editing?[prepare(db,`UPDATE employees SET display_name=? WHERE id=? AND EXISTS(SELECT 1 FROM accounts WHERE employee_id=? AND username=? AND active=1)`,displayName,user.id,user.id,name)]:[]),
    ...(editing?[prepare(db,`INSERT INTO employee_personnel(employee_id,surname,first_name,patronymic,position_title,birthday,hired) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM accounts WHERE employee_id=? AND username=? AND active=1) ON CONFLICT(employee_id) DO UPDATE SET surname=excluded.surname,first_name=excluded.first_name,patronymic=excluded.patronymic,position_title=excluded.position_title,birthday=excluded.birthday,hired=excluded.hired`,user.id,...personal.slice(0,6),user.id,name),prepare(db,`UPDATE employees SET display_name=?,warehouse=?,department_id=?,department=? WHERE id=? AND EXISTS(SELECT 1 FROM accounts WHERE employee_id=? AND username=? AND active=1)`,personal.slice(0,3).filter(Boolean).join(' ')||((displayName&&displayName.toLowerCase()!==old.username?.toLowerCase())?displayName:(old.name===old.username?'ФИО не указано':old.name)),personal[6],department?.id??null,department?.name??'',user.id,user.id,name)]:[])]);
  if(!updated.results.length)throw new RequestError(409,'Имя уже занято.');
  return ownProfile(db,user);
}

export async function ownAvatar(db,user,bucket){
  const avatar=await prepare(db,'SELECT mime,image,object_id FROM employee_avatars WHERE employee_id=?',user.id).first();
  if(!avatar)throw new RequestError(404,'Фото профиля отсутствует.');
  if(avatar.object_id)return objectResponse(bucket,avatar.object_id,'avatar',avatar.mime,true);
  const bytes=avatar.image instanceof ArrayBuffer?new Uint8Array(avatar.image):Uint8Array.from(avatar.image);
  return new Response(bytes,{headers:{'content-type':avatar.mime,'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
}

export async function changeOwnAvatar(db,user,input){
  if(input.remove===true){
    await prepare(db,'DELETE FROM employee_avatars WHERE employee_id=?',user.id).run();
    return ownProfile(db,user);
  }
  if(input.objectId){const r=await objectRef(db,user,input.objectId,'avatar');await prepare(db,`INSERT INTO employee_avatars(employee_id,mime,image,updated,object_id) VALUES (?,?,?,?,?) ON CONFLICT(employee_id) DO UPDATE SET mime=excluded.mime,image=excluded.image,updated=excluded.updated,object_id=excluded.object_id`,user.id,r.mime,new Uint8Array([0]),new Date().toISOString(),r.id).run();return ownProfile(db,user);}
  if(typeof input.base64!=='string'||input.base64.length>136540||!/^[\w+/]+={0,2}$/.test(input.base64)){
    throw new RequestError(422,'Размер фото не должен превышать 100 КБ.');
  }
  let bytes;
  try{bytes=Uint8Array.from(atob(input.base64),c=>c.charCodeAt(0));}
  catch{throw new RequestError(422,'Файл повреждён.');}
  if(!bytes.length||bytes.length>102400)throw new RequestError(422,'Размер фото не должен превышать 100 КБ.');
  const signature=String.fromCharCode(...bytes.subarray(0,12));
  const mime=signature.startsWith('\x89PNG\r\n\x1a\n')?'image/png':
    signature.startsWith('\xff\xd8\xff')?'image/jpeg':
    signature.startsWith('RIFF')&&signature.endsWith('WEBP')?'image/webp':null;
  if(!mime)throw new RequestError(422,'Поддерживаются PNG, JPEG и WebP.');
  await prepare(db,`INSERT INTO employee_avatars(employee_id,mime,image,updated) VALUES (?,?,?,?)
    ON CONFLICT(employee_id) DO UPDATE SET mime=excluded.mime,image=excluded.image,updated=excluded.updated,object_id=NULL`,
    user.id,mime,bytes,new Date().toISOString()).run();
  return ownProfile(db,user);
}

const dayInVladivostok=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Vladivostok'});
const feed=`WITH revision_access AS (
 SELECT s.revision_id,min(s.id) AS section_id,count(*) AS sections
 FROM sections s WHERE s.worker_1=? OR s.worker_2=? GROUP BY s.revision_id
), operational AS (
 SELECT 'revision:'||r.id AS key,r.name AS title,CASE WHEN ?='admin' OR r.warehouse IN (SELECT value FROM json_each(?)) OR r.ruleset>=3 OR x.sections<>1
   THEN 'r/'||r.id ELSE 's/'||x.section_id END AS destination,
   coalesce((SELECT MAX(e.at) FROM revision_events e WHERE e.revision_id=r.id AND e.action='state:active'),r.created) AS timestamp,'Ревизия' AS label
 FROM revisions r LEFT JOIN revision_access x ON x.revision_id=r.id
 WHERE r.state='active' AND (?='admin' OR r.warehouse IN (SELECT value FROM json_each(?)) OR x.revision_id IS NOT NULL)
   AND NOT EXISTS(SELECT 1 FROM revision_registry a WHERE a.revision_id=r.id AND a.visibility<>'active')
 UNION ALL
 SELECT 'task:'||id AS key, title, 'tasks/'||id AS destination,created AS timestamp,'Задача' AS label
 FROM company_tasks WHERE ?=1 AND assignee_id=? AND deleted_at IS NULL AND status NOT IN ('Готово','Отменена')
 UNION ALL SELECT 'event:'||id||':'||starts,title,'events/'||id,updated,'Событие'
 FROM company_events WHERE ?=1 AND active=1 AND starts<=? AND ends>=?
), individual AS (
 SELECT 'quiz:'||id AS key,json_extract(test,'$.title') AS title,'tests/'||id AS destination,assigned AS timestamp,'Тест' AS label
 FROM quiz_jobs WHERE ?=1 AND employee=? AND status<>'Завершён'
 UNION ALL SELECT 'decision:'||id||':'||status,
   CASE status WHEN 'approved' THEN 'Отпуск согласован' ELSE 'Заявка на отпуск отклонена' END,
   'vacation?month='||substr(starts,1,7),strftime('%Y-%m-%dT%H:%M:%SZ',decision_at / 1000,'unixepoch'),'Отпуск'
 FROM vacations WHERE ?=1 AND employee_id=? AND status IN ('approved','declined') AND decision_at IS NOT NULL
 UNION ALL SELECT 'approval:'||id,'Заявка на отпуск','vacation-register?year='||substr(starts,1,4)||'&vacation='||id,
   strftime('%Y-%m-%dT%H:%M:%SZ',created_at / 1000,'unixepoch'),'Согласование'
 FROM vacations WHERE (?=1 OR EXISTS(SELECT 1 FROM employees ve JOIN departments vd ON vd.id=ve.department_id AND vd.active=1 WHERE ve.id=vacations.employee_id AND vd.id IN (WITH RECURSIVE managed(id) AS (SELECT id FROM departments WHERE active=1 AND leader_id=? UNION SELECT d.id FROM departments d JOIN managed m ON d.parent_id=m.id WHERE d.active=1) SELECT id FROM managed) AND ?=1)) AND employee_id<>? AND status='requested'
), reviewer AS (
 SELECT 'review:'||s.id AS key,r.name AS title,'s/'||s.id AS destination,
   coalesce((SELECT MAX(t.created) FROM submissions t WHERE t.section_id=s.id),r.created) AS timestamp,'Проверка ревизии' AS label
 FROM sections s JOIN revisions r ON r.id=s.revision_id WHERE s.checker_id=? AND ?=1 AND s.stage='check' AND r.state='active'
   AND NOT EXISTS(SELECT 1 FROM revision_registry a WHERE a.revision_id=r.id AND a.visibility<>'active')
), mention_context AS (SELECT ? AS employee,? AS tasks,? AS chat,? AS admin,? AS quizzes,? AS events,? AS approve), mentions AS (
 SELECT 'mention:task:'||c.id AS key,'Вас упомянули в задаче: '||t.title AS title,'tasks/'||t.id AS destination,c.created AS timestamp,'Упоминание' AS label
 FROM discussion_mentions m JOIN company_task_comments c ON c.id=m.message_id JOIN company_tasks t ON t.id=c.task_id CROSS JOIN mention_context x
 WHERE m.kind='task' AND m.employee_id=x.employee AND x.tasks=1 AND t.deleted_at IS NULL AND (x.admin=1 OR x.employee IN(t.creator_id,t.assignee_id) OR EXISTS(SELECT 1 FROM task_members z WHERE z.task_id=t.id AND z.employee_id=x.employee) OR EXISTS(SELECT 1 FROM task_project_members z WHERE z.project_id=t.project_id AND z.employee_id=x.employee))
 UNION ALL SELECT 'mention:direct:'||c.id,'Вас упомянули в сообщении','messages/'||c.sender,c.sent_at,'Упоминание'
 FROM discussion_mentions m JOIN chat_messages c ON c.id=m.message_id CROSS JOIN mention_context x WHERE m.kind='direct' AND m.employee_id=x.employee AND x.chat=1 AND c.recipient=x.employee AND c.deleted_at IS NULL AND EXISTS(SELECT 1 FROM users u WHERE u.id=c.sender AND u.active=1 AND u.can_chat=1)
 UNION ALL SELECT 'mention:group:'||c.id,'Вас упомянули в группе: '||g.title,'groups/'||g.id,c.sent,'Упоминание'
 FROM discussion_mentions m JOIN chat_group_messages c ON c.id=m.message_id JOIN chat_groups g ON g.id=c.group_id CROSS JOIN mention_context x WHERE m.kind='group' AND m.employee_id=x.employee AND x.chat=1 AND c.deleted_at IS NULL AND EXISTS(SELECT 1 FROM chat_group_members z WHERE z.group_id=g.id AND z.employee_id=x.employee)
), task_review AS (
 SELECT 'task-review:'||t.id||':'||t.version AS key,'На согласовании: '||t.title AS title,'tasks/'||t.id AS destination,t.updated AS timestamp,'Согласование задачи' AS label FROM company_tasks t CROSS JOIN mention_context x WHERE x.tasks=1 AND x.approve=1 AND (x.admin=1 OR t.creator_id=x.employee) AND t.deleted_at IS NULL AND t.status='На проверке' AND t.require_approval=1
) , deadline AS (
 SELECT 'deadline:'||t.id||':'||t.due AS key,'Срок задачи: '||t.title AS title,'tasks/'||t.id AS destination,t.due||'T00:00:00+10:00' AS timestamp,'Срок задачи' AS label FROM company_tasks t CROSS JOIN mention_context x WHERE x.tasks=1 AND t.assignee_id=x.employee AND t.deleted_at IS NULL AND t.status NOT IN ('Готово','Отменена') AND t.due<=date('now','+10 hours') AND t.due>=date('now','+10 hours','-7 days')
) , revision_native AS (
 SELECT n.key,n.title,n.destination,n.created AS timestamp,'Ревизия' AS label FROM revision_notices n JOIN revisions r ON r.id=n.revision_id CROSS JOIN mention_context x WHERE n.employee=x.employee AND r.state='active' AND NOT EXISTS(SELECT 1 FROM revision_registry a WHERE a.revision_id=r.id AND a.visibility<>'active')
 UNION ALL SELECT 'rv-start:'||r.id,r.name,'r/'||r.id,coalesce((SELECT max(at) FROM revision_events e WHERE e.revision_id=r.id AND e.action='state:active'),r.created),'Ревизия' FROM revisions r JOIN revision_preparation p ON p.revision_id=r.id CROSS JOIN mention_context x WHERE r.state='active' AND EXISTS(SELECT 1 FROM json_each(p.roster) m WHERE m.value=x.employee) AND NOT EXISTS(SELECT 1 FROM revision_access a WHERE a.revision_id=r.id) AND NOT EXISTS(SELECT 1 FROM revision_registry a WHERE a.revision_id=r.id AND a.visibility<>'active')
), recent_messages AS (
 SELECT 'message:direct:'||c.id AS key,'Новое личное сообщение' AS title,'messages/'||c.sender AS destination,c.sent_at AS timestamp,'Сообщение' AS label,c.read_at AS source_read
 FROM chat_messages c CROSS JOIN mention_context x WHERE x.chat=1 AND c.recipient=x.employee AND c.deleted_at IS NULL AND julianday(c.sent_at)>=julianday('now','-30 days')
 AND EXISTS(SELECT 1 FROM users u WHERE u.id=c.sender AND u.active=1 AND u.can_chat=1)
 AND NOT EXISTS(SELECT 1 FROM discussion_mentions m WHERE m.kind='direct' AND m.message_id=c.id AND m.employee_id=x.employee)
 UNION ALL SELECT 'message:group:'||c.id,'Новое сообщение в группе: '||g.title,'groups/'||g.id,c.sent,'Сообщение',CASE WHEN c.seq<=m.last_read_seq THEN c.sent END
 FROM chat_group_members m JOIN chat_groups g ON g.id=m.group_id JOIN chat_group_messages c ON c.group_id=g.id CROSS JOIN mention_context x
 WHERE x.chat=1 AND m.employee_id=x.employee AND c.sender_id<>x.employee AND c.deleted_at IS NULL AND julianday(c.sent)>=julianday('now','-30 days')
 AND NOT EXISTS(SELECT 1 FROM discussion_mentions z WHERE z.kind='group' AND z.message_id=c.id AND z.employee_id=x.employee)
), archived AS (
 SELECT 'task:'||t.id AS key,t.title,'tasks/'||t.id AS destination,t.created AS timestamp,'Задача' AS label
 FROM company_tasks t CROSS JOIN mention_context x WHERE x.tasks=1 AND t.assignee_id=x.employee AND t.deleted_at IS NULL AND t.status IN ('Готово','Отменена') AND julianday(t.updated)>=julianday('now','-90 days')
 UNION ALL SELECT 'quiz:'||j.id,json_extract(j.test,'$.title'),'tests/'||j.id,j.assigned,'Тест' FROM quiz_jobs j CROSS JOIN mention_context x WHERE x.quizzes=1 AND j.employee=x.employee AND j.status='Завершён' AND julianday(j.assigned)>=julianday('now','-90 days')
 UNION ALL SELECT 'event:'||e.id||':'||e.starts,e.title,'events/'||e.id,e.updated,'Событие' FROM company_events e CROSS JOIN mention_context x WHERE x.events=1 AND e.active=1 AND e.ends<date('now','+10 hours') AND e.ends>=date('now','+10 hours','-90 days')
), work_notices AS MATERIALIZED (
 SELECT * FROM operational UNION ALL SELECT * FROM individual UNION ALL SELECT * FROM reviewer UNION ALL SELECT * FROM mentions
), live AS (
 SELECT * FROM work_notices UNION ALL SELECT * FROM revision_native UNION ALL SELECT * FROM deadline UNION ALL SELECT * FROM task_review
), task_activity AS (
 SELECT 'task-activity:'||n.id AS key,CASE n.kind WHEN 'assigned' THEN 'Участие в задаче: ' WHEN 'comment' THEN 'Обсуждение задачи: ' ELSE 'Изменение задачи: ' END||t.title AS title,
 'tasks/'||t.id AS destination,strftime('%Y-%m-%dT%H:%M:%fZ',n.created/1000.0,'unixepoch') AS timestamp,'Задача' AS label,
 0 AS archived
 FROM task_notification_history n JOIN company_tasks t ON t.id=n.task_id CROSS JOIN mention_context x
 WHERE n.employee_id=x.employee AND x.tasks=1 AND t.deleted_at IS NULL AND n.created>=unixepoch('now','-90 days')*1000
 AND (x.admin=1 OR x.employee IN(t.creator_id,t.assignee_id) OR EXISTS(SELECT 1 FROM task_members z WHERE z.task_id=t.id AND z.employee_id=x.employee) OR EXISTS(SELECT 1 FROM task_project_members z WHERE z.project_id=t.project_id AND z.employee_id=x.employee))
 AND NOT (n.kind='comment' AND EXISTS(SELECT 1 FROM discussion_mentions m WHERE m.kind='task' AND m.employee_id=x.employee AND n.id='discussion:'||m.message_id||':'||x.employee))
), document_activity AS (
 SELECT 'document:'||n.id AS key,CASE n.action WHEN 'sent' THEN 'Документ передан: ' WHEN 'approved' THEN 'Документ согласован: ' WHEN 'signed' THEN 'Документ подписан: ' WHEN 'rejected' THEN 'Отказ по документу: ' ELSE 'Изменение документа: ' END||d.title AS title,
 'paperwork/'||d.id AS destination,strftime('%Y-%m-%dT%H:%M:%fZ',n.created_at/1000.0,'unixepoch') AS timestamp,'Документы' AS label,0 AS archived,NULL AS source_read
 FROM hr_document_events n JOIN hr_document_cases d ON d.id=n.case_id WHERE n.recipient_id=? AND ?=1
 UNION ALL
 SELECT 'vacation-reminder:'||r.vacation_id||':'||r.employee_id AS key,'Пора подготовить заявление: отпуск с '||strftime('%d.%m.%Y',v.starts) AS title,
 'vacation-register?year='||substr(v.starts,1,4)||'&vacation='||v.id AS destination,strftime('%Y-%m-%dT%H:%M:%fZ',r.created_at/1000.0,'unixepoch') AS timestamp,'Отпуск' AS label,0,NULL
 FROM vacation_reminders r JOIN vacations v ON v.id=r.vacation_id WHERE r.employee_id=? AND ?=1 AND v.status='approved'
), core_visible AS MATERIALIZED (
 SELECT key,title,destination,timestamp,label,0 AS archived,NULL AS source_read FROM live
 UNION ALL SELECT key,title,destination,timestamp,label,0,source_read FROM recent_messages
 UNION ALL SELECT key,title,destination,timestamp,label,1,NULL FROM archived
), academy_notices AS (
 SELECT 'academy:'||a.id AS key,CASE WHEN a.required=1 THEN 'Обязательный курс: ' ELSE 'Назначен курс: ' END||json_extract(v.payload,'$.title') AS title,'academy/learn/'||a.id AS destination,strftime('%Y-%m-%dT%H:%M:%fZ',a.assigned/1000.0,'unixepoch') AS timestamp,'Обучение' AS label,CASE WHEN a.completed IS NULL THEN 0 ELSE 1 END AS archived,NULL AS source_read FROM academy_enrollments a JOIN academy_versions v ON v.course_id=a.course_id AND v.version=a.version CROSS JOIN mention_context x WHERE a.employee_id=x.employee
 UNION ALL SELECT 'academy-due:'||a.id,'Срок обучения: '||json_extract(v.payload,'$.title'),'academy/learn/'||a.id,a.due||'T00:00:00+10:00','Обучение',0,NULL FROM academy_enrollments a JOIN academy_versions v ON v.course_id=a.course_id AND v.version=a.version CROSS JOIN mention_context x WHERE a.employee_id=x.employee AND a.required=1 AND a.completed IS NULL AND a.due<>'' AND a.due<=date('now','+10 hours','+3 days')
 UNION ALL SELECT 'academy-done:'||a.id,'Курс завершён: '||json_extract(v.payload,'$.title'),'academy/learn/'||a.id,strftime('%Y-%m-%dT%H:%M:%fZ',a.completed/1000.0,'unixepoch'),'Обучение',0,NULL FROM academy_enrollments a JOIN academy_versions v ON v.course_id=a.course_id AND v.version=a.version CROSS JOIN mention_context x WHERE a.employee_id=x.employee AND a.completed IS NOT NULL AND a.completed>=unixepoch('now','-90 days')*1000
), raw_core AS (
 SELECT * FROM core_visible
 UNION ALL SELECT key,title,destination,timestamp,label,archived,NULL FROM task_activity
 UNION ALL SELECT * FROM document_activity
 UNION ALL SELECT 'announcement:'||n.id,n.title,'announcements?id='||n.id,strftime('%Y-%m-%dT%H:%M:%fZ',n.publish_at/1000.0,'unixepoch'),'Оповещение',0,CASE WHEN r.read_at IS NOT NULL THEN strftime('%Y-%m-%dT%H:%M:%fZ',r.read_at/1000.0,'unixepoch') END FROM announcement_recipients r JOIN announcements n ON n.id=r.announcement_id CROSS JOIN mention_context x WHERE r.employee_id=x.employee AND n.publish_at<=unixepoch('now')*1000+999
 UNION ALL SELECT key,title,destination,created_at,'Кадры',0,NULL FROM workspace_events WHERE employee_id=?
), raw_visible AS (SELECT * FROM raw_core UNION ALL SELECT * FROM academy_notices
), ranked AS (
 SELECT *,row_number() OVER(PARTITION BY key ORDER BY archived,julianday(timestamp) DESC,destination,title) AS duplicate FROM raw_visible
), visible AS (
 SELECT key,title,destination,timestamp,label,archived,source_read,CASE
 WHEN destination LIKE 'tasks/%' THEN 'tasks' WHEN destination LIKE 'messages/%' OR destination LIKE 'groups/%' THEN 'messages'
 WHEN label IN ('Ревизия','Проверка ревизии') THEN 'revisions' WHEN label IN ('Отпуск','Согласование') THEN 'leave'
 WHEN label='Документы' THEN 'documents' WHEN label IN ('Тест','Обучение') THEN 'tests' WHEN label='Событие' THEN 'events' ELSE 'other' END AS category,
 coalesce(julianday(timestamp),0) AS sort_time FROM ranked WHERE duplicate=1
), personal_feed AS (
 SELECT v.*,coalesce(r.read_at,v.source_read) AS read_at FROM visible v LEFT JOIN notification_reads r ON r.employee_id=? AND r.notification_key=v.key
)`;
function flags(user){
 const day=dayInVladivostok.format(new Date());const scope=JSON.stringify(user.role==='manager'?user.revisionWarehouses:[]);
 return [user.id,user.id,user.role,scope,user.role,scope,Number(user.canTasks),user.id,Number(user.canEvents),day,day,Number(user.canQuiz),user.id,Number(user.policy?.scopes?.['vacation.read']!=='none'),user.id,Number(user.owner),user.id,Number(user.roleKey==='manager'),user.id,user.id,Number(user.canCheckRevisions),user.id,Number(user.canTasks),Number(user.canChat),Number(user.owner),Number(user.canQuiz),Number(user.canEvents),Number(taskAction(user,'task.planning.approve')&&taskAction(user,'task.stage')),user.id,Number(user.canDocs),user.id,Number(user.policy?.scopes?.['vacation.read']!=='none'),user.id,user.id];
}
const categories=['all','tasks','messages','revisions','leave','documents','tests','events','other'];
const states={active:'archived=0',all:'1',unread:'archived=0 AND read_at IS NULL',read:'archived=0 AND read_at IS NOT NULL',history:'archived=1'};
function filters(category='all',state='active'){
 if(!categories.includes(category)||!Object.hasOwn(states,state))throw new RequestError(422,'Проверь фильтр уведомлений.');
 return {where:states[state]+(category==='all'?'':' AND category=?'),args:category==='all'?[]:[category]};
}
export async function notificationBadges(db,user){
 const notices=prepare(db,`${feed} SELECT count(*) AS n FROM personal_feed WHERE archived=0 AND read_at IS NULL`,...flags(user));
 const chat=user.canChat?prepare(db,`SELECT (
   SELECT count(*) FROM chat_messages c JOIN users u ON u.id=c.sender
   WHERE c.recipient=? AND c.sender<>? AND c.read_at IS NULL AND c.deleted_at IS NULL AND u.active=1 AND u.can_chat=1
 )+(
   SELECT count(*) FROM chat_group_members m JOIN chat_group_messages c ON c.group_id=m.group_id AND c.seq>m.last_read_seq
   WHERE m.employee_id=? AND c.sender_id<>? AND c.deleted_at IS NULL
 ) AS n`,user.id,user.id,user.id,user.id):null;
 const [notificationResult,chatResult]=await db.batch(chat?[notices,chat]:[notices]);
 return {unread:Number(notificationResult.results[0].n),chatUnread:chatResult?Number(chatResult.results[0].n):0};
}
export async function inbox(db,user,params){
 const category=params?.get('category')??'all',state=params?.get('state')??'active',limit=Number(params?.get('limit')??50),after=params?.get('after');
 if(!Number.isInteger(limit)||limit<1||limit>50)throw new RequestError(422,'Проверь размер страницы.');
 const f=filters(category,state);let cursor=[];
 if(after!==null&&after!==undefined){try{cursor=JSON.parse(after);if(!Array.isArray(cursor)||cursor.length!==2||!Number.isFinite(cursor[0])||typeof cursor[1]!=='string'||cursor[1].length>190)throw Error();}catch{throw new RequestError(422,'Проверь страницу уведомлений.');}}
 const bindings=flags(user);
 const [counts,rows]=await db.batch([prepare(db,`${feed} SELECT category,count(*) AS total,sum(CASE WHEN archived=0 AND read_at IS NULL THEN 1 ELSE 0 END) AS unread FROM personal_feed GROUP BY category`,...bindings),
 prepare(db,`${feed} SELECT key,title,destination,timestamp,label,category,archived,read_at,sort_time FROM personal_feed WHERE ${f.where}${cursor.length?' AND (sort_time<? OR (sort_time=? AND key>?))':''} ORDER BY sort_time DESC,key LIMIT ?`,...bindings,...f.args,...(cursor.length?[cursor[0],cursor[0],cursor[1]]:[]),limit+1)]);
 const page=rows.results.slice(0,limit),last=page.at(-1);
 return {items:page.map(({sort_time,...item})=>item),unread:counts.results.reduce((n,r)=>n+Number(r.unread||0),0),categories:Object.fromEntries(counts.results.map(r=>[r.category,{total:r.total,unread:r.unread}])),next:rows.results.length>limit?JSON.stringify([last.sort_time,last.key]):null};
}
export async function markInbox(db,user,input){
 if(input.all===true){const f=filters(input.category??'all','unread');await prepare(db,`${feed} INSERT INTO notification_reads(employee_id,notification_key,read_at) SELECT ?,key,? FROM personal_feed WHERE ${f.where} ON CONFLICT(employee_id,notification_key) DO NOTHING`,...flags(user),user.id,new Date().toISOString(),...f.args).run();return {ok:true};}
 const key=input.key;
 if(typeof key!=='string'||key.length>190||!key.trim())throw new RequestError(422,'Проверь уведомление.');
 const row=await prepare(db,`${feed} INSERT INTO notification_reads(employee_id,notification_key,read_at)
    SELECT ?,v.key,? FROM personal_feed v WHERE v.key=? LIMIT 1
    ON CONFLICT(employee_id,notification_key) DO NOTHING RETURNING notification_key`,...flags(user),user.id,new Date().toISOString(),key).first();
 if(!row&&!await prepare(db,`${feed} SELECT key FROM personal_feed WHERE key=?`,...flags(user),key).first())throw new RequestError(404,'Уведомление недоступно.');
 return {ok:true};
}
