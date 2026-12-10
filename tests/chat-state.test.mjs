import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeMessages,makeSendAttempt,makeChatDrafts,nearBottom} from '../public/chat-state.mjs';
import {chatPage,chatPageResult} from '../src/domain/chat-page.mjs';
test('Chat merge keeps previous pages while updating changed messages, even across sequence gaps',()=>{
 const a=[{seq:2,body:'a'},{seq:7,body:'b'}],b=[{seq:7,body:'edited'},{seq:90,body:'new'}];
 assert.deepEqual(mergeMessages(a,b),[{seq:2,body:'a'},{seq:7,body:'edited'},{seq:90,body:'new'}]);
 assert.deepEqual(mergeMessages(b,[{seq:1,body:'older'}]).map(x=>x.seq),[1,7,90]);
});
test('Retry retains nonce and uploaded object; changed payload creates a new send attempt',async()=>{
 const attempt=makeSendAttempt(),file={size: test.length+1},payload={peer:'a',message:'hello'};let uploaded=0;
 const upload=async()=>({objectId:'object-'+(++uploaded)});
 const first=await attempt.prepare(payload,file,upload),retry=await attempt.prepare(payload,file,upload);
 assert.deepEqual(first,retry);assert.equal(uploaded,1);
 const changed=await attempt.prepare({...payload,message:'new'},file,upload);assert.notEqual(changed.nonce,first.nonce);
 attempt.reset();assert.notEqual((await attempt.prepare(payload,null,upload)).nonce,first.nonce);
});
test('A serialized send attempt remains callable on another device and retains retry identity',async()=>{
 const original=makeSendAttempt(),payload={peer:'a',message:'cross-device'},file={size:12};let uploaded=0;
 const upload=async()=>({objectId:'object-'+(++uploaded)}),first=await original.prepare(payload,file,upload);
 const restored=makeSendAttempt(JSON.parse(JSON.stringify(original))),retry=await restored.prepare(payload,file,upload);
 assert.equal(typeof restored.prepare,'function');assert.deepEqual(retry,first);assert.equal(uploaded,1,'the uploaded attachment is reused after restore');
});
test('Drafts remain separate per account and room and clear on sign-out',()=>{
 const store=makeChatDrafts();store.set('a:p:b',{value:'draft'});store.set('a:g:c',{value:'group'});
 assert.equal(store.get('b:p:a'),undefined);assert.equal(store.get('a:p:b').value,'draft');store.clear();assert.equal(store.get('a:g:c'),undefined);
});
test('Only the bottom near viewport counts for read acknowledgement; forward page returns continuation in ascending order',()=>{
 assert.equal(nearBottom({scrollHeight:1000,clientHeight:300,scrollTop:700}),true);
 assert.equal(nearBottom({scrollHeight:1000,clientHeight:300,scrollTop:400}),false);
 assert.equal(chatPage(new URLSearchParams('after=42')).ascending,true);
 assert.throws(()=>chatPage(new URLSearchParams('after=1&before=2')));
 const rows=Array.from({length:41},(_,i)=>({seq:100+i*2}));const page=chatPageResult(rows,true);
 assert.equal(page.messages.length,40);assert.equal(page.after,178);assert.equal(page.before,null);
});
test('drafts survive reload locally and hydrate a newer server copy on another device',async()=>{
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const local=makeChatDrafts({storage,getEmployeeId:()=>'a'});local.set('a:p:b',{value:'offline'});const restored=makeChatDrafts({storage,getEmployeeId:()=>'a'});assert.equal(restored.get('a:p:b').value,'offline');
 const remote=makeChatDrafts({storage,getEmployeeId:()=>'a',api:async()=>({drafts:[{destinationKey:'p:b',content:JSON.stringify({value:'server'}),updatedAt:Date.now()+1000}]})});await remote.hydrate();assert.equal(remote.get('a:p:b').value,'server');
});
test('draft edits are debounced and synchronized to the server',async t=>{
 const writes=[],storage={getItem:()=>null,setItem(){},removeItem(){}};const store=makeChatDrafts({storage,getEmployeeId:()=>'a',api:async(path,data)=>{writes.push(data);return{updatedAt:Date.now()};}});store.set('a:p:b',{value:'one'});store.set('a:p:b',{value:'two'});await new Promise(resolve=>setTimeout(resolve,500));assert.equal(writes.length,1);assert.equal(writes[0].destinationKey,'p:b');assert.equal(JSON.parse(writes[0].content).value,'two');
});
