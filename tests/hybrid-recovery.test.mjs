import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';

const temporary=mkdtempSync(join(tmpdir(),'cactus-recovery-unit-'));
mkdirSync(join(temporary,'tools'),{recursive:true});
for(const name of ['recover-hybrid.mjs','hybrid-common.mjs','wrangler-runner.mjs','workspace-storage.mjs'])copyFileSync(new URL('../tools/'+name,import.meta.url),join(temporary,'tools',name));
copyFileSync(new URL('../wrangler.jsonc',import.meta.url),join(temporary,'wrangler.jsonc'));
process.env.CACTUS_HYBRID_DIR=join(temporary,'private-data','hybrid');
const cloudOrigin='https://cactus-link-v24-manual-test.example.workers.dev';
process.env.CACTUS_CLOUD_ORIGIN=cloudOrigin;
const r=await import(pathToFileURL(join(temporary,'tools','recover-hybrid.mjs')).href);
const uuid='11111111-1111-1111-1111-111111111111';
const oldKey='A'.repeat(43);
const bucket='cactus-link-v24-manual-test-files';
function client(resourceKey=oldKey,missing=false){
  const calls=[];
  const group={id:11,name:'cactus-link-hybrid-v1-cactus-link-v24-manual-test',sources:[{source:'previous.trycloudflare.com',backup:false},{source:new URL(cloudOrigin).host,backup:true}]};
  const resource={id:22,description:'CACTUS LINK hybrid-v1; managed only by 10_HOME_START.bat and 04_PUBLISH_TEST.bat',cname:'cactus-link-test.gcdn.co',options:{staticRequestHeaders:{enabled:true,value:{'X-Cactus-CDN-Key':resourceKey}}}};
  return {calls,async request(method,path){
    calls.push([method,path]);
    if(path==='/cdn/clients/me')return {service:{enabled:true,status:'active'}};
    if(missing)return [];
    if(path==='/cdn/origin_groups')return [group];
    if(path==='/cdn/resources')return [resource];
    throw Error('Unexpected request');
  }};
}
function runner(overrides={}){
  const calls=[];
  return {calls,run(args){
    calls.push(args);
    if(args[0]==='d1'&&args[1]==='list')return JSON.stringify([{name:'cactus-link-v24-manual-test',uuid}]);
    if(args[0]==='r2')return '';
    if(args[0]==='d1'&&args[1]==='execute')return JSON.stringify([{success:true,results:[{marker:'manual-v1',schema:'58',storage:'r2:'+bucket,bad_employees:0,bad_accounts:0,imported:0,...overrides}]}]);
    throw Error('Unexpected Wrangler command: '+args.join(' '));
  }};
}
function vapid(){const keys=r.makeVapid();return {secrets:{VAPID_PRIVATE:keys.VAPID_PRIVATE},publicKey:keys.VAPID_PUBLIC,rotated:true};}

test('generated VAPID pairs are valid and CDN key parsing is strict',()=>{
  const keys=r.makeVapid();assert.equal(r.validVapid({VAPID_PRIVATE:keys.VAPID_PRIVATE},keys.VAPID_PUBLIC),true);
  assert.equal(r.validVapid({VAPID_PRIVATE:keys.VAPID_PRIVATE},'A'.repeat(87)),false);
  assert.equal(r.recoveredOriginKey({options:{staticRequestHeaders:{value:{'X-Cactus-CDN-Key':oldKey}}}}),oldKey);
  assert.equal(r.recoveredOriginKey({options:{staticRequestHeaders:{value:{'X-Cactus-CDN-Key':'short'}}}}),null);
});

test('clean computer recovers only the existing TEST without cloud writes',async()=>{
  const api=client(),wr=runner(),keys=vapid();
  const result=await r.recover({login:false,clientImpl:api,runImpl:wr.run,vapidImpl:keys});
  assert.equal(result.uuid,uuid);assert.equal(result.rotatedCdnKey,false);
  assert.deepEqual(api.calls.map(x=>x[0]),['GET','GET','GET']);
  assert.equal(wr.calls.some(x=>['create','deploy','apply'].includes(x[1])),false);
  const cfg=JSON.parse(readFileSync(join(temporary,'wrangler.manual.jsonc'),'utf8'));
  assert.equal(cfg.d1_databases[0].database_id,uuid);assert.equal(cfg.r2_buckets[0].bucket_name,bucket);
  assert.equal(cfg.vars.CDN_PUBLIC_ORIGIN,'https://cactus-link-test.gcdn.co');assert.equal(cfg.vars.CDN_ORIGIN_KEY,undefined);
  assert.equal(cfg.vars.VAPID_PUBLIC,keys.publicKey);assert.equal(cfg.vars.PORT_READY,'no');
  const saved=JSON.parse(readFileSync(join(temporary,'private-data','push-vapid-secret.json'),'utf8'));
  assert.equal(saved.CDN_ORIGIN_KEY,oldKey);assert.equal(saved.VAPID_PRIVATE,keys.secrets.VAPID_PRIVATE);
  assert.equal(existsSync(join(temporary,'wrangler.recovery.jsonc')),false);
});

test('repeat recovery preserves the local VAPID pair and managed CDN identity',async()=>{
  const before=readFileSync(join(temporary,'private-data','push-vapid-secret.json'),'utf8');
  const api=client(),wr=runner();
  await r.recover({login:false,clientImpl:api,runImpl:wr.run});
  assert.equal(readFileSync(join(temporary,'private-data','push-vapid-secret.json'),'utf8'),before);
  assert.equal(api.calls.some(x=>x[0]!=='GET'),false);
});

test('missing returned CDN key rotates locally without touching CDN before home startup',async()=>{
  const api=client(null),wr=runner(),keys=vapid();
  const result=await r.recover({login:false,clientImpl:api,runImpl:wr.run,vapidImpl:keys});
  assert.equal(result.rotatedCdnKey,true);
  const saved=JSON.parse(readFileSync(join(temporary,'private-data','push-vapid-secret.json'),'utf8'));
  assert.match(saved.CDN_ORIGIN_KEY,/^[A-Za-z0-9_-]{43}$/);assert.notEqual(saved.CDN_ORIGIN_KEY,oldKey);
  assert.equal(api.calls.some(x=>x[0]!=='GET'),false);
});

test('recovery refuses missing managed CDN records and a wrong database',async()=>{
  await assert.rejects(r.recover({login:false,clientImpl:client(oldKey,true),runImpl:runner().run,vapidImpl:vapid()}),/not found/);
  await assert.rejects(r.recover({login:false,clientImpl:client(),runImpl:runner({schema:'42'}).run,vapidImpl:vapid()}),/guards/);
  assert.equal(existsSync(join(temporary,'wrangler.recovery.jsonc')),false);
});

test('default connection and update BATs are Cloudflare-only and never invoke Gcore or home hybrid',()=>{
  const connect=readFileSync(new URL('../00_CONNECT_THIS_PC.bat',import.meta.url),'utf8');
  const update=readFileSync(new URL('../00_UPDATE_AND_RUN.bat',import.meta.url),'utf8');
  const home=readFileSync(new URL('../tools/home-hybrid.mjs',import.meta.url),'utf8');
  assert.ok(connect.indexOf('tools/recover-hybrid.mjs --cloudflare-only')<connect.indexOf('tools/test-environment.mjs deploy'));
  assert.ok(connect.indexOf('tools/test-environment.mjs deploy')<connect.indexOf('tools/cloudflare-health.mjs'));
  assert.match(update,/00_CONNECT_THIS_PC\.bat/);assert.match(update,/tools\/cloudflare-health\.mjs/);
  for(const text of [connect,update]){assert.doesNotMatch(text,/GcoreClient|GCORE_API_KEY|home-hybrid|RECOVER PUSH/);}
  assert.ok(home.indexOf("'tools/test-environment.mjs','deploy'")<home.indexOf("'tools/hybrid-publish.mjs',null"));
  assert.match(home,/if\(error\?\.fatalPublish\)throw error/);
});

test('cleanup',()=>{rmSync(temporary,{recursive:true,force:true});});
