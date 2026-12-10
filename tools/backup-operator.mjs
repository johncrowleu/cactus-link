import {existsSync,readFileSync,mkdirSync,mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {resolve,join,dirname,basename,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {generateKey,loadKey,createSnapshot,verifySnapshot,recoverSnapshot,listSnapshots,pruneVault,mirrorSnapshot,fetchSnapshot,extractAttachment,removeSnapshot} from './encrypted-backup.mjs';
import {digest} from './backup-workspace.mjs';
const configPath=()=>resolve(process.env.CACTUS_BACKUP_CONFIG||'private-data/backup-config.json');
function actualPath(p){p=resolve(p);if(existsSync(p))return realpathSync(p);const parent=dirname(p);if(parent===p)return p;return join(actualPath(parent),basename(p));}
function contains(parent,child){let a=actualPath(parent),b=actualPath(child);if(process.platform==='win32'){a=a.toLowerCase();b=b.toLowerCase();}const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+(process.platform==='win32'?'\\':'/')));}
function requirePrivate(path){if(contains(resolve('public'),path))throw Error('Cannot write private data under public.');}

export function operatorConfig(){
 const path=configPath(),c=JSON.parse(readFileSync(path,'utf8')),base=dirname(path);
 if(typeof c.vault!=='string'||!c.vault||typeof c.keyFile!=='string'||!c.keyFile)throw Error('Configure vault and keyFile in private backup config.');
 const vault=resolve(base,c.vault),keyFile=resolve(base,c.keyFile);
 const pub=resolve('public');if(contains(pub,vault)||contains(pub,keyFile)||contains(vault,keyFile)||contains(pub,path)||contains(vault,path))throw Error('Keep the vault, configuration and key outside public; key/config must not be inside vault.');
 if(c.r2Bucket!=null&&c.r2Bucket!=='cactus-link-v24-backups')throw Error('Use only dedicated private R2 bucket cactus-link-v24-backups.');
 return {vault,keyFile,r2Bucket:c.r2Bucket||null,b2KeyId:process.env.CACTUS_BACKUP_B2_KEY_ID||c.b2KeyId,b2ApplicationKey:process.env.CACTUS_BACKUP_B2_APPLICATION_KEY||c.b2ApplicationKey};
}
export function remoteR2(bucket){
 if(bucket!=='cactus-link-v24-backups')throw Error('Dedicated backup bucket required.');
 const cli=resolve('node_modules/wrangler/bin/wrangler.js');if(!existsSync(cli))throw Error('Install Wrangler before R2 backup.');
 const safe=/^(?:objects\/[a-f0-9]{64}|(?:databases|snapshots)\/\d{8}T\d{9}Z-[a-f0-9-]{36})\.enc$/;
 function command(action,name,file){if(!safe.test(name))throw Error('Invalid R2 backup object.');return spawnSync(process.execPath,[cli,'r2','object',action,bucket+'/'+name,'--remote','--file',file,'--config','wrangler.manual.jsonc'],{stdio:['ignore','pipe','pipe'],encoding:'utf8',maxBuffer:1024*1024,env:{...process.env,WRANGLER_SEND_METRICS:'false'}});}
 function requireOk(r){if(r.error||r.status!==0)throw Error('R2 operation failed. Check private bucket and Wrangler access.');}
 return {async download(name,file){requireOk(command('get',name,file));},async ensure(name,file){const dir=mkdtempSync(join(dirname(file),'.r2-check-')),copy=join(dir,'download.enc');try{const r=command('get',name,copy);if(r.status===0&&!r.error){if(await digest(file)!==await digest(copy))throw Error('Existing R2 encrypted object differs; no overwrite.');return;}if(r.error||!/(?:NoSuchKey|specified key does not exist|object (?:was )?not found|\b404\b|could not find object|does not exist)/i.test((r.stderr||'')+' '+(r.stdout||'')))throw Error('R2 read failed without a confirmed missing object; no upload attempted.');rmSync(copy,{force:true});requireOk(command('put',name,file));requireOk(command('get',name,copy));if(await digest(file)!==await digest(copy))throw Error('R2 round-trip checksum mismatch.');}finally{rmSync(dir,{recursive:true,force:true});}}};
}
export async function backupFromExport({config,sql,databaseId,bucket,kind,onProgress}){
 const key=loadKey(config.keyFile);const result=await createSnapshot({vault:config.vault,key,sql,bucket,kind,databaseId,onProgress});
 let remote=false;if(config.r2Bucket){await mirrorSnapshot(config.vault,key,result.manifest.id,remoteR2(config.r2Bucket));remote=true;}
 const verified=verifySnapshot(config.vault,key,result.manifest.id);return {...result,manifest:verified,remote};
}
export function report(result){const m=result.manifest;return {id:m.id,createdAt:m.createdAt,kind:m.kind,schema:m.schema,files:m.objects.length,bytes:m.sql.bytes+m.objects.reduce((n,o)=>n+o.bytes,0),remote:result.remote===true};}
async function main(){const [mode,id,target,extra]=process.argv.slice(2),c=operatorConfig();if(mode==='keygen'){mkdirSync(dirname(c.keyFile),{recursive:true,mode:0o700});generateKey(c.keyFile);console.log('Key generated. Keep a separate secure copy; loss of this key makes backups unrecoverable.');return;}
 const key=loadKey(c.keyFile);
 if(mode==='list'){console.log(JSON.stringify(listSnapshots(c.vault,key).map(m=>report({manifest:m,remote:false})).map(({remote,...m})=>m),null,2));return;}
 if(mode==='prune'){console.log(await pruneVault(c.vault,key));return;}
 if(!id)throw Error('Specify snapshot ID from list.');
 if(mode==='verify'){const m=verifySnapshot(c.vault,key,id);console.log('Authenticated backup: '+m.id+'; files: '+m.objects.length);return;}
 if(mode==='mirror'||mode==='fetch'){if(!c.r2Bucket)throw Error('R2 bucket not configured.');const m=await (mode==='mirror'?mirrorSnapshot:fetchSnapshot)(c.vault,key,id,remoteR2(c.r2Bucket));console.log('R2 verified: '+m.id);return;}
 if(mode==='delete-local'){console.log(await removeSnapshot(c.vault,key,id,target));return;}
 if(mode==='extract-file'){if(!target||!extra)throw Error('Specify object ID and NEW private output file.');const output=resolve(extra);requirePrivate(output);console.log(extractAttachment(c.vault,key,id,target,output));return;}
 if(mode==='recover'){if(!target)throw Error('Specify NEW private recovery directory.');const path=resolve(target);requirePrivate(path);const m=await recoverSnapshot(c.vault,key,id,path);console.log('Recovered in NEW private directory: '+m.id+'. No cloud data changed.');return;}
 throw Error('Use keygen, list, verify ID, mirror ID, fetch ID, recover ID NEW_DIRECTORY, extract-file ID OBJECT_ID NEW_FILE, delete-local ID ID, prune.');}
if(process.argv[1]&&resolve(process.argv[1])===resolve(fileURLToPath(import.meta.url)))main().catch(e=>{console.error('Backup operation failed: '+e.message);process.exitCode=1;});
