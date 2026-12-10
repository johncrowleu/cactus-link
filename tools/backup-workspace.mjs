import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,createWriteStream,readFileSync,writeFileSync,statSync,mkdirSync,renameSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
export const formatVersion=1;
const objectPattern=/^obj_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const shaPattern=/^[a-f0-9]{64}$/;
export async function digest(file){const hash=createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);return hash.digest('hex');}
function atomicJson(file,data){const pending=file+'.'+randomUUID()+'.tmp';try{writeFileSync(pending,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});renameSync(pending,file);}finally{rmSync(pending,{force:true});}}
// Execute only a trusted SQL dump produced by the local Wrangler export command.
// Never use this utility to import an SQL file obtained from a third party.
export function inspectDump(file,{target=':memory:'}={}){
 if(target!==':memory:'&&existsSync(target))throw Error('Restore target already exists. No overwrite.');
 const size=statSync(file).size;
 if(!size||size>256*1024*1024)throw Error('Empty or >256 MiB SQL export; use a separate SQLite recovery workflow.');
 const db=new DatabaseSync(target,{allowExtension:false});
 let failed=true;
 try{
  db.exec('PRAGMA foreign_keys=OFF;');
  db.exec(readFileSync(file,'utf8'));
  db.exec('PRAGMA foreign_keys=ON;');
  const integrity=db.prepare('PRAGMA integrity_check').all();
  if(integrity.length!==1||Object.values(integrity[0])[0]!=='ok')throw Error('SQLite integrity check failed.');
  if(db.prepare('PRAGMA foreign_key_check').get())throw Error('Foreign key integrity check failed.');
  const meta=Object.fromEntries(db.prepare('SELECT key,value FROM app_meta').all().map(r=>[r.key,r.value]));
  if(meta.manual_synthetic_test!=='manual-v1'||meta.workspace_release!=='0.1'||!/^\d+$/.test(meta.schema_version))throw Error('Not a CACTUS working workspace backup.');
  const schema=Number(meta.schema_version);
  if(schema<1||schema>58)throw Error('Unknown database schema.');
  const counts={employees:db.prepare('SELECT count(*) n FROM employees').get().n,accounts:db.prepare('SELECT count(*) n FROM accounts').get().n};
  if(!counts.accounts||!db.prepare("SELECT 1 FROM accounts WHERE role_key='owner' AND active=1").get())throw Error('No active owner in backup.');
  const objects=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='storage_objects'").get()?db.prepare("SELECT id,bytes,hash,state FROM storage_objects ORDER BY id").all():[];
  failed=false;return {schema,counts,objects};
 }finally{db.close();if(failed&&target!==':memory:')rmSync(target,{force:true});}
}
export async function sealBackup(file,databaseId){
 const data=inspectDump(file),manifest={format:formatVersion,createdAt:new Date().toISOString(),databaseId,schema:data.schema,counts:data.counts,sql:{bytes:statSync(file).size,sha256:await digest(file)},objects:data.objects.length};
 atomicJson(file+'.manifest.json',manifest);return manifest;
}
export async function verifyBackup(file,{target=':memory:'}={}){
 const manifest=JSON.parse(readFileSync(file+'.manifest.json','utf8'));
 if(manifest.format!==formatVersion||!shaPattern.test(manifest.sql?.sha256??'')||statSync(file).size!==manifest.sql.bytes||await digest(file)!==manifest.sql.sha256)throw Error('SQL backup checksum mismatch.');
 const data=inspectDump(file,{target});
 if(data.schema!==manifest.schema||data.counts.accounts!==manifest.counts.accounts||data.counts.employees!==manifest.counts.employees||data.objects.length!==manifest.objects){if(target!==':memory:')rmSync(target,{force:true});throw Error('Backup contents differ from manifest.');}
 return {manifest,...data};
}
function validateObject(obj){if(!objectPattern.test(obj.id)||!Number.isSafeInteger(obj.bytes)||obj.bytes<1||obj.bytes>52428800||!shaPattern.test(obj.hash))throw Error('Invalid object metadata in backup.');}
export async function backupFiles(sql,bucket,outDir,onProgress=()=>{}){
 const verified=await verifyBackup(sql),objects=verified.objects.filter(x=>x.state==='ready');
 if(verified.objects.some(x=>x.state!=='ready'))throw Error('Storage contains unfinished objects; retry during a quiet maintenance window.');
 for(const obj of objects)validateObject(obj);
 mkdirSync(outDir,{recursive:false,mode:0o700});
 const files=[];
 for(const obj of objects){
  const path=join(outDir,obj.id),pending=path+'.partial';
  try{
   const r=await bucket.get(obj.id);if(!r||r.size!==obj.bytes)throw Error('Missing or truncated attachment: '+obj.id);
   const hash=createHash('sha256');let size=0;
   await pipeline(Readable.fromWeb(r.body),new Transform({transform(chunk,enc,cb){size+=chunk.length;if(size>obj.bytes)return cb(Error('Unexpected attachment size'));hash.update(chunk);cb(null,chunk);}}),createWriteStream(pending,{flags:'wx',mode:0o600}));
   if(size!==obj.bytes||hash.digest('hex')!==obj.hash)throw Error('Attachment checksum mismatch: '+obj.id);
   renameSync(pending,path);files.push({id:obj.id,bytes:obj.bytes,sha256:obj.hash});onProgress(files.length,objects.length);
  }finally{rmSync(pending,{force:true});}
 }
 atomicJson(join(outDir,'manifest.json'),{format:formatVersion,sqlSha256:verified.manifest.sql.sha256,files});
 return {files:files.length,bytes:files.reduce((n,x)=>n+x.bytes,0)};
}
export async function verifyFiles(sql,outDir){
 const data=await verifyBackup(sql),m=JSON.parse(readFileSync(join(outDir,'manifest.json'),'utf8'));
 if(data.objects.some(x=>x.state!=='ready')||m.format!==formatVersion||m.sqlSha256!==data.manifest.sql.sha256||!Array.isArray(m.files)||m.files.length!==data.objects.length)throw Error('Attachment manifest is incomplete or belongs to another SQL backup.');
 const expected=new Map(data.objects.map(o=>[o.id,o]));
 for(const file of m.files){const x=expected.get(file.id);if(!x)throw Error('Unknown or duplicate file in manifest.');validateObject(x);const path=join(outDir,x.id);if(file.bytes!==x.bytes||file.sha256!==x.hash||statSync(path).size!==x.bytes||await digest(path)!==x.hash)throw Error('Attachment verification failed: '+x.id);expected.delete(x.id);}
 return {files:m.files.length};
}
