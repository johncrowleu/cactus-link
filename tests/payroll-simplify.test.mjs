import test from 'node:test';
import assert from 'node:assert/strict';
import {productionCalendar} from '../src/domain/production-calendar.mjs';
import {normalizeMotivation,calculatePay} from '../src/domain/payroll.mjs';
import {motivationRows,motivationHeader,motivationImport} from '../public/payroll-config.mjs';
test('New calendar-based salary uses the selected month, no manual norm',()=>{
 const config=normalizeMotivation({mode:'workdays',base:50000,normHours:0,metrics:[]});
 for(const month of ['2026-11','2026-12']){const c=productionCalendar(month),calendar={plannedDays:c.plannedDays,plannedMinutes:c.plannedMinutes,creditedDays:0,creditedMinutes:0,verified:c.verified};assert.equal(c.plannedMinutes,c.plannedDays*480);assert.equal(calculatePay(config,c.plannedMinutes,{actual:[]},calendar).base,5000000);assert.equal(calculatePay(config,480,{actual:[]},calendar).base,Math.round(5000000/c.plannedDays));}
});
test('Legacy fixed norm remains exactly compatible with old Excel exports',()=>{
 const old=normalizeMotivation({mode:'prorated',base:40000,normHours:150,metrics:[]});const staff=[{id:'a',name:'A'}];
 const text=motivationRows(staff,new Map([['a',old]])).map(r=>r.join('\t')).join('\n');assert.deepEqual(normalizeMotivation(motivationImport(text)[0].config),old);assert.equal(calculatePay(old,75*60,{actual:[]}).base,2000000);
 const blank=motivationRows(staff,new Map());assert.equal(blank[1][2],'По рабочим дням (ОТ и К)');assert.deepEqual(blank[0],motivationHeader);
});
