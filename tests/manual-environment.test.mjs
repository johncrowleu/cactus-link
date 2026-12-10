import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';import {spawnSync} from 'node:child_process';import {DatabaseSync} from 'node:sqlite';
import worker from '../src/worker.mjs';
const origin='https://cactus-link-v24-manual-test.example.workers.dev';
const at=(path,host=origin)=>new Request(host+path);
const healthy={schema:'58',marker:'manual-v1',bad_accounts:0,bad_employees:0,imported:0};
function mock(state=healthy){return {APP_ENV:'test',PORT_READY:'no',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off',ASSETS:{fetch:r=>new Response(new URL(r.url).pathname)},DB:{prepare:sql=>({bind:()=>({first:async()=>({value:'44'})}),first:async()=>state})}};}
test('manual test serves the cabinet on its own HTTPS hostname; no access on other hosts',async()=>{
 const env=mock();assert.equal(await(await worker.fetch(at('/'),env)).text(),'/index.html');
 assert.equal((await worker.fetch(at('/api/bootstrap'),env)).status,401);
 assert.equal((await worker.fetch(at('/api/bootstrap','https://other.example.workers.dev'),env)).status,503);
 assert.equal((await worker.fetch(at('/api/bootstrap'),{...env,SYNTHETIC_TEST:'off'})).status,503);
 assert.equal((await worker.fetch(at('/api/rpc'),env)).status,503);
});
test('standalone access is bound to one exact HTTPS origin and retains all API guards',async()=>{
 const env={...mock(),DIRECT_ACCESS:'on',PUBLIC_ORIGIN:'https://link.example.ru'};
 assert.equal(await(await worker.fetch(at('/','https://link.example.ru'),env)).text(),'/index.html');
 assert.equal((await worker.fetch(at('/api/bootstrap','https://link.example.ru'),env)).status,401);
 assert.equal((await worker.fetch(at('/api/bootstrap','https://other.example.ru'),env)).status,503);
 assert.equal((await worker.fetch(at('/api/rpc','https://link.example.ru'),env)).status,503);
 assert.equal((await worker.fetch(at('/api/bootstrap','https://link.example.ru'),{...env,PUBLIC_ORIGIN:'http://link.example.ru'})).status,503);
 assert.equal((await worker.fetch(at('/api/bootstrap','https://link.example.ru'),{...env,PUBLIC_ORIGIN:'https://link.example.ru/path'})).status,503);
 assert.equal((await worker.fetch(at('/api/bootstrap','http://127.0.0.1:8791'),{...env,PUBLIC_ORIGIN:'http://127.0.0.1:8791'})).status,401);
 const wrongOrigin=await worker.fetch(new Request('https://link.example.ru/api/login',{method:'POST',headers:{origin:'https://attacker.invalid','content-type':'application/json'},body:'{}'}),env);
 assert.equal(wrongOrigin.status,403);
});
test('manual test fails closed without its marker, mixed employees, accounts or imported data',async()=>{
 for(const state of [{...healthy,marker:null},{...healthy,bad_accounts:1},{...healthy,bad_employees:1},{...healthy,imported:1},{...healthy,schema:'19'}]){
  const env=mock(state);assert.equal((await worker.fetch(at('/api/bootstrap'),env)).status,503);assert.equal((await worker.fetch(at('/api/health'),env)).status,503);
 }
});
test('synthetic seed works on clean schema, with six roles and without foreign key violations',()=>{
 const cmd=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(cmd.status,0,cmd.stderr);
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort().map(n=>readFileSync('migrations/'+n,'utf8')).join('\n'));db.exec(cmd.stdout);
 assert.equal(db.prepare('select count(*) n from accounts').get().n,6);assert.equal(db.prepare('select count(*) n from revisions').get().n,1);assert.equal(db.prepare("select value from app_meta where key='manual_synthetic_test'").get().value,'manual-v1');assert.deepEqual(db.prepare('pragma foreign_key_check').all(),[]);
 const hashes=db.prepare('select hash from password_records').all().map(r=>r.hash);assert.equal(new Set(hashes).size,6);assert.ok(hashes.every(h=>/^[a-f0-9]{64}$/.test(h)));
});
test('static deployment excludes retired season assets and retains the production browser bundle',()=>{
 const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'));assert.equal(config.assets.directory,'./public');assert.ok(config.assets.run_worker_first.includes('/'));assert.ok(config.compatibility_flags.includes('nodejs_compat'));assert.ok(config.durable_objects.bindings.some(b=>b.name==='CHAT_ROOMS'));
 assert.equal(existsSync('public/scenes'),false);assert.equal(existsSync('public/seasonal.mjs'),false);const html=readFileSync('public/index.html','utf8');assert.ok(html.match(/src="\/app(?:-fast)?\.mjs\?v=\d+\.\d+\.\d+[a-z]?"/));assert.ok(html.includes('/cactus-bundle.css'));assert.ok(readFileSync('public/cactus-bundle.css','utf8').includes('/* source: v23-theme.css */'));assert.ok(readFileSync('public/inventory-import.mjs').length>100000);
});
