import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {closeSync,existsSync,openSync,readFileSync,readSync,renameSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {createInterface} from 'node:readline/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {
  ROOT,HYBRID_DIR,TOKEN_FILE,GcoreClient,activateHomeOrigin,devVars,homeWranglerConfig,httpsOrigin,
  initialCDN,newKey,publicHealth,readConfig,requireOriginKey,saveConfig,validKey,writePrivate
} from './hybrid-common.mjs';
import {waitForHealth} from './hybrid-publish.mjs';

const CLOUDFLARED_VERSION='2026.11.2';
const CLOUDFLARED_SHA256='555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113';
const CLOUDFLARED_SIZE=55470800;
const CLOUDFLARED_URL=`https://github.com/cloudflare/cloudflared/releases/download/${CLOUDFLARED_VERSION}/cloudflared-windows-amd64.exe`;
const LOCK_FILE=join(HYBRID_DIR,'home-controller.lock');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

export function existingCloudOrigin(){
  const origin=process.env.CACTUS_CLOUD_ORIGIN;
  if(!origin)throw Error('Set CACTUS_CLOUD_ORIGIN to the existing TEST Worker origin.');
  return httpsOrigin(origin,'Cloudflare origin');
}
async function secretQuestion(){
  if(process.env.GCORE_API_KEY)return process.env.GCORE_API_KEY.trim();
  if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('GCORE_API_KEY is required in a non-interactive setup.');
  process.stdout.write('Gcore API key (input hidden): ');
  const rl=createInterface({input:process.stdin,output:process.stdout,terminal:true});
  rl._writeToOutput=value=>{if(value.includes('\n'))process.stdout.write(value);};
  try{return (await rl.question('')).trim();}finally{rl.close();process.stdout.write('\n');}
}
function prepareSecrets(){
  const file=join(ROOT,'private-data','push-vapid-secret.json');
  if(!existsSync(file))throw Error('Existing Cloudflare TEST secrets not found. Restore private-data or finish 03_CLOUDFLARE_SETUP.bat first.');
  const secrets=JSON.parse(readFileSync(file,'utf8'));
  if(typeof secrets.VAPID_PRIVATE!=='string')throw Error('Existing VAPID private key is missing; it will not be rotated automatically.');
  if(secrets.CDN_ORIGIN_KEY&&!validKey(secrets.CDN_ORIGIN_KEY))throw Error('Existing CDN origin key is invalid.');
  if(!secrets.CDN_ORIGIN_KEY){secrets.CDN_ORIGIN_KEY=newKey();writePrivate(file,JSON.stringify(secrets,null,2)+'\n');}
  return secrets;
}
function writeHomeConfiguration(config){
  const cloudFile=join(ROOT,'wrangler.manual.jsonc');
  if(!existsSync(cloudFile))throw Error('wrangler.manual.jsonc is missing. Restore the existing dedicated TEST configuration; no new cloud database will be created.');
  const cloud=JSON.parse(readFileSync(cloudFile,'utf8'));
  const home=homeWranglerConfig(cloud,config),secrets=requireOriginKey();
  writeFileSync(join(ROOT,'wrangler.home.jsonc'),JSON.stringify(home,null,2)+'\n',{mode:0o600});
  const integrationFile=join(ROOT,'private-data','integration-master.key');
  const integrationKey=existsSync(integrationFile)?readFileSync(integrationFile,'utf8').trim():null;
  writePrivate(join(ROOT,'.dev.vars'),devVars(secrets,integrationKey));
}
async function setup(){
  await mkdir(HYBRID_DIR,{recursive:true,mode:0o700});
  let config=readConfig();
  if(!existsSync(TOKEN_FILE)){
    const token=await secretQuestion();
    if(!token||token.length>522||/[\r\n\0]/.test(token))throw Error('Invalid Gcore API key.');
    writePrivate(TOKEN_FILE,token+'\n');
  }
  const secrets=prepareSecrets(),token=readFileSync(TOKEN_FILE,'utf8').trim(),client=new GcoreClient(token);
  if(!config)config=await initialCDN(client,existingCloudOrigin(),secrets.CDN_ORIGIN_KEY);
  writeHomeConfiguration(config);
  console.log('Private hybrid configuration ready. Public address reserved: '+config.publicOrigin);
  return {config,secrets,client};
}

export function redact(text,secrets=[]){
  let result=String(text??'');
  for(const value of secrets)if(typeof value==='string'&&value.length>5)result=result.replaceAll(value,'[hidden]');
  return result.replace(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/gi,'[temporary tunnel]');
}
function stopTree(child){
  if(!child?.pid||child.exitCode!==null||child.signalCode!==null)return;
  if(process.platform==='win32')spawnSync('taskkill.exe',['/pid',String(child.pid),'/t','/f'],{stdio:'ignore',windowsHide:true});
  else child.kill('SIGTERM');
}
function launch(command,args,secrets=[]){
  const child=spawn(command,args,{cwd:ROOT,env:{...process.env,WRANGLER_SEND_METRICS:'false',NO_COLOR:'1'},stdio:['ignore','pipe','pipe'],windowsHide:true});
  let output='';
  const collect=chunk=>{
    output=(output+chunk.toString()).slice(-65536);
    for(const line of chunk.toString().split(/\r?\n/)){
      if(!line.trim())continue;
      const safe=redact(line,secrets);
      // cloudflared connection details are operational logs, not public readiness.
      if(/trycloudflare|Registered tunnel connection|ERR|error|failed|Wrangler|ready|Listening|remote|publish|deploy|backup|health|CACTUS|\[\d\/\d\]/i.test(safe))console.log('[home] '+safe.slice(0,700));
    }
  };
  child.stdout.on('data',collect);child.stderr.on('data',collect);
  const exited=new Promise(resolveExit=>child.once('exit',(code,signal)=>resolveExit({code,signal,output})));
  return {child,exited,output:()=>output};
}
function publishError(message){
  const error=Error(message);error.fatalPublish=true;return error;
}
export async function publishBackup(worker,tunnel,secrets,launchImpl=launch){
  const homeStopped=Promise.race([
    worker.exited.then(x=>({which:'Worker',...x})),tunnel.exited.then(x=>({which:'tunnel',...x}))
  ]);
  const steps=[
    ['Verified Cloudflare TEST backup update','tools/test-environment.mjs','deploy'],
    ['Gcore CDN policy and public health','tools/hybrid-publish.mjs',null]
  ];
  for(const [label,file,mode] of steps){
    console.log('[publish] '+label+'...');
    const args=[join(ROOT,file)];if(mode)args.push(mode);
    const step=launchImpl(process.execPath,args,[secrets.CDN_ORIGIN_KEY,secrets.VAPID_PRIVATE]);
    const result=await Promise.race([step.exited.then(x=>({step:x})),homeStopped.then(x=>({home:x}))]);
    if(result.home){stopTree(step.child);throw publishError(result.home.which+' stopped during automatic update. Rerun 00_UPDATE_AND_RUN.bat after the home chain recovers.');}
    if(result.step.code!==0)throw publishError(label+' failed. The home controller stopped so the error is not hidden. Rerun the update BAT; no new database was created.');
  }
  console.log('CACTUS LINK UPDATED AND READY: home primary and Cloudflare backup use the verified release.');
}
async function localHealth(key,fetchImpl=globalThis.fetch){
  try{
    const response=await fetchImpl('http://127.0.0.1:8791/api/health',{headers:{'X-Cactus-CDN-Key':key},signal:AbortSignal.timeout(8000)});
    const body=await response.json();return response.status===200&&body?.ok===true&&body.release==='26.12.68'&&body.schema==='58';
  }catch{return false;}
}
async function waitLocal(key,processHandle){
  for(let i=0;i<90;i++){
    if(await localHealth(key))return;
    const exit=await Promise.race([processHandle.exited.then(x=>({exit:x})),sleep(1000).then(()=>null)]);
    if(exit?.exit)throw Error('Home Worker stopped before health check. '+redact(exit.exit.output.slice(-2500),[key]));
  }
  throw Error('Home Worker did not become healthy. Check Wrangler authorization and the existing TEST remote bindings.');
}
export async function ensureCloudflared(fetchImpl=globalThis.fetch){
  if(process.env.CLOUDFLARED_PATH){const path=resolve(process.env.CLOUDFLARED_PATH);if(!existsSync(path))throw Error('CLOUDFLARED_PATH does not exist.');return path;}
  if(process.platform!=='win32'||process.arch!=='x64')throw Error('Automatic tunnel download supports 64-bit Windows. Set CLOUDFLARED_PATH to a verified cloudflared executable on this system.');
  const directory=join(HYBRID_DIR,'bin'),file=join(directory,`cloudflared-${CLOUDFLARED_VERSION}.exe`);
  await mkdir(directory,{recursive:true,mode:0o700});
  const valid=()=>{
    if(!existsSync(file)||statSync(file).size!==CLOUDFLARED_SIZE)return false;
    const hash=createHash('sha256');let position=0;
    const fd=openSync(file,'r'),buffer=Buffer.allocUnsafe(1024*1024);
    try{while(true){const count=readSync(fd,buffer,0,buffer.length,position);if(!count)break;hash.update(buffer.subarray(0,count));position+=count;}}finally{closeSync(fd);}
    return hash.digest('hex')===CLOUDFLARED_SHA256;
  };
  if(valid())return file;
  console.log('[home] Downloading the pinned Cloudflare quick-tunnel client; browser visitors will use only the Gcore address.');
  let response;try{response=await fetchImpl(CLOUDFLARED_URL,{redirect:'follow',signal:AbortSignal.timeout(10*60*1000)});}catch(error){throw Error('cloudflared download failed: '+(error?.name||'network error'));}
  if(!response.ok)throw Error('cloudflared download HTTP '+response.status);
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length!==CLOUDFLARED_SIZE||createHash('sha256').update(bytes).digest('hex')!==CLOUDFLARED_SHA256)throw Error('cloudflared checksum/size mismatch. Download discarded.');
  const temporary=file+'.partial-'+process.pid;writeFileSync(temporary,bytes,{mode:0o700});renameSync(temporary,file);
  if(!valid())throw Error('cloudflared verification after saving failed.');
  return file;
}
async function tunnelOrigin(processHandle){
  for(let i=0;i<90;i++){
    const match=processHandle.output().match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if(match)return httpsOrigin(match[0],'Home tunnel origin');
    const exit=await Promise.race([processHandle.exited.then(x=>({exit:x})),sleep(1000).then(()=>null)]);
    if(exit?.exit)throw Error('Quick tunnel stopped before obtaining an address. '+redact(exit.exit.output.slice(-2000)));
  }
  throw Error('Quick tunnel did not return an address.');
}
export function acquireLock(){
  if(existsSync(LOCK_FILE)){
    const pid=Number(readFileSync(LOCK_FILE,'utf8').split(/\s/)[0]);
    if(Number.isInteger(pid)&&pid>0){try{process.kill(pid,0);console.log('CACTUS LINK home controller is already running. No duplicate started.');return false;}catch{}}
    rmSync(LOCK_FILE,{force:true});
  }
  writePrivate(LOCK_FILE,process.pid+' '+Date.now()+'\n');return true;
}
async function run(){
  const publishRequested=process.argv.includes('--publish-after-ready');
  if(!acquireLock()){
    if(publishRequested){console.error('CACTUS LINK home controller is already running. Stop it before running the automatic update; no publish was performed.');process.exitCode=1;}
    return;
  }
  let worker=null,tunnel=null,stopping=false,publishPending=publishRequested;
  const cleanup=async()=>{
    stopTree(tunnel?.child);stopTree(worker?.child);tunnel=null;worker=null;
  };
  const shutdown=async()=>{if(stopping)return;stopping=true;await cleanup();rmSync(LOCK_FILE,{force:true});process.exit(0);};
  process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
  try{
    const {config,secrets,client}=await setup();
    while(!stopping){
      try{
        writeHomeConfiguration(config);
        worker=launch(process.execPath,[join(ROOT,'node_modules','wrangler','bin','wrangler.js'),'dev','--config','wrangler.home.jsonc','--ip','127.0.0.1','--port','8791','--local-protocol','http'],[secrets.CDN_ORIGIN_KEY,secrets.VAPID_PRIVATE]);
        await waitLocal(secrets.CDN_ORIGIN_KEY,worker);
        console.log('[home] Local Worker healthy with the shared TEST D1/R2. No local working database was created.');
        const executable=await ensureCloudflared();
        tunnel=launch(executable,['tunnel','--url','http://127.0.0.1:8791','--no-autoupdate','--edge-ip-version','4'],[secrets.CDN_ORIGIN_KEY]);
        const homeOrigin=await tunnelOrigin(tunnel),hadHome=Boolean(config.homeOrigin);
        await activateHomeOrigin(client,config,homeOrigin,secrets.CDN_ORIGIN_KEY);
        await waitForHealth(config,{maxMs:hadHome?2*60*1000:20*60*1000});
        console.log('\nCACTUS LINK READY: '+config.publicOrigin+'\nKeep this window open. '+(publishPending?'The verified Cloudflare backup will now update automatically.':'Run 04_PUBLISH_TEST.bat only when you want a separate manual backup update.')+'\n');
        if(publishPending){
          publishPending=false;
          try{await publishBackup(worker,tunnel,secrets);}catch(error){throw error.fatalPublish?error:publishError(error?.message||'Automatic publish failed');}
        }
        const ended=await Promise.race([worker.exited.then(x=>({which:'Worker',...x})),tunnel.exited.then(x=>({which:'tunnel',...x}))]);
        if(stopping)break;
        console.error('[home] '+ended.which+' stopped (code '+ended.code+'). Restarting the home chain; Cloudflare backup remains configured.');
      }catch(error){
        if(stopping)break;
        if(error?.fatalPublish)throw error;
        console.error('[home] '+redact(error?.message||'Unknown error',[secrets.CDN_ORIGIN_KEY,secrets.VAPID_PRIVATE]));
        console.error('[home] Retry in 15 seconds. Existing cloud data and CDN records are not deleted.');
      }
      await cleanup();if(!stopping)await sleep(15000);
    }
  }finally{await cleanup();rmSync(LOCK_FILE,{force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  run().catch(error=>{console.error(error?.message||'Home startup failed');rmSync(LOCK_FILE,{force:true});process.exitCode=1;});
}
