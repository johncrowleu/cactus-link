import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
test('Full Worker HTTP round trip: existing session -> outbound PC -> Qwen response -> saved conversation', {timeout:30000}, async t=>{
 const child=spawn(process.execPath,['tests/launch-http-fixture.mjs'],{env:{...process.env,CACTUS_PULL_TEST:'1'},stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',b=>stderr+=b);t.after(()=>child.kill());
 const rl=createInterface({input:child.stdout});const {origin,password}=JSON.parse(await Promise.race([once(rl,'line').then(([l])=>l),once(child,'exit').then(()=>{throw Error(stderr)})]));rl.close();
 const api=async(path,{data,cookie,key,expected=200}={})=>{const r=await fetch(origin+'/api'+path,{method:data===undefined?'GET':'POST',headers:{...(key?{authorization:'Bearer '+key}:{origin}),...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});const text=await r.text();assert.equal(r.status,expected,path+' '+text.slice(0,200));return {data:JSON.parse(text),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const model='qwen3.5:4b',key='p'.repeat(43);const login=await api('/login',{data:{email:'owner',password}});const cookie=login.cookie;
 await api('/ai/host/poll',{data:{model,ready:true},key:'bad',expected:401});
 const before=(await api('/ai/chat/health',{cookie})).data;assert.equal(before.online,false);
 await api('/ai/host/heartbeat',{data:{model,ready:true},key});assert.equal((await api('/ai/chat/health',{cookie})).data.online,true);
 await api('/ai/chat/consent',{cookie,data:{cloud:false,training:false}});
 const chat=(await api('/ai/chat/new',{cookie,data:{mode:'chat'},expected:201})).data.conversation;
 const waiting=api('/ai/chat/send',{cookie,data:{id:chat.id,revision:chat.revision,message:'Проверка локального ответа',cloudConsent:false,trainingConsent:false}});
 let job=null;for(let i=0;i<30&&!job;i++){job=(await api('/ai/host/poll',{key,data:{model,ready:true}})).data.job;if(!job)await pause(100);}
 assert(job);assert.equal(job.payload.model,model);assert.equal(job.payload.messages.at(-1).content,'Проверка локального ответа');
 await api('/ai/host/complete',{key,data:{id:job.id,claim:job.claim,content:'Ответ оригинальной локальной Qwen',done_reason:'stop'}});
 const result=(await waiting).data;assert.equal(result.actualProvider.id,'ollama');assert.equal(result.fallbackReason,null);assert.equal(result.conversation.messages.at(-1).content,'Ответ оригинальной локальной Qwen');
 assert.equal((await api('/ai/chat/conversation?id='+chat.id,{cookie})).data.conversation.messages.at(-1).provider,'Qwen · qwen3.5:4b');
 await api('/ai/host/heartbeat',{key,data:{model,ready:false}});assert.equal((await api('/ai/chat/health',{cookie})).data.online,false);
 await api('/ai/chat/send',{cookie,data:{id:chat.id,revision:result.conversation.revision,message:'Резерв отключён'},expected:422});
});
