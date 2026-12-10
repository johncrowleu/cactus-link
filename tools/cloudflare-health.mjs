// Verify the real, already existing Cloudflare TEST after publication. No Gcore
// configuration, tunnel address or local emulation is involved in this check.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {publicHealth} from './hybrid-common.mjs';
import {readCloudflareOnly} from './recover-hybrid.mjs';

export async function waitForCloudHealth({marker=readCloudflareOnly(),fetchImpl=globalThis.fetch,maxMs=10*60*1000,sleep=ms=>new Promise(r=>setTimeout(r,ms)),log=console.log}={}){
  if(!marker)throw Error('Cloudflare-only recovery marker is missing. Run 00_CONNECT_THIS_PC.bat first.');
  const started=Date.now();let last='';
  while(Date.now()-started<=maxMs){
    const result=await publicHealth({publicOrigin:marker.cloudOrigin},fetchImpl);
    if(result.ok){log('Cloudflare TEST health verified: release '+result.release+', schema '+result.schema+'.');return result;}
    const message=JSON.stringify(result);
    if(message!==last){log('Waiting for the existing Cloudflare TEST: '+message);last=message;}
    await sleep(10000);
  }
  throw Error('The existing Cloudflare TEST did not return the expected health release. Deployment success at the public address is not claimed.');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  waitForCloudHealth().then(result=>{
    const marker=readCloudflareOnly();
    console.log('CACTUS LINK updated. Open: '+marker.cloudOrigin);
    console.log('This verifies the Cloudflare address, not availability through every Russian ISP.');
  }).catch(error=>{console.error(error?.message||'Cloudflare health check failed');process.exitCode=1;});
}
