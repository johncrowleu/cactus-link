import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMotivation,calculatePay} from '../src/domain/payroll.mjs';
const month='2026-11';
const calendar={plannedDays:20,plannedMinutes:9600,creditedDays:0,creditedMinutes:0,verified:true};
const employment={reason:'transfer',segments:[
 {department_id:'old',department_name:'Старый отдел',segment_start:'2026-11-01',segment_end:'2026-11-11',days:10,totalDays:30},
 {department_id:'new',department_name:'Новый отдел',segment_start:'2026-11-11',segment_end:'2026-12-01',days:20,totalDays:30}
]};
test('transfer splits fixed and ratio pay 10/30 + 20/30 but pays unit KPI in full',()=>{
 const config=normalizeMotivation({mode:'fixed',base:30000,metrics:[
  {name:'Сборка',mode:'unit',bonus:100,unit:'шт.'},
  {name:'Качество',mode:'ratio',target:100,bonus:30000,unit:'%'}
 ]});
 const result=calculatePay(config,9600,{month,actual:[3,100],employment},calendar);
 assert.equal(result.base,3000000);
 assert.equal(result.metrics[0].earned,30000);
 assert.equal(result.metrics[1].earned,3000000);
 assert.equal(result.gross,6030000);
 assert.deepEqual(result.employment.segments.map(x=>x.totalCents),[2000000,4000000]);
 assert.deepEqual(result.employment.segments.map(x=>x.metrics.map(y=>y.earned)),[[1000000],[2000000]]);
 assert.equal(result.employment.segments.reduce((n,x)=>n+x.totalCents,0)+result.metrics[0].earned,result.gross);
});
test('ordinary month is not prorated by missing time-entry days',()=>{
 const config=normalizeMotivation({mode:'fixed',base:30000,metrics:[{name:'Качество',mode:'ratio',target:100,bonus:30000,unit:'%'}]});
 const result=calculatePay(config,9600,{month,actual:[100]},calendar);
 assert.equal(result.gross,6000000);assert.equal(result.employment,undefined);
});
test('termination stops fixed pay on effective day without inventing later segments',()=>{
 const config=normalizeMotivation({mode:'fixed',base:30000,metrics:[]});
 const result=calculatePay(config,4800,{month,actual:[],employment:{reason:'termination',segments:[{department_id:'old',department_name:'Отдел',segment_start:'2026-11-01',segment_end:'2026-11-11',days:10,totalDays:30}]}},calendar);
 assert.equal(result.gross,1000000);assert.equal(result.employment.segments.length,1);
});
test('invalid gaps and overlapping employment periods are rejected',()=>{
 const config=normalizeMotivation({mode:'fixed',base:30000,metrics:[]});
 assert.throws(()=>calculatePay(config,0,{month,actual:[],employment:{reason:'transfer',segments:[{segment_start:'2026-11-01',segment_end:'2026-11-11'},{segment_start:'2026-11-12',segment_end:'2026-12-01'}]}},calendar),/непрерыв/);
});
test('department unit actuals remain in each segment total and in gross',()=>{
 const config=normalizeMotivation({mode:'fixed',base:30000,metrics:[{name:'Сборка',mode:'unit',bonus:100,unit:'шт.'}]});
 const split={reason:'transfer',segments:employment.segments.map((x,i)=>({...x,actual:[i+1]}))};
 const result=calculatePay(config,9600,{month,actual:[3],employment:split},calendar);
 assert.deepEqual(result.employment.segments.map(x=>x.unitCents),[10000,20000]);
 assert.deepEqual(result.employment.segments.map(x=>x.totalCents),[1010000,2020000]);
 assert.equal(result.gross,3030000);
 assert.equal(result.employment.segments.reduce((n,x)=>n+x.totalCents,0),result.gross);
});
