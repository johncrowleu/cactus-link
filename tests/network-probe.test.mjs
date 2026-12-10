import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {BLOCK,sha,controlPayload,splitPayload} from '../tools/build-network-probe.mjs';
const html=readFileSync('public/network-test.html','utf8');
const data=JSON.parse(html.match(/const datasets=(\[.*?\]), \$/)[1]);
function assertBytesEqual(actual,expected,label){
 assert.equal(actual.length,expected.length,label+': byte length');
 assert.equal(sha(actual),sha(expected),label+': SHA-256');
 assert.ok(actual.equals(expected),label+': exact bytes');
}
test('self-contained diagnostic below 8 KiB; bounded chunks and exact SHA-256 reconstruction',()=>{
 assert.ok(Buffer.byteLength(html)<=BLOCK);assert.ok(!/<script[^>]+src=|<link\b/i.test(html));
 for(const d of data){const base='public'+d.base;const full=readFileSync(base+'/whole.bin');assert.equal(full.length,d.size);assert.equal(sha(full),d.sha);const pieces=Array.from({length:Math.ceil(d.size/BLOCK)},(_,i)=>readFileSync(base+'/'+i+'.bin'));for(const p of pieces)assert.ok(p.length>0&&p.length<=BLOCK);assertBytesEqual(Buffer.concat(pieces),full,d.id+' chunks');if(d.id==='control')assertBytesEqual(full,controlPayload(),'control payload');if(d.id==='css')assertBytesEqual(gunzipSync(full),readFileSync('public/cactus-bundle.css'),'CSS payload');if(d.id==='app')assertBytesEqual(gunzipSync(full),readFileSync('public/app-fast.mjs'),'application payload');}
});
test('chunk boundaries including exact multiples and remainder',()=>{for(const n of [0,1,8191,8192,8193,65536]){const b=Buffer.alloc(n,42);const parts=splitPayload(b);assert.equal(parts.length,Math.ceil(n/BLOCK));assert.deepEqual(Buffer.concat(parts),b);}});
test('test delivery is isolated from normal entry and private API',()=>{assert.match(html,/credentials:'omit'/);assert.match(html,/cache:'no-store'/);assert.match(html,/crypto.subtle.digest/);assert.match(html,/controller.abort\(\)/);assert.doesNotMatch(html,/\beval\(|new Function|\/api\//);for(const p of ['public/index.html','public/preview.html','public/sw.js'])assert.doesNotMatch(readFileSync(p,'utf8'),/net-probe-42|network-test.html/);});
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
async function simulate(mode){
 const nodes=new Map(),calls=new Map();const el=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',disabled:false,append(){}});return nodes.get(id);};
 el('dataset').value=mode==='parallel-css'?'css':'control';el('mode').value='both';el('parallel').value=mode==='parallel-css'?'4':'1';
 const fetch=async u=>{const path=u.pathname;const n=(calls.get(path)||0)+1;calls.set(path,n);if(mode==='whole-fails'&&path.endsWith('/whole.bin')||mode==='retry'&&path.endsWith('/0.bin')&&n===1)return new Response(null,{status:503});let b=readFileSync('public'+path);if(mode==='corrupt'&&path.endsWith('/0.bin')){b=Buffer.from(b);b[0]^=1;}return new Response(b);};
 const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];vm.runInNewContext(script,{document:{getElementById:el,createElement:()=>({})},crypto:webcrypto,performance,URL,location:{origin:'https://probe.invalid'},AbortController,setTimeout,clearTimeout,fetch,navigator:{},Uint8Array});await el('start').onclick();assert.equal(el('start').disabled,false);return el('report').textContent;
}
for(const mode of ['normal','whole-fails','retry','corrupt','parallel-css'])test('diagnostic browser logic with simulated transport: '+mode,async()=>{const r=await simulate(mode);assert.match(r,mode==='whole-fails'?/Целиком: ОШИБКА/:/Целиком: OK/);assert.match(r,mode==='corrupt'?/Блоками: ОШИБКА · SHA-256/:/Блоками: OK/);if(mode==='retry')assert.match(r,/повторов 1/);if(mode==='parallel-css')assert.match(r,new RegExp(Math.ceil(data.find(x=>x.id==='css').size/BLOCK)+' блоков'));});
