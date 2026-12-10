import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,cpSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import worker from '../src/worker.mjs';
// Fake CLI verifies command ordering and config generation; never accesses a real account.
function harness(t,mode){
 const dir=mkdtempSync(join(tmpdir(),'cactus-launch-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 for(const path of ['wrangler.jsonc','src','tools','public'])cpSync(path,join(dir,path),{recursive:true});
 const bin=join(dir,'node_modules','wrangler','bin');mkdirSync(bin,{recursive:true});
 writeFileSync(join(bin,'wrangler.js'),`const fs=require('node:fs');const a=process.argv.slice(2);fs.appendFileSync('commands',JSON.stringify(a)+'\\n');
 if(a[0]==='d1'&&a[1]==='list'){console.log(JSON.stringify(${mode==='existing'?'[{name:"cactus-link-v24-manual-test",uuid:"12345678-1234-1234-1234-123456789abc"}]':'[]'}));}
 else if(a[0]==='d1'&&a[1]==='migrations'&&a.includes('--local')){}
 else if(a[0]==='d1'&&a[1]==='execute'&&a.includes('--local'))console.log(JSON.stringify([{success:true,results:[{schema:'58',marker:'manual-v1',employees:6,accounts:6,imports:0,bad_accounts:${mode==='local-used'?1:0},bad_employees:${mode==='local-used'?1:0}}]}]));
 else throw Error('Unexpected command '+a.join(' '));`);
 return{dir,run:mode=>spawnSync(process.execPath,['tools/test-environment.mjs',mode],{cwd:dir,encoding:'utf8'}),commands:()=>existsSync(join(dir,'commands'))?readFileSync(join(dir,'commands'),'utf8').trim().split('\n').map(JSON.parse):[]};
}
test('Fresh setup refuses existing configuration without calling Wrangler',t=>{
 const h=harness(t,'existing');const file=join(h.dir,'wrangler.manual.jsonc');writeFileSync(file,'original config');const r=h.run('setup');assert.notEqual(r.status,0);assert.match(r.stderr,/Existing configuration found/);assert.equal(readFileSync(file,'utf8'),'original config');assert.deepEqual(h.commands(),[]);
});
test('Fresh setup refuses existing dedicated D1 before any mutation',t=>{
 const h=harness(t,'existing');const r=h.run('setup');assert.notEqual(r.status,0);assert.match(r.stderr,/Dedicated D1 already exists/);assert.deepEqual(h.commands(),[['d1','list','--json']]);assert.equal(existsSync(join(h.dir,'wrangler.manual.jsonc')),false);
});
test('Local launcher writes usable isolated configuration and never changes cloud D1',async t=>{
 const h=harness(t,'local-used');const r=h.run('local');assert.equal(r.status,0,r.stdout+r.stderr);assert.ok(h.commands().every(x=>x.includes('--local')&&!x.includes('--remote')));
 const cfg=JSON.parse(readFileSync(join(h.dir,'wrangler.local.jsonc'),'utf8'));assert.equal(cfg.vars.LOCAL_PREVIEW,'on');assert.equal(cfg.vars.SYNTHETIC_TEST,'off');assert.equal(cfg.vars.PORT_READY,'no');assert.equal(cfg.r2_buckets[0].binding,'FILES');assert.equal(cfg.triggers,undefined);
 const env={...cfg.vars,ASSETS:{fetch:r=>new Response(new URL(r.url).pathname)},DB:{prepare:()=>({bind:()=>({first:async()=>({value:'58'})})})}};
 assert.equal(await (await worker.fetch(new Request('http://127.0.0.1:8791/'),env)).text(),'/index.html');const health=await worker.fetch(new Request('http://127.0.0.1:8791/api/health'),env);assert.equal(health.status,200);assert.equal((await health.json()).port,'local-test');
 assert.equal(await (await worker.fetch(new Request('http://not-local.invalid/'),env)).text(),'/status.html');
});
