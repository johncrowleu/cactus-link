// Standalone HTTPS entry for networks where Cloudflare is unavailable.
// The same Worker, D1 schema, R2 objects and Durable Object are used; no cloud API is called.
import {spawnSync} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import worker from '../src/worker.mjs';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const loopback=new Set(['127.0.0.1','localhost','[::1]']);

export function checkedOrigin(raw){
  if(typeof raw!=='string'||!raw)throw Error('PUBLIC_ORIGIN is required, for example https://link.example.ru');
  let url;try{url=new URL(raw);}catch{throw Error('PUBLIC_ORIGIN must be an absolute HTTPS origin');}
  const local=url.protocol==='http:'&&loopback.has(url.hostname);
  if((url.protocol!=='https:'&&!local)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('PUBLIC_ORIGIN must contain only an HTTPS origin; HTTP is allowed only on loopback');
  return url.origin;
}

function python(){return spawnSync('python3',['--version'],{stdio:'ignore'}).status===0?'python3':'python';}
export function sqlStatements(sql){
  const program=`import json,sqlite3,sys
sql=sys.stdin.read()
statements=[];buf=[]
for ch in sql:
 buf.append(ch)
 if ch==';' and sqlite3.complete_statement(''.join(buf)):
  statement=''.join(buf).strip()
  if statement:statements.append(statement)
  buf=[]
tail=''.join(buf).strip()
assert not tail or all(not line.strip() or line.lstrip().startswith('--') for line in tail.splitlines()),'Incomplete SQL statement'
print(json.dumps(statements))`;
  const result=spawnSync(python(),['-c',program],{input:sql,encoding:'utf8',maxBuffer:16*1024*1024});
  if(result.error||result.status!==0)throw Error('SQL parsing failed: '+(result.stderr||result.error?.message||'unknown error'));
  return JSON.parse(result.stdout);
}
async function batchSql(db,sql){
  const statements=sqlStatements(sql);
  if(statements.length)await db.batch(statements.map(text=>db.prepare(text)));
}
async function tableExists(db,name){
  return !!(await db.prepare("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name=?").bind(name).first());
}
async function migrate(db){
  await db.prepare('CREATE TABLE IF NOT EXISTS direct_migrations(name TEXT PRIMARY KEY,applied_at INTEGER NOT NULL)').run();
  const applied=new Set((await db.prepare('SELECT name FROM direct_migrations').all()).results.map(row=>row.name));
  const files=readdirSync(join(root,'migrations')).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort();
  if(!applied.size&&await tableExists(db,'app_meta'))throw Error('An existing database without the direct migration ledger was found. No changes made; use a verified import procedure.');
  for(const name of files){
    if(applied.has(name))continue;
    const statements=sqlStatements(readFileSync(join(root,'migrations',name),'utf8'));
    await db.batch([...statements.map(text=>db.prepare(text)),db.prepare('INSERT INTO direct_migrations(name,applied_at) VALUES(?,?)').bind(name,Date.now())]);
  }
  const schema=(await db.prepare("SELECT value FROM app_meta WHERE key='schema_version'").first())?.value;
  if(schema!=='58')throw Error('Direct database schema is incomplete');
}
async function seed(db,dataDir){
  const marker=(await db.prepare("SELECT value FROM app_meta WHERE key='manual_synthetic_test'").first())?.value;
  const credentialsFile=join(dataDir,'TEST_LOGIN_DIRECT.txt'),stateFile=join(dataDir,'.pending-direct-seed.json');
  if(marker==='manual-v1'){if(existsSync(stateFile))rmSync(stateFile);return;}
  if(marker)throw Error('Unexpected database marker; no seed applied');
  const occupied=await db.prepare("SELECT EXISTS(SELECT 1 FROM employees) AS employees,EXISTS(SELECT 1 FROM accounts) AS accounts").first();
  if(occupied.employees||occupied.accounts)throw Error('Refusing to seed a database that already contains people');
  let state;
  if(existsSync(stateFile))state=JSON.parse(readFileSync(stateFile,'utf8'));
  else{
    if(existsSync(credentialsFile))throw Error('Credentials exist without pending seed state; no data changed');
    const result=spawnSync(process.execPath,['tools/test-environment.mjs','direct-seed-json'],{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
    if(result.error||result.status!==0)throw Error('Synthetic seed generation failed: '+(result.stderr||result.error?.message||'unknown error'));
    state=JSON.parse(result.stdout);
    if(typeof state.sql!=='string'||typeof state.credentials!=='string')throw Error('Invalid synthetic seed');
    writeFileSync(stateFile,JSON.stringify(state),{mode:0o600,flag:'wx'});
    writeFileSync(credentialsFile,state.credentials,{mode:0o600,flag:'wx'});
  }
  try{await batchSql(db,state.sql);}catch(error){throw Error('Synthetic seed was not applied; pending state retained. '+(error?.message||'Unknown error'));}
  const check=(await db.prepare("SELECT value FROM app_meta WHERE key='manual_synthetic_test'").first())?.value;
  if(check!=='manual-v1')throw Error('Synthetic seed verification failed');
  rmSync(stateFile);
}
function pushKeys(dataDir){
  const file=join(dataDir,'push-vapid.json');
  if(existsSync(file)){
    const saved=JSON.parse(readFileSync(file,'utf8')),jwk=JSON.parse(saved.VAPID_PRIVATE);
    const raw=Buffer.concat([Buffer.from([4]),Buffer.from(jwk.x,'base64url'),Buffer.from(jwk.y,'base64url')]);
    if(!jwk.d||raw.toString('base64url')!==saved.VAPID_PUBLIC)throw Error('Saved VAPID key mismatch; keys were not rotated');
    return saved;
  }
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=privateKey.export({format:'jwk'}),pub=publicKey.export({format:'jwk'});
  const saved={VAPID_PRIVATE:JSON.stringify(jwk),VAPID_PUBLIC:Buffer.concat([Buffer.from([4]),Buffer.from(pub.x,'base64url'),Buffer.from(pub.y,'base64url')]).toString('base64url')};
  writeFileSync(file,JSON.stringify(saved),{mode:0o600,flag:'wx'});return saved;
}

export async function startDirectServer(options={}){
  const origin=checkedOrigin(options.origin??process.env.PUBLIC_ORIGIN);
  const dataDir=resolve(options.dataDir??process.env.CACTUS_DATA_DIR??join(root,'private-data','direct'));
  mkdirSync(dataDir,{recursive:true,mode:0o700});
  const config=JSON.parse(readFileSync(join(root,'wrangler.jsonc'),'utf8'));
  const scriptPath=resolve(options.scriptPath??join(root,'dist','worker.js'));
  if(!existsSync(scriptPath))throw Error('dist/worker.js is missing; run npm run build:check first');
  const http=options.http??process.env.DIRECT_HTTP==='on';
  if(http&&!loopback.has(new URL(origin).hostname))throw Error('DIRECT_HTTP is restricted to loopback tests');
  const port=Number(options.port??process.env.DIRECT_PORT??8791);
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid DIRECT_PORT');
  const keys=pushKeys(dataDir);
  const mf=new Miniflare(convertV4MiniflareOptions({
    modules:true,scriptPath,compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
    assets:{...config.assets,directory:resolve(root,'public'),routerConfig:{has_user_worker:true},assetConfig:{html_handling:'none'}},
    stripCfConnectingIp:false,resourcePersistencePath:dataDir,
    d1Databases:['DB'],r2Buckets:['FILES'],
    durableObjects:{CHAT_ROOMS:{className:'ChatChannel',useSQLite:true}},
    bindings:{APP_ENV:'test',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off',PORT_READY:'no',DIRECT_ACCESS:'on',PUBLIC_ORIGIN:origin,...keys,...(process.env.TRANSPORT_GOOGLE_SERVICE_ACCOUNT?{TRANSPORT_GOOGLE_SERVICE_ACCOUNT:process.env.TRANSPORT_GOOGLE_SERVICE_ACCOUNT}:{})},
    host:options.host??process.env.DIRECT_HOST??'0.0.0.0',port,https:!http,
    unsafeLocalExplorer:false,unsafeInspectorProxy:false
  }));
  let timer=null,stopping=false,active=Promise.resolve();
  const stop=async()=>{
    if(stopping)return;stopping=true;if(timer)clearInterval(timer);await active;await mf.dispose();
  };
  try{
    await mf.ready;
    const db=await mf.getD1Database('DB');await migrate(db);await seed(db,dataDir);
    const bindings=await mf.getBindings();
    const tick=()=>{
      if(stopping)return;
      const pending=[],context={waitUntil:promise=>pending.push(promise),passThroughOnException:()=>{}};
      active=(async()=>{try{await worker.scheduled({scheduledTime:Date.now(),cron:'* * * * *'},{...bindings,...keys,DIRECT_ACCESS:'on',PUBLIC_ORIGIN:origin},context);await Promise.all(pending);}catch(error){console.error('Direct scheduled pass failed:',error?.name||'Error');}})();
      return active;
    };
    await tick();timer=setInterval(tick,60000);timer.unref();
    const address=await mf.ready;
    console.log(JSON.stringify({event:'direct_ready',origin,listening:address.origin,release:'26.12.65',schema:'58'}));
    console.log('Synthetic login file: '+join(dataDir,'TEST_LOGIN_DIRECT.txt'));
    return {mf,db,origin,dataDir,stop,tick};
  }catch(error){await stop();throw error;}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  startDirectServer().then(runtime=>{
    const shutdown=async()=>{await runtime.stop();process.exit(0);};
    process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
  }).catch(error=>{console.error('Direct server stopped:',error?.message||'Unknown error');process.exitCode=1;});
}
