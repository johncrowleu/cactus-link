// Operator-only encrypted vault. No Worker credentials, SQL or plaintext attachments are published.
import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {inspectDump,verifyBackup} from './backup-workspace.mjs';
const magic=Buffer.from('CLBK02\0');
const idPattern=/^\d{8}T\d{9}Z-[a-f0-9-]{36}$/;
const hashPattern=/^[a-f0-9]{64}$/;
const objectPattern=/^obj_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const kinds=new Set(['daily','manual','pre-update']);
const maxSQL=256*1024*1024,maxFile=50*1024*1024,maxManifest=16*1024*1024;
const sha=b=>createHash('sha256').update(b).digest('hex');
const keyCheck=k=>{if(!Buffer.isBuffer(k)||k.length!==32)throw Error('Backup key must be exactly 32 bytes.');return k;};
export function loadKey(file){const s=readFileSync(file,'utf8').trim();if(!hashPattern.test(s))throw Error('Invalid backup key file.');return Buffer.from(s,'hex');}
export function generateKey(file){writeFileSync(file,randomBytes(32).toString('hex')+'\n',{mode:0o600,flag:'wx'});}
const blobName=(key,hash)=>createHmac('sha256',keyCheck(key)).update('cactus-blob-v2:'+hash).digest('hex');
const aad=label=>Buffer.from('CACTUS BACKUP v2:'+label);
const idFor=now=>now.toISOString().replace(/[-:.]/g,'')+'-'+randomUUID();
const manifestName=id=>{if(!idPattern.test(id))throw Error('Invalid backup ID.');return 'snapshots/'+id+'.enc';};
const payloadName=id=>{manifestName(id);return 'databases/'+id+'.enc';};
const blobPath=(key,hash)=>{if(!hashPattern.test(hash))throw Error('Invalid attachment hash.');return 'objects/'+blobName(key,hash)+'.enc';};
function paths(vault){for(const d of ['snapshots','databases','objects'])mkdirSync(join(vault,d),{recursive:true,mode:0o700});}
export async function locked(vault,fn){mkdirSync(vault,{recursive:true,mode:0o700});const lock=join(vault,'.backup-lock');try{mkdirSync(lock,{mode:0o700});}catch{throw Error('Backup vault busy. Never remove lock while another process is running.');}try{paths(vault);return await fn();}finally{rmSync(lock,{recursive:true,force:true});}}
function sealBytes(data,key,label){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',keyCheck(key),iv);c.setAAD(aad(label));const b=Buffer.concat([c.update(data),c.final()]);return Buffer.concat([magic,iv,c.getAuthTag(),b]);}
function openBytes(buf,key,label){if(buf.length<35||!buf.subarray(0,7).equals(magic))throw Error('Invalid encrypted backup header.');const d=createDecipheriv('aes-256-gcm',keyCheck(key),buf.subarray(7,19));d.setAAD(aad(label));d.setAuthTag(buf.subarray(19,35));return Buffer.concat([d.update(buf.subarray(35)),d.final()]);}
// Bound the read before opening. Authenticated contents are written only to private staging.
function readBound(file,max){const n=statSync(file).size;if(n<35||n>max+35)throw Error('Encrypted payload size outside limits.');return readFileSync(file);}
function atomic(file,bytes){const tmp=file+'.'+randomUUID()+'.partial';try{writeFileSync(tmp,bytes,{mode:0o600,flag:'wx'});renameSync(tmp,file);}finally{rmSync(tmp,{force:true});}}
function validatedManifest(m,id){
 if(!m||m.format!==2||m.id!==id||!idPattern.test(id)||!kinds.has(m.kind)||!Number.isFinite(Date.parse(m.createdAt))||!Number.isSafeInteger(m.schema)||m.schema<1||m.schema>58||typeof m.databaseId!=='string'||!m.databaseId||!Number.isSafeInteger(m.sql?.bytes)||m.sql.bytes<1||m.sql.bytes>maxSQL||!hashPattern.test(m.sql?.sha256??'')||!Array.isArray(m.objects)||!Number.isSafeInteger(m.counts?.employees)||m.counts.employees<1||!Number.isSafeInteger(m.counts?.accounts)||m.counts.accounts<1)throw Error('Invalid backup manifest.');
 const ids=new Set();for(const x of m.objects){if(!objectPattern.test(x.id)||ids.has(x.id)||!hashPattern.test(x.hash)||!Number.isSafeInteger(x.bytes)||x.bytes<1||x.bytes>maxFile)throw Error('Invalid attachment manifest.');ids.add(x.id);}
 return m;
}
export function readManifest(vault,key,id){const name=manifestName(id);return validatedManifest(JSON.parse(openBytes(readBound(join(vault,name),maxManifest),key,name)),id);}
export function listSnapshots(vault,key){if(!existsSync(join(vault,'snapshots')))return [];return readdirSync(join(vault,'snapshots')).filter(x=>x.endsWith('.enc')).map(x=>readManifest(vault,key,x.slice(0,-4))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id));}
function checkedPayload(vault,key,name,hash,bytes,max){const plain=openBytes(readBound(join(vault,name),max),key,name);if(plain.length!==bytes||sha(plain)!==hash)throw Error('Backup payload checksum mismatch: '+name);return plain;}
async function readAttachment(bucket,obj){const r=await bucket?.get(obj.id);if(!r||r.size!==obj.bytes||!r.body)throw Error('Missing or truncated attachment: '+obj.id);const chunks=[];let size=0;for await(const chunk of Readable.fromWeb(r.body)){size+=chunk.length;if(size>obj.bytes)throw Error('Attachment exceeds declared size.');chunks.push(chunk);}const b=Buffer.concat(chunks);if(size!==obj.bytes||sha(b)!==obj.hash)throw Error('Attachment checksum mismatch: '+obj.id);return b;}
export async function createSnapshot({vault,key,sql,bucket,kind='manual',now=new Date(),databaseId,onProgress=()=>{}}){
 if(!kinds.has(kind))throw Error('Invalid backup type.');keyCheck(key);
 const data=await verifyBackup(sql);if(data.manifest.databaseId!==databaseId)throw Error('Backup belongs to another database.');
 if(data.objects.some(x=>x.state!=='ready'))throw Error('Unfinished storage objects; retry in a quiet window.');
 const id=idFor(now),name=manifestName(id),payload=payloadName(id);
 const m=validatedManifest({format:2,id,kind,createdAt:now.toISOString(),databaseId,schema:data.schema,counts:data.counts,sql:data.manifest.sql,objects:data.objects.map(({id,bytes,hash})=>({id,bytes,hash}))},id);
 return locked(vault,async()=>{
  if(listSnapshots(vault,key).some(x=>x.databaseId!==databaseId))throw Error('Vault belongs to another database.');
  let reused=0,added=0;for(const obj of m.objects){const blob=blobPath(key,obj.hash),path=join(vault,blob);if(existsSync(path)){checkedPayload(vault,key,blob,obj.hash,obj.bytes,maxFile);reused++;}else{const b=await readAttachment(bucket,obj);atomic(path,sealBytes(b,key,blob));checkedPayload(vault,key,blob,obj.hash,obj.bytes,maxFile);added++;}onProgress(added+reused,m.objects.length);}
  const sqlBytes=readFileSync(sql);if(sqlBytes.length!==m.sql.bytes||sha(sqlBytes)!==m.sql.sha256)throw Error('SQL changed during backup.');
  atomic(join(vault,payload),sealBytes(sqlBytes,key,payload));checkedPayload(vault,key,payload,m.sql.sha256,m.sql.bytes,maxSQL);
  const mb=Buffer.from(JSON.stringify(m));if(mb.length>maxManifest)throw Error('Manifest too large.');
  atomic(join(vault,name),sealBytes(mb,key,name));readManifest(vault,key,id);
  return {manifest:m,added,reused};
 });
}
export function verifySnapshot(vault,key,id){const m=readManifest(vault,key,id);checkedPayload(vault,key,payloadName(id),m.sql.sha256,m.sql.bytes,maxSQL);for(const obj of m.objects)checkedPayload(vault,key,blobPath(key,obj.hash),obj.hash,obj.bytes,maxFile);return m;}
// Recovery is always a NEW local directory and a SQLite database, never the current cloud database.
export async function recoverSnapshot(vault,key,id,target){
 const m=readManifest(vault,key,id);mkdirSync(target,{mode:0o700});let ok=false;
 try{const sql=join(target,'source.sql'),dbFile=join(target,'recovered.sqlite'),files=join(target,'files');mkdirSync(files,{mode:0o700});
  writeFileSync(sql,checkedPayload(vault,key,payloadName(id),m.sql.sha256,m.sql.bytes,maxSQL),{mode:0o600,flag:'wx'});
  const restored=inspectDump(sql,{target:dbFile});if(restored.schema!==m.schema||JSON.stringify(restored.counts)!==JSON.stringify(m.counts)||JSON.stringify(restored.objects.map(({id,hash,bytes})=>({id,bytes,hash})))!==JSON.stringify(m.objects))throw Error('Restored database differs from manifest.');
  rmSync(sql);for(const obj of m.objects)writeFileSync(join(files,obj.id),checkedPayload(vault,key,blobPath(key,obj.hash),obj.hash,obj.bytes,maxFile),{flag:'wx',mode:0o600});
  const db=new DatabaseSync(dbFile);try{db.exec('PRAGMA foreign_keys=ON; BEGIN;');for(const table of ['push_devices','push_queue','session_devices','sessions','account_invites','login_limits'])if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))db.exec('DELETE FROM '+table+';');if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='integration_connections'").get())db.exec("UPDATE integration_connections SET secret_box='',enabled=0,status='reconnect',info_json='{}',revision=revision+1; UPDATE integration_rules SET enabled=0; DELETE FROM integration_operations; DELETE FROM integration_jobs; DELETE FROM integration_api_keys;");db.exec("UPDATE accounts SET auth_version=auth_version+1; DELETE FROM app_meta WHERE key='backup_status_v2'; COMMIT;");if(db.prepare('PRAGMA foreign_key_check').get())throw Error('Recovered foreign-key check failed.');if(Object.values(db.prepare('PRAGMA integrity_check').get())[0]!=='ok')throw Error('Recovered integrity check failed.');}finally{db.close();}
  writeFileSync(join(target,'recovery.json'),JSON.stringify({id:m.id,createdAt:m.createdAt,schema:m.schema,counts:m.counts,files:m.objects.length,sessionsRemoved:true},null,2),{flag:'wx',mode:0o600});ok=true;return m;
 }finally{if(!ok)rmSync(target,{recursive:true,force:true});}
}
// Retain latest of each day/week/month. Manual snapshots never expire automatically.
const dayMs=86400000;
const dateInZone=(ms,zone)=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ms));
const weekStart=day=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10);};
export function retention(items,now=new Date(),zone='Asia/Vladivostok'){
 const keep=new Set(),days=new Set(),weeks=new Set(),months=new Set(),today=dateInZone(+now,zone),anchor=Date.parse(today+'T00:00:00Z');
 const sorted=[...items].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id));
 if(sorted.length)keep.add(sorted[0].id);
 for(const x of sorted){if(x.kind==='manual'){keep.add(x.id);continue;}const day=dateInZone(Date.parse(x.createdAt),zone),age=(anchor-Date.parse(day+'T00:00:00Z'))/dayMs;if(age<0){keep.add(x.id);continue;}if(x.kind==='pre-update'){if(age<30)keep.add(x.id);continue;}const w=weekStart(day),mon=day.slice(0,7),current=today.slice(0,7);const monthAge=(+current.slice(0,4)-+mon.slice(0,4))*12+(+current.slice(5)-+mon.slice(5));const weekAge=(Date.parse(weekStart(today)+'T00:00:00Z')-Date.parse(w+'T00:00:00Z'))/dayMs/7;
 if(age<14&&!days.has(day)){days.add(day);keep.add(x.id);}if(weekAge<8&&!weeks.has(w)){weeks.add(w);keep.add(x.id);}if(monthAge<12&&!months.has(mon)){months.add(mon);keep.add(x.id);}}
 return {keep:sorted.filter(x=>keep.has(x.id)),remove:sorted.filter(x=>!keep.has(x.id))};
}
export async function pruneVault(vault,key,now=new Date()){return locked(vault,async()=>{const all=listSnapshots(vault,key),plan=retention(all,now);if(!all.length)return {removed:0,objects:0};for(const x of plan.keep)verifySnapshot(vault,key,x.id);const referenced=new Set(plan.keep.flatMap(m=>m.objects.map(o=>blobPath(key,o.hash))));for(const x of plan.remove){rmSync(join(vault,manifestName(x.id)));rmSync(join(vault,payloadName(x.id)),{force:true});}let objects=0;for(const f of readdirSync(join(vault,'objects'))){if(!/^[a-f0-9]{64}\.enc$/.test(f)||referenced.has('objects/'+f))continue;rmSync(join(vault,'objects',f));objects++;}return {removed:plan.remove.length,objects};});}
export function snapshotPaths(m,key){return [...new Set(m.objects.map(o=>blobPath(key,o.hash))),payloadName(m.id),manifestName(m.id)];}
// Remote adapter only accepts exact derived paths. Manifest is committed last after round-trip checks.
export async function mirrorSnapshot(vault,key,id,remote){return locked(vault,async()=>{const m=verifySnapshot(vault,key,id),names=snapshotPaths(m,key);for(const name of names){const path=join(vault,name);await remote.ensure(name,path); }return m;});}
export async function fetchSnapshot(vault,key,id,remote){return locked(vault,async()=>{const name=manifestName(id),staging=mkdtempSync(join(vault,'.fetch-'));try{paths(staging);await remote.download(name,join(staging,name));const m=readManifest(staging,key,id);for(const n of snapshotPaths(m,key).filter(x=>x!==name)){await remote.download(n,join(staging,n));}verifySnapshot(staging,key,id);if(listSnapshots(vault,key).some(x=>x.databaseId!==m.databaseId))throw Error('Vault belongs to another database.');for(const n of snapshotPaths(m,key)){const to=join(vault,n),from=join(staging,n);if(existsSync(to)){if(n===name){if(JSON.stringify(readManifest(vault,key,id))!==JSON.stringify(m))throw Error('Snapshot ID collision.');}else if(n===payloadName(id))checkedPayload(vault,key,n,m.sql.sha256,m.sql.bytes,maxSQL);else{const o=m.objects.find(x=>blobPath(key,x.hash)===n);checkedPayload(vault,key,n,o.hash,o.bytes,maxFile);}continue;}renameSync(from,to);}return verifySnapshot(vault,key,id);}finally{rmSync(staging,{recursive:true,force:true});}});}

// Export just one authenticated attachment without overwriting a local file.
export function extractAttachment(vault,key,id,objectId,target){const m=readManifest(vault,key,id),o=m.objects.find(x=>x.id===objectId);if(!o)throw Error('Attachment not in snapshot.');const bytes=checkedPayload(vault,key,blobPath(key,o.hash),o.hash,o.bytes,maxFile);writeFileSync(target,bytes,{flag:'wx',mode:0o600});return {bytes:o.bytes,hash:o.hash};}
export async function removeSnapshot(vault,key,id,confirm){if(confirm!==id)throw Error('Repeat the exact snapshot ID to confirm local deletion.');return locked(vault,async()=>{const all=listSnapshots(vault,key);if(!all.some(x=>x.id===id))throw Error('Snapshot not found.');if(all.length<2||all[0].id===id)throw Error('Cannot delete the newest or only backup.');const keep=all.filter(x=>x.id!==id);for(const x of keep)verifySnapshot(vault,key,x.id);const refs=new Set(keep.flatMap(m=>m.objects.map(o=>blobPath(key,o.hash))));rmSync(join(vault,manifestName(id)));rmSync(join(vault,payloadName(id)),{force:true});for(const f of readdirSync(join(vault,'objects')))if(/^[a-f0-9]{64}\.enc$/.test(f)&&!refs.has('objects/'+f))rmSync(join(vault,'objects',f));return {removed:id};});}
