import {randomBytes} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const HYBRID_DIR=process.env.CACTUS_HYBRID_DIR?resolve(process.env.CACTUS_HYBRID_DIR):resolve(ROOT,'private-data','hybrid');
export const CONFIG_FILE=resolve(HYBRID_DIR,'config.json');
export const TOKEN_FILE=resolve(HYBRID_DIR,'gcore-api-key.txt');
export const CONTRACT='cactus-link-hybrid-v1';
export const RELEASE='26.12.68';
export const GROUP_NAME='cactus-link-hybrid-v1-cactus-link-v24-manual-test';
export const RESOURCE_DESCRIPTION='CACTUS LINK hybrid-v1; managed only by 10_HOME_START.bat and 04_PUBLISH_TEST.bat';
export const FAILOVER_CONDITIONS=['error','timeout','invalid_header','http_500','http_502','http_503','http_504'];

export function httpsOrigin(raw,label='origin'){
  if(typeof raw!=='string')throw Error(label+' is required');
  let url;try{url=new URL(raw);}catch{throw Error(label+' must be an absolute HTTPS origin');}
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error(label+' must contain only an HTTPS origin');
  return url.origin;
}
export function validKey(raw){return typeof raw==='string'&&/^[A-Za-z0-9_-]{43}$/.test(raw);}
export function newKey(){return randomBytes(32).toString('base64url');}
export function writePrivate(file,data){
  mkdirSync(dirname(file),{recursive:true,mode:0o700});
  writeFileSync(file,data,{mode:0o600});
}
export function readConfig(){
  if(!existsSync(CONFIG_FILE))return null;
  const value=JSON.parse(readFileSync(CONFIG_FILE,'utf8'));
  if(value.contract!==CONTRACT||![RELEASE,'26.12.67','26.11.48','26.11.47','26.11.46'].includes(value.release))throw Error('Unknown hybrid configuration version; no CDN records changed.');
  // The managed contract and identifiers are stable across application releases.
  // Normalize the previous release only after validating its exact known version.
  value.release=RELEASE;
  value.cloudOrigin=httpsOrigin(value.cloudOrigin,'Cloudflare origin');
  value.publicOrigin=httpsOrigin(value.publicOrigin,'Public CDN origin');
  if(value.homeOrigin!=null)value.homeOrigin=httpsOrigin(value.homeOrigin,'Home tunnel origin');
  if(!/^https:\/\/cactus-link-v24-manual-test\.[a-z0-9-]+\.workers\.dev$/.test(value.cloudOrigin))throw Error('Hybrid backup must be the dedicated TEST Worker.');
  if(!Number.isInteger(value.groupId)||value.groupId<1||!Number.isInteger(value.resourceId)||value.resourceId<1)throw Error('Invalid CDN resource identifiers.');
  return value;
}
export function saveConfig(config){writePrivate(CONFIG_FILE,JSON.stringify(config,null,2)+'\n');}
export function readToken(){
  if(!existsSync(TOKEN_FILE))throw Error('Gcore API key is not configured. Run 10_HOME_START.bat.');
  const token=readFileSync(TOKEN_FILE,'utf8').trim();
  if(!token||token.length>522||/[\r\n\0]/.test(token))throw Error('Invalid saved Gcore API key.');
  return token;
}
export function requireOriginKey(){
  const file=resolve(ROOT,'private-data','push-vapid-secret.json');
  if(!existsSync(file))throw Error('Cloud secrets file is missing. Restore private-data before hybrid setup.');
  const secrets=JSON.parse(readFileSync(file,'utf8'));
  if(!validKey(secrets.CDN_ORIGIN_KEY))throw Error('CDN origin key is missing or invalid.');
  return secrets;
}
export function resourceOptions(originKey){
  if(!validKey(originKey))throw Error('A 32-byte CDN origin key is required.');
  return {
    allowedHttpMethods:{enabled:true,value:['GET','HEAD','POST']},
    edge_cache_settings:{enabled:true,value:'0s'},
    browser_cache_settings:{enabled:true,value:'0s'},
    ignore_cookie:{enabled:true,value:false},
    ignoreQueryString:{enabled:true,value:false},
    proxy_cache_methods_set:{enabled:true,value:false},
    proxy_connect_timeout:{enabled:true,value:'5s'},
    proxy_read_timeout:{enabled:true,value:'120s'},
    redirect_http_to_https:{enabled:true,value:true},
    staticRequestHeaders:{enabled:true,value:{'X-Cactus-CDN-Key':originKey}},
    websockets:{enabled:true,value:true}
  };
}
function hostOrigin(origin,backup,host){return {source:new URL(origin).host,enabled:true,backup,host_header_override:host};}
export function groupPayload(config,homeOrigin=null){
  const cloudHost=new URL(config.cloudOrigin).host;
  // Each upstream needs its own routing Host. The trusted CDN guard restores
  // the permanent public origin only after validating X-Cactus-CDN-Key.
  const sources=homeOrigin
    ?[hostOrigin(httpsOrigin(homeOrigin,'Home tunnel origin'),false,new URL(homeOrigin).host),hostOrigin(config.cloudOrigin,true,cloudHost)]
    :[hostOrigin(config.cloudOrigin,false,cloudHost)];
  return {name:GROUP_NAME,use_next:true,proxy_next_upstream:FAILOVER_CONDITIONS,auth_type:'none',sources};
}
export function assertManagedGroup(group,config){
  if(group?.name!==GROUP_NAME)throw Error('Origin group ownership mismatch; no changes made.');
  const sources=Array.isArray(group.sources)?group.sources:[];
  const cloudHost=new URL(config.cloudOrigin).host;
  if(!sources.some(x=>x?.source===cloudHost))throw Error('Saved origin group does not contain the dedicated TEST backup; refusing to replace it.');
}
export function assertManagedResource(resource,config){
  if(resource?.description!==RESOURCE_DESCRIPTION||resource?.cname!==new URL(config.publicOrigin).host)throw Error('CDN resource ownership mismatch; no changes made.');
}

export class GcoreClient{
  constructor(token,fetchImpl=globalThis.fetch){this.token=token;this.fetch=fetchImpl;}
  async request(method,path,body){
    const headers={Authorization:'APIKey '+this.token,Accept:'application/json'};
    if(body!==undefined)headers['Content-Type']='application/json';
    let response;
    try{response=await this.fetch('https://api.gcore.com'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)});}
    catch(error){throw Error('Gcore API network request failed: '+(error?.name||'Error'));}
    let data=null;try{data=await response.json();}catch{}
    if(!response.ok){
      // Validation responses may echo request headers. Never relay their body:
      // it can contain the CDN origin secret or account-specific information.
      throw Error(`Gcore API ${method} ${path}: HTTP ${response.status}`);
    }
    return data;
  }
}
export async function ensureCDN(client,config,originKey){
  const service=await client.request('GET','/cdn/clients/me');
  if(!service?.service?.enabled||!['trial','active','activating'].includes(service.service.status))throw Error('Gcore CDN is not active. Activate the free CDN service in the Gcore account once, then rerun the BAT. No existing CDN records changed.');
  let group=await client.request('GET','/cdn/origin_groups/'+config.groupId);
  assertManagedGroup(group,config);
  let resource=await client.request('GET','/cdn/resources/'+config.resourceId);
  assertManagedResource(resource,config);
  // A publish must not disconnect the currently configured home primary.
  group=await client.request('PUT','/cdn/origin_groups/'+config.groupId,groupPayload(config,config.homeOrigin??null));
  resource=await client.request('PUT','/cdn/resources/'+config.resourceId,{
    active:true,originGroup:config.groupId,originProtocol:'HTTPS',description:RESOURCE_DESCRIPTION,
    options:resourceOptions(originKey)
  });
  assertManagedResource(resource,config);
  return {group,resource,service};
}
export async function activateHomeOrigin(client,config,homeOrigin,originKey){
  const group=await client.request('GET','/cdn/origin_groups/'+config.groupId);
  assertManagedGroup(group,config);
  const updated=await client.request('PUT','/cdn/origin_groups/'+config.groupId,groupPayload(config,homeOrigin));
  const homeHost=new URL(homeOrigin).host;
  if(updated?.sources?.[0]?.source!==homeHost||updated.sources[0].backup||updated.sources[1]?.source!==new URL(config.cloudOrigin).host||!updated.sources[1].backup)throw Error('CDN did not confirm the requested home primary / Cloudflare backup order.');
  // Reassert no-cache and origin authentication after every reconnect.
  const resource=await client.request('PUT','/cdn/resources/'+config.resourceId,{active:true,originGroup:config.groupId,originProtocol:'HTTPS',description:RESOURCE_DESCRIPTION,options:resourceOptions(originKey)});
  assertManagedResource(resource,config);
  config.homeOrigin=httpsOrigin(homeOrigin,'Home tunnel origin');saveConfig(config);
  return updated;
}
export async function initialCDN(client,cloudOrigin,originKey){
  cloudOrigin=httpsOrigin(cloudOrigin,'Cloudflare origin');
  if(!/^https:\/\/cactus-link-v24-manual-test\.[a-z0-9-]+\.workers\.dev$/.test(cloudOrigin))throw Error('Only the existing dedicated TEST Worker may be used as backup.');
  const service=await client.request('GET','/cdn/clients/me');
  if(!service?.service?.enabled||!['trial','active','activating'].includes(service.service.status))throw Error('Activate the free Gcore CDN service in the account once, then rerun. No records were created.');
  const [groups,resources]=await Promise.all([client.request('GET','/cdn/origin_groups'),client.request('GET','/cdn/resources')]);
  let group=Array.isArray(groups)?groups.find(x=>x.name===GROUP_NAME):null;
  const existingResource=Array.isArray(resources)?resources.find(x=>x.description===RESOURCE_DESCRIPTION):null;
  if(!group&&existingResource)throw Error('A managed CDN resource exists without its origin group. No automatic deletion or replacement attempted.');
  const cloudHost=new URL(cloudOrigin).host;
  if(group)assertManagedGroup(group,{cloudOrigin});
  else{
    group=await client.request('POST','/cdn/origin_groups',{name:GROUP_NAME,use_next:true,proxy_next_upstream:FAILOVER_CONDITIONS,auth_type:'none',sources:[hostOrigin(cloudOrigin,false,cloudHost)]});
    if(!Number.isInteger(group?.id))throw Error('Gcore did not return an origin group ID.');
  }
  if(existingResource){
    const previousHome=group.sources?.find(x=>!x.backup&&x.source!==cloudHost)?.source;
    const config={contract:CONTRACT,release:RELEASE,cloudOrigin,publicOrigin:'https://'+existingResource.cname,groupId:group.id,resourceId:existingResource.id,...(previousHome?{homeOrigin:'https://'+previousHome}:{})};
    assertManagedResource(existingResource,config);saveConfig(config);
    await ensureCDN(client,config,originKey);return config;
  }
  const suffix=String(service.cname||'').endsWith('.gcdn.co')?'gcdn.co':'gcorecdn.com';
  const candidates=[suffix,suffix==='gcdn.co'?'gcorecdn.com':'gcdn.co'],label='cactus-link-'+randomBytes(5).toString('hex');
  let resource,lastError;
  for(let i=0;i<candidates.length;i++){
    const cname=label+'.'+candidates[i];
    try{resource=await client.request('POST','/cdn/resources',{cname,originGroup:group.id,originProtocol:'HTTPS',name:'CACTUS LINK hybrid',description:RESOURCE_DESCRIPTION,active:true,options:resourceOptions(originKey)});break;}
    catch(error){lastError=error;if(i===0&&/HTTP 400/.test(error.message))continue;throw error;}
  }
  if(!resource?.id||!resource.cname)throw lastError??Error('CDN resource creation failed. Rerun: the verified existing origin group will be reused.');
  const config={contract:CONTRACT,release:RELEASE,cloudOrigin,publicOrigin:'https://'+resource.cname,groupId:group.id,resourceId:resource.id};
  saveConfig(config);return config;
}
export function applyHybridCloudConfig(base,config){
  const next=structuredClone(base);
  next.vars={...next.vars,APP_ENV:'test',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off',PORT_READY:'no',CDN_ACCESS:'on',CDN_PUBLIC_ORIGIN:config.publicOrigin};
  delete next.vars.DIRECT_ACCESS;
  return next;
}
export function homeWranglerConfig(cloud,config){
  if(!Array.isArray(cloud.d1_databases)||!cloud.d1_databases.some(x=>x.binding==='DB'))throw Error('Dedicated D1 binding is missing.');
  if(!Array.isArray(cloud.r2_buckets)||!cloud.r2_buckets.some(x=>x.binding==='FILES'))throw Error('Hybrid mode requires the existing R2 FILES binding; B2-only secrets are not copied to the home computer.');
  const next=applyHybridCloudConfig(cloud,config);
  next.d1_databases=next.d1_databases.map(x=>({...x,remote:true}));
  next.r2_buckets=next.r2_buckets.map(x=>({...x,remote:true}));
  delete next.triggers;delete next.migrations;
  return next;
}
export function devVars(secrets,integrationKey=null){
  const rows={VAPID_PRIVATE:secrets.VAPID_PRIVATE,CDN_ORIGIN_KEY:secrets.CDN_ORIGIN_KEY};
  if(integrationKey!=null){if(!/^[a-f0-9]{64}$/.test(integrationKey))throw Error('Invalid local integration recovery key.');rows.INTEGRATION_MASTER_KEY=integrationKey;}
  if(typeof rows.VAPID_PRIVATE!=='string'||!validKey(rows.CDN_ORIGIN_KEY))throw Error('Home secrets are incomplete.');
  return Object.entries(rows).map(([key,value])=>key+'='+JSON.stringify(value)).join('\n')+'\n';
}
export async function publicHealth(config,fetchImpl=globalThis.fetch,timeout=15000){
  let response;try{response=await fetchImpl(config.publicOrigin+'/api/health',{cache:'no-store',headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(timeout)});}catch(error){return {ok:false,error:error?.name||'Network error'};}
  let body;try{body=await response.json();}catch{return {ok:false,error:'Non-JSON health response',status:response.status};}
  return {ok:response.status===200&&body?.ok===true&&body.release===RELEASE&&body.schema==='58',status:response.status,release:body?.release,schema:body?.schema,error:body?.error};
}
