import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,cpSync,copyFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {factFields,readFact,applyStoredFacts} from '../public/payroll-fact-model.mjs';
import {createFactsPanel,deptKey} from '../public/views/payroll-facts-panel.mjs';
const check=(...args)=>spawnSync(process.execPath,['--experimental-vm-modules','tools/check-browser-graph.mjs',...args],{encoding:'utf8'});
test('fact model and editor have distinct names and expected exports',()=>{
 for(const f of [factFields,readFact,applyStoredFacts,createFactsPanel,deptKey])assert.equal(typeof f,'function');
 assert.equal((readFileSync('public/app.mjs','utf8').match(/notifications:'(?:list|bell)'/g)||[]).length,1);
});
test('full browser static import graph links without executing app',()=>{
 const r=check();assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/modules/);
});
test('stale legacy payroll file cannot affect new graph, overwritten model is rejected',()=>{
 const dir=mkdtempSync(join(tmpdir(),'cactus-graph-'));
 try{
  cpSync('public',dir,{recursive:true});
  copyFileSync(join(dir,'views/payroll-facts-panel.mjs'),join(dir,'payroll-facts.mjs'));
  assert.equal(check(dir).status,0);
  copyFileSync(join(dir,'views/payroll-facts-panel.mjs'),join(dir,'payroll-fact-model.mjs'));
  const r=check(dir);assert.notEqual(r.status,0);assert.match(r.stderr,/payroll-operation-groups|payroll-fact-model|ENOENT|export/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
