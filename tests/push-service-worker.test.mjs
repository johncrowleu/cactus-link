import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function serviceWorker({noTabs=false,brokenTabs=false}={}){
 const listeners=new Map(),notifications=[],messages=[];
 const current={url:'https://example.invalid/#home',visibilityState:'visible',focused:true,postMessage:value=>messages.push(value),navigate:async destination=>{current.url=destination;return current;},focus:async()=>current};
 const self={addEventListener:(type,handler)=>listeners.set(type,handler),registration:{showNotification:async(title,options)=>notifications.push({title,options})},clients:{matchAll:async()=>{if(brokenTabs)throw Error('client closed');return noTabs?[]:[current]},claim:async()=>{},openWindow:async()=>{}},location:{origin:'https://example.invalid'}};
 vm.runInNewContext(readFileSync('public/sw.js','utf8'),{self,URL,Uint8Array});
 return {listeners,notifications,messages,current};
}
async function fire(listener,event){let pending;listener({...event,waitUntil:value=>{pending=value;}});await pending;}

test('Push service worker shows a private notification and wakes open tabs',async()=>{
 const sw=serviceWorker();
 await fire(sw.listeners.get('push'),{data:{json:()=>({kind:'message',cursor:17,path:'/#messages/peer',test:false,vibrate:false})}});
 assert.equal(sw.notifications.length,1);assert.equal(sw.notifications[0].title,'CACTUS LINK');assert.equal(sw.notifications[0].options.body,'Новое сообщение');assert.equal(sw.notifications[0].options.data.path,'/#messages/peer');assert.deepEqual([...sw.notifications[0].options.vibrate],[]);assert.deepEqual(sw.messages.map(x=>JSON.parse(JSON.stringify(x))),[{type:'cactus-push',kind:'message',cursor:17,test:false}]);
 await fire(sw.listeners.get('notificationclick'),{notification:{close(){},data:{path:'/#messages/peer'}}});assert.equal(sw.current.url,'https://example.invalid/#messages/peer');
});

test('Push service worker opens only the linked HR document or annual leave period',async()=>{
 const sw=serviceWorker();
 for(const path of ['/#paperwork/hrdoc_11111111-1111-4111-8111-111111111111','/#vacation-register?year=2027&vacation=11111111-1111-4111-8111-111111111111']){
  await fire(sw.listeners.get('push'),{data:{json:()=>({kind:'notification',cursor:29,path})}});assert.equal(sw.notifications.at(-1).options.data.path,path);
  await fire(sw.listeners.get('notificationclick'),{notification:{close(){},data:{path}}});assert.equal(sw.current.url,'https://example.invalid'+path);
 }
});

test('Push service worker rejects unknown payloads and navigation paths',async()=>{
 const sw=serviceWorker();
 await fire(sw.listeners.get('push'),{data:{json:()=>{throw Error('bad payload');}}});
 assert.equal(sw.notifications[0].options.body,'Новое уведомление');assert.equal(sw.notifications[0].options.data.path,'/#notifications');
 await fire(sw.listeners.get('notificationclick'),{notification:{close(){},data:{path:'https://attacker.invalid/'}}});assert.equal(sw.current.url,'https://example.invalid/#notifications');
});

test('Background notification works with no tabs, or failing client enumeration',async()=>{
 for(const mode of [{noTabs:true},{brokenTabs:true}]){const sw=serviceWorker(mode);await fire(sw.listeners.get('push'),{data:{json:()=>({kind:'task',cursor:1})}});assert.equal(sw.notifications.length,1);assert.equal(sw.notifications[0].options.body,'Новая активность в задачах');assert.equal(sw.messages.length,0);}
});
