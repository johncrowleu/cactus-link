import {taskKeys,taskAction} from './task-access.mjs';
import {readPolicy,encodePolicy,enforceCompanyPolicy,scopedKeys,switchKeys} from './access-policy.mjs';
const sorted=v=>[...new Set(v)].sort();const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);const scope=(p,k)=>[p.scopes[k]||'none',sorted(p.departmentScopes?.[k]||[])];
export const profileMarker='acl:position:v1';
export function actionDefaults(policy){
 return Object.fromEntries(taskKeys.map(key=>[key,taskAction({policy,canTasks:true,canTasksWrite:true},key)]));
}
export function personalActionModes(entries,current,baseline){
 const modes={},now=actionDefaults(current),base=actionDefaults(baseline);
 for(const key of taskKeys){
   const pin=entries.find(x=>x==='acl:pin:allow:'+key||x==='acl:pin:deny:'+key);
   if(pin)modes[key]=pin.split(':')[2];
   else if(now[key]!==base[key])modes[key]=now[key]?'allow':'deny';
 }
 return modes;
}
const moduleKeys=['chat.use','tasks.read','quiz.use','events.read','documents.use','vacation.request_change','revision.manage','revision.check','quiz.manage'];
export async function profileEntries(db,profile){
 if(!profile)return [];
 const grants=JSON.parse(profile.permissions_json||'[]');
 if(!profile.policy_json)return grants;
 const policy=JSON.parse(profile.policy_json);
 const acl=(await encodePolicy(db,policy)).filter(x=>x!=='acl:delegation:v1'||policy.delegated===true);
 const denied=policy.moduleRules?moduleKeys.filter(key=>!grants.includes(key)&&!(key==='tasks.read'&&grants.includes('tasks.write'))).map(key=>'acl:base-deny:'+key):[];
 return [...grants,...acl,...denied];
}
export function reconcilePosition({oldRole,oldEntries,priorRole,priorEntries,nextRole,nextEntries,managed,department}){
 const modules=entries=>entries.filter(x=>!x.startsWith('acl:'));const oldModules=modules(oldEntries),priorModules=modules(priorEntries),nextModules=new Set(modules(nextEntries));
 const personal=new Map();
 for(const entry of oldEntries){
   const match=/^acl:module:(allow|deny):([a-z.]+)$/.exec(entry);
   if(match)personal.set(match[2],match[1]);
 }
 for(const key of new Set([...oldModules,...priorModules])){
   if(!personal.has(key)&&oldModules.includes(key)!==priorModules.includes(key))
     personal.set(key,oldModules.includes(key)?'allow':'deny');
 }
 for(const [key,mode] of personal)if(mode==='allow')nextModules.add(key);else nextModules.delete(key);
 const old=readPolicy(oldRole,oldModules,oldEntries),prior=readPolicy(priorRole,priorModules,priorEntries),next=readPolicy(nextRole,[...nextModules],nextEntries);const effective=(r,p)=>enforceCompanyPolicy(r,p,managed,department);const current=effective(oldRole,old),baseline=effective(priorRole,prior),proposed=effective(nextRole,next);const keys=new Set(old.overrides||[]);let out=[...nextEntries.filter(x=>x.startsWith('acl:')&&!x.startsWith('acl:override:')&&x!==profileMarker),...nextModules,...[...personal].map(([key,mode])=>'acl:module:'+mode+':'+key),profileMarker];
 // A legacy profile uses dynamic role defaults. Materialize its inherited policy only if it
 // needs to carry personal exceptions; use managed scope rather than freeze the hierarchy.
 const explicit=(k)=>keys.has(k)||!same(scope(current,k),scope(baseline,k));
 const switches=switchKeys.filter(k=>keys.has(k)||current.switches[k]!==baseline.switches[k]);const actionModes=personalActionModes(oldEntries,current,baseline);const actionChanged=Object.keys(actionModes).length>0;
 const changes=scopedKeys.filter(explicit);if(!changes.length&&!switches.length&&!actionChanged)return sorted(out);
 if(!next.delegated){out=out.filter(x=>!x.startsWith('acl:scope:')&&!x.startsWith('acl:dept:')&&!x.startsWith('acl:switch:')&&!x.startsWith('acl:action:')&&x!=='acl:tasks:v2');out.push('acl:v1','acl:delegation:v1');for(const k of scopedKeys){const val=proposed.scopes[k];const isManaged=nextRole==='manager'&&val==='selected'&&same(sorted(proposed.departmentScopes[k]||[]),sorted(managed));out.push('acl:scope:'+k+':'+(isManaged?'managed':val));if(val==='selected'&&!isManaged)for(const d of proposed.departmentScopes[k]||[])out.push('acl:dept:'+k+':'+d);}for(const k of switchKeys)if(proposed.switches[k])out.push('acl:switch:'+k);if(proposed.actions){out.push('acl:tasks:v2');for(const [k,v] of Object.entries(proposed.actions))if(v)out.push('acl:action:'+k);}}
 for(const k of changes){out=out.filter(x=>!x.startsWith('acl:scope:'+k+':')&&!x.startsWith('acl:dept:'+k+':'));out.push('acl:scope:'+k+':'+current.scopes[k],'acl:override:'+k);if(current.scopes[k]==='selected')for(const d of current.departmentScopes[k]||[])out.push('acl:dept:'+k+':'+d);}
 for(const k of switches){out=out.filter(x=>x!=='acl:switch:'+k);if(current.switches[k])out.push('acl:switch:'+k);out.push('acl:override:'+k);}
 if(actionChanged){out=out.filter(x=>!x.startsWith('acl:action:')&&x!=='acl:tasks:v2');const values=actionDefaults(proposed);for(const [key,mode] of Object.entries(actionModes)){values[key]=mode==='allow';out.push('acl:pin:'+mode+':'+key);}out.push('acl:tasks:v2','acl:override:actions');for(const [key,on] of Object.entries(values))if(on)out.push('acl:action:'+key);}
 return sorted(out.filter(x=>x!=='acl:partial:v1'));
}
// All changes are in the same D1 batch as the position edit. The NOT NULL constraint
// aborts the transaction if a concurrent account edit invalidates any expected version.
export async function propagatePosition(db,profile,nextRole,nextEntries,actor){if(!profile)return [];const priorEntries=await profileEntries(db,profile);const rows=(await db.prepare(`SELECT a.id,a.role_key,a.auth_version,e.department_id,(SELECT json_group_array(permission_key) FROM permission_overrides WHERE account_id=a.id AND allowed=1) entries,(WITH RECURSIVE tree(id) AS (SELECT id FROM departments WHERE active=1 AND leader_id=e.id UNION SELECT d.id FROM departments d JOIN tree t ON t.id=d.parent_id WHERE d.active=1) SELECT json_group_array(id) FROM tree) managed FROM accounts a JOIN employees e ON e.id=a.employee_id JOIN position_catalog p ON p.id=e.position_catalog_id WHERE a.role_preset_id=? AND p.role_preset_id=? AND a.role_key=? AND e.id<>? AND a.role_key NOT IN ('owner','administrator')`).bind(profile.id,profile.id,profile.base_role,actor.id).all()).results;const updates=rows.map(r=>({id:r.id,v:r.auth_version,entries:reconcilePosition({oldRole:r.role_key,oldEntries:JSON.parse(r.entries||'[]'),priorRole:profile.base_role,priorEntries,nextRole,nextEntries,managed:JSON.parse(r.managed||'[]'),department:r.department_id})}));if(!updates.length)return [];const value=JSON.stringify(updates);if(value.length>800000)throw Error('Слишком много сотрудников для одного обновления должности.');return [db.prepare(`UPDATE accounts SET role_key=CASE WHEN auth_version=(SELECT json_extract(value,'$.v') FROM json_each(?) WHERE json_extract(value,'$.id')=accounts.id) THEN ? ELSE NULL END,auth_version=auth_version+1 WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(?))`).bind(value,nextRole,value),db.prepare(`DELETE FROM permission_overrides WHERE account_id IN (SELECT json_extract(value,'$.id') FROM json_each(?)) AND (permission_key LIKE 'acl:%' OR permission_key IN ('revision.manage','revision.check','chat.use','quiz.use','quiz.manage','tasks.read','tasks.write','events.read','documents.use','vacation.request_change'))`).bind(value),db.prepare(`INSERT OR REPLACE INTO permission_overrides(account_id,permission_key,allowed) SELECT json_extract(u.value,'$.id'),p.value,1 FROM json_each(?) u,json_each(u.value,'$.entries') p`).bind(value),db.prepare(`UPDATE account_invites SET used_at=? WHERE used_at IS NULL AND account_id IN (SELECT json_extract(value,'$.id') FROM json_each(?))`).bind(Date.now(),value)];}
