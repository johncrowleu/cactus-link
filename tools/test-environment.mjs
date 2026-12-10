// Only the independent, synthetic manual TEST. Never accepts the previous database or a production route.
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,existsSync,mkdtempSync,rmSync} from 'node:fs';
import {randomBytes,pbkdf2Sync,randomUUID,generateKeyPairSync} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createInterface} from 'node:readline/promises';
import {ownerResetSql} from './owner-reset.mjs';
import {createB2Storage} from '../src/b2-storage.mjs';
import {readB2Keys} from './b2-key-input.mjs';
import {sealBackup,backupFiles,verifyFiles} from './backup-workspace.mjs';
import {operatorConfig,backupFromExport,report} from './backup-operator.mjs';
import {loadKey,pruneVault} from './encrypted-backup.mjs';
import {cleanupPlan,cleanupCounts} from './cleanup-schema.mjs';
import {newFilesBucket,filesBinding,readOnlyR2} from './workspace-storage.mjs';
import {runWrangler} from './wrangler-runner.mjs';
import {readConfig as readHybridConfig,applyHybridCloudConfig} from './hybrid-common.mjs';
import {readCloudflareOnly} from './recover-hybrid.mjs';
const NAME='cactus-link-v24-manual-test';
const CFG='wrangler.manual.jsonc';
const mode=process.argv[2];
const base=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
const idRe=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const blank='00000000-0000-0000-0000-000000000000';
// Wrangler may append a second binding after d1 create. Accept only the exact
// auto-generated alias and only once its UUID is verified against the existing TEST.
const ALIAS='cactus_link_v24_manual_test';
function checkedBindings(cfg,label,uuid=null,local=false){
 const ds=cfg.d1_databases;
 if(!Array.isArray(ds)||ds.length<1||ds.length>2)throw Error(label+': unexpected number of D1 bindings');
 const primary=ds.find(d=>d.binding==='DB');
 if(!primary||primary.database_name!==NAME||!idRe.test(primary.database_id))throw Error(label+': expected DB binding is missing or invalid');
 if(uuid&&primary.database_id!==uuid&&!(local&&primary.database_id===blank))throw Error(label+': DB UUID does not match dedicated TEST');
 const extra=ds.filter(d=>d!==primary);
 if(extra.length){
  const a=extra[0];
  if(a.binding!==ALIAS||a.database_name!==NAME||!idRe.test(a.database_id)||a.database_id===blank||
     (primary.database_id!==blank&&a.database_id!==primary.database_id)||(uuid&&a.database_id!==uuid))throw Error(label+': unexpected secondary D1 binding; STOP');
 }
 return {primary,duplicate:extra.length>0};
}
function safeBase(cfg){
 if(cfg.name!==NAME||cfg.vars?.APP_ENV!=='test'||cfg.vars?.PORT_READY!=='no'||cfg.routes||cfg.route)throw Error('Unsafe base config');
 if(cfg.main!=='src/worker.mjs'||!existsSync(cfg.main)||!/^\d{4}-\d{2}-\d{2}$/.test(cfg.compatibility_date??'')||cfg.assets?.directory!=='./public'||cfg.assets?.binding!=='ASSETS'||!existsSync('public/index.html')||!cfg.durable_objects?.bindings?.some(b=>b.name==='CHAT_ROOMS'&&b.class_name==='ChatChannel'))throw Error('Incomplete Worker config. Restore the UPDATE 07 publish fix; refusing to deploy a placeholder Worker.');
 if(cfg.assets.html_handling!=='none'||!['/','/index.html','/preview','/preview.html','/api/*'].every(path=>Array.isArray(cfg.assets.run_worker_first)&&cfg.assets.run_worker_first.includes(path)))throw Error('Unsafe HTML routing: restore the UPDATE 08 redirect fix before publishing.');
 return checkedBindings(cfg,'wrangler.jsonc');
}
const baseBindings=safeBase(base);
function cleanBase(uuid){
 const {primary,duplicate}=checkedBindings(base,'wrangler.jsonc',uuid,true);
 if(duplicate){
  const backup='wrangler.jsonc.before-d1-fix';
  if(!existsSync(backup))writeFileSync(backup,readFileSync('wrangler.jsonc'),{flag:'wx'});
  base.d1_databases=[primary];
  writeFileSync('wrangler.jsonc',JSON.stringify(base,null,2)+'\n');
  console.log('[config] Removed duplicate alias for verified TEST database. Backup: '+backup);
 }
}
if(baseBindings.duplicate&&!['setup','deploy','owner-cloud','owner-unlock','b2-setup','start-work','clean-work'].includes(mode))throw Error('Duplicate TEST binding: run 04_PUBLISH_TEST.bat to verify and repair it before local use.');
const wrangler=join('node_modules','wrangler','bin','wrangler.js');
if(mode!=='seed-check'&&!existsSync(wrangler))throw Error('Run 01_INSTALL.bat first.');
function run(args,options={}){return runWrangler(wrangler,args,options);}
function parse(s){try{return JSON.parse(s);}catch{throw Error('Wrangler did not return JSON. Inspect the command before retrying.');}}
function findDB(){const list=parse(run(['d1','list','--json'],{capture:true}));if(!Array.isArray(list))throw Error('Unexpected database list');return list.find(x=>x.name===NAME);}
function configure(){
 if(existsSync(CFG))throw Error('Existing configuration found. Use 04_PUBLISH.bat, not initial setup.');
 if(findDB())throw Error('Dedicated D1 already exists. Restore its original configuration/private-data; do not rerun initial setup.');
 // Verify the private attachment bucket before creating a database.
 run(['r2','bucket','info',newFilesBucket],{capture:true});
 run(['d1','create',NAME]);const db=findDB();
 if(!db||!idRe.test(db.uuid)||db.uuid===blank)throw Error('New TEST database UUID not found');
 cleanBase(db.uuid);
 const cfg=structuredClone(base);cfg.d1_databases[0].database_id=db.uuid;
 // Only for a genuinely new deployment. Existing migration tags are preserved by verifiedConfig.
 cfg.migrations=[{tag:'chat-v1',new_sqlite_classes:['ChatChannel']}];
 cfg.r2_buckets=[{binding:'FILES',bucket_name:newFilesBucket}];delete cfg.vars.B2_BACKEND;cfg.vars.LOCAL_PREVIEW='off';cfg.vars.SYNTHETIC_TEST='on';
 writeFileSync(CFG,JSON.stringify(cfg,null,2)+'\n');
 return cfg;
}
// Recover only settings for the same dedicated TEST. Do not create/rename/delete
// any Durable Object namespace when repairing an existing deployment.
function restoreRuntime(next,current,uuid){
 const candidates=[current];
 for(const file of [CFG+'.before-update07-repair',CFG+'.before-b2',CFG+'.before-d1-fix','wrangler.jsonc.before-d1-fix']){
  if(!existsSync(file))continue;
  try{const old=JSON.parse(readFileSync(file,'utf8'));if(old.name!==NAME||old.vars?.APP_ENV!=='test'||old.vars?.PORT_READY!=='no'||old.routes||old.route)continue;checkedBindings(old,file,uuid,file.startsWith('wrangler.jsonc'));candidates.push(old);}catch{console.log('[config] Skipping incompatible backup: '+file);}
 }
 const date=candidates.find(c=>c.main==='src/worker.mjs'&&/^\d{4}-\d{2}-\d{2}$/.test(c.compatibility_date??''))?.compatibility_date;
 if(date)next.compatibility_date=date;
 const history=candidates.find(c=>Array.isArray(c.migrations)&&c.migrations.length)?.migrations;
 if(history){
  // Only a creation-only history of the unchanged ChatChannel is expected here.
  if(history.length!==1||typeof history[0].tag!=='string'||!history[0].tag||!Object.keys(history[0]).every(k=>['tag','new_classes','new_sqlite_classes'].includes(k))||JSON.stringify([...(history[0].new_classes??[]),...(history[0].new_sqlite_classes??[])])!==JSON.stringify(['ChatChannel']))throw Error('Unexpected Durable Object migration history; refusing to change existing namespaces.');
  next.migrations=structuredClone(history);
 }else{
  delete next.migrations;
  console.log('[config] No original Durable Object migration tag recovered; retaining existing ChatChannel binding without a new migration.');
 }
 const backup=CFG+'.before-update07-repair';
 if(!existsSync(backup))writeFileSync(backup,readFileSync(CFG),{flag:'wx'});
 console.log('[config] Worker entrypoint: '+next.main+'; compatibility date: '+next.compatibility_date+'; assets: '+next.assets.binding);
}
function verifiedConfig(){
 if(!existsSync(CFG))throw Error('First run 03_CLOUDFLARE_SETUP.bat');
 const cfg=JSON.parse(readFileSync(CFG,'utf8')),db=findDB();
 if(!db||!idRe.test(db.uuid)||db.uuid===blank||cfg.name!==NAME||cfg.vars?.APP_ENV!=='test'||cfg.vars?.SYNTHETIC_TEST!=='on'||cfg.vars?.LOCAL_PREVIEW!=='off'||cfg.vars?.PORT_READY!=='no'||cfg.routes||cfg.route)throw Error('TEST deployment config is unsafe or does not match its dedicated database');
 const {duplicate}=checkedBindings(cfg,CFG,db.uuid);
 cleanBase(db.uuid);
 if(duplicate){const backup=CFG+'.before-d1-fix';if(!existsSync(backup))writeFileSync(backup,readFileSync(CFG),{flag:'wx'});console.log('[config] Removed duplicate alias from verified cloud config.');}
 // Keep its verified database UUID but rebuild all other settings from the checked-in source.
 const next=structuredClone(base);next.d1_databases[0].database_id=db.uuid;const binding=filesBinding(cfg);
 if(binding){next.r2_buckets=[structuredClone(binding)];delete next.vars.B2_BACKEND;}
 else{delete next.r2_buckets;next.vars.B2_BACKEND='native';}
 delete next.vars.B2_KEY_ID;delete next.vars.B2_APPLICATION_KEY;
 if(cfg.vars.VAPID_PUBLIC)next.vars.VAPID_PUBLIC=cfg.vars.VAPID_PUBLIC;if(cfg.triggers)next.triggers=cfg.triggers;next.vars.LOCAL_PREVIEW='off';next.vars.SYNTHETIC_TEST='on';restoreRuntime(next,cfg,db.uuid);
 const hybrid=readHybridConfig(),output=hybrid?applyHybridCloudConfig(next,hybrid):next;
 writeFileSync(CFG,JSON.stringify(output,null,2)+'\n');
 return output;
}
const quote=x=>"'"+String(x).replaceAll("'","''")+"'";
function query(local,sql){const r=parse(run(['d1','execute','DB',local?'--local':'--remote','--config',local?'wrangler.jsonc':CFG,'--command',sql,'--json'],{capture:true}));if(!r?.[0]?.success||!Array.isArray(r[0].results))throw Error('D1 query failed');return r[0].results;}
function seedSql(){
 const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Vladivostok',year:'numeric',month:'2-digit'}).format(new Date());
 const users=[['owner','Владелец TEST','owner'],['deputy','Старший кладовщик TEST','deputy'],['picker','Сборщик TEST','picker'],['controller','Контролёр TEST','controller'],['driver','Водитель TEST','driver'],['operator','Оператор TEST','operator']];
 const credentials=[],sql=[];
 // Guard against replacing a populated database even if the preliminary inspection raced.
 sql.push("INSERT INTO app_meta(key,value) SELECT 'manual_synthetic_test','manual-v1' WHERE NOT EXISTS(SELECT 1 FROM employees) AND NOT EXISTS(SELECT 1 FROM accounts) AND NOT EXISTS(SELECT 1 FROM import_runs);");
 sql.push("INSERT INTO departments(id,name,active) VALUES ('demo-v24-dept','Учебный склад',1);");
 for(const [login,name,role] of users){
   const employee='demo-v24-'+login,account='demo-v24-account-'+login,password=randomBytes(21).toString('base64url'),salt=randomBytes(18).toString('hex'),hash=pbkdf2Sync(password,salt,16000,32,'sha256').toString('hex');
   credentials.push(`${login}\t${password}\t${name}`);
   sql.push(`INSERT INTO employees(id,display_name,warehouse,department,department_id,position_genitive,active) VALUES (${quote(employee)},${quote(name)},'Учебный склад','Учебный склад','demo-v24-dept','сотрудника',1);`);
   sql.push(`INSERT INTO accounts(id,employee_id,email,username,role_key,active) VALUES (${quote(account)},${quote(employee)},${quote(login+'@example.invalid')},${quote(login)},${quote(role)},1);`);
   sql.push(`INSERT INTO password_records VALUES(${quote(account)},'cl21-pbkdf2',${quote(salt)},16000,${quote(hash)});`);
   sql.push(`INSERT INTO salary_history(employee_id,month,cents) VALUES(${quote(employee)},${quote(month)},${100000+credentials.length*10000});`);
   sql.push(`INSERT INTO time_entries(employee_id,day,minutes,note,mark) VALUES(${quote(employee)},${quote(month+'-01')},480,'Учебная запись','');`);
   if(role!=='owner'){} // lower roles use read-only HR and assigned revisions; no extra corporate permissions by default
 }
 // A real test workflow, no real inventory or names.
 const rev=randomUUID(),sec=randomUUID(),pos=randomUUID();
 sql.push(`INSERT INTO revisions(id,name,warehouse,owner,state,created) VALUES (${quote(rev)},'Учебная ревизия','Учебный склад','demo-v24-owner','active',${quote(new Date().toISOString())});`);
 sql.push(`INSERT INTO sections(id,revision_id,number,worker_1,worker_2,checker_id) VALUES (${quote(sec)},${quote(rev)},1,'demo-v24-picker','demo-v24-operator','demo-v24-controller');`);
 sql.push(`INSERT INTO positions(id,section_id,sku,name,variant,address,expected) VALUES(${quote(pos)},${quote(sec)},'QA-001','Учебный товар','','A-01',10000);`);
 return {sql:sql.join('\n')+'\n',credentials:'CACTUS LINK — синтетические учётные записи\nЛогин\tПароль\tРоль\n'+credentials.join('\n')+'\nНе публиковать и не отправлять в чат.\n'};
}
function preflightRemote(requireMarker=false){
 const tables=query(false,"SELECT name FROM sqlite_master WHERE type='table' AND name IN ('employees','accounts','app_meta','import_runs')").map(x=>x.name);
 if(!tables.length){if(requireMarker)throw Error('TEST DB not yet initialized');return;}
 if(tables.length!==4)throw Error('Database has an unexpected partial schema; inspect manually');
 const row=query(false,"SELECT (SELECT value FROM app_meta WHERE key='manual_synthetic_test') AS marker, (SELECT value FROM app_meta WHERE key='workspace_release') AS release, EXISTS(SELECT 1 FROM employees WHERE substr(id,1,9)<>'demo-v24-') AS bad_employees, EXISTS(SELECT 1 FROM accounts WHERE substr(id,1,9)<>'demo-v24-' OR substr(employee_id,1,9)<>'demo-v24-') AS bad_accounts, EXISTS(SELECT 1 FROM import_runs) AS imported, (SELECT count(*) FROM employees) AS employees, (SELECT count(*) FROM accounts) AS accounts")[0];
 if(row.marker==='manual-v1'&&row.release==='0.1')return;
 if(row.bad_accounts||row.bad_employees||row.imported||(row.marker&&row.marker!=='manual-v1')||(!row.marker&&(row.employees||row.accounts))||(requireMarker&&row.marker!=='manual-v1'))throw Error('Refusing to modify a non-synthetic database');
}
function initialize(local){
 const state=query(local,`SELECT (SELECT value FROM app_meta WHERE key='schema_version') AS schema, (SELECT value FROM app_meta WHERE key='manual_synthetic_test') AS marker, (SELECT count(*) FROM employees) AS employees, (SELECT count(*) FROM accounts) AS accounts, (SELECT count(*) FROM import_runs) AS imports, EXISTS(SELECT 1 FROM employees WHERE substr(id,1,9)<>'demo-v24-') AS bad_employees, EXISTS(SELECT 1 FROM accounts WHERE substr(id,1,9)<>'demo-v24-' OR substr(employee_id,1,9)<>'demo-v24-') AS bad_accounts`)[0];
 if(state.schema!=='58'||state.imports||(!local&&(state.bad_employees||state.bad_accounts)))throw Error('Refusing to seed a non-synthetic or unprepared database');
 const file='private-data/TEST_LOGIN_'+(local?'LOCAL':'CLOUD')+'.txt';
 if(state.marker==='manual-v1'){if(!state.accounts||!state.employees)throw Error('Incomplete synthetic DB: inspect it manually.');console.log('Existing TEST accounts preserved. Credentials: '+file);return;}
 if(state.marker||state.employees||state.accounts)throw Error('Existing data without manual TEST marker: stopped');
 const {sql,credentials}=seedSql();const dir=mkdtempSync(join(tmpdir(),'cactus-seed-'));
 try{
  const seed=join(dir,'seed.sql');writeFileSync(seed,sql,{mode:0o600});
  mkdirSync('private-data',{recursive:true});if(existsSync(file))throw Error('Credentials file already exists; back it up before seeding an empty DB');
  // Save before upload, so an interrupted command cannot strand generated credentials.
  writeFileSync(file,credentials,{mode:0o600,flag:'wx'});
  run(['d1','execute','DB',local?'--local':'--remote','--config',local?'wrangler.jsonc':CFG,'--file',seed]);
  const guard=query(local,"SELECT value FROM app_meta WHERE key='manual_synthetic_test'");if(guard[0]?.value!=='manual-v1')throw Error('Marker missing');
  console.log('Generated passwords stored locally: '+file);
 }finally{rmSync(dir,{recursive:true,force:true});}
}
const secretFile='private-data/push-vapid-secret.json';
const publicFile='private-data/push-vapid-public.txt';
function cloudResources(cfg){
 const recovery=readCloudflareOnly();
 if(recovery){
  const db=cfg.d1_databases?.find(x=>x.binding==='DB');
  if(!db||db.database_id!==recovery.databaseId)throw Error('Cloudflare-only recovery marker does not match the verified TEST database.');
  if(recovery.storage==='b2-native-v1'&&(cfg.vars?.B2_BACKEND!=='native'||cfg.r2_buckets?.length))throw Error('Cloudflare-only recovery marker does not match the existing B2 backend.');
  if(recovery.storage?.startsWith('r2:')&&(cfg.vars?.B2_BACKEND||recovery.storage!=='r2:'+filesBinding(cfg)?.bucket_name))throw Error('Cloudflare-only recovery marker does not match the existing R2 backend.');
  if(recovery.preserveVapid){
   const list=parse(run(['secret','list','--config',CFG],{capture:true}));
   if(!Array.isArray(list)||!list.some(x=>x?.name==='VAPID_PRIVATE'))throw Error('The existing remote VAPID secret was not found. Rerun the Cloudflare-only connection BAT; no key was rotated.');
   if(!cfg.triggers?.crons?.includes('* * * * *')||!cfg.triggers?.crons?.includes('*/2 * * * *')||!cfg.triggers?.crons?.includes('*/15 * * * *')){cfg.triggers={...cfg.triggers,crons:[...new Set([...(cfg.triggers?.crons||[]),'* * * * *','*/2 * * * *','*/15 * * * *'])]};writeFileSync(CFG,JSON.stringify(cfg,null,2)+'\n');}
   console.log('[publish] Preserving existing Cloudflare variables, B2/R2 configuration and VAPID secret with --keep-vars. No local storage or push private key is required.');
   return true;
  }
 }
 mkdirSync('private-data',{recursive:true});
 if(existsSync(secretFile)!==existsSync(publicFile))throw Error('Incomplete VAPID keys. Restore the missing private-data file; do not rotate keys silently.');
 if(!existsSync(secretFile)){
  if(cfg.vars.VAPID_PUBLIC)throw Error('Existing VAPID keys missing. Restore private-data before publishing.');
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=privateKey.export({format:'jwk'}),pub=publicKey.export({format:'jwk'});
  const raw=Buffer.concat([Buffer.from([4]),Buffer.from(pub.x,'base64url'),Buffer.from(pub.y,'base64url')]);
  writeFileSync(secretFile,JSON.stringify({VAPID_PRIVATE:JSON.stringify(jwk)}),{mode:0o600,flag:'wx'});writeFileSync(publicFile,raw.toString('base64url'),{mode:0o600,flag:'wx'});
 }
 const pub=readFileSync(publicFile,'utf8').trim(),jwk=JSON.parse(JSON.parse(readFileSync(secretFile,'utf8')).VAPID_PRIVATE);
 if(!/^[\w-]{87}$/.test(pub)||Buffer.concat([Buffer.from([4]),Buffer.from(jwk.x,'base64url'),Buffer.from(jwk.y,'base64url')]).toString('base64url')!==pub||!jwk.d)throw Error('VAPID key mismatch.');
 cfg.vars.VAPID_PUBLIC=pub;cfg.triggers={crons:['* * * * *','*/2 * * * *','*/15 * * * *']};
 writeFileSync(CFG,JSON.stringify(cfg,null,2)+'\n');
 return false;
}
// Existing external objects must not be silently redirected to an empty bucket.
function storageGuard(mark=false){
 const cfg=JSON.parse(readFileSync(CFG,'utf8')),binding=filesBinding(cfg);
 const expected=binding?'r2:'+binding.bucket_name:'b2-native-v1';
 const tables=query(false,"SELECT name FROM sqlite_master WHERE type='table' AND name='storage_objects'");
 if(!tables.length)return;
 const row=query(false,"SELECT (SELECT value FROM app_meta WHERE key='storage_backend') AS backend,(SELECT count(*) FROM storage_objects) AS objects")[0];
 if(row.backend===expected)return;
 if(row.backend||row.objects)throw Error('Existing external files detected. No automatic switch: preserve and migrate the old objects first.');
 if(mark)query(false,"INSERT INTO app_meta(key,value) VALUES('storage_backend',"+quote(expected)+") ON CONFLICT(key) DO NOTHING RETURNING value");
}
function checkStorage(cfg){
 const binding=filesBinding(cfg);
 if(binding)run(['r2','bucket','info',binding.bucket_name,'--config',CFG],{capture:true});
 else hasB2Secrets();
}
function hasB2Secrets(){const list=parse(run(['secret','list','--config',CFG],{capture:true}));if(!Array.isArray(list)||!['B2_KEY_ID','B2_APPLICATION_KEY'].every(n=>list.some(x=>x.name===n)))throw Error('B2 secrets missing. Run 07_SETUP_B2.bat first.');}
async function setupB2(){
 // Remove only the obsolete plaintext key file created by the AUTO patch. Never read it.
 const obsolete='private-data/b2-setup-once.json';
 if(existsSync(obsolete))rmSync(obsolete);
 if(filesBinding(verifiedConfig()))throw Error('This workspace uses R2 attachment storage.');
 preflightRemote(true);storageGuard();
 console.log('Backblaze: cactus-link-storage (private). Enter the matching keys from Add a New Application Key, NOT Master Application Key. Input is visible.');
 const {id,key}=await readB2Keys();
 const secrets={B2_KEY_ID:id.trim(),B2_APPLICATION_KEY:key.trim()},bucket=createB2Storage(secrets,globalThis.fetch,line=>console.log(line)),obj='obj_'+randomUUID(),bytes=new TextEncoder().encode('CACTUS LINK B2 connection check');
 try{await bucket.put(obj,bytes);const r=await bucket.get(obj);if(!r||Buffer.compare(Buffer.from(await new Response(r.body).arrayBuffer()),Buffer.from(bytes))!==0)throw Error('B2 probe download mismatch');}catch(e){if(!String(e?.message).includes('HTTP 401')){try{await bucket.delete(obj);}catch{}}if(String(e?.message).includes('HTTP 401'))throw Error('HTTP 401: Backblaze rejected this key pair. Use the keyID of the cactus-link application key, NOT the Master Application Key ID. Run 07_SETUP_B2.bat with the matching pair.');throw e;}await bucket.delete(obj);
 console.log('[B2] Private upload, download and deletion verified. Saving secrets in Cloudflare...');
 const result=spawnSync(process.execPath,[wrangler,'secret','bulk','--config',CFG],{input:JSON.stringify(secrets),stdio:['pipe','pipe','pipe'],encoding:'utf8',env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
 if(result.error||result.status!==0)throw Error('Secret upload failed. Check Wrangler login and TEST Worker. No key values printed.');
 hasB2Secrets();console.log('[B2] Secrets saved. Now run 04_PUBLISH_TEST.bat.');
}
// Provision the password pepper only for the already verified dedicated TEST.
// Never rotate a remote secret or silently generate a replacement for existing hashes.
function ensurePasswordPepper(){
 const list=parse(run(['secret','list','--config',CFG],{capture:true}));
 if(!Array.isArray(list))throw Error('Cannot verify password protection secret.');
 if(list.some(x=>x.name==='AUTH_PASSWORD_PEPPER'))return;
 if(query(false,"SELECT 1 AS present FROM password_records WHERE scheme='pbkdf2-sha256-pepper-v1' LIMIT 1").length)throw Error('Password protection secret missing. Restore the original AUTH_PASSWORD_PEPPER; no accounts were changed.');
 mkdirSync('private-data',{recursive:true,mode:0o700});
 const file='private-data/auth-password-pepper.key';
 if(!existsSync(file))writeFileSync(file,randomBytes(32).toString('hex')+'\n',{flag:'wx',mode:0o600});
 const key=readFileSync(file,'utf8').trim();
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid private password recovery key.');
 const result=spawnSync(process.execPath,[wrangler,'secret','put','AUTH_PASSWORD_PEPPER','--config',CFG],{input:key+'\n',stdio:['pipe','pipe','pipe'],encoding:'utf8',env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
 if(result.error||result.status!==0)throw Error('Password protection setup failed. Private recovery key retained; rerun update.');
 const confirmed=parse(run(['secret','list','--config',CFG],{capture:true}));
 if(!Array.isArray(confirmed)||!confirmed.some(x=>x.name==='AUTH_PASSWORD_PEPPER'))throw Error('Password protection secret not confirmed.');
 console.log('[auth] Password protection secret configured. Keep private-data/auth-password-pepper.key private.');
}
function deploy(preserveRemoteVars=false){
 const args=['deploy','--config',CFG];
 if(preserveRemoteVars)args.push('--keep-vars');else args.push('--secrets-file',secretFile);
 run(args);
}
async function startWork(){
 const cfg=verifiedConfig();preflightRemote(true);storageGuard();checkStorage(cfg);
 if(query(false,"SELECT value FROM app_meta WHERE key='workspace_release'").length){console.log('Workspace 0.1 already initialized. No data changed.');return;}
 const tables=query(false,"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map(t=>t.name);
 cleanupPlan(readFileSync('tools/start-work.sql','utf8'),tables,{preserveAvatar:false});
 const owner=query(false,"SELECT a.id FROM accounts a JOIN employees e ON e.id=a.employee_id JOIN password_records p ON p.account_id=a.id WHERE a.id='demo-v24-account-owner' AND a.employee_id='demo-v24-owner' AND a.username='exampleowner' AND a.role_key='owner' AND a.active=1 AND e.active=1 AND (SELECT count(*) FROM accounts WHERE role_key='owner')=1");
 if(owner.length!==1)throw Error('Expected owner exampleowner not found. Nothing deleted.');
 const rl=createInterface({input:process.stdin,output:process.stdout});let answer;try{answer=await rl.question('Erase ALL workspace data except owner exampleowner? Type RESET CACTUS: ');}finally{rl.close();}
 if(answer!=='RESET CACTUS'){console.log('Cancelled. No data changed.');process.exitCode=1;return;}
 mkdirSync('private-data',{recursive:true});const backup=join('private-data','before-v01-'+Date.now()+'.sql');
 run(['d1','export','DB','--remote','--config',CFG,'--output',backup]);
 if(!existsSync(backup)||!readFileSync(backup,'utf8').includes('demo-v24-account-owner'))throw Error('Backup could not be verified. Nothing deleted.');
 // Remote file import is atomic; the SQL also checks the owner and one-time marker inside the import.
 run(['d1','execute','DB','--remote','--config',CFG,'--file','tools/start-work.sql','--yes']);
 const state=query(false,"SELECT (SELECT value FROM app_meta WHERE key='workspace_release') AS release,(SELECT count(*) FROM accounts) AS accounts,(SELECT count(*) FROM employees) AS employees,(SELECT count(*) FROM revisions) AS revisions,(SELECT count(*) FROM storage_objects) AS pendingFiles")[0];
 if(state.release!=='0.1'||state.accounts!==1||state.employees!==1||state.revisions!==0)throw Error('Reset verification failed. Keep backup and inspect.');
 console.log('Workspace initialized. Owner and password retained. Old file objects are queued for removal: '+state.pendingFiles);
 console.log('Local private backup: '+backup+' (contains private data; do not share).');
 console.log('Open CACTUS LINK and sign in again with your existing password.');
}
// Manually requested cleanup of the existing work database, never called by deploy.
async function cleanWork(){
 console.log('[cleanup] Verifying dedicated TEST and storage (read only)...');
 const cfg=verifiedConfig();preflightRemote(true);storageGuard();checkStorage(cfg);
 const marker=query(false,"SELECT value FROM app_meta WHERE key='workspace_clean_v2'");
 if(marker.length){console.log('Cleanup already completed. No data changed.');return;}
 const sql=readFileSync('tools/clean-work.sql','utf8');
 console.log('[cleanup] Reading database schema (read only)...');
 const tables=query(false,"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map(t=>t.name);
 const cleared=cleanupPlan(sql,tables);
 const owner=query(false,"SELECT a.id,a.username FROM accounts a JOIN employees e ON e.id=a.employee_id JOIN password_records p ON p.account_id=a.id WHERE a.id='demo-v24-account-owner' AND a.employee_id='demo-v24-owner' AND a.role_key='owner' AND a.active=1 AND e.active=1 AND (SELECT count(*) FROM accounts WHERE role_key='owner')=1");
 if(owner.length!==1)throw Error('Original owner not found. Nothing deleted.');
 const counts=(stage)=>cleanupCounts([...cleared,'employees','accounts'],sql=>query(false,sql),(n,total)=>{if(n%20===0||n===total)console.log(`[cleanup] ${stage}: ${n}/${total} tables checked`);});
 console.log('Database cleanup. Owner kept: '+(owner[0].username||owner[0].id));
 for(const row of counts('Preview').filter(r=>r.n>0))console.log(row.table_name+': '+row.n);
 const rl=createInterface({input:process.stdin,output:process.stdout});let answer;try{answer=await rl.question('Erase all workspace records except your account/profile? Type RESET CACTUS: ');}finally{rl.close();}
 if(answer.trim()!=='RESET CACTUS'){console.log('Cancelled. No data changed.');process.exitCode=1;return;}
 mkdirSync('private-data',{recursive:true});const backup=join('private-data','before-clean-v2-'+Date.now()+'.sql');
 run(['d1','export','DB','--remote','--config',CFG,'--output',backup]);
 if(!existsSync(backup)||!readFileSync(backup,'utf8').includes('demo-v24-account-owner'))throw Error('Backup could not be verified. Nothing deleted.');
 console.log('[cleanup] Applying cleanup once. Do not interrupt.');
 try{run(['d1','execute','DB','--remote','--config',CFG,'--file','tools/clean-work.sql','--yes']);}catch(error){throw Error('Cleanup outcome may be uncertain. Do not rerun blindly. Keep backup '+backup+'. '+error.message);}
 const remaining=counts('Verification').filter(r=>r.n!==(['employees','accounts'].includes(r.table_name)?1:r.table_name==='document_templates'?9:r.table_name==='employee_department_periods'?1:0));
 const state=query(false,"SELECT (SELECT value FROM app_meta WHERE key='workspace_clean_v2') AS clean,(SELECT value FROM app_meta WHERE key='workspace_release') AS release,(SELECT count(*) FROM password_records WHERE account_id='demo-v24-account-owner') AS password,(SELECT count(*) FROM storage_objects WHERE state='deleting') AS pendingFiles")[0];
 if(remaining.length||state.clean!=='done'||state.release!=='0.1'||state.password!==1)throw Error('Post-clean verification failed: '+JSON.stringify(remaining)+'. Keep the private backup.');
 console.log('CLEANUP OK: employees=1; accounts=1; business data cleared; nine built-in HR templates retained.');
 console.log('Old attachments queued for deletion: '+state.pendingFiles);
 console.log('Private backup: '+backup+' (do not share).');
 console.log('Sign in again using your existing login and password.');
}
async function resetOwner(local){
 if(!local){verifiedConfig();preflightRemote(true);if(query(false,"SELECT value FROM app_meta WHERE key='workspace_release'").length)throw Error('Workspace is running. Change the owner password in the profile.');}
 const state=query(local,"SELECT (SELECT value FROM app_meta WHERE key='schema_version') AS schema, (SELECT value FROM app_meta WHERE key='manual_synthetic_test') AS marker, EXISTS(SELECT 1 FROM employees WHERE substr(id,1,9)<>'demo-v24-') AS bad_employees, EXISTS(SELECT 1 FROM accounts WHERE substr(id,1,9)<>'demo-v24-' OR substr(employee_id,1,9)<>'demo-v24-') AS bad_accounts, EXISTS(SELECT 1 FROM import_runs) AS imported")[0];
 if(state.schema!=='58'||state.marker!=='manual-v1'||state.bad_employees||state.bad_accounts||state.imported)throw Error('Not the isolated synthetic TEST. Stopped.');
 const owner=query(local,"SELECT a.id FROM accounts a JOIN password_records p ON p.account_id=a.id JOIN employees e ON e.id=a.employee_id WHERE a.id='demo-v24-account-owner' AND a.employee_id='demo-v24-owner' AND a.role_key='owner' AND a.active=1 AND e.active=1");
 if(owner.length!==1)throw Error('Expected TEST owner was not found');
 if(query(local,"SELECT id FROM accounts WHERE username='exampleowner' AND id<>'demo-v24-account-owner'").length)throw Error('exampleowner already used by another account. Stopped.');
 console.log('TEST owner login: exampleowner');
 console.log('The password is visible while typing. Enter it once and press Enter.');
 const rl=createInterface({input:process.stdin,output:process.stdout,terminal:!!process.stdin.isTTY&&!!process.stdout.isTTY});
 let pw;
 try{pw=await rl.question('New TEST owner password (4+ characters): ');}finally{rl.close();}
 if(typeof pw!=='string'||Array.from(pw).length<4||pw.length>200||/[\u0000-\u001f\u007f]/.test(pw))throw Error('Invalid TEST password. No changes.');
 const sql=ownerResetSql(pw);const dir=mkdtempSync(join(tmpdir(),'cactus-owner-'));
 try{const file=join(dir,'owner.sql');writeFileSync(file,sql,{mode:0o600});run(['d1','execute','DB',local?'--local':'--remote','--config',local?'wrangler.jsonc':CFG,'--file',file]);}finally{rmSync(dir,{recursive:true,force:true});}
 const after=query(local,"SELECT a.username,p.hash FROM accounts a JOIN password_records p ON p.account_id=a.id WHERE a.id='demo-v24-account-owner'")[0];
 if(after?.username!=='exampleowner'||!sql.includes(after.hash))throw Error('Owner verification failed; inspect the database');
 const credentialFile='private-data/TEST_LOGIN_'+(local?'LOCAL':'CLOUD')+'.txt';
 if(existsSync(credentialFile)){
  const text=readFileSync(credentialFile,'utf8').split(/\r?\n/).filter(x=>!x.startsWith('owner\t')&&!x.startsWith('exampleowner\t')).join('\n');
   writeFileSync(credentialFile,text+'\nexampleowner\t[password set interactively]\tTEST owner\n',{mode:0o600});
 }
 console.log('TEST owner changed to exampleowner. Sign in with the password you entered. Other data preserved.');
}
async function exportVerifiedWorkspace(cfg,expectedSchema=null,dir='private-data'){
 const uuid=cfg.d1_databases.find(x=>x.binding==='DB').database_id;
 mkdirSync(dir,{recursive:true,mode:0o700});
 const file=join(dir,'workspace-backup-'+Date.now()+'-'+randomUUID().slice(0,8)+'.sql');
 run(['d1','export','DB','--remote','--config',CFG,'--output',file]);
 const manifest=await sealBackup(file,uuid);
 if(expectedSchema!==null&&manifest.schema!==expectedSchema)throw Error('Exported schema does not match preflight. Refusing migration.');
 console.log('Verified private database export (schema '+manifest.schema+', SHA-256 verified after local import).'+(dir==='private-data'?' File: '+file:''));
 return file;
}
function backupConfig(){
 const cfg=JSON.parse(readFileSync(CFG,'utf8')),db=findDB();
 if(!db||!idRe.test(db.uuid)||db.uuid===blank||cfg.name!==NAME||cfg.routes||cfg.route||cfg.vars?.APP_ENV!=='test'||cfg.vars?.SYNTHETIC_TEST!=='on'||cfg.vars?.LOCAL_PREVIEW!=='off')throw Error('Existing workspace configuration is not verified.');
 checkedBindings(cfg,CFG,db.uuid);preflightRemote(true);
 if(query(false,"SELECT value FROM app_meta WHERE key='workspace_release'")[0]?.value!=='0.1')throw Error('Expected working workspace v0.1.');
 return cfg;
}
function writeBackupStatus(success,result=null){
 const key='backup_status_v2';let past={};try{past=JSON.parse(query(false,`SELECT value FROM app_meta WHERE key='${key}'`)[0]?.value||'{}');}catch{}
 const previous=Array.isArray(past.recent)?past.recent.slice(0,11):[];
 const recent=result?[report(result),...previous.filter(x=>x?.id!==result.manifest.id)].slice(0,12):previous;
 const value=JSON.stringify({lastAttempt:Date.now(),ok:success,recent});
 run(['d1','execute','DB','--remote','--config',CFG,'--command',`INSERT INTO app_meta(key,value) VALUES(${quote(key)},${quote(value)}) ON CONFLICT(key) DO UPDATE SET value=excluded.value`],{capture:true});
}
async function encryptedWorkspace(cfg,kind,expectedSchema=null){
 const c=operatorConfig();loadKey(c.keyFile);const uuid=cfg.d1_databases.find(x=>x.binding==='DB').database_id;
 const useR2=!!filesBinding(cfg);
 if(!useR2&&(!c.b2KeyId||!c.b2ApplicationKey))throw Error('Configure a dedicated read-only Backblaze key for backup.');
 mkdirSync('private-data',{recursive:true,mode:0o700});const dir=mkdtempSync(join('private-data','.encrypted-staging-'));
 let result;
 try{
  const file=await exportVerifiedWorkspace(cfg,expectedSchema,dir);
  result=await backupFromExport({config:c,sql:file,databaseId:uuid,bucket:useR2?readOnlyR2(cfg,run,CFG):createB2Storage({B2_KEY_ID:c.b2KeyId,B2_APPLICATION_KEY:c.b2ApplicationKey},globalThis.fetch,()=>{},{readOnly:true}),kind,onProgress:(n,total)=>console.log('Encrypted attachments '+n+'/'+total)});
 }catch(e){try{writeBackupStatus(false);}catch{}throw e;}finally{rmSync(dir,{recursive:true,force:true});}
 writeBackupStatus(true,result);console.log('Verified encrypted backup: '+result.manifest.id+'; new files '+result.added+'; reused '+result.reused+'; remote '+result.remote);
 if(kind==='daily')console.log('Local retention: ',await pruneVault(c.vault,loadKey(c.keyFile)));
 return result;
}
async function integrationSetup(){
 verifiedConfig();preflightRemote(true);
 if(query(false,"SELECT value FROM app_meta WHERE key='schema_version'")[0]?.value!=='58')throw Error('Publish 26.11.05 before configuring integrations.');
 const list=parse(run(['secret','list','--config',CFG],{capture:true}));if(!Array.isArray(list))throw Error('Cannot verify existing Worker secrets.');
 const file='private-data/integration-master.key';mkdirSync('private-data',{recursive:true,mode:0o700});
 if(list.some(x=>x.name==='INTEGRATION_MASTER_KEY')){console.log('Integration encryption key already configured. Not rotating it.');if(!existsSync(file))console.log('Local recovery key file missing. Keep the existing Cloudflare secret; do not replace it.');return;}
 if(!existsSync(file))writeFileSync(file,randomBytes(32).toString('hex')+'\n',{flag:'wx',mode:0o600});
 const k=readFileSync(file,'utf8').trim();if(!/^[a-f0-9]{64}$/.test(k))throw Error('Invalid local integration key file.');
 const res=spawnSync(process.execPath,[wrangler,'secret','put','INTEGRATION_MASTER_KEY','--config',CFG],{input:k+'\n',stdio:['pipe','pipe','pipe'],encoding:'utf8',env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
 if(res.error||res.status!==0)throw Error('Could not configure encryption key. Existing local key retained.');
 console.log('Integration encryption configured. Keep private-data/integration-master.key private. External exchange remains off.');
}
async function transportGoogleSetup(){
 verifiedConfig();preflightRemote(true);
 if(!process.argv[3])throw Error('Provide the service account JSON file path.');
 let c;try{c=JSON.parse(readFileSync(process.argv[3],'utf8'));}catch{throw Error('Cannot read the Google service account JSON file.');}
 if(c?.type!=='service_account'||!/^\S+@\S+\.gserviceaccount\.com$/.test(c.client_email||'')||typeof c.private_key!=='string'||!c.private_key.includes('BEGIN PRIVATE KEY'))throw Error('Invalid Google service account JSON file.');
 const value=JSON.stringify({type:c.type,client_email:c.client_email,private_key:c.private_key});
 const res=spawnSync(process.execPath,[wrangler,'secret','put','TRANSPORT_GOOGLE_SERVICE_ACCOUNT','--config',CFG],{input:value+'\n',stdio:['pipe','pipe','pipe'],encoding:'utf8',env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
 if(res.error||res.status!==0)throw Error('Google secret setup failed. Check the Cloudflare connection; the key was not printed.');
 console.log('Google service account configured: '+c.client_email+'\nShare only the required spreadsheets with this account as Editor.');
}
if(mode==='seed-check'){process.stdout.write(seedSql().sql);}
else if(mode==='direct-seed-json'){const {sql,credentials}=seedSql();process.stdout.write(JSON.stringify({sql,credentials}));}
else if(mode==='local'){run(['d1','migrations','apply','DB','--local','--config','wrangler.jsonc']);initialize(true);const cfg=structuredClone(base);cfg.vars.LOCAL_PREVIEW='on';cfg.vars.SYNTHETIC_TEST='off';delete cfg.ai;cfg.r2_buckets=[{binding:'FILES',bucket_name:'cactus-link-v24-local-files'}];delete cfg.triggers;delete cfg.vars.VAPID_PUBLIC;delete cfg.vars.B2_BACKEND;writeFileSync('wrangler.local.jsonc',JSON.stringify(cfg,null,2)+'\n');}
else if(mode==='setup'){const cfg=configure();preflightRemote();cloudResources(cfg);run(['d1','migrations','apply','DB','--remote','--config',CFG]);initialize(false);storageGuard(true);deploy();ensurePasswordPepper();console.log('Private R2 attachment storage is bound to FILES.');}
else if(mode==='integration-setup')await integrationSetup();
else if(mode==='transport-google-setup')await transportGoogleSetup();
else if(mode==='b2-setup'){try{await setupB2();}catch(error){console.error('B2 setup: '+(error?.message||'Unknown error'));process.exitCode=1;}}
else if(mode==='deploy'){
 const cfg=verifiedConfig();preflightRemote(true);storageGuard();checkStorage(cfg);const preserveRemoteVars=cloudResources(cfg);
 console.log('[2/3] Checking complete Worker bundle against verified cloud TEST configuration...');
 const dryRun=['deploy','--dry-run','--outdir','dist','--config',CFG];if(preserveRemoteVars)dryRun.push('--keep-vars');
 run(dryRun);
 preflightRemote(true);
 console.log('[3/3] Publishing CACTUS LINK...');
 const version=query(false,"SELECT value FROM app_meta WHERE key='schema_version'")[0]?.value;
 if(!/^\d+$/.test(version??'')||Number(version)<1||Number(version)>58)throw Error('Unknown or newer schema. Refusing to publish older code.');
 const encryptedConfigured=existsSync(process.env.CACTUS_BACKUP_CONFIG||'private-data/backup-config.json');
 if(query(false,"SELECT value FROM app_meta WHERE key='workspace_release'")[0]?.value==='0.1'){if(encryptedConfigured)await encryptedWorkspace(cfg,'pre-update',Number(version));else await exportVerifiedWorkspace(cfg,Number(version));}
 run(['d1','migrations','apply','DB','--remote','--config',CFG]);
 const guard=query(false,"SELECT value FROM app_meta WHERE key='manual_synthetic_test'");if(guard[0]?.value!=='manual-v1')throw Error('Not an initialized manual TEST');if(query(false,"SELECT value FROM app_meta WHERE key='schema_version'")[0]?.value!=='58')throw Error('Schema update incomplete; Worker not deployed.');storageGuard(true);ensurePasswordPepper();deploy(preserveRemoteVars);ensurePasswordPepper();
}
else if(mode==='backup-encrypted'){const kind=process.argv[3]||'manual';if(!['manual','daily','pre-update'].includes(kind))throw Error('Invalid backup type.');await encryptedWorkspace(backupConfig(),kind);}
else if(mode==='backup-workspace'){
 await exportVerifiedWorkspace(backupConfig());
 console.log('Database only. Run 12_BACKUP_FILES.bat for a database + attachments backup.');
}
else if(mode==='backup-files'){
 const cfg=backupConfig();
 console.log('Use a quiet maintenance window: do not upload or delete attachments during backup. Keys are entered locally (visible); not saved.');
 let bucket;
 if(filesBinding(cfg))bucket=readOnlyR2(cfg,run,CFG);
 else{const {id,key}=await readB2Keys();bucket=createB2Storage({B2_KEY_ID:id,B2_APPLICATION_KEY:key});}
 const file=await exportVerifiedWorkspace(cfg),out=file+'.files';
 const result=await backupFiles(file,bucket,out,(done,total)=>console.log('Attachments '+done+'/'+total));
 await verifyFiles(file,out);
 console.log('Verified database + attachment backup: '+file+' / '+out+' ('+result.files+' files). Keep private.');
}
else if(mode==='start-work')await startWork();
else if(mode==='clean-work')await cleanWork();
else if(mode==='owner-unlock'){
 verifiedConfig();preflightRemote(true);
 const owner=query(false,"SELECT id,username,email FROM accounts WHERE role_key='owner' AND active=1 AND (SELECT value FROM app_meta WHERE key='schema_version')='58' AND (SELECT value FROM app_meta WHERE key='manual_synthetic_test')='manual-v1'");
 if(owner.length!==1)throw Error('Expected exactly one owner on the verified database.');
 const id=quote(owner[0].id), keys=await Promise.all([owner[0].username,owner[0].email].filter(Boolean).map(async v=>quote(await (await import('../src/legacy-password.mjs')).sha256('login:account:'+v.trim().toLowerCase()))));
 const sql=`DELETE FROM account_login_locks WHERE account_id=${id} AND EXISTS(SELECT 1 FROM accounts WHERE id=${id} AND role_key='owner');${keys.length?`DELETE FROM login_limits WHERE key IN (${keys.join(',')});`:''} INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) SELECT ${quote(randomUUID())},employee_id,'account.owner_unlock',employee_id,${Date.now()},'{}' FROM accounts WHERE id=${id} AND role_key='owner';`;
 const dir=mkdtempSync(join(tmpdir(),'cactus-unlock-'));try{const file=join(dir,'unlock.sql');writeFileSync(file,sql,{mode:0o600});run(['d1','execute','DB','--remote','--config',CFG,'--file',file]);}finally{rmSync(dir,{recursive:true,force:true});}
 if(query(false,`SELECT account_id FROM account_login_locks WHERE account_id=${id}`).length)throw Error('Owner unlock not verified.');
 console.log('Owner login unlocked. Existing password and keys are unchanged.');
}
else if(mode==='owner-cloud')await resetOwner(false);
else if(mode==='owner-local')await resetOwner(true);
else throw Error('Use local, setup, deploy, owner-cloud, owner-local, or b2-setup');
