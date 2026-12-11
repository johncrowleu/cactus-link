import {taskKeys} from './task-access.mjs';
// Detailed individual permissions. Stored as normalized entries in permission_overrides,
// so existing installations and account deletion do not require a database migration.
import {RequestError} from './core/http.mjs';
export const transportKeys=['transport.edit','transport.add','transport.report'];
const transportDefaults=role=>({'transport.edit':['owner','administrator'].includes(role)?'all':['manager','deputy'].includes(role)?'department':'none','transport.add':['owner','administrator'].includes(role)?'all':role==='manager'?'department':'none','transport.report':['owner','administrator'].includes(role)?'all':role==='manager'?'department':'none'});
export const scopedKeys=[...transportKeys,'salary.read','time.read','time.write','vacation.read','summary.read','payroll.manage','directory.read','documents.generate','documents.print','tasks.scope','payments.read','payments.write','accountable.read','accountable.write','access.manage','accounts.manage','quiz.manage','vacation.approve'];
export const switchKeys=['library.read','reports.read'];
const modes=new Set(['none','self','department','selected','all','managed']);
const prefix='acl:';
// leader is an internal SQL expression, never request data.
export const managedDepartmentIdsSql=leader=>`
 WITH RECURSIVE managed(id) AS (
  SELECT id FROM departments WHERE active=1 AND leader_id=${leader}
  UNION SELECT d.id FROM departments d JOIN managed m ON d.parent_id=m.id WHERE d.active=1
 )
 SELECT id FROM managed`;
const defaults=(role,grants=[])=>{
 const admin=role==='administrator'||role==='owner', deputy=role==='deputy', own=admin?'all':deputy?'department':'self', docs=admin?'all':deputy||grants.includes('documents.use')?'self':'none';
 return {scopes:{...transportDefaults(role),'salary.read':own,'time.read':own,'time.write':admin?'all':'none','vacation.read':own,'summary.read':own,'payroll.manage':admin?'all':'none','directory.read':admin?'all':deputy?'department':'none','documents.generate':docs,'documents.print':docs,'tasks.scope':admin?'all':deputy?'department':'self','payments.read':admin?'all':'none','payments.write':admin?'all':'none','accountable.read':admin?'all':deputy||role==='manager'||grants.includes('revision.manage')?'self':'none','accountable.write':admin?'all':deputy||role==='manager'||grants.includes('revision.manage')?'self':'none'},switches:{'library.read':true,'reports.read':true},departments:[],departmentScopes:{}};
};
export function readPolicy(role,grants,entries=[]){
 const base=defaults(role,grants); for(const k of scopedKeys)base.scopes[k]??='none';const actions=entries.includes('acl:tasks:v2')?Object.fromEntries(taskKeys.map(k=>[k,entries.includes('acl:action:'+k)])):null;if(!entries.includes('acl:v1'))return {...base,actions,custom:false};
 if(role==='owner')return {...base,custom:true};
 if(role==='administrator'){for(const entry of entries){const [,type,k,v]=entry.split(':');if(type==='scope'&&transportKeys.includes(k)&&modes.has(v))base.scopes[k]=v;if(type==='dept'&&transportKeys.includes(k)&&/^[-\w]{1,128}$/.test(v||''))(base.departmentScopes[k]??=[]).push(v);}return {...base,custom:true};}
 const scopes=Object.fromEntries(scopedKeys.map(key=>[key,transportDefaults(role)[key]||'none'])),switches=Object.fromEntries(switchKeys.map(k=>[k,false])),departments=[],departmentScopes={};
 for(const entry of entries){const [,type,k,v]=entry.split(':');if(type==='scope'&&scopedKeys.includes(k)&&modes.has(v))scopes[k]=v;if(type==='switch'&&switchKeys.includes(k))switches[k]=true;if(type==='dept'){if(scopedKeys.includes(k)&&/^[-\w]{1,128}$/.test(v||''))(departmentScopes[k]??=[]).push(v);else if(!v&&/^[-\w]{1,128}$/.test(k||''))departments.push(k);}}
 for(const key of scopedKeys)if(scopes[key]==='selected')departmentScopes[key]=[...new Set(departmentScopes[key]||departments)];
 return {scopes,switches,actions,departments:[...new Set([...departments,...Object.values(departmentScopes).flat()])],departmentScopes,custom:true,delegated:entries.includes('acl:delegation:v1'),partial:entries.includes('acl:partial:v1'),overrides:entries.filter(e=>e.startsWith('acl:override:')).map(e=>e.slice('acl:override:'.length))};
}
export async function encodePolicy(db,input){
 const reject=()=>{throw new RequestError(422,'Проверь индивидуальные права и выбранные отделы.');};
 const validList=xs=>Array.isArray(xs)&&xs.length<=250&&xs.every(x=>typeof x==='string'&&/^[-\w]{1,128}$/.test(x));
 if(!input||typeof input!=='object'||!input.scopes||!input.switches||(!input.departmentScopes&&!validList(input.departments)))reject();
 const departmentScopes=input.departmentScopes||Object.fromEntries(scopedKeys.filter(k=>input.scopes[k]==='selected').map(k=>[k,input.departments]));
 if(typeof departmentScopes!=='object'||Object.entries(departmentScopes).some(([k,v])=>!scopedKeys.includes(k)||!validList(v)))reject();
 const departments=[...new Set(Object.values(departmentScopes).flat())];if(departments.length>250)reject();
 if(Object.keys(input.scopes).some(k=>!scopedKeys.includes(k))||Object.keys(input.switches).some(k=>!switchKeys.includes(k)))reject();
 const priorKeys=['payments.read','payments.write','accountable.read','accountable.write','access.manage','accounts.manage','quiz.manage','vacation.approve']; input={...input,scopes:{...Object.fromEntries(priorKeys.map(k=>[k,'none'])),...input.scopes}};
 const keys=scopedKeys.filter(k=>!transportKeys.includes(k)||Object.hasOwn(input.scopes,k));
 if(keys.some(k=>!modes.has(input.scopes[k]))||switchKeys.some(k=>typeof input.switches[k]!=='boolean'))reject();
 if(scopedKeys.some(k=>input.scopes[k]==='selected'&&!departmentScopes[k]?.length))reject();
 if(departments.length&&await db.prepare(`SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM departments d WHERE d.id=j.value AND d.active=1) LIMIT 1`).bind(JSON.stringify(departments)).first())reject();
 if(input.actions!=null&&(!input.actions||Object.keys(input.actions).some(k=>!taskKeys.includes(k))||Object.values(input.actions).some(v=>typeof v!=='boolean')))reject();
 return ['acl:v1','acl:delegation:v1',...(input.actions==null?[]:['acl:tasks:v2',...taskKeys.filter(k=>input.actions[k]).map(k=>'acl:action:'+k)]),...keys.map(k=>`acl:scope:${k}:${input.scopes[k]}`),...switchKeys.filter(k=>input.switches[k]).map(k=>`acl:switch:${k}`),...scopedKeys.filter(k=>input.scopes[k]==='selected').flatMap(k=>[...new Set(departmentScopes[k])].map(d=>`acl:dept:${k}:${d}`))];
}
// Effective policy for real authenticated principals. Department IDs are resolved by the DB,
// never by a client request or a stale individual override.
export function enforceCompanyPolicy(role,stored,managedDepartments=[],ownDepartment=null){
 const admin=['owner','administrator'].includes(role),manager=role==='manager',deputy=role==='deputy';
 const scopes={...stored.scopes}, switches={...stored.switches}, departmentScopes={};
 const managerial=['salary.read','time.read','time.write','vacation.read','summary.read','payroll.manage','directory.read','documents.generate','documents.print','payments.read','accountable.read','accountable.write','access.manage','accounts.manage','quiz.manage','vacation.approve',...transportKeys];
 const departments=[...new Set(managedDepartments.filter(Boolean))];
 if(admin){for(const key of scopedKeys)scopes[key]='all';return {...stored,scopes,switches:{'library.read':true,'reports.read':true},actions:null,departmentScopes:{},departments:[],custom:false};}
 const resolveManaged=p=>{for(const k of scopedKeys)if(p.scopes[k]==='managed'){p.scopes[k]=manager&&departments.length?'selected':'none';if(p.scopes[k]==='selected')p.departmentScopes[k]=departments;else delete p.departmentScopes[k];}p.departments=[...new Set(Object.values(p.departmentScopes).flat())];return p;};
 if(stored.delegated&&!stored.partial){return resolveManaged({...stored,scopes,switches,departmentScopes:{...stored.departmentScopes},custom:true});}
 const merge=base=>{if(!stored.delegated||!stored.partial)return base;const keys=new Set(stored.overrides||[]);for(const k of scopedKeys)if(keys.has(k)){base.scopes[k]=stored.scopes[k];delete base.departmentScopes[k];if(stored.scopes[k]==='selected')base.departmentScopes[k]=stored.departmentScopes[k]||[];}for(const k of switchKeys)if(keys.has(k))base.switches[k]=stored.switches[k];if(keys.has('actions'))base.actions=stored.actions;base.departments=[...new Set(Object.values(base.departmentScopes).flat())];return resolveManaged(base);};
 if(manager){for(const key of managerial){scopes[key]=departments.length?'selected':(['salary.read','time.read','vacation.read','summary.read','documents.generate','documents.print'].includes(key)?'self':'none');if(departments.length)departmentScopes[key]=departments;}scopes['payments.write']='none';scopes['tasks.scope']=departments.length?'selected':'self';departmentScopes['tasks.scope']=departments;return merge({...stored,scopes,switches:{'library.read':true,'reports.read':departments.length>0},actions:Object.fromEntries(taskKeys.map(k=>[k,true])),departmentScopes,departments,custom:true});}
 for(const key of scopedKeys)scopes[key]='none';
 for(const key of ['salary.read','time.read','vacation.read','summary.read'])scopes[key]='self';
 // The senior can submit leave requests for colleagues, never approve or edit their time/pay.
 if(deputy&&ownDepartment){scopes['vacation.read']='selected';departmentScopes['vacation.read']=[ownDepartment];}
 for(const key of ['documents.generate','documents.print'])if(stored.scopes[key]!=='none'){scopes[key]=deputy&&ownDepartment?'selected':'self';if(deputy&&ownDepartment)departmentScopes[key]=[ownDepartment];}
 scopes['tasks.scope']='all';
 // Operational transport grants remain independent of financial/HR authority.
 for(const key of transportKeys){scopes[key]=stored.scopes[key]||'none';if(scopes[key]==='selected')departmentScopes[key]=stored.departmentScopes?.[key]||stored.departments||[];}
 return merge({...stored,scopes,switches:{'library.read':!!stored.switches['library.read'],'reports.read':false},actions:stored.actions,departments:[],departmentScopes,custom:false});
}
// A position's module default must not veto an individually delegated scoped grant.
// An explicit personal module denial remains a hard stop, including for inherited scopes.
export function applyModuleScopePolicy(role,policy,entries=[]){
 if(['owner','administrator'].includes(role))return policy;
 const scopes={...policy.scopes},departmentScopes={...policy.departmentScopes};
 for(const [module,keys] of [['quiz.manage',['quiz.manage']],['documents.use',['documents.generate','documents.print']]]){
  const deny=entries.includes('acl:module:deny:'+module),allow=entries.includes('acl:module:allow:'+module),baseDeny=entries.includes('acl:base-deny:'+module);
  for(const key of keys){
   const personal=policy.delegated&&policy.overrides?.includes(key);
   if(deny||baseDeny&&!allow&&!personal){scopes[key]='none';delete departmentScopes[key];}
  }
 }
 return {...policy,scopes,departmentScopes,departments:[...new Set(Object.values(departmentScopes).flat())]};
}
export function accessMode(u,key){
 if(u.owner&&(!transportKeys.includes(key)||u.rootOwner!==false))return 'all';if(u.policy)return u.policy.scopes[key]||'none';
 // Existing internal callers and fixtures may construct principals manually.
 const deputy=u.hrReadAll||u.corporateReadAll;
 if(['salary.read','time.read','vacation.read','summary.read','tasks.scope'].includes(key))return deputy?'department':'self';
 if(key==='directory.read')return u.corporateReadAll?'department':'none';
 if(key==='documents.generate'||key==='documents.print')return u.canDocs?'self':'none';
 return 'none';
}
export const enabled=(u,key)=>accessMode(u,key)!=='none';
export const feature=(u,key)=>u.owner||!u.policy||u.policy.switches[key]===true;
// col is exclusively an internal SQL identifier, not user input. The employee's current
// department is authoritative. An archived department never grants access to its staff.
export function employeeScope(u,key,col='id'){
 const mode=accessMode(u,key);if(mode==='all')return {sql:'1',args:[]};if(mode==='none')return {sql:'0',args:[]};
 if(mode==='self')return {sql:`${col}=?`,args:[u.id]};
 if(mode==='department'&&u.policy?.custom&&u.departmentId==null)return {sql:`${col}=?`,args:[u.id]};
 if(mode==='department')return {sql:`(${col}=? OR ${col} IN (SELECT e.id FROM employees e WHERE (e.department_id=? AND EXISTS(SELECT 1 FROM departments d WHERE d.id=e.department_id AND d.active=1)) OR (? IS NULL AND e.department_id IS NULL AND e.warehouse=?)))`,args:[u.id,u.departmentId??null,u.departmentId??null,u.warehouse??'']};
 if(mode==='selected')return {sql:`${col} IN (SELECT e.id FROM employees e JOIN departments d ON d.id=e.department_id AND d.active=1 WHERE d.id IN (SELECT value FROM json_each(?)))`,args:[JSON.stringify(u.policy?.departmentScopes?.[key]||u.policy?.departments||[])]};
 return {sql:'0',args:[]};
}
export function combinedScope(u,keys,col='id'){
 const scopes=keys.map(k=>employeeScope(u,k,col));return {sql:'('+scopes.map(s=>s.sql).join(' OR ')+')',args:scopes.flatMap(s=>s.args)};
}
export async function requireEmployee(db,u,key,id){
 const s=employeeScope(u,key);if(!await db.prepare(`SELECT 1 FROM employees WHERE id=? AND ${s.sql}`).bind(id,...s.args).first())throw new RequestError(403,'Нет доступа к этому сотруднику или подразделению.');
}
export async function requireEmployees(db,u,key,ids){if(u.owner)return;const s=employeeScope(u,key,'e.id');if(await db.prepare(`SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM employees e WHERE e.id=j.value AND ${s.sql}) LIMIT 1`).bind(JSON.stringify([...new Set(ids)]),...s.args).first())throw new RequestError(403,'В списке есть сотрудник вне разрешённого подразделения.');}
export async function allowedIds(db,u,key){const s=employeeScope(u,key);return (await db.prepare(`SELECT id FROM employees WHERE ${s.sql}`).bind(...s.args).all()).results.map(r=>r.id);}

// Effective-dated access for HR cells. Unlike employeeScope(), this deliberately
// follows the department in which the person worked on the requested day.
function employmentCondition(u,key){
 const mode=accessMode(u,key);let condition='0',args=[];
 if(mode==='all')condition='1';
 else if(mode==='self'||mode==='department'&&u.policy?.custom&&u.departmentId==null){condition='p.employee_id=?';args=[u.id];}
 else if(mode==='department'){condition='(p.department_id=? AND EXISTS(SELECT 1 FROM departments d WHERE d.id=p.department_id AND d.active=1) OR (? IS NULL AND p.department_id IS NULL AND EXISTS(SELECT 1 FROM employees legacy WHERE legacy.id=p.employee_id AND legacy.warehouse=?)))';args=[u.departmentId??null,u.departmentId??null,u.warehouse??''];}
 else if(mode==='selected'){condition='p.department_id IN (SELECT value FROM json_each(?)) AND EXISTS(SELECT 1 FROM departments d WHERE d.id=p.department_id AND d.active=1)';args=[JSON.stringify(u.policy?.departmentScopes?.[key]||u.policy?.departments||[])];}
 return {condition,args};
}
export function employmentScope(u,key,employeeCol='i.id',dayCol='i.day'){
 const {condition,args}=employmentCondition(u,key);
 return {sql:`EXISTS(SELECT 1 FROM employee_department_periods p WHERE p.employee_id=${employeeCol} AND p.starts<=${dayCol} AND coalesce(p.ends,'9999-12-31')>${dayCol} AND ${condition})`,args};
}
export function employmentMonthScope(u,key,employeeCol,from,until){
 const {condition,args}=employmentCondition(u,key);
 const base={sql:`EXISTS(SELECT 1 FROM employee_department_periods p WHERE p.employee_id=${employeeCol} AND p.starts<? AND coalesce(p.ends,'9999-12-31')>? AND ${condition})`,args:[until,from,...args]};
 if(!u.owner&&Array.isArray(u.managedDepartments)&&['salary.read','payroll.manage','summary.read','payments.read','payments.write'].includes(key))return {sql:`(${base.sql}) AND NOT EXISTS(SELECT 1 FROM employee_department_periods p WHERE p.employee_id=${employeeCol} AND p.starts<? AND coalesce(p.ends,'9999-12-31')>? AND NOT coalesce((${condition}),0))`,args:[...base.args,until,from,...args]};
 return base;
}
export function combinedEmploymentScope(u,keys,employeeCol='i.id',dayCol='i.day'){
 const scopes=keys.map(k=>employmentScope(u,k,employeeCol,dayCol));return {sql:'('+scopes.map(s=>s.sql).join(' OR ')+')',args:scopes.flatMap(s=>s.args)};
}
export function combinedEmploymentMonthScope(u,keys,employeeCol,from,until){
 const scopes=keys.map(k=>employmentMonthScope(u,k,employeeCol,from,until));
 return {sql:'('+scopes.map(s=>s.sql).join(' OR ')+')',args:scopes.flatMap(s=>s.args)};
}
export function allowsEmploymentDepartment(u,keys,employeeId,departmentId){
 return keys.some(key=>{const mode=accessMode(u,key);if(mode==='all')return true;if(mode==='self')return employeeId===u.id;if(mode==='department')return !(u.policy?.custom&&u.departmentId==null)&&(departmentId??null)===(u.departmentId??null)||employeeId===u.id&&u.policy?.custom&&u.departmentId==null;if(mode==='selected')return (u.policy?.departmentScopes?.[key]||u.policy?.departments||[]).includes(departmentId);return false;});
}
export async function requireEmployeePeriods(db,u,key,rows){
 if(u.owner)return;
 const scope=employmentScope(u,key,'json_extract(i.value,\'$.id\')','json_extract(i.value,\'$.day\')');
 const invalid=await db.prepare(`SELECT 1 FROM json_each(?) i WHERE NOT ${scope.sql} LIMIT 1`).bind(JSON.stringify(rows.map(r=>({id:r.id,day:r.day}))),...scope.args).first();
 if(invalid)throw new RequestError(403,'В списке есть день вне разрешённого периода работы и подразделения.');
}

export function financialMonthScope(u,keys,col,month){
 if(u.owner||!Array.isArray(u.managedDepartments))return combinedScope(u,keys,col);
 const from=month+'-01',until=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),1)).toISOString().slice(0,10);
 return combinedEmploymentMonthScope(u,keys,col,from,until);
}
export function financialDynamicScope(u,keys,col,monthExpr){
 if(u.owner||!Array.isArray(u.managedDepartments))return combinedScope(u,keys,col);
 const scopes=keys.map(key=>{const {condition,args}=employmentCondition(u,key);const bounds=`p.employee_id=${col} AND p.starts<date(${monthExpr}||'-01','+1 month') AND coalesce(p.ends,'9999-12-31')>${monthExpr}||'-01'`;return {sql:`(EXISTS(SELECT 1 FROM employee_department_periods p WHERE ${bounds} AND ${condition}) AND NOT EXISTS(SELECT 1 FROM employee_department_periods p WHERE ${bounds} AND NOT coalesce((${condition}),0)))`,args:[...args,...args]};});return {sql:'('+scopes.map(s=>s.sql).join(' OR ')+')',args:scopes.flatMap(s=>s.args)};
}
export async function requireFinancialMonth(db,u,keys,ids,month){if(u.owner)return;const s=financialMonthScope(u,keys,'e.id',month);if(await db.prepare(`SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM employees e WHERE e.id=j.value AND ${s.sql}) LIMIT 1`).bind(JSON.stringify(ids),...s.args).first())throw new RequestError(403,'Месяц вне вашего подразделения или включает работу в чужом отделе. Общий расчёт доступен администратору или общему руководителю.');}
