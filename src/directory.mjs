import {taskKeys} from './task-access.mjs';
import {profileMarker,profileEntries,reconcilePosition,actionDefaults,personalActionModes} from './position-access.mjs';
import {normalizeSchedule} from './domain/department-schedule.mjs';
import {accountScope} from './login-locks.mjs';
import {readPolicy,encodePolicy,employeeScope,enabled,enforceCompanyPolicy,applyModuleScopePolicy,scopedKeys,switchKeys} from './access-policy.mjs';
import {RequestError} from './core/http.mjs';
import {hex,sha256} from './legacy-password.mjs';
import {modernPassword,newPasswordRecord,verifyPasswordRecord} from './password-modern.mjs';
import {transferList} from './employee-transfers.mjs';

const roles=new Set(['administrator','employee','manager','deputy','picker','controller','driver','operator']);
const grants=new Set(['revision.manage','revision.check','chat.use','quiz.use','quiz.manage','tasks.read','tasks.write','events.read','documents.use','vacation.request_change']);
const bind=(db,sql,...values)=>db.prepare(sql).bind(...values);

function ownerOnly(user) {
  if(!user.owner)throw new RequestError(403,'Действие доступно только владельцу.');
}
function guardAdministrator(user,role){
  if(role==='administrator'&&user.rootOwner!==true)throw new RequestError(403,'Учётной записью администратора управляет основной владелец.');
}
function field(value,max,optional=false){
  const word=typeof value==='string'?value.trim():'';
  if((!word&&!optional)||word.length>max||/[\u0000-\u001f]/.test(word))throw new RequestError(422,'Проверь данные сотрудника.');
  return word;
}
function id(value,optional=false){
  const key=field(value,128,optional);
  if(key&&!/^[a-zA-Z0-9_-]+$/.test(key))throw new RequestError(422,'Некорректный идентификатор.');
  return key||null;
}
function email(value){
  const clean=field(value,254,true).toLowerCase();
  if(clean&&!/^[a-z0-9_.+\-]+@[a-z0-9.\-]+\.[a-z0-9]{2,}$/i.test(clean))throw new RequestError(422,'Проверь адрес почты.');
  return clean||null;
}
function username(value){
  const clean=field(value,80,true).toLowerCase();
  if(clean&&!/^[a-z0-9_.+\-]+$/.test(clean))throw new RequestError(422,'Логин: латинские буквы, цифры и . _ + -');
  return clean||null;
}
function accountInput(input){
  return {name:field(input.name,160),email:email(input.email),username:input.username===undefined?undefined:username(input.username),warehouse:field(input.warehouse,120),
    departmentId:id(input.departmentId,true),position:field(input.position,120,true)};
}
function accountEmail(value,employeeId){return value||`${employeeId}@no-email.cactus.invalid`;}

function normalizePersonnel(details){
  const bounded=(name,max)=>field(details[name],max,true);
  const day=name=>{
    const value=bounded(name,10);
    if(!value)return null;
    const parsed=new Date(value);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(parsed.valueOf())||parsed.toISOString().slice(0,10)!==value){
      throw new RequestError(422,'Проверь даты в карточке сотрудника.');
    }
    return value;
  };
  const probation=details.probation_months;
  if(probation!=null&&probation!==''&&(!/^\d{1,2}$/.test(String(probation))||+probation>24)){
    throw new RequestError(422,'Проверь испытательный срок.');
  }
  const hired=day('hired'),ends=day('probation_ends'),deactivated=day('deactivated');
  if(hired&&((ends&&ends<hired)||(deactivated&&deactivated<hired)))throw new RequestError(422,'Сверь даты с датой приёма.');
  return [bounded('surname',100),bounded('first_name',100),bounded('patronymic',100),bounded('position_title',160),
    bounded('phone',35),day('birthday'),hired,probation==null||probation===''?null:+probation,ends,deactivated];
}
function personnelWrite(db,employeeId,details){
  return bind(db,`INSERT INTO employee_personnel VALUES (?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(employee_id) DO UPDATE SET
      surname=excluded.surname,first_name=excluded.first_name,patronymic=excluded.patronymic,position_title=excluded.position_title,
      phone=excluded.phone,birthday=excluded.birthday,hired=excluded.hired,probation_months=excluded.probation_months,
      probation_ends=excluded.probation_ends,deactivated=excluded.deactivated`,employeeId,...details);
}

export async function directory(db,user){
  if(!enabled(user,'directory.read'))throw new RequestError(403,'Справочник недоступен.');
  const scope=employeeScope(user,'directory.read'),mode=user.policy?.scopes['directory.read'];
  const people=user.owner
    ? `SELECT e.id,e.display_name AS name,e.warehouse,e.department_id,e.position_genitive AS position,e.active,e.position_catalog_id,
       a.id AS accountId,CASE WHEN a.email LIKE '%@no-email.cactus.invalid' THEN NULL ELSE a.email END AS email,a.role_key,a.username,a.role_preset_id,EXISTS(SELECT 1 FROM password_records p WHERE p.account_id=a.id) AS has_password
       ,p.surname,p.first_name,p.patronymic,p.position_title,p.phone,p.birthday,p.hired,p.probation_months,p.probation_ends,p.deactivated
       FROM employees e LEFT JOIN accounts a ON a.employee_id=e.id LEFT JOIN employee_personnel p ON p.employee_id=e.id ORDER BY e.active DESC,e.display_name LIMIT 500`
    : `SELECT id,display_name AS name,warehouse,department_id,active
       FROM employees WHERE ${scope.sql}
       ORDER BY active DESC,display_name LIMIT 500`;
  const [employees,depts]=await db.batch([
    user.owner?db.prepare(people):bind(db,people,...scope.args),
    user.owner?db.prepare('SELECT id,name,parent_id,leader_id,active FROM departments ORDER BY active DESC,name LIMIT 250'):
      bind(db,`SELECT id,name,parent_id,leader_id,active FROM departments WHERE id IN (SELECT department_id FROM employees WHERE ${scope.sql})`,...scope.args)
  ]);
  const departments=depts.results;
  if(user.owner&&departments.length){
    const schedules=(await bind(db,`SELECT * FROM department_schedules WHERE department_id IN (SELECT value FROM json_each(?)) ORDER BY effective_day DESC`,JSON.stringify(departments.map(d=>d.id))).all()).results;
    for(const d of departments)d.schedules=schedules.filter(s=>s.department_id===d.id);
  }
  const transfers=await transferList(db,user);
  return {employees:employees.results,departments,transfers,canManage:user.owner,canTransfer:user.owner||user.roleKey==='manager'};
}

export async function writeEmployee(db,user,input){
  ownerOnly(user);
  const item=accountInput(input), details=input.personnel?normalizePersonnel(input.personnel):null;
  let profile=null,profileValues=[],selectedPosition=null;
  if(input.positionId){selectedPosition=await bind(db,'SELECT id,title,genitive,role_preset_id FROM position_catalog WHERE id=? AND active=1',id(input.positionId)).first();if(!selectedPosition||!details)throw new RequestError(422,'Выбери действующую должность.');details[3]=selectedPosition.title;item.position=selectedPosition.genitive;}
  if(input.applyPositionProfile===true||(!input.id&&selectedPosition?.role_preset_id&&input.applyPositionProfile!==false)){if(!input.positionId||!details)throw new RequestError(422,'Выбери должность из каталога.');profile=await bind(db,`SELECT p.title,p.genitive,r.* FROM position_catalog p JOIN role_presets r ON r.id=p.role_preset_id WHERE p.id=? AND p.active=1 AND r.active=1`,id(input.positionId)).first();if(!profile)throw new RequestError(422,'У должности нет действующего профиля прав.');if(profile.base_role==='administrator'||profile.base_role==='owner'||!roles.has(profile.base_role))throw new RequestError(403,'Недопустимый профиль.');details[3]=profile.title;item.position=profile.genitive;profileValues=[profileMarker,...await profileEntries(db,profile)];}
  const profileJobs=(accountId,employeeId)=>profile?[bind(db,"DELETE FROM permission_overrides WHERE account_id=? AND (permission_key LIKE 'acl:%' OR permission_key IN (SELECT value FROM json_each(?)))",accountId,JSON.stringify([...grants])),bind(db,'INSERT INTO permission_overrides SELECT ?,value,1 FROM json_each(?)',accountId,JSON.stringify([...new Set(profileValues)])),bind(db,'UPDATE account_invites SET used_at=? WHERE account_id=? AND used_at IS NULL',Date.now(),accountId),bind(db,'INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) VALUES(?,?,?,?,?,?)',crypto.randomUUID(),user.id,'employee.access',employeeId,Date.now(),JSON.stringify({presetId:profile.id,source:'position'}))]:[];
  if(item.departmentId&&!await bind(db,'SELECT id FROM departments WHERE id=? AND active=1',item.departmentId).first()){
    throw new RequestError(422,'Подразделение недоступно.');
  }
  const existing=input.id?id(input.id):null;
  if(item.email&&await bind(db,'SELECT id FROM accounts WHERE email=? AND employee_id IS NOT ?',item.email,existing).first())throw new RequestError(409,'Почта уже используется.');
  if(item.username&&await bind(db,'SELECT id FROM accounts WHERE username=? AND employee_id IS NOT ?',item.username,existing).first())throw new RequestError(409,'Логин уже используется.');
  const personnelName=details?details.slice(0,3).filter(Boolean).join(' '):'';
  const employeeName=personnelName||item.name;
  if(existing){
    const accessible=await bind(db,`SELECT a.id AS accountId,a.username,a.role_key,a.role_preset_id,a.auth_version,e.department_id,e.active,e.position_catalog_id,(SELECT position_title FROM employee_personnel WHERE employee_id=e.id) AS position_title FROM employees e LEFT JOIN accounts a ON a.employee_id=e.id
      WHERE e.id=? AND (a.role_key IS NULL OR a.role_key<>'owner')`,existing).first();
    if(!accessible)throw new RequestError(404,'Сотрудник недоступен для редактирования.');
    if(existing!==user.id)guardAdministrator(user,accessible.role_key);if(profile&&(existing===user.id||accessible.role_key==='administrator'&&!user.rootOwner))throw new RequestError(403,'Нельзя изменить этот профиль доступа.');if(profile&&accessible.accountId&&input.accessVersion!==accessible.auth_version)throw new RequestError(409,'Права уже изменились. Открой карточку заново.');
    if(profile&&input.preservePersonal===true&&accessible.accountId&&accessible.role_preset_id){const prior=await bind(db,'SELECT * FROM role_presets WHERE id=?',accessible.role_preset_id).first();if(prior&&prior.base_role===accessible.role_key){const old=(await bind(db,'SELECT permission_key FROM permission_overrides WHERE account_id=? AND allowed=1',accessible.accountId).all()).results.map(x=>x.permission_key);const managed=(await bind(db,`WITH RECURSIVE tree(id) AS (SELECT id FROM departments WHERE active=1 AND leader_id=? UNION SELECT d.id FROM departments d JOIN tree t ON t.id=d.parent_id WHERE d.active=1) SELECT id FROM tree`,existing).all()).results.map(x=>x.id);profileValues=reconcilePosition({oldRole:accessible.role_key,oldEntries:old,priorRole:prior.base_role,priorEntries:await profileEntries(db,prior),nextRole:profile.base_role,nextEntries:profileValues,managed,department:accessible.department_id});}}
    const nextUsername=item.username===undefined?accessible.username:item.username;
    if(!item.email&&!nextUsername)throw new RequestError(422,'Если почта не указана, укажи логин для входа.');
    const loginEmail=accountEmail(item.email,existing);
    const prefix=user.id.startsWith('demo-v24-')?'demo-v24-':'';const accountId=accessible.accountId||prefix+'account_'+crypto.randomUUID();
    await db.batch([
      bind(db,`UPDATE employees SET display_name=?,warehouse=?,department_id=?,department=coalesce((SELECT name FROM departments WHERE id=?),''),
        position_genitive=?,position_catalog_id=? WHERE id=?`,employeeName,item.warehouse,item.departmentId,item.departmentId,item.position,selectedPosition?.id??(Object.hasOwn(input,'positionId')?null:details&&details[3]!==accessible.position_title?null:accessible.position_catalog_id??null),existing),
      accessible.accountId?(profile?bind(db,`UPDATE accounts SET email=?,username=?,role_key=CASE WHEN auth_version=? AND role_key<>'owner' AND (?=1 OR role_key<>'administrator') AND EXISTS(SELECT 1 FROM role_presets WHERE id=? AND updated_at=? AND active=1) THEN ? ELSE NULL END,role_preset_id=?,auth_version=auth_version+1 WHERE id=?`,loginEmail,nextUsername,accessible.auth_version,+!!user.rootOwner,profile.id,profile.updated_at,profile.base_role,profile.id,accountId):bind(db,'UPDATE accounts SET email=?,username=? WHERE id=?',loginEmail,nextUsername,accountId)):
        bind(db,"INSERT INTO accounts(id,employee_id,email,active,role_key,username,role_preset_id) VALUES (?,?,?,?,?,?,?)",accountId,existing,loginEmail,accessible.active,profile?.base_role||'employee',nextUsername,profile?.id||null),
      ...profileJobs(accountId,existing),
      ...(details?[personnelWrite(db,existing,details)]:[])
    ]);
    return {id:existing};
  }
  const prefix=user.id.startsWith('demo-v24-')?'demo-v24-':'';
  const employeeId=prefix+'employee_'+crypto.randomUUID(),accountId=prefix+'account_'+crypto.randomUUID();
  const usernameValue=item.username??null;
  if(!item.email&&!usernameValue)throw new RequestError(422,'Если почта не указана, укажи логин для входа.');
  if(usernameValue&&await bind(db,'SELECT id FROM accounts WHERE username=?',usernameValue).first())throw new RequestError(409,'Логин уже используется.');
  const loginEmail=accountEmail(item.email,employeeId);
  await db.batch([
    bind(db,`INSERT INTO employees(id,display_name,active,warehouse,department,department_id,position_genitive,position_catalog_id)
      VALUES (?,?,1,?,coalesce((SELECT name FROM departments WHERE id=?),''),?,?,?)`,
      employeeId,employeeName,item.warehouse,item.departmentId,item.departmentId,item.position,selectedPosition?.id??null),
    bind(db,"INSERT INTO accounts(id,employee_id,email,active,role_key,username,role_preset_id) VALUES (?,?,?,1,?,?,?)",accountId,employeeId,loginEmail,profile?.base_role||'employee',usernameValue,profile?.id||null),
    ...profileJobs(accountId,employeeId),
    ...(details?[personnelWrite(db,employeeId,details)]:[])
  ]);
  return {id:employeeId};
}

async function accessTarget(db,user,employeeId){
 if(employeeId===user.id)throw new RequestError(403,'Нельзя изменять собственные права.');
 if(!user.owner&&!user.canManageAccess)throw new RequestError(403,'Нет полномочий управления правами.');
 const scope=user.owner?{sql:'1',args:[]}:accountScope(user,'e.id','a.role_key','access.manage');
 const account=await bind(db,`SELECT a.id,a.role_key,a.active,a.role_preset_id,a.auth_version,e.department_id,e.warehouse FROM accounts a JOIN employees e ON e.id=a.employee_id WHERE e.id=? AND a.role_key<>'owner' AND ${scope.sql}`,employeeId,...scope.args).first();
 if(!account)throw new RequestError(404,'Учётная запись недоступна.');
 if(account.role_key==='administrator'&&!user.rootOwner)throw new RequestError(403,'Права действующего администратора меняет основной владелец.');
 const entries=(await bind(db,'SELECT permission_key FROM permission_overrides WHERE account_id=? AND allowed=1 ORDER BY permission_key',account.id).all()).results.map(r=>r.permission_key);
 const managed=(await bind(db,`WITH RECURSIVE tree(id) AS (SELECT id FROM departments WHERE active=1 AND leader_id=? UNION SELECT d.id FROM departments d JOIN tree t ON t.id=d.parent_id WHERE d.active=1) SELECT d.id,d.name FROM departments d JOIN tree t ON t.id=d.id ORDER BY d.name`,employeeId).all()).results;
 const permissions=entries.filter(x=>grants.has(x)),policy=readPolicy(account.role_key,permissions,entries),effectivePolicy=applyModuleScopePolicy(account.role_key,enforceCompanyPolicy(account.role_key,policy,managed.map(d=>d.id),account.department_id),entries);
 return {account,entries,permissions,policy,effectivePolicy,managed};
}
// Check the permission's actual scope, not the target's position or a client flag.
// A self-only grant for another person is legal only if that person is in our own scope.
function scopeSet(policy,key,department){const mode=policy.scopes[key]||'none';return {mode,ids:mode==='selected'?[...new Set(policy.departmentScopes?.[key]||[])].sort():mode==='department'&&department?[department]:[]};}
function contains(actor,key,targetScope,targetDepartment){
 const own=scopeSet(actor.policy,key,actor.departmentId);
 if(targetScope.mode==='none'||own.mode==='all')return true;
 if(own.mode==='none'||own.mode==='self'||targetScope.mode==='all')return false;
 if(targetScope.mode==='self')return !!targetDepartment&&own.ids.includes(targetDepartment);
 if(targetScope.mode==='department'&&!targetDepartment)return false;
 return targetScope.ids.length>0&&targetScope.ids.every(d=>own.ids.includes(d));
}
function sameScope(a,b){return a.mode===b.mode&&JSON.stringify(a.ids)===JSON.stringify(b.ids);}
export function verifyDelegation(actor,target,prior,next){
 if(actor.owner)return;
 const forbidden=key=>{throw new RequestError(403,'Нельзя передать или изменить полномочие за пределами собственного доступа: '+key);};
 for(const key of scopedKeys){const a=scopeSet(prior,key,target.department_id),b=scopeSet(next,key,target.department_id);if(sameScope(a,b))continue;
  if(!contains(actor,key,a,target.department_id)||!contains(actor,key,b,target.department_id))forbidden(key);
  // Avoid a grant following the employee into a different department after transfer.
  if(b.mode==='department'||b.mode==='managed')forbidden(key+' (выберите конкретный отдел)');
 }
 for(const key of switchKeys)if(prior.switches[key]!==next.switches[key]&&!actor.policy.switches[key])forbidden(key);
 // Task actions with explicit ACL change participant semantics; preserve them unless an administrator edits them.
 if(JSON.stringify(prior.actions)!==JSON.stringify(next.actions))forbidden('действия с задачами');
}
export async function employeePermissions(db,user,employeeId){
 const {account,entries,permissions,policy,effectivePolicy,managed}=await accessTarget(db,user,employeeId);
 const departments=(await bind(db,'SELECT id,name FROM departments WHERE active=1 ORDER BY name').all()).results;
 const linked=entries.includes(profileMarker)&&account.role_preset_id?await bind(db,'SELECT * FROM role_presets WHERE id=? AND active=1',account.role_preset_id).first():null;
 const baseModules=linked?JSON.parse(linked.permissions_json):null;
 const moduleModes=baseModules&&Object.fromEntries([...grants].map(key=>{
   const mode=entries.includes('acl:module:deny:'+key)?'deny':entries.includes('acl:module:allow:'+key)?'allow':
     permissions.includes(key)===baseModules.includes(key)?'inherit':permissions.includes(key)?'allow':'deny';
   return [key,mode];
 }));
 const baseEntries=linked?await profileEntries(db,linked):[];
 const basePolicy=linked?applyModuleScopePolicy(account.role_key,enforceCompanyPolicy(account.role_key,readPolicy(account.role_key,baseModules,baseEntries),managed.map(x=>x.id),account.department_id),baseEntries):null;
 const policyModes={};
 if(basePolicy){
   for(const k of scopedKeys)if(policy.overrides?.includes(k)||!sameScope(scopeSet(effectivePolicy,k,account.department_id),scopeSet(basePolicy,k,account.department_id)))policyModes[k]=effectivePolicy.scopes[k]==='none'?'deny':'allow';
   for(const k of switchKeys)if(policy.overrides?.includes(k)||effectivePolicy.switches[k]!==basePolicy.switches[k])policyModes[k]=effectivePolicy.switches[k]?'allow':'deny';
   Object.assign(policyModes,personalActionModes(entries,effectivePolicy,basePolicy));
 }
 return {policyModes,basePolicy:basePolicy&&{...basePolicy,actions:actionDefaults(basePolicy)},moduleModes,baseModules,version:account.auth_version,departmentId:account.department_id,role:account.role_key,presetId:account.role_preset_id,active:!!account.active,permissions,policy,effectivePolicy,departments,managedDepartments:account.role_key==='manager'?managed:[]};
}

export async function setEmployeeAccess(db,user,employeeId,input){
  const target=await accessTarget(db,user,employeeId);
  const positionReset=input.resetPositionProfile===true;let resetProfile=null;
  if(positionReset){if(!user.owner)throw new RequestError(403,'Сброс к должности выполняет администратор.');resetProfile=await bind(db,`SELECT r.* FROM employees e JOIN position_catalog p ON p.id=e.position_catalog_id AND p.active=1 JOIN role_presets r ON r.id=p.role_preset_id AND r.active=1 WHERE e.id=?`,employeeId).first();if(!resetProfile)throw new RequestError(422,'У сотрудника нет действующей должности с правами.');if(input.version!==target.account.auth_version)throw new RequestError(409,'Права уже изменились. Открой карточку заново.');input={version:input.version,role:resetProfile.base_role,active:!!target.account.active,permissions:JSON.parse(resetProfile.permissions_json),presetId:resetProfile.id};}
  let {role,active,permissions}=input;
  if(role==='administrator'&&!user.owner)throw new RequestError(403,'Назначить администратора может только администратор.');
  if(!roles.has(role)||typeof active!=='boolean'||!Array.isArray(permissions)||permissions.some(v=>!grants.has(v))){
    throw new RequestError(422,'Недопустимая роль или разрешение.');
  }
  if(!user.owner&&(role!==target.account.role_key||active!==!!target.account.active||JSON.stringify([...new Set(permissions)].sort())!==JSON.stringify([...target.permissions].sort())||input.resetPolicy===true||input.presetId!==target.account.role_preset_id||!input.policy||input.version===undefined))throw new RequestError(403,'Можно изменять только индивидуальные области доступа подчинённого.');
  let baseModules=null;let presetPolicy=null;let presetId=null;if(input.presetId){const preset=await bind(db,'SELECT id,base_role,permissions_json,policy_json FROM role_presets WHERE id=? AND active=1',id(input.presetId)).first();if(!preset||preset.base_role!==role||(input.policy===undefined&&JSON.stringify([...new Set(permissions)].sort())!==JSON.stringify(JSON.parse(preset.permissions_json).sort())))throw new RequestError(422,'Готовая роль не соответствует выбранным правам.');presetId=preset.id;baseModules=JSON.parse(preset.permissions_json);presetPolicy=preset.policy_json?JSON.parse(preset.policy_json):null;if(input.policy===undefined&&preset.policy_json)input={...input,policy:JSON.parse(preset.policy_json)};}
  const old=target.account;
  if(!old)throw new RequestError(404,'Учётная запись недоступна.');
  if(employeeId===user.id)throw new RequestError(403,'Нельзя изменить собственную роль.');
  if(old.role_key==='administrator'&&!user.rootOwner)throw new RequestError(403,'Изменить доступ администратора может только основной владелец.');
  if(input.version!==undefined&&(!Number.isSafeInteger(input.version)||input.version!==old.auth_version))throw new RequestError(409,'Права уже изменились. Открой карточку заново.');
  if(input.resetPolicy===true&&input.policy!==undefined)throw new RequestError(422,'Выбери сброс или индивидуальные права.');
  const oldEntries=target.entries;if(input.policy&&Object.values(input.policy.scopes||{}).includes('managed')&&!user.owner)throw new RequestError(403,'Динамическую область задаёт администратор в должности.');
  let encoded=input.policy===undefined?(input.resetPolicy===true||old.role_key!==role?[]:null):await encodePolicy(db,input.policy);
  if(positionReset)encoded=[profileMarker,...(await profileEntries(db,resetProfile)).filter(x=>x.startsWith('acl:'))];
  if(!positionReset&&user.owner&&presetPolicy&&encoded&&presetPolicy.delegated!==true){const pe=await encodePolicy(db,presetPolicy);if(JSON.stringify([...pe].sort())===JSON.stringify([...encoded].sort()))encoded=encoded.filter(x=>x!=='acl:delegation:v1');}
  if(!user.owner){const proposed=readPolicy(role,permissions,encoded);verifyDelegation(user,old,target.effectivePolicy,proposed);}
  // Ordinary individual edits preserve the dynamic role defaults for all untouched keys.
  // Saved presets remain complete explicit policies. Never trust override markers from clients.
  if(!positionReset&&encoded&&encoded.includes('acl:delegation:v1')&&old.role_key===role&&!presetPolicy?.delegated&&(!target.policy.delegated||target.policy.partial)){
    const proposed=readPolicy(role,permissions,encoded),prior=target.effectivePolicy,keys=new Set(target.policy.overrides||[]);
    for(const k of scopedKeys)if(!sameScope(scopeSet(prior,k,old.department_id),scopeSet(proposed,k,old.department_id)))keys.add(k);
    for(const k of switchKeys)if(prior.switches[k]!==proposed.switches[k])keys.add(k);
    if(JSON.stringify(prior.actions)!==JSON.stringify(proposed.actions))keys.add('actions');
    encoded.push('acl:partial:v1',...[...keys].map(k=>'acl:override:'+k));
  }

  if(!positionReset&&encoded&&input.policy&&old.role_key===role&&presetId&&presetId===old.role_preset_id&&oldEntries.includes(profileMarker)){
    const proposed=readPolicy(role,permissions,encoded),prior=target.effectivePolicy,keys=new Set(target.policy.overrides||[]);
    for(const k of scopedKeys){if(sameScope(scopeSet(prior,k,old.department_id),scopeSet(proposed,k,old.department_id))){if(target.policy.scopes[k]==='managed'){encoded=encoded.filter(x=>!x.startsWith('acl:scope:'+k+':')&&!x.startsWith('acl:dept:'+k+':'));encoded.push('acl:scope:'+k+':managed');}}else keys.add(k);}
    for(const k of switchKeys)if(prior.switches[k]!==proposed.switches[k])keys.add(k);if(JSON.stringify(prior.actions)!==JSON.stringify(proposed.actions))keys.add('actions');encoded=[...new Set([...encoded,profileMarker,...[...keys].map(k=>'acl:override:'+k)])];
  }
  if(!positionReset&&encoded&&presetId===old.role_preset_id&&oldEntries.includes(profileMarker)){
    const markers=oldEntries.filter(entry=>entry.startsWith('acl:module:')||entry.startsWith('acl:base-deny:'));
    if(input.moduleModes!==undefined){
      if(!user.owner||!baseModules||!input.moduleModes||Array.isArray(input.moduleModes)||typeof input.moduleModes!=='object')throw new RequestError(403,'Недоступное изменение модулей.');
      const effective=new Set(permissions);
      for(const [key,mode] of Object.entries(input.moduleModes)){
        if(!grants.has(key)||!['inherit','allow','deny'].includes(mode))throw new RequestError(422,'Неизвестный режим модуля.');
        const prior=markers.findIndex(entry=>entry.startsWith('acl:module:')&&entry.endsWith(':'+key));
        if(prior>=0)markers.splice(prior,1);
        if(mode!=='inherit')markers.push('acl:module:'+mode+':'+key);
        if(mode==='allow'||mode==='inherit'&&baseModules.includes(key))effective.add(key);else effective.delete(key);
      }
      permissions=[...effective];
    }
    encoded=[...new Set([...encoded,...markers])];
  }
  if(!positionReset&&encoded&&oldEntries.includes(profileMarker)&&presetId===old.role_preset_id){
    if(input.policyModes===undefined)encoded.push(...oldEntries.filter(x=>x.startsWith('acl:pin:')));
    else{
      if(!user.owner||!baseModules||!input.policy||!input.policyModes||typeof input.policyModes!=='object'||Array.isArray(input.policyModes))throw new RequestError(403,'Недоступное изменение наследования.');
      const raw=await profileEntries(db,{permissions_json:JSON.stringify(baseModules),policy_json:presetPolicy&&JSON.stringify(presetPolicy)});
      const baseline=readPolicy(role,baseModules,raw);
      const effective=enforceCompanyPolicy(role,baseline,target.managed.map(x=>x.id),old.department_id);
      const next=readPolicy(role,permissions,encoded);
      const modes=input.policyModes;
      const allKeys=[...scopedKeys,...switchKeys,...taskKeys];
      if(allKeys.some(k=>!Object.hasOwn(modes,k))||Object.keys(modes).some(k=>!allKeys.includes(k)||!['inherit','allow','deny'].includes(modes[k])))throw new RequestError(422,'Проверь режимы наследования.');
      const acl={scopes:{...next.scopes},departmentScopes:{...next.departmentScopes},switches:{...next.switches},actions:actionDefaults(effective)};
      const pins=[];
      for(const key of scopedKeys){
        if(modes[key]==='inherit'){
          acl.scopes[key]=baseline.scopes[key]==='managed'?'managed':effective.scopes[key];
          if(role==='manager'&&!baseline.delegated&&effective.scopes[key]==='selected')acl.scopes[key]='managed';
          acl.departmentScopes[key]=effective.departmentScopes[key]||[];
        }else{
          pins.push('acl:override:'+key);
          if(modes[key]==='deny')acl.scopes[key]='none';
          else if(acl.scopes[key]==='none')throw new RequestError(422,'Выбери область разрешения.');
        }
        if(acl.scopes[key]!=='selected')delete acl.departmentScopes[key];
      }
      for(const key of switchKeys){
        acl.switches[key]=modes[key]==='inherit'?effective.switches[key]:modes[key]==='allow';
        if(modes[key]!=='inherit')pins.push('acl:override:'+key);
      }
      for(const key of taskKeys)if(modes[key]!=='inherit'){
        acl.actions[key]=modes[key]==='allow';pins.push('acl:pin:'+modes[key]+':'+key);
      }
      if(pins.some(x=>x.startsWith('acl:pin:')))pins.push('acl:override:actions');
      const personalModules=encoded.filter(x=>x.startsWith('acl:module:')||x.startsWith('acl:base-deny:'));
      encoded=[...new Set([...await encodePolicy(db,acl),...(!baseline.delegated?['acl:partial:v1']:[]),profileMarker,...personalModules,...pins])];
    }
  }
  if(!user.owner){
    const effective=applyModuleScopePolicy(role,enforceCompanyPolicy(role,readPolicy(role,permissions,encoded),target.managed.map(x=>x.id),old.department_id),encoded);
    verifyDelegation(user,old,target.effectivePolicy,effective);
    for(const key of ['quiz.manage','documents.generate','documents.print']){
      if(input.policy.scopes[key]!=='none'&&effective.scopes[key]==='none')throw new RequestError(403,'Индивидуальный запрет модуля может снять только администратор: '+key);
    }
  }
  const before={role:old.role_key,active:!!old.active,presetId:old.role_preset_id,permissions:oldEntries.filter(x=>grants.has(x)),policy:readPolicy(old.role_key,oldEntries.filter(x=>grants.has(x)),oldEntries)};
  const nextPermissions=[...new Set(permissions)];
  const after={role,active,presetId,permissions:nextPermissions,policy:readPolicy(role,nextPermissions,encoded??oldEntries.filter(x=>x.startsWith('acl:')))};
  try{await db.batch([
    bind(db,"UPDATE accounts SET role_key=CASE WHEN auth_version=? AND role_key<>'owner' AND (?=1 OR role_key<>'administrator') AND (? IS NULL OR EXISTS(SELECT 1 FROM accounts actor WHERE actor.id=? AND actor.auth_version=? AND actor.active=1)) THEN ? ELSE NULL END,active=?,role_preset_id=?,auth_version=auth_version+1 WHERE id=?",old.auth_version,+!!user.rootOwner,user.accountId??null,user.accountId??null,user.authVersion??null,role,+active,presetId,old.id),
    bind(db,'UPDATE employees SET active=? WHERE id=?',+active,employeeId),
    bind(db,`UPDATE account_invites SET used_at=? WHERE account_id=? AND used_at IS NULL`,Date.now(),old.id),
    bind(db,`DELETE FROM permission_overrides WHERE account_id=? AND permission_key IN (SELECT value FROM json_each(?))`,old.id,JSON.stringify([...grants])),
    bind(db,'INSERT INTO permission_overrides SELECT ?,value,1 FROM json_each(?)',old.id,JSON.stringify([...new Set(permissions)])),
    ...(encoded===null?[]:[bind(db,"DELETE FROM permission_overrides WHERE account_id=? AND permission_key LIKE 'acl:%'",old.id),bind(db,'INSERT INTO permission_overrides SELECT ?,value,1 FROM json_each(?)',old.id,JSON.stringify(encoded))]),
    bind(db,'INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) VALUES (?,?,?,?,?,?)',crypto.randomUUID(),user.id,'employee.access',employeeId,Date.now(),JSON.stringify({actorRole:user.roleKey||(user.rootOwner?'owner':'administrator'),before:{...before,effectivePolicy:target.effectivePolicy,moduleOverrides:oldEntries.filter(x=>x.startsWith('acl:module:'))},after:{...after,moduleOverrides:(encoded??oldEntries).filter(x=>x.startsWith('acl:module:'))}}))
  ]);}catch(e){if(/NOT NULL constraint failed: accounts.role_key/i.test(String(e)))throw new RequestError(409,'Права уже изменились. Открой карточку заново.');throw e;}
  return {ok:true};
}

export async function writeDepartment(db,user,input){
  ownerOnly(user);
  const department=id(input.id,true)||'dept_'+crypto.randomUUID();
  const name=field(input.name,120),parent=id(input.parentId,true),leader=id(input.leaderId,true),active=input.active!==false;
  if(parent===department)throw new RequestError(422,'Подразделение не может быть собственным родителем.');
  if(parent){
    const chain=await bind(db,`WITH RECURSIVE parents(id,parent_id) AS (
      SELECT id,parent_id FROM departments WHERE id=? AND active=1
      UNION SELECT d.id,d.parent_id FROM departments d JOIN parents p ON d.id=p.parent_id)
      SELECT count(*) AS total, max(id=?) AS cycle FROM parents`,parent,department).first();
    if(!chain.total||chain.cycle)throw new RequestError(422,'Некорректная иерархия подразделений.');
  }
  if(leader&&!await bind(db,'SELECT id FROM employees WHERE id=? AND active=1',leader).first()){
    throw new RequestError(422,'Руководитель недоступен.');
  }
  const schedule=input.schedule==null?null:normalizeSchedule(input.schedule);
  const old=schedule?await bind(db,'SELECT * FROM department_schedules WHERE department_id=? AND effective_day=?',department,schedule.effective_day).first():null;
  const changed=schedule&&(!old||['work_days','rest_days','shift_minutes'].some(k=>old[k]!==schedule[k]));
  try{await db.batch([
    bind(db,`INSERT INTO departments VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      name=excluded.name,parent_id=excluded.parent_id,leader_id=excluded.leader_id,active=excluded.active`,department,name,parent,leader,+active),
    bind(db,'UPDATE employees SET department=? WHERE department_id=?',name,department),
    ...(changed?[bind(db,`INSERT INTO department_schedules VALUES (?,?,?,?,?) ON CONFLICT(department_id,effective_day) DO UPDATE SET work_days=excluded.work_days,rest_days=excluded.rest_days,shift_minutes=excluded.shift_minutes`,department,schedule.effective_day,schedule.work_days,schedule.rest_days,schedule.shift_minutes)]:[])
  ]);}catch(e){if(String(e).includes('schedule_locked'))throw new RequestError(409,'График затрагивает закрытый табель или выплаченный месяц. Выбери более позднюю дату начала.');throw e;}
  return {id:department};
}

export async function issueInvite(db,user,employeeId){
  if(!user.owner&&!user.canManageAccounts)throw new RequestError(403,'Нет доступа к приглашениям.');
  const scope=user.owner?{sql:'1',args:[]}:accountScope(user,'e.id');
  const permitted='1';
  const record=await bind(db,`SELECT a.id,EXISTS(SELECT 1 FROM password_records p WHERE p.account_id=a.id) AS known
    ,a.role_key FROM accounts a JOIN employees e ON e.id=a.employee_id
    WHERE e.id=? AND a.role_key<>'owner' AND a.active=1 AND e.active=1 AND ${scope.sql} AND ${permitted}`,employeeId,...scope.args).first();
  if(!record)throw new RequestError(404,'Учётная запись недоступна.');
  if(employeeId===user.id)throw new RequestError(403,'Для своей учётной записи измени пароль в профиле.');
  guardAdministrator(user,record.role_key);
  if(!user.owner&&record.known)throw new RequestError(403,'Для действующей учётной записи доступна разблокировка; пароль меняет администратор.');
  const token=hex(crypto.getRandomValues(new Uint8Array(32)));
  const time=Date.now(),expiresAt=time+24*60*60*1000;
  const allowed=`EXISTS(SELECT 1 FROM accounts a JOIN employees e ON e.id=a.employee_id WHERE a.id=? AND a.active=1 AND e.active=1 AND a.role_key<>'owner' AND (?=1 OR a.role_key<>'administrator') AND ${scope.sql} AND ${permitted} ${user.owner?'':'AND NOT EXISTS(SELECT 1 FROM password_records p WHERE p.account_id=a.id)'})`;
  const [,issued]=await db.batch([
    bind(db,`UPDATE account_invites SET used_at=? WHERE account_id=? AND used_at IS NULL AND ${allowed}`,time,record.id,record.id,+!!user.rootOwner,...scope.args),
    bind(db,`INSERT INTO account_invites SELECT ?,?,?,?,?,?,NULL WHERE ${allowed} RETURNING account_id`,
      await sha256(token),record.id,user.id,record.known?'reset':'enroll',time,expiresAt,record.id,+!!user.rootOwner,...scope.args)
  ]);
  if(!issued.results.length)throw new RequestError(409,'Доступ к учётной записи изменился.');
  return {code:token,expiresAt};
}

export async function redeemInvite(db,input,min=4,passwordOptions={}){
  const code=typeof input.code==='string'?input.code.trim().toLowerCase():'';
  if(!/^[a-f0-9]{64}$/.test(code)||!modernPassword(input.password,min))throw new RequestError(422,`Проверь код и пароль. Минимум ${min} символов.`);
  const token=await sha256(code);
  const record=await bind(db,`SELECT i.account_id,a.employee_id,a.email,a.username FROM account_invites i JOIN accounts a ON a.id=i.account_id JOIN employees e ON e.id=a.employee_id
     WHERE i.token_hash=? AND i.expires_at>? AND i.used_at IS NULL AND a.active=1 AND e.active=1 AND a.role_key<>'owner'`,token,Date.now()).first();
  if(!record)throw new RequestError(409,'Код недействителен или уже использован.');
  const next=await newPasswordRecord(input.password,min,passwordOptions);
  const time=Date.now();
  const [claimed]=await db.batch([
    bind(db,`UPDATE account_invites SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>?
      AND EXISTS (SELECT 1 FROM accounts a JOIN employees e ON e.id=a.employee_id
         WHERE a.id=account_invites.account_id AND a.active=1 AND e.active=1 AND a.role_key<>'owner') RETURNING account_id`,time,token,time),
    bind(db,`INSERT INTO password_records(account_id,scheme,salt,rounds,hash) SELECT ?,?,?,?,? WHERE changes()=1
      ON CONFLICT(account_id) DO UPDATE SET scheme=excluded.scheme,salt=excluded.salt,rounds=excluded.rounds,hash=excluded.hash`,
      record.account_id,next.scheme,next.salt,next.rounds,next.hash),
    bind(db,'UPDATE accounts SET auth_version=auth_version+1 WHERE id=? AND changes()=1',record.account_id),
    bind(db,'INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) SELECT ?,?,?,?,?,? WHERE changes()=1',crypto.randomUUID(),record.employee_id,'account.activate',record.employee_id,time,'{}')
  ]);
  if(!claimed.results.length)throw new RequestError(409,'Код недействителен или уже использован.');
  return {ok:true,login:record.username||record.email};
}

export async function changePassword(db,user,input,min=4,allowLegacy=false,passwordOptions={}){
  if(!modernPassword(input.password,min)||input.password===input.current)throw new RequestError(422,`Новый пароль должен отличаться и содержать не меньше ${min} символов.`);
  const current=await bind(db,`SELECT p.* FROM password_records p JOIN accounts a ON a.id=p.account_id WHERE a.employee_id=? AND a.active=1`,user.id).first();
  if(!await verifyPasswordRecord(input.current,current,allowLegacy,passwordOptions))throw new RequestError(401,'Текущий пароль неверен.');
  const next=await newPasswordRecord(input.password,min,passwordOptions);
  const [updated]=await db.batch([
    bind(db,'UPDATE password_records SET scheme=?,salt=?,rounds=?,hash=? WHERE account_id=? AND hash=? RETURNING account_id',next.scheme,next.salt,next.rounds,next.hash,current.account_id,current.hash),
    bind(db,'UPDATE accounts SET auth_version=auth_version+1 WHERE id=? AND changes()=1',current.account_id)
  ]);
  if(!updated.results.length)throw new RequestError(409,'Пароль уже изменён.');
  return {ok:true};
}

export async function adminResetPassword(db,user,employeeId,input,min=4,passwordOptions={}){
 ownerOnly(user);if(employeeId===user.id)throw new RequestError(403,'Измени свой пароль в профиле.');if(!modernPassword(input.password,min))throw new RequestError(422,`Минимум ${min} символов.`);
 const a=await bind(db,"SELECT a.id,a.auth_version,a.role_key FROM accounts a JOIN employees e ON e.id=a.employee_id WHERE a.employee_id=? AND a.role_key<>'owner' AND a.active=1 AND e.active=1",employeeId).first();if(!a)throw new RequestError(404,'Учётная запись недоступна.');guardAdministrator(user,a.role_key);const next=await newPasswordRecord(input.password,min,passwordOptions),now=Date.now();
 const [changed]=await db.batch([bind(db,"UPDATE accounts SET auth_version=auth_version+1 WHERE id=? AND auth_version=? AND role_key<>'owner' AND active=1 RETURNING id",a.id,a.auth_version),bind(db,`INSERT INTO password_records(account_id,scheme,salt,rounds,hash) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM accounts WHERE id=? AND auth_version=? AND role_key<>'owner') AND changes()=1 ON CONFLICT(account_id) DO UPDATE SET scheme=excluded.scheme,salt=excluded.salt,rounds=excluded.rounds,hash=excluded.hash`,a.id,next.scheme,next.salt,next.rounds,next.hash,a.id,a.auth_version+1),bind(db,'UPDATE account_invites SET used_at=? WHERE account_id=? AND used_at IS NULL AND EXISTS(SELECT 1 FROM password_records WHERE account_id=? AND hash=?)',now,a.id,a.id,next.hash),bind(db,'INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM password_records WHERE account_id=? AND hash=?)',crypto.randomUUID(),user.id,'employee.password_reset',employeeId,now,'{}',a.id,next.hash)]);if(!changed.results.length)throw new RequestError(409,'Учётная запись изменилась. Обнови карточку.');return {ok:true};}
