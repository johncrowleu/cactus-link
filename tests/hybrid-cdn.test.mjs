import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const temporary=mkdtempSync(join(tmpdir(),'cactus-hybrid-unit-'));
process.env.CACTUS_HYBRID_DIR=temporary;
const c=await import('../tools/hybrid-common.mjs');
const homeController=await import('../tools/home-hybrid.mjs');
const key='A'.repeat(43),cloud='https://cactus-link-v24-manual-test.invalid.example.workers.dev';
// Use the real documented hostname shape; the test never performs network I/O.
const cloudOrigin='https://cactus-link-v24-manual-test.example.workers.dev';
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
function mockGcore(){
  const state={group:null,resource:null,groupPosts:0,resourcePosts:0,purges:0};
  const fetch=async(raw,init={})=>{
    const url=new URL(raw),path=url.pathname,method=init.method||'GET',body=init.body?JSON.parse(init.body):null;
    assert.equal(init.headers.Authorization,'APIKey test-token');
    if(path==='/cdn/clients/me')return response({service:{enabled:true,status:'active'},cname:'cl-test.gcdn.co'});
    if(path==='/cdn/origin_groups'&&method==='GET')return response(state.group?[state.group]:[]);
    if(path==='/cdn/origin_groups'&&method==='POST'){state.groupPosts++;state.group={...body,id:11};return response(state.group,201);}
    if(path==='/cdn/origin_groups/11'&&method==='GET')return state.group?response(state.group):response({message:'missing'},404);
    if(path==='/cdn/origin_groups/11'&&method==='PUT'){state.group={...state.group,...body};return response(state.group);}
    if(path==='/cdn/resources'&&method==='GET')return response(state.resource?[state.resource]:[]);
    if(path==='/cdn/resources'&&method==='POST'){state.resourcePosts++;state.resource={...body,id:22};return response(state.resource,201);}
    if(path==='/cdn/resources/22'&&method==='GET')return state.resource?response(state.resource):response({message:'missing'},404);
    if(path==='/cdn/resources/22'&&method==='PUT'){state.resource={...state.resource,...body};return response(state.resource);}
    if(path==='/cdn/resources/22/purge'&&method==='POST'){state.purges++;assert.deepEqual(body,{paths:[]});return response({},201);}
    throw Error('Unexpected mock request '+method+' '+path);
  };
  return {state,client:new c.GcoreClient('test-token',fetch)};
}

test('CDN origin accepts only HTTPS origin and a fixed-size key',()=>{
  assert.equal(c.httpsOrigin('https://link.gcorecdn.com'),'https://link.gcorecdn.com');
  assert.throws(()=>c.httpsOrigin('https://link.gcorecdn.com/path'));
  assert.throws(()=>c.httpsOrigin('http://link.gcorecdn.com'));
  assert.throws(()=>c.httpsOrigin('https://user:pass@link.gcorecdn.com'));
  assert.equal(c.validKey(key),true);assert.equal(c.validKey(key+'x'),false);
});

test('home primary and Cloudflare backup use safe failover conditions',()=>{
  const config={cloudOrigin,publicOrigin:'https://cactus-link-test.gcdn.co'};
  const payload=c.groupPayload(config,'https://temporary.trycloudflare.com');
  assert.equal(payload.use_next,true);
  assert.deepEqual(payload.sources.map(x=>x.source),['temporary.trycloudflare.com',new URL(cloudOrigin).hostname]);
  assert.deepEqual(payload.sources.map(x=>x.backup),[false,true]);
  assert.equal(payload.sources[0].host_header_override,'temporary.trycloudflare.com');
  assert.equal(payload.sources[1].host_header_override,new URL(cloudOrigin).hostname);
  assert.ok(!payload.proxy_next_upstream.includes('http_403'));
  assert.ok(!payload.proxy_next_upstream.includes('http_404'));
  assert.ok(payload.proxy_next_upstream.includes('timeout'));
});

test('CDN never caches API or cookies and supports WebSocket',()=>{
  const options=c.resourceOptions(key);
  assert.equal(options.edge_cache_settings.value,'0s');
  assert.equal(options.browser_cache_settings.value,'0s');
  assert.equal(options.ignore_cookie.value,false);
  assert.equal(options.ignoreQueryString.value,false);
  assert.equal(options.websockets.value,true);
  assert.equal(options.staticRequestHeaders.value['X-Cactus-CDN-Key'],key);
  assert.deepEqual(options.allowedHttpMethods.value,['GET','HEAD','POST']);
});

test('home config shares remote D1/R2 and does not run a second scheduler',()=>{
  const config={publicOrigin:'https://cactus-link-test.gcdn.co'};
  const cloud={name:'cactus-link-v24-manual-test',vars:{PORT_READY:'no'},d1_databases:[{binding:'DB',database_id:'11111111-1111-1111-1111-111111111111'}],r2_buckets:[{binding:'FILES',bucket_name:'files'}],triggers:{crons:['* * * * *']},migrations:[{tag:'chat-v1'}]};
  const home=c.homeWranglerConfig(cloud,config);
  assert.equal(home.d1_databases[0].remote,true);assert.equal(home.r2_buckets[0].remote,true);
  assert.equal(home.d1_databases[0].database_id,cloud.d1_databases[0].database_id);
  assert.equal(home.r2_buckets[0].bucket_name,'files');
  assert.equal(home.triggers,undefined);assert.equal(home.migrations,undefined);
  assert.equal(home.vars.CDN_ACCESS,'on');assert.equal(home.vars.PORT_READY,'no');
  assert.equal(cloud.d1_databases[0].remote,undefined);
  assert.throws(()=>c.homeWranglerConfig({...cloud,r2_buckets:[]},config),/R2 FILES/);
});

test('initial creation and repeat are idempotent; publish preserves home primary',async()=>{
  const {state,client}=mockGcore();
  const first=await c.initialCDN(client,cloudOrigin,key);
  assert.equal(first.groupId,11);assert.equal(first.resourceId,22);
  assert.equal(state.groupPosts,1);assert.equal(state.resourcePosts,1);
  const home='https://first-address.trycloudflare.com';
  await c.activateHomeOrigin(client,first,home,key);
  assert.equal(first.homeOrigin,home);
  await c.ensureCDN(client,first,key);
  assert.equal(state.group.sources[0].source,'first-address.trycloudflare.com');
  assert.equal(state.group.sources[1].backup,true);
  const second=await c.initialCDN(client,cloudOrigin,key);
  assert.equal(second.resourceId,22);assert.equal(second.groupId,11);
  assert.equal(state.groupPosts,1);assert.equal(state.resourcePosts,1);
  assert.equal(second.homeOrigin,home);
  const replacement='https://second-address.trycloudflare.com';
  await c.activateHomeOrigin(client,second,replacement,key);
  assert.equal(state.group.sources[0].source,'second-address.trycloudflare.com');
  assert.equal(state.group.sources[1].source,new URL(cloudOrigin).host);
  assert.equal(c.readConfig().homeOrigin,replacement);
  assert.equal(state.groupPosts,1);assert.equal(state.resourcePosts,1);
  const publishAgain=await c.ensureCDN(client,second,key);
  assert.equal(publishAgain.group.sources[0].source,'second-address.trycloudflare.com');
  assert.equal(state.groupPosts,1);assert.equal(state.resourcePosts,1);
});

test('interrupted first run reuses an existing managed group',async()=>{
  const {state,client}=mockGcore();
  state.group={id:11,name:c.GROUP_NAME,sources:[{source:new URL(cloudOrigin).host,backup:false,enabled:true}]};
  const config=await c.initialCDN(client,cloudOrigin,key);
  assert.equal(config.resourceId,22);assert.equal(state.groupPosts,0);assert.equal(state.resourcePosts,1);
});

test('foreign CDN records are never overwritten',async()=>{
  const {state,client}=mockGcore();
  state.group={id:11,name:c.GROUP_NAME,sources:[{source:'unrelated.example.com'}]};
  await assert.rejects(c.initialCDN(client,cloudOrigin,key),/refusing|does not contain/);
  assert.equal(state.resourcePosts,0);
});

test('public health requires real release and schema',async()=>{
  const config={publicOrigin:'https://cactus-link-test.gcdn.co'};
  const good=await c.publicHealth(config,async()=>response({ok:true,release:c.RELEASE,schema:'58'}));
  assert.equal(good.ok,true);
  const old=await c.publicHealth(config,async()=>response({ok:true,release:'26.11.45',schema:'58'}));
  assert.equal(old.ok,false);
  const unavailable=await c.publicHealth(config,async()=>{throw Error('offline');});
  assert.equal(unavailable.ok,false);
});

test('dev.vars keeps secrets out of public config',()=>{
  const secret=JSON.stringify({kty:'EC',d:'private'});
  const text=c.devVars({VAPID_PRIVATE:secret,CDN_ORIGIN_KEY:key});
  assert.ok(text.includes('VAPID_PRIVATE='));assert.ok(text.includes('CDN_ORIGIN_KEY='));
  const publicConfig=c.applyHybridCloudConfig({vars:{}},{publicOrigin:'https://cactus-link-test.gcdn.co'});
  assert.equal(JSON.stringify(publicConfig).includes(key),false);
  assert.equal(publicConfig.vars.CDN_ORIGIN_KEY,undefined);
});

test('managed 26.11.46 configuration upgrades without replacing its public origin',()=>{
  const file=join(temporary,'config.json');
  writeFileSync(file,JSON.stringify({contract:c.CONTRACT,release:'26.11.46',cloudOrigin,publicOrigin:'https://cactus-link-test.gcdn.co',homeOrigin:'https://previous.trycloudflare.com',groupId:11,resourceId:22}));
  const restored=c.readConfig();assert.equal(restored.release,c.RELEASE);assert.equal(restored.publicOrigin,'https://cactus-link-test.gcdn.co');assert.equal(restored.homeOrigin,'https://previous.trycloudflare.com');
  writeFileSync(file,JSON.stringify({...restored,release:'unknown'}));assert.throws(()=>c.readConfig(),/Unknown hybrid configuration version/);
});

test('repeat home BAT is locked, stale lock recovers and logs hide tunnel/secrets',()=>{
  assert.equal(homeController.acquireLock(),true);
  assert.equal(homeController.acquireLock(),false,'A second controller must not start');
  const lock=join(temporary,'home-controller.lock');assert.match(readFileSync(lock,'utf8'),new RegExp('^'+process.pid+' '));
  writeFileSync(lock,'2147483647 stale\n');
  assert.equal(homeController.acquireLock(),true,'An impossible stale PID must not block restart');
  const secret='very-private-origin-secret',text='https://temporary-address.trycloudflare.com '+secret;
  const safe=homeController.redact(text,[secret]);assert.ok(!safe.includes('trycloudflare.com'));assert.ok(!safe.includes(secret));
});

test('automatic update publishes backup then CDN health only while home remains alive',async()=>{
  const pending=()=>new Promise(()=>{}),worker={exited:pending()},tunnel={exited:pending()},secrets={CDN_ORIGIN_KEY:key,VAPID_PRIVATE:'private'};
  const calls=[];
  await homeController.publishBackup(worker,tunnel,secrets,(command,args)=>{
    calls.push(args);return {child:{pid:null},exited:Promise.resolve({code:0}),output:()=>''};
  });
  assert.equal(calls.length,2);assert.match(calls[0][0],/test-environment\.mjs$/);assert.equal(calls[0][1],'deploy');assert.match(calls[1][0],/hybrid-publish\.mjs$/);
  await assert.rejects(homeController.publishBackup(worker,tunnel,secrets,()=>({child:{pid:null},exited:Promise.resolve({code:1}),output:()=>''})),error=>error.fatalPublish===true);
  const stopped={exited:Promise.resolve({code:1})};
  await assert.rejects(homeController.publishBackup(stopped,tunnel,secrets,()=>({child:{pid:null},exited:pending(),output:()=>''})),error=>error.fatalPublish===true&&/stopped during automatic update/.test(error.message));
  const source=readFileSync(new URL('../tools/home-hybrid.mjs',import.meta.url),'utf8');assert.match(source,/if\(publishRequested\)[\s\S]*?no publish was performed/);
});

test('BAT publish invokes CDN health and home startup never declares local working data',()=>{
  const publish=readFileSync(new URL('../04_PUBLISH_TEST.bat',import.meta.url),'utf8');
  const home=readFileSync(new URL('../10_HOME_START.bat',import.meta.url),'utf8');
  assert.ok(publish.indexOf('tools/test-environment.mjs deploy')<publish.indexOf('tools/hybrid-publish.mjs'));
  assert.match(publish,/hybrid-publish\.mjs/);assert.match(home,/No local working database was created/);
});

test('cleanup',()=>{rmSync(temporary,{recursive:true,force:true});});
