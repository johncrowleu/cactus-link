import test from 'node:test';import assert from 'node:assert/strict';import {pbkdf2Sync,createHash} from 'node:crypto';
import {deriveLegacy,legacyPropertyKey,verifyLegacy} from '../src/legacy-password.mjs';import {makeRegistry} from '../src/rpc-registry.mjs';import worker from '../src/worker.mjs';import {SCHEMA} from '../src/diagnostics.mjs';
test('GAS PBKDF2 semantics match Node reference incl UTF-8',async()=>{const password='Демо-пароль-2026',salt='abcdef0123',rounds=16000;const expected=pbkdf2Sync(password,salt,rounds,32,'sha256').toString('hex');assert.equal(await deriveLegacy(password,salt,rounds),expected);assert.equal(await verifyLegacy(password,{schema:1,salt,rounds,hash:expected}),true);assert.equal(await verifyLegacy('wrong',{schema:1,salt,rounds,hash:expected}),false);assert.equal(await verifyLegacy(password,{schema:1,salt,rounds:1,hash:expected}),false);});
test('property key preserves legacy access ID',async()=>assert.equal(await legacyPropertyKey('test-id'),'CL21_PASSWORD_'+createHash('sha256').update('cl21|test-id').digest('hex').slice(0,48)));
test('registry does not resolve prototypes or unknown actions',()=>{const r=makeRegistry([['profile',()=>1]]);assert.equal(r.get('toString'),undefined);assert.equal(r.get('unknown'),undefined);assert.equal(r.get('profile')(),1);assert.throws(()=>makeRegistry([['profile',()=>1],['profile',()=>2]]));});
const req=(path,method='GET')=>new Request('https://test.invalid'+path,{method});
const env={APP_ENV:'test',PORT_READY:'no',DB:{prepare:()=>({bind:()=>({first:async()=>({value:SCHEMA})})})},ASSETS:{fetch:()=>new Response('static')}};
test('health verifies schema',async()=>{const r=await worker.fetch(req('/api/health'),env);assert.equal(r.status,200);assert.equal((await r.json()).port,'incomplete');assert.equal(r.headers.get('Cache-Control'),'no-store');});
test('health rejects a stale database schema',async()=>{const stale={...env,DB:{prepare:()=>({bind:()=>({first:async()=>({value:String(Number(SCHEMA)-1)})})})}};assert.equal((await worker.fetch(req('/api/health'),stale)).status,503);});
test('missing DB and production env fail closed',async()=>{assert.equal((await worker.fetch(req('/api/health'),{...env,DB:null})).status,503);assert.equal((await worker.fetch(req('/api/health'),{...env,APP_ENV:'live'})).status,503);});
test('RPC never leaks legacy data, even with PORT_READY',async()=>{for(const ready of ['yes','no'])assert.equal((await worker.fetch(req('/api/rpc','POST'),{...env,PORT_READY:ready})).status,503);assert.equal((await worker.fetch(req('/api/passwords'),env)).status,404);});

test('host-bound synthetic preview serves login but closes on a mixed database or another host',async()=>{
 const host='cactus-demo.invalid';
 const testDB={prepare:()=>({first:async()=>null})};
 const preview={...env,DB:testDB,DEMO_HOST:host,DEMO_UNTIL:'2099-01-01T00:00:00Z',ASSETS:{fetch:r=>new Response(new URL(r.url).pathname)}};
 const at=path=>new Request('https://'+host+path);
 assert.equal(await (await worker.fetch(at('/'),preview)).text(),'/preview.html');
 assert.equal((await worker.fetch(at('/api/bootstrap'),preview)).status,401);
 assert.equal((await worker.fetch(req('/api/bootstrap'),preview)).status,503);
 assert.equal((await worker.fetch(at('/api/bootstrap'),{...preview,DEMO_UNTIL:'2020-01-01T00:00:00Z'})).status,503);
 const mixed={...preview,DB:{prepare:()=>({first:async()=>({})})}};
 assert.equal((await worker.fetch(at('/api/bootstrap'),mixed)).status,503);
});
