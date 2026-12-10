import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,existsSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';

const temporary=mkdtempSync(join(tmpdir(),'cactus-cloudflare-only-'));
mkdirSync(join(temporary,'tools'),{recursive:true});
for(const name of ['recover-hybrid.mjs','hybrid-common.mjs','wrangler-runner.mjs','workspace-storage.mjs','cloudflare-health.mjs'])copyFileSync(new URL('../tools/'+name,import.meta.url),join(temporary,'tools',name));
copyFileSync(new URL('../wrangler.jsonc',import.meta.url),join(temporary,'wrangler.jsonc'));
process.env.CACTUS_HYBRID_DIR=join(temporary,'private-data','hybrid');
const cloudOrigin='https://cactus-link-v24-manual-test.example.workers.dev';
process.env.CACTUS_CLOUD_ORIGIN=cloudOrigin;
const r=await import(pathToFileURL(join(temporary,'tools','recover-hybrid.mjs')).href);
const health=await import(pathToFileURL(join(temporary,'tools','cloudflare-health.mjs')).href);
const {RELEASE}=await import(pathToFileURL(join(temporary,'tools','hybrid-common.mjs')).href);
const uuid='11111111-1111-1111-1111-111111111111';
const bucket='cactus-link-v24-manual-test-files';
function runner({secret=true,schema='58',b2=false,partialB2=false,storage=null}={}){
 const calls=[];
 return {calls,run(args){
  calls.push(args);
  if(args[0]==='d1'&&args[1]==='list')return JSON.stringify([{name:'cactus-link-v24-manual-test',uuid}]);
  if(args[0]==='secret'&&args[1]==='list'){
   const secrets=secret?[{name:'VAPID_PRIVATE'},{name:'ANOTHER_EXISTING_SECRET'}]:[];
   if(b2)secrets.push({name:'B2_KEY_ID'},{name:'B2_APPLICATION_KEY'});
   if(partialB2)secrets.push({name:'B2_KEY_ID'});
   return JSON.stringify(secrets);
  }
  if(args[0]==='r2')return '';
  if(args[0]==='d1'&&args[1]==='execute')return JSON.stringify([{success:true,results:[{marker:'manual-v1',schema,storage:storage??(b2?'b2-native-v1':'r2:'+bucket),bad_employees:0,bad_accounts:0,imported:0}]}]);
  throw Error('Unexpected Wrangler command: '+args.join(' '));
 }};
}
const forbiddenClient={async request(){throw Error('Gcore must not be called');}};

test('Cloud recovery requires an explicitly configured origin',()=>{
  delete process.env.CACTUS_CLOUD_ORIGIN;
  try{assert.throws(()=>r.existingCloudOrigin(),/CACTUS_CLOUD_ORIGIN/);}
  finally{process.env.CACTUS_CLOUD_ORIGIN=cloudOrigin;}
});

test('Cloudflare-only recovery preserves existing B2 and VAPID secrets without R2, local keys or Gcore',async()=>{
 const wr=runner({b2:true});
 const result=await r.recover({login:false,cloudOnly:true,runImpl:wr.run,clientImpl:forbiddenClient});
 assert.equal(result.preserveVapid,true);assert.equal(result.rotatedVapid,false);assert.equal(result.storage,'b2');
 assert.equal(existsSync(join(temporary,'private-data','push-vapid-secret.json')),false);
 assert.equal(existsSync(join(temporary,'private-data','push-vapid-public.txt')),false);
 const cfg=JSON.parse(readFileSync(join(temporary,'wrangler.manual.jsonc'),'utf8'));
 assert.equal(cfg.d1_databases[0].database_id,uuid);assert.equal(cfg.vars.VAPID_PUBLIC,undefined);assert.equal(cfg.vars.CDN_PUBLIC_ORIGIN,undefined);
 assert.equal(cfg.vars.B2_BACKEND,'native');assert.equal(cfg.r2_buckets,undefined);
 assert.equal(cfg.vars.PORT_READY,'no');
 assert.equal(wr.calls.some(x=>['create','deploy','apply'].includes(x[1])),false);
 assert.equal(wr.calls.some(x=>x[0]==='r2'),false);
 assert.ok(wr.calls.some(x=>x[0]==='secret'&&x[1]==='list'));
 const marker=r.readCloudflareOnly();assert.equal(marker.cloudOrigin,cloudOrigin);assert.equal(marker.preserveVapid,true);assert.equal(marker.storage,'b2-native-v1');
});

test('repeat Cloudflare-only B2 recovery retains preservation mode without any private key files',async()=>{
 const wr=runner({b2:true});await r.recover({login:false,cloudOnly:true,runImpl:wr.run,clientImpl:forbiddenClient});
 assert.equal(r.readCloudflareOnly().preserveVapid,true);assert.equal(r.readCloudflareOnly().storage,'b2-native-v1');
 assert.equal(existsSync(join(temporary,'private-data','push-vapid-secret.json')),false);
 assert.equal(existsSync(join(temporary,'wrangler.recovery.jsonc')),false);
});

test('a genuinely missing VAPID secret creates the first pair without an old-key rotation prompt',async()=>{
 const result=await r.recover({login:false,cloudOnly:true,runImpl:runner({secret:false}).run,clientImpl:forbiddenClient});
 assert.equal(result.preserveVapid,false);
 const secret=JSON.parse(readFileSync(join(temporary,'private-data','push-vapid-secret.json'),'utf8'));
 const publicKey=readFileSync(join(temporary,'private-data','push-vapid-public.txt'),'utf8').trim();
 assert.equal(r.validVapid(secret,publicKey),true);
 const cfg=JSON.parse(readFileSync(join(temporary,'wrangler.manual.jsonc'),'utf8'));
 assert.equal(cfg.vars.VAPID_PUBLIC,publicKey);assert.equal(r.readCloudflareOnly().preserveVapid,false);
});

test('Cloudflare-only recovery rejects a wrong database and cleans temporary config',async()=>{
 await assert.rejects(r.recover({login:false,cloudOnly:true,runImpl:runner({schema:'42'}).run,clientImpl:forbiddenClient}),/guards/);
 assert.equal(existsSync(join(temporary,'wrangler.recovery.jsonc')),false);
});

test('incomplete B2 secrets stop recovery without R2 calls or storage changes',async()=>{
 const wr=runner({partialB2:true});
 await assert.rejects(r.recover({login:false,cloudOnly:true,runImpl:wr.run,clientImpl:forbiddenClient}),/Incomplete existing B2 secrets/);
 assert.equal(wr.calls.some(x=>x[0]==='r2'||x[0]==='d1'&&x[1]==='execute'),false);
 assert.equal(existsSync(join(temporary,'wrangler.recovery.jsonc')),false);
});

test('B2 secrets cannot silently switch an R2-marked database',async()=>{
 const wr=runner({b2:true,storage:'r2:'+bucket});
 await assert.rejects(r.recover({login:false,cloudOnly:true,runImpl:wr.run,clientImpl:forbiddenClient}),/no storage was switched/);
 assert.equal(wr.calls.some(x=>x[0]==='r2'),false);
 assert.equal(existsSync(join(temporary,'wrangler.recovery.jsonc')),false);
});

test('publication uses --keep-vars only for preserved recovery and still supports a local first key pair',()=>{
 const source=readFileSync(new URL('../tools/test-environment.mjs',import.meta.url),'utf8');
 assert.match(source,/if\(preserveRemoteVars\)args\.push\('--keep-vars'\);else args\.push\('--secrets-file',secretFile\)/);
 assert.match(source,/if\(preserveRemoteVars\)dryRun\.push\('--keep-vars'\)/);
 assert.match(source,/storageGuard\(true\);ensurePasswordPepper\(\);deploy\(preserveRemoteVars\)/);
 assert.match(source,/existing remote VAPID secret was not found/);
});

test('Cloudflare health checks the exact existing origin and current release',async()=>{
 const marker={cloudOrigin,preserveVapid:true};const urls=[];
  const result=await health.waitForCloudHealth({marker,fetchImpl:async(url)=>{urls.push(url);return new Response(JSON.stringify({ok:true,release:RELEASE,schema:'58'}),{status:200,headers:{'Content-Type':'application/json'}});},sleep:async()=>assert.fail('The current release should be accepted on the first attempt'),log:()=>{}});
 assert.equal(result.ok,true);assert.deepEqual(urls,[cloudOrigin+'/api/health']);
 await assert.rejects(health.waitForCloudHealth({marker,fetchImpl:async()=>new Response(JSON.stringify({ok:true,release:'26.11.47',schema:'58'}),{status:200}),maxMs:0,sleep:async()=>{},log:()=>{}}),/did not return/);
});

test('cleanup',()=>{rmSync(temporary,{recursive:true,force:true});});
