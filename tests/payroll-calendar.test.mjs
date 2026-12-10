import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {productionCalendar,dayMinutes,calendarMinutesSql} from '../src/domain/production-calendar.mjs';
import {normalizeMotivation,calculatePay} from '../src/domain/payroll.mjs';
import {statementMarkup} from '../public/views/payroll-records.mjs';
const monthly={2026:[[15,120],[19,152],[21,168],[22,176],[19,152],[21,168],[23,184],[21,168],[22,176],[22,176],[20,160],[22,176]],2027:[[15,120],[19,152],[22,176],[22,176],[19,152],[21,168],[22,176],[22,176],[22,176],[21,168],[20,160],[22,176]]};
for(const [year,months] of Object.entries(monthly))for(const [index,[days,hours]] of months.entries()){
 const month=year+'-'+String(index+1).padStart(2,'0');
 test('Approved calendar '+month,()=>{const c=productionCalendar(month);assert.equal(c.verified,true);assert.equal(c.plannedDays,days);assert.equal(c.plannedMinutes,hours*60);});
}
test('Every calendar day agrees with SQL and transferred workdays have eight hours',()=>{
 const db=new DatabaseSync(':memory:');const query=db.prepare('SELECT '+calendarMinutesSql('day')+' AS norm FROM (SELECT ? day)');
 for(const year of [2026,2027])for(let i=1;i<=12;i++)for(const day of productionCalendar(year+'-'+String(i).padStart(2,'0')).days)assert.equal(query.get(day.day).norm,day.minutes);
 assert.equal(dayMinutes('2027-02-20'),480);assert.equal(dayMinutes('2027-02-22'),0);assert.equal(dayMinutes('2026-12-31'),0);
});
test('A fully credited calendar month pays exactly one base salary, with eight-hour days',()=>{
 const c=productionCalendar('2027-02'),config=normalizeMotivation({mode:'workdays',base:40000,metrics:[]});
 const pay=calculatePay(config,c.plannedMinutes-480,{actual:[]},{plannedDays:c.plannedDays,plannedMinutes:c.plannedMinutes,creditedDays:1,creditedMinutes:480,verified:true});
 assert.equal(pay.gross,4000000);
});
test('Statement separates actual money from planned payment, and escapes reason',()=>{
 const s={calculation:{base:100,metrics:[],bonusCents:1,deductionCents:0},earnings:{cents:101},payment:{advance_at:null,salary_at:null,advance_cash:10,advance_bank:20,salary_cash:21,salary_bank:50},adjustments:[{cents:2,reason:'<script>',method:'cash',created_at:123}],delta:2,final:103,transferred:2,previous:100};
 const html=statementMarkup(s,{esc:x=>String(x).replaceAll('<','&lt;').replaceAll('>','&gt;'),rub:x=>String(x)});
 assert.match(html,/Фактически выдано<strong>2/);assert.match(html,/Дополнительная премия<\/th><td>1/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>/);
});

import {readdirSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
test('Migration 32 keeps pre-existing motivation and payroll values and creates honest baseline history',()=>{
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 const paths=readdirSync('migrations').filter(n=>n.endsWith('.sql')&&n<='0032_payroll_history.sql').sort();
 for(const name of paths.slice(0,-1))db.exec(readFileSync('migrations/'+name,'utf8'));
 const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(seed.status,0);db.exec(seed.stdout);
 const id='demo-v24-driver',actor='demo-v24-owner',month='2026-10';
 const config=normalizeMotivation({mode:'fixed',base:10000,metrics:[]});const calculation=JSON.stringify({...calculatePay(config,0,{actual:[]}),config});
 db.prepare('INSERT INTO payroll_motivations VALUES(?,?,?,?)').run(id,JSON.stringify(config),1,actor);
 db.prepare('INSERT INTO payroll_calculations VALUES(?,?,?,?,?)').run(id,month,calculation,2,actor);
 db.prepare('INSERT OR REPLACE INTO salary_history(employee_id,month,cents,advance_cents,payout_cents) VALUES(?,?,?,?,?)').run(id,month,1000000,0,1000000);
 db.exec(readFileSync('migrations/'+paths.at(-1),'utf8'));
 assert.equal(db.prepare('SELECT calculation FROM payroll_calculations WHERE employee_id=? AND month=?').get(id,month).calculation,calculation);
 assert.equal(db.prepare('SELECT cents FROM salary_history WHERE employee_id=? AND month=?').get(id,month).cents,1000000);
 assert.deepEqual(db.prepare("SELECT event_type FROM audit_events WHERE entity_id=? AND event_type LIKE 'payroll.%' ORDER BY event_type").all(id).map(x=>x.event_type),['payroll.calculation.baseline','payroll.motivation.baseline']);
 assert.equal(db.prepare("SELECT value FROM app_meta WHERE key='schema_version'").get().value,'32');assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
});
