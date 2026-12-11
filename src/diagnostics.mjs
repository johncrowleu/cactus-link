import {RequestError} from './core/http.mjs';
export const RELEASE='26.12.68';
export const SCHEMA='58';
// Read-only, aggregate checks. No IDs, passwords, names, configuration variables or tokens returned.
const checks=[
 ['accounts',`SELECT EXISTS(SELECT 1 FROM accounts a LEFT JOIN employees e ON e.id=a.employee_id WHERE e.id IS NULL) AS issue`],
 ['credentials',`SELECT EXISTS(SELECT 1 FROM accounts a JOIN employees e ON e.id=a.employee_id WHERE a.active=1 AND e.active=1 AND a.role_key='owner' AND NOT EXISTS(SELECT 1 FROM password_records p WHERE p.account_id=a.id)) AS issue`],
 ['activation',`SELECT EXISTS(SELECT 1 FROM accounts a JOIN employees e ON e.id=a.employee_id WHERE a.active=1 AND e.active=1 AND a.role_key<>'owner' AND NOT EXISTS(SELECT 1 FROM password_records p WHERE p.account_id=a.id)) AS issue`],
 ['storage',`SELECT (
  EXISTS(SELECT 1 FROM admin_documents r LEFT JOIN storage_objects o ON o.id=r.object_id WHERE r.object_id IS NOT NULL AND (o.id IS NULL OR o.state<>'ready')) OR
  EXISTS(SELECT 1 FROM chat_direct_files r LEFT JOIN storage_objects o ON o.id=r.object_id WHERE r.object_id IS NOT NULL AND (o.id IS NULL OR o.state<>'ready')) OR
  EXISTS(SELECT 1 FROM chat_group_messages r LEFT JOIN storage_objects o ON o.id=r.object_id WHERE r.object_id IS NOT NULL AND (o.id IS NULL OR o.state<>'ready')) OR
  EXISTS(SELECT 1 FROM chat_stickers r LEFT JOIN storage_objects o ON o.id=r.object_id WHERE r.object_id IS NOT NULL AND (o.id IS NULL OR o.state<>'ready')) OR
  EXISTS(SELECT 1 FROM hr_document_versions r LEFT JOIN storage_objects o ON o.id=r.object_id WHERE r.object_id IS NOT NULL AND (o.id IS NULL OR o.state<>'ready')) OR
  EXISTS(SELECT 1 FROM hr_document_versions r LEFT JOIN storage_objects o ON o.id=r.source_object_id WHERE r.source_object_id IS NOT NULL AND (o.id IS NULL OR o.state<>'ready')) OR
  EXISTS(SELECT 1 FROM employee_avatars r LEFT JOIN storage_objects o ON o.id=r.object_id WHERE r.object_id IS NOT NULL AND (o.id IS NULL OR o.state<>'ready')) OR
  EXISTS(SELECT 1 FROM task_attachments r LEFT JOIN storage_objects o ON o.id=r.object_id WHERE (o.id IS NULL OR o.state<>'ready')) OR
  EXISTS(SELECT 1 FROM company_task_comments r LEFT JOIN storage_objects o ON o.id=r.object_id WHERE r.object_id IS NOT NULL AND (o.id IS NULL OR o.state<>'ready')) OR
  EXISTS(SELECT 1 FROM transport_shifts t JOIN storage_objects o ON o.id IN(t.start_photo,t.car_photo,t.end_photo) WHERE o.state<>'ready') OR
  EXISTS(SELECT 1 FROM transport_fuel f LEFT JOIN storage_objects o ON o.id=f.photo WHERE o.id IS NULL OR o.state<>'ready') OR
  EXISTS(SELECT 1 FROM transport_shift_history h JOIN storage_objects o ON o.id IN(h.start_photo,h.car_photo,h.end_photo) WHERE o.state<>'ready') OR
  EXISTS(SELECT 1 FROM transport_fuel_history h LEFT JOIN storage_objects o ON o.id=h.photo WHERE o.id IS NULL OR o.state<>'ready')
 ) AS issue`],
 ['roles',`SELECT NOT EXISTS(SELECT 1 FROM accounts a JOIN employees e ON e.id=a.employee_id WHERE a.role_key='owner' AND a.active=1 AND e.active=1) AS issue`],
];
export async function diagnostics(db,user,storageConfigured=false) {
 if(!user.owner)throw new RequestError(403,'Раздел недоступен.');
 const schema=await db.prepare("SELECT value FROM app_meta WHERE key='schema_version'").first();
 const result=await db.batch(checks.map(([,sql])=>db.prepare(sql)));
 const items=[{key:'schema',status:schema?.value===SCHEMA?'ok':'warning'},...checks.map(([key],i)=>({key,status:result[i]?.results?.[0]?.issue===0?'ok':key==='activation'?'pending':'warning'}))];
 items.push({key:'storageBinding',status:storageConfigured?'configured':'warning'});
 return {release:RELEASE,schema:schema?.value??null,checkedAt:Date.now(),checks:items,ok:items.every(x=>x.status!=='warning')};
}
