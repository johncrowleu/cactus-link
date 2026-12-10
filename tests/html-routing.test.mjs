import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker from '../src/worker.mjs';
const config=JSON.parse(readFileSync('wrangler.jsonc','utf8')).assets;
const host='https://cactus-link-v24-manual-test.example.workers.dev';
// Model the documented Cloudflare asset canonicalization, including ASSETS.fetch.
function environment(assets=config){
 const env={APP_ENV:'test',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off',ASSETS:{async fetch(req){
  const url=new URL(req.url),p=url.pathname;
  if(assets.html_handling!=='none'&&p==='/index.html')return Response.redirect(new URL('/',url),307);
  if(assets.html_handling!=='none'&&['/status.html','/preview.html'].includes(p))return Response.redirect(new URL(p.slice(0,-5),url),307);
  if(!['/index.html','/preview.html','/status.html'].includes(p))return new Response('missing',{status:404});
  return new Response(req.method==='HEAD'?null:readFileSync('public'+p),{headers:{'content-type':'text/html'}});
 }}};
 return env;
}
test('old default canonicalization reproduces the root-to-root loop',async()=>{
 const env=environment({...config,html_handling:'auto-trailing-slash'});
 const r=await worker.fetch(new Request(host+'/'),env);
 assert.equal(r.status,307);assert.equal(r.headers.get('location'),host+'/');
});
test('fixed cabinet routes return actual HTML with no Location header',async()=>{
 for(const path of ['/','/index.html','/preview','/preview.html'])for(const method of ['GET','HEAD']){
  const r=await worker.fetch(new Request(host+path,{method}),environment());
  assert.equal(r.status,200,path);assert.equal(r.headers.get('location'),null);
  if(method==='GET')assert.match(await r.text(),/\/app(?:-fast)?\.mjs\?v=\d+\.\d+\.\d+[a-z]?/);
 }
});
test('non-test hosts retain status page and preview restriction',async()=>{
 const other='https://other.example.workers.dev';
 for(const p of ['/','/index.html']){const r=await worker.fetch(new Request(other+p),environment());assert.equal(r.status,200);assert.match(await r.text(),/status\.js/);}
 for(const p of ['/preview','/preview.html'])assert.equal((await worker.fetch(new Request(other+p),environment())).status,404);
 assert.equal((await worker.fetch(new Request(other+'/api/bootstrap'),environment())).status,503);
});
