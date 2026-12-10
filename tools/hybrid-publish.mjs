import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {GcoreClient,ensureCDN,publicHealth,readConfig,readToken,requireOriginKey} from './hybrid-common.mjs';

export async function waitForHealth(config,{fetchImpl=globalThis.fetch,maxMs=20*60*1000,sleep=ms=>new Promise(r=>setTimeout(r,ms)),log=console.log}={}){
  const started=Date.now();let last='';
  while(Date.now()-started<=maxMs){
    const result=await publicHealth(config,fetchImpl);
    if(result.ok){log('Public CDN health verified: release '+result.release+', schema '+result.schema+'.');return result;}
    const message=JSON.stringify(result);
    if(message!==last){log('Waiting for CDN/origin health: '+message);last=message;}
    await sleep(10000);
  }
  throw Error('Public CDN health was not verified within the waiting period. The Cloudflare publish may already be complete; no deployment success is claimed for the public hybrid address.');
}
async function publish(){
  const config=readConfig();if(!config){console.log('Hybrid CDN is not configured; existing Cloudflare-only publication retained.');return;}
  const secrets=requireOriginKey(),client=new GcoreClient(readToken());
  await ensureCDN(client,config,secrets.CDN_ORIGIN_KEY);
  await client.request('POST','/cdn/resources/'+config.resourceId+'/purge',{paths:[]});
  console.log('CDN primary/backup policy, WebSocket, no-cache API and origin authentication refreshed. Cache purge accepted.');
  await waitForHealth(config);
  console.log('CACTUS LINK public address: '+config.publicOrigin);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  publish().catch(error=>{console.error(error?.message||'Hybrid publish failed');process.exitCode=1;});
}
