import {documentScope,documentScopeArgs} from './document-access.mjs';
import {enabled, feature, employeeScope} from './access-policy.mjs';
import {visibleTasks} from './corporate.mjs';
import {RequestError} from './core/http.mjs';
// SQLite LIKE/lower fold ASCII only. GLOB character classes support Cyrillic
// case-insensitive substring matching without treating user wildcards as syntax.
export function searchPattern(raw){return '*'+Array.from(raw.trim().normalize('NFC'), c=>{
 if(c==='*')return '[*]';if(c==='?')return '[?]';if(c==='[')return '[[]';if(c===']')return '[]]';
 if(/[её]/iu.test(c))return '[еЕёЁ]';const a=c.toLocaleLowerCase('ru'),b=c.toLocaleUpperCase('ru');return a!==b&&a.length===1&&b.length===1?'['+a+b+']':c;
}).join('')+'*';}
export async function globalSearch(db,u,params){
 const text=(params.get('q')||'').trim(),offset=Number(params.get('offset')||0);if(!text)return {items:[],more:false};
 if(text.length>120||!Number.isSafeInteger(offset)||offset<0)throw new RequestError(422,'Некорректный запрос поиска.');
 const parts=[],pattern=searchPattern(text);
 const add=(type,id,label,from,where,values,fields,detail="''")=>{parts.push({type,sql:`SELECT '${type}' AS type,${id} AS id,${label} AS label,${detail} AS detail FROM ${from} WHERE (${where}) AND (${fields.map(f=>`coalesce(${f},'') GLOB ?`).join(' OR ')})`,args:[...values,...fields.map(()=>pattern)]});};
 const scope=employeeScope(u,'directory.read','e.id');
 if(enabled(u,'directory.read')){
  add('employee','e.id','e.display_name','employees e LEFT JOIN employee_personnel p ON p.employee_id=e.id',scope.sql,scope.args,['e.display_name','p.surname','p.first_name','p.patronymic',"coalesce(p.surname,'')||' '||coalesce(p.first_name,'')||' '||coalesce(p.patronymic,'')",'p.position_title','e.department'],'e.department');
  add('department','d.id','d.name','departments d',u.owner?'1':`EXISTS(SELECT 1 FROM employees e WHERE e.department_id=d.id AND ${scope.sql})`,u.owner?[]:scope.args,['d.name']);
 }
 const wh=JSON.stringify(u.role==='manager'?u.revisionWarehouses||[]:[]);
 add('revision','r.id','r.name','revisions r',`NOT EXISTS(SELECT 1 FROM revision_registry z WHERE z.revision_id=r.id AND z.visibility='trashed') AND (?=1 OR r.warehouse IN (SELECT value FROM json_each(?)) OR (r.state<>'draft' AND (EXISTS(SELECT 1 FROM sections s WHERE s.revision_id=r.id AND (s.worker_1=? OR s.worker_2=? OR (?=1 AND s.checker_id=? AND s.stage<>'count'))) OR EXISTS(SELECT 1 FROM revision_preparation p,json_each(p.roster) m WHERE p.revision_id=r.id AND m.value=?)))) AND (r.state='closed' OR NOT EXISTS(SELECT 1 FROM revision_registry z WHERE z.revision_id=r.id AND z.visibility='archived') OR ?=1 OR r.warehouse IN (SELECT value FROM json_each(?)))`,[+(u.role==='admin'),wh,u.id,u.id,+!!u.canCheckRevisions,u.id,u.id,+(u.role==='admin'),wh],['r.name','r.warehouse'],'r.warehouse');
 if(u.canTasks){const v=visibleTasks(u);
  add('task','id','title','company_tasks',v.condition,v.bindings,['title','description'],'status');
  add('project','p.id','p.title','task_projects p',u.owner?'p.active=1':`p.active=1 AND (EXISTS(SELECT 1 FROM task_project_members m WHERE m.project_id=p.id AND m.employee_id=?) OR EXISTS(SELECT 1 FROM company_tasks WHERE project_id=p.id AND ${v.condition}))`,u.owner?[]:[u.id,...v.bindings],['p.title','p.description']);
  add('flow','f.id','f.title','task_flows f',u.owner?'f.active=1':`f.active=1 AND (f.manager_id=? OR EXISTS(SELECT 1 FROM task_project_members m WHERE m.project_id=f.project_id AND m.employee_id=?) OR EXISTS(SELECT 1 FROM company_tasks WHERE flow_id=f.id AND ${v.condition}))`,u.owner?[]:[u.id,u.id,...v.bindings],['f.title','f.description']);
  add('template','id','title','task_templates','active=1 AND (?=1 OR creator_id=?)',[+!!u.owner,u.id],['title','description']);
 }
 if(feature(u,'library.read'))add('document','d.id','d.title','admin_documents d',documentScope,documentScopeArgs(u),['d.title','d.filename'],'d.filename');
 if(u.canDocs)add('documentTemplate','id','title','document_templates','active=1',[],['title']);
 if(u.canEvents)add('event','id','title','company_events','(?=1 OR active=1)',[+!!u.owner],['title','description'],'starts');
 if(u.canChat){
  add('peer','id','name','users','active=1 AND can_chat=1 AND id<>?',[u.id],['name']);
  add('group','g.id','g.title','chat_groups g JOIN chat_group_members m ON m.group_id=g.id','m.employee_id=?',[u.id],['g.title']);
  add('directMessage',`CASE WHEN m.sender=? THEN m.recipient ELSE m.sender END`,'substr(m.text,1,200)','chat_messages m JOIN users p ON p.id=CASE WHEN m.sender=? THEN m.recipient ELSE m.sender END','m.deleted_at IS NULL AND (m.sender=? OR m.recipient=?) AND p.active=1 AND p.can_chat=1',[u.id,u.id,u.id,u.id],['m.text'],'p.name');
  add('groupMessage','g.id','substr(m.content,1,200)','chat_group_messages m JOIN chat_groups g ON g.id=m.group_id JOIN chat_group_members a ON a.group_id=g.id','a.employee_id=? AND m.deleted_at IS NULL',[u.id],['m.content'],'g.title');
 }
 if(u.canQuiz)add('quiz','j.id',"json_extract(j.test,'$.title')",'quiz_jobs j','j.employee=?',[u.id],["json_extract(j.test,'$.title')"]);
 // Small, independently executable groups. A failed category no longer hides
 // all other results. Fixed type order makes offset paging deterministic.
 const ordered=parts.sort((a,b)=>a.type<b.type?-1:a.type>b.type?1:0),groups=[];
 for(let i=0;i<ordered.length;i+=4)groups.push(ordered.slice(i,i+4));
 return searchGroups(db,groups,offset);
}

async function searchGroups(db,groups,offset){
 const limit=61,order=' ORDER BY type,label COLLATE NOCASE,id',failed=new Set();
 const statement=(group,count,skip=0,take=limit)=>{
  const union=group.map(p=>p.sql).join(' UNION ALL '),args=group.flatMap(p=>p.args);
  return db.prepare(count?`SELECT count(*) AS n FROM (${union})`:`SELECT * FROM (${union})${order} LIMIT ? OFFSET ?`).bind(...args,...(count?[]:[take,skip]));
 };
 async function read(group,count,skip=0,take=limit){
  try{const r=await statement(group,count,skip,take).all();return count?Number(r.results[0]?.n||0):r.results;}
  catch(e){
   if(group.length===1){failed.add(group[0].type);console.warn('CACTUS search category unavailable',group[0].type,e?.name||'Error');return count?0:[];}
   const mid=Math.ceil(group.length/2),left=group.slice(0,mid),right=group.slice(mid);
   if(count){const n=await Promise.all([read(left,true),read(right,true)]);return n[0]+n[1];}
   const n=skip?await read(left,true):0;
   const a=skip&&skip>=n?[]:await read(left,false,skip,take);
   const b=a.length>=take?[]:await read(right,false,skip?Math.max(0,skip-n):0,take-a.length);
   return a.concat(b);
  }
 }
 let items=[];
 if(offset===0){
  // Fetch only a bounded page per group, ordered by type; no whole-table payload.
  const pages=await Promise.all(groups.map(g=>read(g,false)));items=pages.flat().slice(0,limit);
 }else{
  const sizes=await Promise.all(groups.map(g=>read(g,true)));let skip=offset;
  for(let i=0;i<groups.length&&items.length<limit;i++){
   if(skip>=sizes[i]){skip-=sizes[i];continue;}
   items.push(...await read(groups[i],false,skip,limit-items.length));skip=0;
  }
 }
 if(failed.size===groups.reduce((n,g)=>n+g.length,0))throw new RequestError(503,'Поиск временно недоступен.');
 return {items:items.slice(0,60),more:!failed.size&&items.length>60,...(failed.size?{partial:true}:{})};
}
