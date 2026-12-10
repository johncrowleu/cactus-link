// Fail closed: every table must be explicitly classified before a destructive reset.
const systemTables = ['app_meta','d1_migrations','_cf_KV'];
const ownerTables = ['employees','accounts','password_records','preferences','employee_personnel','storage_objects'];
export function cleanupPlan(sql, tables, {preserveAvatar = true} = {}) {
 const preserved = new Set([...systemTables,...ownerTables,...(preserveAvatar?['employee_avatars']:[])]);
 const cleared = [...new Set([...sql.matchAll(/DELETE FROM (\w+)/g)].map(m=>m[1]))].filter(t=>!preserved.has(t));
 const unknown = tables.filter(t=>!preserved.has(t)&&!cleared.includes(t));
 const missing = cleared.filter(t=>!tables.includes(t));
 if(unknown.length||missing.length)throw Error('Schema mismatch. Nothing deleted. '+[unknown.length?'Unknown: '+unknown.join(', '):'',missing.length?'Missing: '+missing.join(', '):''].filter(Boolean).join('; '));
 return cleared;
}

// Cloudflare D1 limits compound SELECTs to five terms (SQLite alone allows more).
// https://developers.cloudflare.com/d1/platform/limits/
export const D1_COMPOUND_SELECT_LIMIT = 5;
export function cleanupCounts(names, query, progress = () => {}) {
 if(!Array.isArray(names)||new Set(names).size!==names.length||names.some(t=>!/^\w+$/.test(t)))throw Error('Invalid cleanup table list.');
 const rows=[];
 for(let i=0;i<names.length;i+=D1_COMPOUND_SELECT_LIMIT){
  const batch=names.slice(i,i+D1_COMPOUND_SELECT_LIMIT);
  const result=query(batch.map(t=>`SELECT '${t}' AS table_name,count(*) AS n FROM "${t}"`).join(' UNION ALL '));
  if(!Array.isArray(result)||result.length!==batch.length||new Set(result.map(r=>r.table_name)).size!==batch.length||result.some(r=>!batch.includes(r.table_name)||!Number.isSafeInteger(r.n)||r.n<0))throw Error('Incomplete or invalid cleanup counts. Tables: '+batch.join(', '));
  rows.push(...result);
  progress(rows.length,names.length);
 }
 return rows;
}
