import test from 'node:test';
import assert from 'node:assert/strict';
import {runWrangler,isReadOnlyWrangler} from '../tools/wrangler-runner.mjs';
const read=['d1','execute','DB','--remote','--command',"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",'--json'];
const write=['d1','execute','DB','--remote','--file','tools/clean-work.sql','--yes'];
test('missing child output (Windows style spawn error) is diagnosed and read retried',()=>{
 let calls=0;const logs=[];const result=runWrangler('fake',read,{capture:true,launch:(node,args,opts)=>{assert.equal(opts.windowsHide,true);assert.equal(opts.maxBuffer,16*1024*1024);if(++calls===1)return{error:Object.assign(Error('spawn failed'),{code:'EAGAIN'})};return{status:0,stdout:'[]'};},log:x=>logs.push(x),sleep:()=>{}});
 assert.equal(calls,2);assert.equal(result,'[]');assert.match(logs[0],/EAGAIN.*Retrying read only/);
});
test('persistent silent read failure reports actual error instead of undefined',()=>{
 let calls=0;assert.throws(()=>runWrangler('fake',read,{capture:true,launch:()=>{calls++;return{error:Object.assign(Error('spawn failed'),{code:'EINVAL'})};},log:()=>{},sleep:()=>{}}),/EINVAL.*read attempts: 3/);assert.equal(calls,3);
});
test('write, export, ambiguous SQL and file import never automatically retry',()=>{
 for(const args of [write,['d1','export','DB'],['d1','execute','DB','--command','INSERT INTO t VALUES(1)'],['d1','execute','DB','--command','SELECT 1; DELETE FROM t']]){
  assert.equal(isReadOnlyWrangler(args),false);let calls=0;assert.throws(()=>runWrangler('fake',args,{capture:true,launch:()=>{calls++;return{status:1,stderr:'failed'};},log:()=>{},sleep:()=>{}}),/failed/);assert.equal(calls,1);
 }
});
test('read retries a CLI exit with no output and never logs partial stdout',()=>{
 let calls=0;const logs=[];assert.throws(()=>runWrangler('fake',read,{capture:true,launch:()=>{calls++;return{status:2,stdout:'PRIVATE_PAYROLL_DATA'};},log:x=>logs.push(x),sleep:()=>{}}),/exit=2/);assert.equal(calls,3);assert.ok(!logs.join('').includes('PRIVATE_PAYROLL_DATA'));
});
