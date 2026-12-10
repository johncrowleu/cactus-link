// Attach a clean computer to the existing dedicated TEST. Never create a Worker,
// database, bucket or CDN resource during recovery. Cloud publication happens only
// after the recovered home Worker is healthy and has become primary.
import {spawnSync} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {createInterface} from 'node:readline/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {
  ROOT,TOKEN_FILE,GcoreClient,assertManagedGroup,assertManagedResource,applyHybridCloudConfig,
  CONTRACT,RELEASE,GROUP_NAME,RESOURCE_DESCRIPTION,httpsOrigin,newKey,saveConfig,validKey,writePrivate,readConfig
} from './hybrid-common.mjs';
import {runWrangler} from './wrangler-runner.mjs';
import {newFilesBucket} from './workspace-storage.mjs';

const NAME='cactus-link-v24-manual-test';
const CFG='wrangler.manual.jsonc';
const TEMP_CFG='wrangler.recovery.jsonc';
const CLI=join(ROOT,'node_modules','wrangler','bin','wrangler.js');
const SECRET_FILE=join(ROOT,'private-data','push-vapid-secret.json');
const PUBLIC_FILE=join(ROOT,'private-data','push-vapid-public.txt');
const CLOUD_ONLY_FILE=join(ROOT,'private-data','cloudflare-only.json');
const CLOUD_ONLY_CONTRACT='cactus-cloudflare-only-v1';
const idRe=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const parse=text=>{try{return JSON.parse(text);}catch{throw Error('Wrangler returned invalid JSON. Recovery stopped without cloud changes.');}};

export function readCloudflareOnly(){
  if(!existsSync(CLOUD_ONLY_FILE))return null;
  let value;try{value=JSON.parse(readFileSync(CLOUD_ONLY_FILE,'utf8'));}catch{throw Error('Invalid Cloudflare-only recovery marker. Rerun the connection BAT.');}
  if(value.contract!==CLOUD_ONLY_CONTRACT||value.name!==NAME||!idRe.test(value.databaseId)||typeof value.preserveVapid!=='boolean'||(value.storage!==undefined&&!['b2-native-v1','r2:'+newFilesBucket].includes(value.storage)))throw Error('Unsafe Cloudflare-only recovery marker. No deployment attempted.');
  value.cloudOrigin=httpsOrigin(value.cloudOrigin,'Cloudflare origin');
  return value;
}
function writeCloudflareOnly(value){writePrivate(CLOUD_ONLY_FILE,JSON.stringify(value,null,2)+'\n');}

export function existingCloudOrigin(){
  const origin=process.env.CACTUS_CLOUD_ORIGIN;
  if(!origin)throw Error('Set CACTUS_CLOUD_ORIGIN to the existing TEST Worker origin.');
  return httpsOrigin(origin,'Cloudflare origin');
}

export function makeVapid(){
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const jwk=privateKey.export({format:'jwk'}),pub=publicKey.export({format:'jwk'});
  const raw=Buffer.concat([Buffer.from([4]),Buffer.from(pub.x,'base64url'),Buffer.from(pub.y,'base64url')]);
  return {VAPID_PRIVATE:JSON.stringify(jwk),VAPID_PUBLIC:raw.toString('base64url')};
}
export function validVapid(secrets,publicKey){
  try{
    if(typeof secrets?.VAPID_PRIVATE!=='string'||!/^[\w-]{87}$/.test(publicKey??''))return false;
    const jwk=JSON.parse(secrets.VAPID_PRIVATE);
    const raw=Buffer.concat([Buffer.from([4]),Buffer.from(jwk.x,'base64url'),Buffer.from(jwk.y,'base64url')]);
    return Boolean(jwk.d)&&raw.toString('base64url')===publicKey;
  }catch{return false;}
}
function existingVapid(){
  if(!existsSync(SECRET_FILE)&&!existsSync(PUBLIC_FILE))return null;
  if(!existsSync(SECRET_FILE)||!existsSync(PUBLIC_FILE))return {invalid:true};
  try{
    const secrets=JSON.parse(readFileSync(SECRET_FILE,'utf8')),publicKey=readFileSync(PUBLIC_FILE,'utf8').trim();
    return validVapid(secrets,publicKey)?{secrets,publicKey,invalid:false}:{invalid:true};
  }catch{return {invalid:true};}
}
async function confirmPushRecovery(){
  if(process.env.CACTUS_RECOVER_PUSH==='YES')return;
  if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('Existing VAPID private key is unavailable. Set CACTUS_RECOVER_PUSH=YES only for an intentional push-key recovery.');
  console.log('The old private push key is not available on this computer. A new VAPID pair is required.');
  console.log('Business data is not changed. Browsers replace their push subscription on the next visit.');
  const rl=createInterface({input:process.stdin,output:process.stdout});
  let answer;try{answer=await rl.question('Type RECOVER PUSH to continue: ');}finally{rl.close();}
  if(answer!=='RECOVER PUSH')throw Error('Push recovery was not confirmed. Nothing was published.');
}
async function prepareVapid(requireConfirmation=true){
  const existing=existingVapid();
  if(existing&&!existing.invalid){console.log('[recover] Existing VAPID pair preserved.');return {...existing,rotated:false};}
  if(requireConfirmation)await confirmPushRecovery();
  const keys=makeVapid();
  mkdirSync(join(ROOT,'private-data'),{recursive:true,mode:0o700});
  writePrivate(SECRET_FILE,JSON.stringify({VAPID_PRIVATE:keys.VAPID_PRIVATE},null,2)+'\n');
  writePrivate(PUBLIC_FILE,keys.VAPID_PUBLIC+'\n');
  console.log('[recover] New VAPID pair saved locally. It will be uploaded only by the verified TEST publish.');
  return {secrets:{VAPID_PRIVATE:keys.VAPID_PRIVATE},publicKey:keys.VAPID_PUBLIC,rotated:true};
}
async function secretQuestion(){
  if(process.env.GCORE_API_KEY)return process.env.GCORE_API_KEY.trim();
  if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('GCORE_API_KEY is required in a non-interactive recovery.');
  process.stdout.write('Gcore API key (input hidden): ');
  const rl=createInterface({input:process.stdin,output:process.stdout,terminal:true});
  rl._writeToOutput=value=>{if(value.includes('\n'))process.stdout.write(value);};
  try{return (await rl.question('')).trim();}finally{rl.close();process.stdout.write('\n');}
}
async function gcoreToken(){
  if(existsSync(TOKEN_FILE))return readFileSync(TOKEN_FILE,'utf8').trim();
  const token=await secretQuestion();
  if(!token||token.length>522||/[\r\n\0]/.test(token))throw Error('Invalid Gcore API key.');
  writePrivate(TOKEN_FILE,token+'\n');return token;
}
export function recoveredOriginKey(resource){
  const options=resource?.options??{};
  const entry=options.staticRequestHeaders??options.static_request_headers;
  const headers=entry?.value??entry;
  const key=headers?.['X-Cactus-CDN-Key']??headers?.['x-cactus-cdn-key'];
  return validKey(key)?key:null;
}
export async function discoverCDN(client,cloudOrigin){
  const service=await client.request('GET','/cdn/clients/me');
  if(!service?.service?.enabled||!['trial','active','activating'].includes(service.service.status))throw Error('Gcore CDN is not active. No cloud or CDN records changed.');
  const [groups,resources]=await Promise.all([client.request('GET','/cdn/origin_groups'),client.request('GET','/cdn/resources')]);
  const group=Array.isArray(groups)?groups.find(x=>x.name===GROUP_NAME):null;
  const resource=Array.isArray(resources)?resources.find(x=>x.description===RESOURCE_DESCRIPTION):null;
  if(!group||!resource)throw Error('The existing managed Gcore CDN records were not found. Recovery never creates a new CDN resource.');
  const cloudHost=new URL(cloudOrigin).host;
  const previousHome=group.sources?.find(x=>!x.backup&&x.source!==cloudHost)?.source;
  const config={contract:CONTRACT,release:RELEASE,cloudOrigin,publicOrigin:'https://'+resource.cname,groupId:group.id,resourceId:resource.id,...(previousHome?{homeOrigin:'https://'+previousHome}:{})};
  assertManagedGroup(group,config);assertManagedResource(resource,config);
  saveConfig(config);
  return {config,originKey:recoveredOriginKey(resource)};
}
function cloudBase(uuid,publicKey,hybrid,storage='r2'){
  if(!['r2','b2'].includes(storage))throw Error('Unknown attachment storage. Recovery stopped.');
  const base=JSON.parse(readFileSync(join(ROOT,'wrangler.jsonc'),'utf8'));
  if(base.name!==NAME||base.vars?.APP_ENV!=='test'||base.vars?.PORT_READY!=='no'||base.routes||base.route||base.d1_databases?.length!==1||base.d1_databases[0].database_id!=='00000000-0000-0000-0000-000000000000')throw Error('Unsafe base Wrangler configuration.');
  const next=structuredClone(base);
  next.d1_databases=[{binding:'DB',database_name:NAME,database_id:uuid}];
  next.vars={...next.vars,LOCAL_PREVIEW:'off',SYNTHETIC_TEST:'on'};
  if(storage==='b2'){
    delete next.r2_buckets;
    next.vars.B2_BACKEND='native';
  }else{
    next.r2_buckets=[{binding:'FILES',bucket_name:newFilesBucket}];
    delete next.vars.B2_BACKEND;
  }
  if(publicKey)next.vars.VAPID_PUBLIC=publicKey;
  next.triggers={crons:['* * * * *','*/2 * * * *','*/15 * * * *']};delete next.migrations;
  return hybrid?applyHybridCloudConfig(next,hybrid):next;
}
function verifyDatabase(cfg,run,expectedStorage='r2:'+newFilesBucket){
  const result=parse(run(['d1','execute','DB','--remote','--config',TEMP_CFG,'--command',"SELECT (SELECT value FROM app_meta WHERE key='manual_synthetic_test') AS marker, (SELECT value FROM app_meta WHERE key='schema_version') AS schema, (SELECT value FROM app_meta WHERE key='storage_backend') AS storage, EXISTS(SELECT 1 FROM employees WHERE substr(id,1,9)<>'demo-v24-') AS bad_employees, EXISTS(SELECT 1 FROM accounts WHERE substr(id,1,9)<>'demo-v24-' OR substr(employee_id,1,9)<>'demo-v24-') AS bad_accounts, EXISTS(SELECT 1 FROM import_runs) AS imported",'--json'],{capture:true}));
  const row=result?.[0]?.success?result[0].results?.[0]:null;
  if(!row||row.marker!=='manual-v1'||!['44','45','46','47','48','49','50','51','52','53','54','55','56','57','58'].includes(row.schema)||row.bad_employees||row.bad_accounts||row.imported)throw Error('The existing database did not pass dedicated synthetic TEST guards. No migrations or writes attempted.');
  if(row.storage!==expectedStorage)throw Error('Existing attachment storage does not match the verified TEST backend. Recovery stopped; no storage was switched.');
  if(cfg.d1_databases[0].database_id==='00000000-0000-0000-0000-000000000000')throw Error('Invalid database ID.');
}
async function recoverCloudOnly({run,uuid,cloudOrigin}){
  if(readConfig())throw Error('An existing hybrid configuration was found. Cloudflare-only recovery will not disable or rewrite it.');
  let cfg=cloudBase(uuid,null,null),preserveVapid=false,storage='r2';
  writeFileSync(join(ROOT,TEMP_CFG),JSON.stringify(cfg,null,2)+'\n',{mode:0o600});
  try{
    // Secret inspection proves the named Worker exists. Names only: Cloudflare never returns secret values.
    const remoteSecrets=parse(run(['secret','list','--config',TEMP_CFG],{capture:true}));
    if(!Array.isArray(remoteSecrets))throw Error('Could not verify existing Worker secrets. Recovery stopped.');
    const names=new Set(remoteSecrets.map(x=>x?.name));
    const hasB2Id=names.has('B2_KEY_ID'),hasB2Key=names.has('B2_APPLICATION_KEY');
    if(hasB2Id!==hasB2Key)throw Error('Incomplete existing B2 secrets. Recovery stopped; no key or storage was changed.');
    storage=hasB2Id&&hasB2Key?'b2':'r2';
    cfg=cloudBase(uuid,null,null,storage);
    writeFileSync(join(ROOT,TEMP_CFG),JSON.stringify(cfg,null,2)+'\n',{mode:0o600});
    if(storage==='b2'){
      console.log('[recover] Existing Backblaze B2 secrets found. They stay on the Worker; no R2 activation, local B2 keys or storage migration is needed.');
    }else run(['r2','bucket','info',newFilesBucket,'--config',TEMP_CFG],{capture:true});
    verifyDatabase(cfg,run,storage==='b2'?'b2-native-v1':'r2:'+newFilesBucket);
    preserveVapid=names.has('VAPID_PRIVATE');
    if(preserveVapid){
      console.log('[recover] Existing Cloudflare VAPID secret found. It stays on the Worker; no local private key or push rotation is needed.');
    }else{
      console.log('[recover] No existing VAPID secret found. Creating the first local push pair; there is no old push key to rotate.');
      const vapid=await prepareVapid(false);
      if(!validVapid(vapid.secrets,vapid.publicKey))throw Error('Generated VAPID material is invalid.');
      cfg=cloudBase(uuid,vapid.publicKey,null,storage);
    }
    writeFileSync(join(ROOT,CFG),JSON.stringify(cfg,null,2)+'\n',{mode:0o600});
    writeCloudflareOnly({contract:CLOUD_ONLY_CONTRACT,name:NAME,databaseId:uuid,cloudOrigin,preserveVapid,storage:storage==='b2'?'b2-native-v1':'r2:'+newFilesBucket});
  }finally{rmSync(join(ROOT,TEMP_CFG),{force:true});}
  console.log('[recover] Existing TEST Worker, D1 and '+(storage==='b2'?'Backblaze B2':'R2')+' verified. Gcore is not used; no database, Worker, bucket or CDN resource was created.');
  console.log('[recover] Existing Cloudflare address: '+cloudOrigin);
  return {config:{cloudOrigin},uuid,cloudOnly:true,preserveVapid,storage,rotatedVapid:false};
}

export async function recover({login=true,runImpl=null,clientImpl=null,vapidImpl=null,cloudOnly=false}={}){
  if(!runImpl&&!existsSync(CLI))throw Error('Dependencies are missing. Run the connection BAT, not this module directly.');
  const run=runImpl??((args,options={})=>runWrangler(CLI,args,options));
  if(login){
    try{run(['whoami'],{capture:true,quiet:true});}
    catch{
      console.log('[recover] Cloudflare authorization opens in the browser. Use the account that owns the existing TEST.');
      const result=spawnSync(process.execPath,[CLI,'login'],{stdio:'inherit',windowsHide:true,env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
      if(result.error||result.status!==0)throw Error('Cloudflare login failed. No cloud data changed.');
    }
  }
  const databases=parse(run(['d1','list','--json'],{capture:true}));
  const matches=Array.isArray(databases)?databases.filter(x=>x.name===NAME):[];
  if(matches.length!==1||!idRe.test(matches[0].uuid)||matches[0].uuid==='00000000-0000-0000-0000-000000000000')throw Error('Expected exactly one existing dedicated TEST D1. Recovery never creates a database.');
  const uuid=matches[0].uuid,cloudOrigin=existingCloudOrigin();
  if(cloudOnly)return await recoverCloudOnly({run,uuid,cloudOrigin});
  let client=clientImpl;
  if(!client){
    const token=await gcoreToken();if(!token||token.length>522||/[\r\n\0]/.test(token))throw Error('Invalid saved Gcore API key.');
    client=new GcoreClient(token);
  }
  const {config,originKey}=await discoverCDN(client,cloudOrigin);
  const vapid=vapidImpl??(await prepareVapid()),secrets={...vapid.secrets,CDN_ORIGIN_KEY:originKey??newKey()};
  if(!validKey(secrets.CDN_ORIGIN_KEY)||!validVapid(secrets,vapid.publicKey))throw Error('Recovered VAPID or CDN key material is invalid.');
  writePrivate(PUBLIC_FILE,vapid.publicKey+'\n');
  writePrivate(SECRET_FILE,JSON.stringify(secrets,null,2)+'\n');
  console.log(originKey?'[recover] Existing CDN origin key recovered from the authenticated Gcore configuration.':'[recover] Gcore did not return the old CDN origin key. A new key was generated locally; CDN is not changed before home startup.');
  const cfg=cloudBase(uuid,vapid.publicKey,config);
  writeFileSync(join(ROOT,TEMP_CFG),JSON.stringify(cfg,null,2)+'\n',{mode:0o600});
  try{
    run(['r2','bucket','info',newFilesBucket,'--config',TEMP_CFG],{capture:true});
    verifyDatabase(cfg,run);
    writeFileSync(join(ROOT,CFG),JSON.stringify(cfg,null,2)+'\n',{mode:0o600});
  }finally{rmSync(join(ROOT,TEMP_CFG),{force:true});}
  console.log('[recover] Existing TEST D1 and R2 verified. No database, Worker or CDN resource was created.');
  console.log('[recover] Permanent public address reserved: '+config.publicOrigin);
  return {config,uuid,rotatedVapid:vapid.rotated,rotatedCdnKey:!originKey};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  recover({cloudOnly:process.argv.includes('--cloudflare-only')}).catch(error=>{console.error('[recover] '+(error?.message||'Recovery failed'));process.exitCode=1;});
}
