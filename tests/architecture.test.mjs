import test from 'node:test';
import assert from 'node:assert/strict';
import {decimal,round,mul} from '../src/domain/decimal.mjs';
import {calculatePay,normalizeMotivation} from '../src/domain/payroll.mjs';
import {nativeFinal,checkTargets,extraKey} from '../src/domain/revision-count.mjs';
import {moneyInput,timesheetCell,workMinutes} from '../public/finance-input.mjs';
import {body} from '../src/core/http.mjs';

const payroll = metrics => normalizeMotivation({mode:'fixed',base:0,normHours:0,metrics});
const metric = (mode,tiers) => ({name:'Сборка',unit:'шт.',mode,tiers});
const pay = (config,quantity) => calculatePay(config,0,{actual:[quantity]});

test('Decimal half-kopecks round deterministically without binary float drift',()=>{
  assert.equal(round(mul(decimal(1.005),decimal(100))),101);
  assert.equal(round(mul(decimal(-1.005),decimal(100))),-101);
  assert.equal(round(mul(decimal(0.145),decimal(100))),15);
});
test('All-volume KPI switches only at exact thresholds',()=>{
  const config=payroll([metric('unit_tier_all',[{min:0,bonus:1},{min:10000,bonus:1.5},{min:20000,bonus:2}])]);
  for(const [qty,cents] of [[9999,999900],[10000,1500000],[19999,2999850],[20000,4000000]])assert.equal(pay(config,qty).gross,cents);
});
test('Progressive KPI adds exact tier components before rounding',()=>{
  const config=payroll([metric('unit_tier_progressive',[{min:0,bonus:0.01},{min:0.49,bonus:0.01},{min:0.98,bonus:0.01}])]);
  assert.equal(pay(config,1.49).gross,1);
  const production=payroll([metric('unit_tier_progressive',[{min:0,bonus:1},{min:10000,bonus:1.5},{min:20000,bonus:2}])]);
  assert.equal(pay(production,22000).gross,2900000);
});
test('Bonus ranges include both endpoints and reject overlaps',()=>{
  const config=payroll([metric('range',[{min:1000,max:2000,bonus:5000},{min:2001,max:null,bonus:7000}])]);
  for(const [qty,cents] of [[999,0],[1000,500000],[2000,500000],[2000.5,0],[2001,700000]])assert.equal(pay(config,qty).gross,cents);
  assert.throws(()=>payroll([metric('range',[{min:1,max:10,bonus:1},{min:10,max:20,bonus:2}])]));
});
test('Hourly and prorated payroll round after calculating time, override requires reason',()=>{
  const config=normalizeMotivation({mode:'hourly',base:100.01,normHours:0,metrics:[]});
  assert.equal(calculatePay(config,30,{actual:[]}).gross,5001);
  assert.throws(()=>calculatePay(config,30,{actual:[],override:100}));
  assert.throws(()=>calculatePay(config,30,{actual:[],advance:100}));
  const prorated=normalizeMotivation({mode:'prorated',base:40000,normHours:160,metrics:[]});
  assert.equal(calculatePay(prorated,80*60,{actual:[]}).gross,2000000);
});
test('Payment fields reject fractional kopecks, work time supports clock and expressions',()=>{
  assert.equal(moneyInput('1 234,50+65,50'),130000);
  assert.equal(moneyInput('0,01/3'),null);
  assert.equal(moneyInput(''),null);
  assert.equal(workMinutes('8:01'),481);
  assert.equal(workMinutes('8+0,5'),510);
  assert.equal(workMinutes('24:01'),null);
});
test('Revision checks both identical discrepancies and mismatched crews, arb final is authoritative',()=>{
  const positions=[{id:'a',name:'А',variant:'',expected:1000},{id:'b',name:'Б',variant:'',expected:2000}];
  const counts=(a,b)=>({counts:{a:{total:a},b:{total:b}},extras:[]});
  const rounds={first:counts(1100,2000),second:counts(1100,1900)};
  assert.deepEqual(checkTargets(positions,rounds,'check',3).map(x=>x.id),['a','b']);
  assert.equal(nativeFinal(positions,rounds),null);
  rounds.check=counts(1050,2000);
  assert.deepEqual(checkTargets(positions,rounds,'arb',3).map(x=>x.id),['a']);
  assert.equal(nativeFinal(positions,rounds),null);
  rounds.arb={counts:{a:{total:1030}},extras:[]};
  assert.deepEqual(nativeFinal(positions,rounds).map(x=>x[8]),[1030,2000]);
});
test('Outside products in different cells retain separate keys',()=>{
  const x={name:'Товар',variant:'XL',address:'A1'};
  assert.notEqual(extraKey(x),extraKey({...x,address:'A2'}));
});
test('JSON size measured in bytes even without Content-Length',async()=>{
  const req=new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({s:'я'.repeat(100)})});
  await assert.rejects(body(req,150));
});

test('Timesheet cell accepts hours, marks and clearing but protects approval-managed leave',()=>{
 assert.deepEqual(timesheetCell('a','2026-11-01','8'),{id:'a',day:'2026-11-01',mark:'',minutes:480});
 assert.deepEqual(timesheetCell('a','2026-11-01','к'),{id:'a',day:'2026-11-01',mark:'К',minutes:0});
 assert.deepEqual(timesheetCell('a','2026-11-01',''),{id:'a',day:'2026-11-01',mark:'',minutes:0,remove:true});
 assert.equal(timesheetCell('a','2026-11-01','ОТ'),null);
 assert.equal(timesheetCell('a','2026-11-01','25'),null);
});
