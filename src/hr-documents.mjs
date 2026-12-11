import {RequestError} from './core/http.mjs';
import {objectRef,objectResponse,reserveFile} from './storage.mjs';
import {prepareDocument,prefillDocument,renderDocument} from './documents.mjs';
import {documentVacationDecision,documentVacationRequest,canApproveVacation,vacationApprovalScope} from './hr.mjs';
import {requireEmployee} from './access-policy.mjs';

const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
const id=()=>crypto.randomUUID();
const key=value=>{if(typeof value!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(value))throw new RequestError(422,'Некорректный идентификатор.');return value;};
const text=(value,max=500)=>{if(typeof value!=='string'||value.length>max||/[\u0000-\u0008\u000b-\u001f]/.test(value))throw new RequestError(422,'Проверь текст.');return value.trim();};
const access=u=>u.owner?{sql:'1',args:[]}:{sql:`(c.created_by=? OR c.employee_id=? OR c.current_holder=? OR EXISTS(SELECT 1 FROM hr_document_events x WHERE x.case_id=c.id AND x.recipient_id=?))`,args:[u.id,u.id,u.id,u.id]};
const recipientAccess=`(a.role_key IN('owner','administrator','deputy') OR EXISTS(SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.allowed=1 AND (p.permission_key='documents.use' OR p.permission_key LIKE 'acl:scope:documents.generate:%' AND p.permission_key<>'acl:scope:documents.generate:none' OR p.permission_key LIKE 'acl:scope:documents.print:%' AND p.permission_key<>'acl:scope:documents.print:none')))`;
const peopleQuery=`SELECT e.id,e.display_name name,e.department FROM employees e JOIN accounts a ON a.employee_id=e.id WHERE e.active=1 AND a.active=1 AND ${recipientAccess} ORDER BY e.display_name`;

async function getCase(db,u,caseId){
 if(!u.canDocs)throw new RequestError(403,'Документооборот недоступен.');
 const a=access(u),row=await q(db,`SELECT c.*,e.display_name employee_name,e.department,h.display_name holder_name,a.display_name creator_name,t.title template_title,t.fields_json template_fields,t.layout_json,t.docx,t.pdf_base,t.body_text FROM hr_document_cases c JOIN employees e ON e.id=c.employee_id LEFT JOIN employees h ON h.id=c.current_holder LEFT JOIN employees a ON a.id=c.created_by LEFT JOIN document_templates t ON t.id=c.template_id WHERE c.id=? AND ${a.sql}`,key(caseId),...a.args).first();
 if(!row)throw new RequestError(404,'Документ недоступен.');return row;
}
function requireVersion(input,c){if(!Number.isSafeInteger(input.version)||input.version!==c.version)throw new RequestError(409,'Документ уже изменился. Обнови карточку.');}
function canHandle(u,c){return u.owner||c.current_holder===u.id||c.created_by===u.id;}
async function canApproveDocument(db,u,c){
 if(u.owner)return true;
 if(c.current_holder!==u.id)return false;
 if(!['transfer','vacation','dayoff'].includes(c.kind))return true;
 if(!canApproveVacation(u)||c.employee_id===u.id)return false;
 const scope=vacationApprovalScope(u,'id');
 return !!await q(db,`SELECT 1 FROM employees WHERE id=? AND ${scope.sql}`,c.employee_id,...scope.args).first();
}

export async function documentCases(db,u){
 if(!u.canDocs)throw new RequestError(403,'Документооборот недоступен.');const a=access(u);
 const [rows,people]=await db.batch([
  q(db,`SELECT c.id,c.title,c.kind,c.status,c.employee_id,c.vacation_id,c.year,c.created_by,c.current_holder,c.checked_at,c.version,c.created_at,c.updated_at,e.display_name employee_name,e.department,h.display_name holder_name,(SELECT count(*) FROM hr_document_versions v WHERE v.case_id=c.id) files FROM hr_document_cases c JOIN employees e ON e.id=c.employee_id LEFT JOIN employees h ON h.id=c.current_holder WHERE ${a.sql} ORDER BY CASE WHEN c.current_holder=? AND c.status IN('review','rejected') THEN 0 ELSE 1 END,c.updated_at DESC LIMIT 500`,...a.args,u.id),
  q(db,peopleQuery)
 ]);
 const documents=rows.results;return {documents,people:people.results,counts:{incoming:documents.filter(x=>x.current_holder===u.id&&x.status!=='archived'&&(x.created_by!==u.id||x.status==='rejected')).length,outgoing:documents.filter(x=>x.created_by===u.id&&x.current_holder!==u.id&&x.status!=='archived').length,unchecked:documents.filter(x=>!x.checked_at&&x.status!=='archived'&&x.files>0).length,checked:documents.filter(x=>!!x.checked_at&&x.status!=='archived').length,archived:documents.filter(x=>x.status==='archived').length}};
}

export async function createDocumentCase(db,u,input){
 if(!u.canDocs)throw new RequestError(403,'Документооборот недоступен.');
 const templateId=key(input.templateId),doc=await q(db,'SELECT * FROM document_templates WHERE id=? AND active=1',templateId).first();if(!doc)throw new RequestError(404,'Шаблон не найден.');
 const employeeId=key(input.employeeId||u.id);await requireEmployee(db,u,'documents.generate',employeeId);
 if(!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields))throw new RequestError(422,'Проверь поля документа.');
 const kind=doc.kind;let fields=input.fields,vacationId=null,sourceVacationId=null,year=Number(input.year)||null;
 if(['vacation','transfer'].includes(kind)){
  const pre=await prefillDocument(db,u,{employeeId,kind,vacationId:input.vacationId,year});fields={...pre.fields,...fields};sourceVacationId=pre.vacation?.id||null;year=Number(input.year)||pre.year;
  if(!sourceVacationId)throw new RequestError(422,'Сначала добавь согласованный отпуск в годовой табель.');
 }
 const {raw}=await prepareDocument(db,u,doc,employeeId,fields),caseId='hrdoc_'+id(),now=Date.now(),statements=[];
 if(year!==null&&(!Number.isInteger(year)||year<2000||year>2100))throw new RequestError(422,'Проверь год.');
 if(kind==='transfer'){
  const request=documentVacationRequest(db,u,{employeeId,starts:raw['НОВАЯ_ДАТА_С'],ends:raw['НОВАЯ_ДАТА_ПО'],sourceId:sourceVacationId,reason:raw['ОСНОВАНИЕ']||'Перенос по документу'});vacationId=request.id;statements.push(request.statement);year=Number(raw['НОВАЯ_ДАТА_С'].slice(0,4));
 }else if(sourceVacationId){key(sourceVacationId);vacationId=sourceVacationId;}
 statements.push(q(db,`INSERT INTO hr_document_cases(id,template_id,employee_id,vacation_id,year,title,kind,fields_json,status,created_by,current_holder,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,'draft',?,?,?,?)`,caseId,templateId,employeeId,vacationId,year,doc.title,kind,JSON.stringify(raw),u.id,u.id,now,now),q(db,'INSERT INTO hr_document_events VALUES(?,?,?,?,?,?,?)',id(),caseId,u.id,null,'created','Документ подготовлен по шаблону',now));
 await db.batch(statements);return {id:caseId,vacationId};
}

export async function documentCaseDetails(db,u,caseId){
 const c=await getCase(db,u,caseId);
 const [versions,comments,events,people]=await db.batch([
  q(db,'SELECT v.id,v.ordinal,v.filename,v.mime,v.created_at,v.uploaded_by,e.display_name uploader FROM hr_document_versions v JOIN employees e ON e.id=v.uploaded_by WHERE v.case_id=? ORDER BY v.ordinal DESC',c.id),
  q(db,'SELECT m.id,m.body,m.created_at,m.actor_id,e.display_name actor_name FROM hr_document_comments m JOIN employees e ON e.id=m.actor_id WHERE m.case_id=? ORDER BY m.created_at DESC',c.id),
  q(db,'SELECT x.id,x.action,x.body,x.created_at,x.actor_id,x.recipient_id,e.display_name actor_name,r.display_name recipient_name FROM hr_document_events x LEFT JOIN employees e ON e.id=x.actor_id LEFT JOIN employees r ON r.id=x.recipient_id WHERE x.case_id=? ORDER BY x.created_at DESC',c.id),
  q(db,peopleQuery)
 ]);
 const {template_fields,layout_json,docx,pdf_base,body_text,...document}=c;
 return {document:{...document,fields:JSON.parse(c.fields_json),canHandle:canHandle(u,c),canDecide:u.owner||c.current_holder===u.id,canApprove:await canApproveDocument(db,u,c)},versions:versions.results,comments:comments.results,events:events.results,people:people.results};
}

export async function printDocumentCase(db,u,caseId,format){
 if(!['pdf','docx'].includes(format))throw new RequestError(422,'Выбери PDF или DOCX.');const c=await getCase(db,u,caseId);
 await requireEmployee(db,u,format==='pdf'?'documents.print':'documents.generate',c.employee_id);
 const doc={id:c.template_id,title:c.title,kind:c.kind,fields_json:c.template_fields,layout_json:c.layout_json,docx:c.docx,pdf_base:c.pdf_base,body_text:c.body_text};
 const {resolved,person}=await prepareDocument(db,u,doc,c.employee_id,JSON.parse(c.fields_json)),result=await renderDocument(db,doc,resolved,format);
 const filename=(c.title+' — '+person.display_name).replace(/[\\/:*?"<>|\r\n]+/g,' ').slice(0,145)+'.'+format;
 return new Response(result,{headers:{'content-type':format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','content-disposition':(format==='pdf'?'inline':'attachment')+"; filename*=UTF-8''"+encodeURIComponent(filename),'cache-control':'private, no-store','x-content-type-options':'nosniff','content-security-policy':"sandbox; default-src 'none'"}});
}

async function imagePdf(bytes,mime){
 try{const {PDFDocument}=await import('pdf-lib'),pdf=await PDFDocument.create(),image=mime==='image/png'?await pdf.embedPng(bytes):await pdf.embedJpg(bytes);const width=595.28,height=841.89,margin=18,scale=Math.min((width-margin*2)/image.width,(height-margin*2)/image.height),w=image.width*scale,h=image.height*scale,page=pdf.addPage([width,height]);page.drawImage(image,{x:(width-w)/2,y:(height-h)/2,width:w,height:h});return pdf.save();}catch{throw new RequestError(422,'Изображение скана повреждено. Сделай снимок ещё раз.');}
}
export async function addDocumentScan(db,u,caseId,input,bucket){
 const c=await getCase(db,u,caseId);if(!canHandle(u,c))throw new RequestError(403,'Скан добавляет текущий участник или автор.');if(c.status==='archived')throw new RequestError(409,'Документ в архиве.');
 const source=await objectRef(db,u,input.objectId,'document');if(!['application/pdf','image/jpeg','image/png'].includes(source.mime))throw new RequestError(422,'Для скана нужен PDF, JPEG или PNG.');if(!bucket)throw new RequestError(503,'Файловое хранилище не подключено.');
 const previous=await q(db,'SELECT id,ordinal FROM hr_document_versions WHERE case_id=? AND uploaded_by=? AND (object_id=? OR source_object_id=?)',c.id,u.id,source.id,source.id).first();if(previous)return {...previous,version:c.version};requireVersion(input,c);
 let objectId=source.id,filename=source.filename,mime=source.mime,sourceId=null;
 if(source.mime!=='application/pdf'){
  const object=await bucket.get(source.id);if(!object||typeof object.arrayBuffer!=='function')throw new RequestError(404,'Исходный скан не найден.');const bytes=await imagePdf(new Uint8Array(await object.arrayBuffer()),source.mime),saved=await reserveFile(db,bucket,u,'document',c.title+' — скан.pdf',bytes);objectId=saved.id;sourceId=source.id;filename=saved.name;mime='application/pdf';
 }
 const versionId='hrv_'+id(),now=Date.now(),next=c.version+1,ordinalId=id();
 await db.batch([
  q(db,`UPDATE hr_document_cases SET version=?,updated_at=?,status=CASE WHEN status IN('checked','approved','signed') THEN 'review' ELSE status END,checked_at=NULL,checked_by=NULL WHERE id=? AND version=?`,next,now,c.id,c.version),
  q(db,`INSERT INTO hr_document_versions(id,case_id,ordinal,object_id,source_object_id,filename,mime,uploaded_by,created_at) SELECT ?,?,(SELECT coalesce(max(ordinal),0)+1 FROM hr_document_versions WHERE case_id=?),?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM hr_document_cases WHERE id=? AND version=?)`,versionId,c.id,c.id,objectId,sourceId,filename,mime,u.id,now,c.id,next),
  q(db,`INSERT INTO hr_document_events(id,case_id,actor_id,recipient_id,action,body,created_at) SELECT ?,?,?,NULL,'scan',?,? WHERE EXISTS(SELECT 1 FROM hr_document_versions WHERE id=?)`,ordinalId,c.id,u.id,'Добавлена новая версия скана',now,versionId)
 ]);
 const saved=await q(db,'SELECT ordinal FROM hr_document_versions WHERE id=?',versionId).first();if(!saved)throw new RequestError(409,'Документ изменился. Обнови карточку.');return {id:versionId,version:next,ordinal:saved.ordinal};
}

export async function documentVersion(db,u,caseId,versionId,bucket){
 const c=await getCase(db,u,caseId),row=await q(db,'SELECT v.object_id,v.filename,v.mime FROM hr_document_versions v WHERE v.id=? AND v.case_id=?',key(versionId),c.id).first();if(!row)throw new RequestError(404,'Версия не найдена.');return objectResponse(bucket,row.object_id,row.filename,row.mime,true);
}

export async function sendDocumentCase(db,u,caseId,input){
 const c=await getCase(db,u,caseId);if(!canHandle(u,c))throw new RequestError(403,'Передача доступна текущему участнику или автору.');if(c.status==='archived')throw new RequestError(409,'Документ в архиве.');requireVersion(input,c);
 const recipient=key(input.recipientId);if(recipient===u.id)throw new RequestError(422,'Выбери другого получателя.');if(!await q(db,`SELECT e.id FROM employees e JOIN accounts a ON a.employee_id=e.id WHERE e.id=? AND e.active=1 AND a.active=1 AND ${recipientAccess}`,recipient).first())throw new RequestError(422,'Получатель недоступен или у него нет доступа к документам.');
 if(!await q(db,'SELECT id FROM hr_document_versions WHERE case_id=? LIMIT 1',c.id).first())throw new RequestError(422,'Сначала добавь подписанный скан или PDF.');
 const now=Date.now(),status=c.status==='signed'?'signed':'review',note=text(input.note||'',500),eventId=id();
 await db.batch([
  q(db,`UPDATE hr_document_cases SET current_holder=?,status=?,version=version+1,updated_at=? WHERE id=? AND version=?`,recipient,status,now,c.id,c.version),
  q(db,`INSERT INTO hr_document_events SELECT ?,?,?,?,'sent',?,? WHERE EXISTS(SELECT 1 FROM hr_document_cases WHERE id=? AND version=?)`,eventId,c.id,u.id,recipient,note,now,c.id,c.version+1),
  q(db,`INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created,target_path) SELECT ?,?,'notification',?,? WHERE EXISTS(SELECT 1 FROM hr_document_events WHERE id=?)`,'hrdoc:'+c.id+':'+recipient+':'+now,recipient,now,'/#paperwork/'+c.id,eventId)
 ]);
 const changed=await q(db,'SELECT version FROM hr_document_cases WHERE id=? AND version=?',c.id,c.version+1).first();if(!changed)throw new RequestError(409,'Документ изменился. Обнови карточку.');return {version:changed.version};
}

export async function documentCaseAction(db,u,caseId,input){
 const c=await getCase(db,u,caseId);if(!u.owner&&c.current_holder!==u.id)throw new RequestError(403,'Действие доступно текущему получателю.');requireVersion(input,c);
 const action=input.action;if(!['check','approve','sign','reject','archive'].includes(action))throw new RequestError(422,'Неизвестное действие.');if(c.status==='archived')throw new RequestError(409,'Документ уже в архиве.');
 if(action==='archive'&&!u.owner&&c.created_by!==u.id)throw new RequestError(403,'Архивирует автор или владелец.');
 if(action!=='archive'&&c.current_holder!==u.id&&!u.owner)throw new RequestError(403,'Действие доступно текущему получателю.');
 if(action!=='archive'&&!await q(db,'SELECT id FROM hr_document_versions WHERE case_id=? LIMIT 1',c.id).first())throw new RequestError(422,'Сначала добавь подписанный скан или PDF.');
 if(!u.owner&&['draft','rejected'].includes(c.status)&&c.current_holder===c.created_by&&action!=='archive')throw new RequestError(409,'Сначала исправь скан и передай документ на проверку.');
 if(['approve','sign','reject'].includes(action)&&!await canApproveDocument(db,u,c))throw new RequestError(403,'Решение по документу принимает руководитель с правом согласования для этого сотрудника.');
 if(action==='approve'&&c.status==='approved'||action==='sign'&&c.status==='signed')return {version:c.version};
 const now=Date.now();let status=c.status,checkedBy=c.checked_by,checkedAt=c.checked_at,holder=c.current_holder,archivedAt=c.archived_at;
 if(action==='check'){status='checked';checkedBy=u.id;checkedAt=now;}
 if(action==='approve'){status='approved';checkedBy=u.id;checkedAt=checkedAt||now;}
 if(action==='sign'){status='signed';checkedBy=u.id;checkedAt=checkedAt||now;}
 if(action==='reject'){status='rejected';holder=c.created_by;}
 if(action==='archive'){status='archived';archivedAt=now;}
 const recipient=action==='check'?null:(c.created_by!==u.id?c.created_by:c.employee_id!==u.id?c.employee_id:null),note=text(input.note||'',500),label={check:'Документ проверен',approve:'Документ согласован',sign:'Документ подписан',reject:'В документе отказано',archive:'Документ перемещён в архив'}[action],eventId=id(),statements=[];
 if(c.kind==='transfer'&&c.vacation_id&&['approve','sign','reject'].includes(action)){
  const vacation=await q(db,'SELECT status FROM vacations WHERE id=?',c.vacation_id).first();
  if(vacation?.status==='requested'){
   statements.push(documentVacationDecision(db,u,c.vacation_id,{status:action==='reject'?'declined':'approved',note:note||label},{caseId:c.id,version:c.version}));
  }else if(action!=='reject'&&vacation?.status!=='approved')throw new RequestError(409,'Связанный перенос отпуска уже не ожидает согласования.');
 }
 statements.push(q(db,`UPDATE hr_document_cases SET status=?,checked_by=?,checked_at=?,current_holder=?,archived_at=?,version=version+1,updated_at=? WHERE id=? AND version=? AND (?<>'approve' AND ?<>'sign' OR vacation_id IS NULL OR EXISTS(SELECT 1 FROM vacations v WHERE v.id=vacation_id AND v.status='approved'))`,status,checkedBy,checkedAt,holder,archivedAt,now,c.id,c.version,action,action));
 statements.push(q(db,`INSERT INTO hr_document_events SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM hr_document_cases WHERE id=? AND version=?)`,eventId,c.id,u.id,recipient,action,note,now,c.id,c.version+1));
 if(recipient)statements.push(q(db,`INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created,target_path) SELECT ?,?,'notification',?,? WHERE EXISTS(SELECT 1 FROM hr_document_events WHERE id=?)`,'hrdoc:'+c.id+':'+recipient+':'+now,recipient,now,'/#paperwork/'+c.id,eventId));
 await db.batch(statements);const changed=await q(db,'SELECT version FROM hr_document_cases WHERE id=? AND version=?',c.id,c.version+1).first();if(!changed)throw new RequestError(409,'Документ или связанный отпуск изменился. Повтори действие после обновления.');return {version:changed.version};
}

export async function commentDocumentCase(db,u,caseId,input){
 const c=await getCase(db,u,caseId);if(c.status==='archived')throw new RequestError(409,'Архивный документ доступен только для просмотра.');const body=text(input.body,2000);if(!body)throw new RequestError(422,'Напиши комментарий.');const now=Date.now(),commentId='hrc_'+id();
 await db.batch([q(db,'INSERT INTO hr_document_comments VALUES(?,?,?,?,?)',commentId,c.id,u.id,body,now),q(db,'INSERT INTO hr_document_events VALUES(?,?,?,?,?,?,?)',id(),c.id,u.id,null,'comment',body,now),q(db,'UPDATE hr_document_cases SET updated_at=? WHERE id=?',now,c.id)]);return {id:commentId};
}
