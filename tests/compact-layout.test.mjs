import test from 'node:test';
import assert from 'node:assert/strict';
import {timesheetCell,calendarDayOff,calendarDayKind,timeGridShortcut,timeGridTarget} from '../public/finance-input.mjs';
import {productionCalendar} from '../src/domain/production-calendar.mjs';
test('Default weekend follows the production calendar, falling back to Saturdays and Sundays',()=>{
 const calendar=productionCalendar('2026-11');
 assert.equal(calendarDayOff('2026-11-01',calendar),true);
 assert.equal(calendarDayOff('2026-11-04',calendar),true);
 assert.equal(calendarDayOff('2026-11-02',calendar),false);
 assert.equal(calendarDayOff('2027-02-20',productionCalendar('2027-02')),false);
 assert.equal(calendarDayOff('2026-11-07'),true);
});
test('Manual day off is zero hours, distinct from deleting a mark; weekend work remains editable',()=>{
 const id='a',day='2026-11-01';
 assert.deepEqual(timesheetCell(id,day,'В'),{id,day,mark:'',minutes:0});
 assert.deepEqual(timesheetCell(id,day,''),{id,day,mark:'',minutes:0,remove:true});
 assert.deepEqual(timesheetCell(id,day,'8'),{id,day,mark:'',minutes:480});
});
test('Keyboard navigation follows the visible rows and skips unavailable cells without wrapping',()=>{
 const people=[{id:'a'},{id:'b'},{id:'c'}],dates=['1','2','3'];
 const available=x=>!(x.id==='a'&&x.day==='2')&&!(x.id==='b'&&x.day==='1');
 assert.deepEqual(timeGridTarget(people,dates,'a','1',1,0,available),{id:'a',day:'3'});
 assert.deepEqual(timeGridTarget(people,dates,'a','3',-1,0,available),{id:'a',day:'1'});
 assert.deepEqual(timeGridTarget(people,dates,'a','1',0,1,available),{id:'c',day:'1'});
 assert.deepEqual(timeGridTarget(people,dates,'c','1',0,-1,available),{id:'a',day:'1'});
 assert.equal(timeGridTarget(people,dates,'a','1',-1,0,available),null);
});

test('Weekend and holidays stay distinct; former short days and transferred working Saturday are full workdays',()=>{
 const nov=productionCalendar('2026-11');
 assert.equal(calendarDayKind('2026-11-04',nov),'holiday');
 assert.equal(calendarDayKind('2026-11-07',nov),'weekend');
 assert.equal(calendarDayKind('2026-11-03',nov),'work');
 assert.equal(calendarDayKind('2026-11-05',nov),'work');
 assert.equal(calendarDayKind('2027-02-20',productionCalendar('2027-02')),'work');
 assert.equal(calendarDayKind('2026-11-04'),'work');
});
test('Quick keyboard marks are explicit and distinct from reset',()=>{
 for(const k of ['в','В','v','V']){assert.equal(timeGridShortcut(k),'В');assert.deepEqual(timesheetCell('a','2026-11-04',k),{id:'a',day:'2026-11-04',mark:'',minutes:0});}
 for(const k of ['р','Р','r','R']){assert.equal(timeGridShortcut(k),'8');assert.deepEqual(timesheetCell('a','2026-11-04',k),{id:'a',day:'2026-11-04',mark:'',minutes:480});}
 assert.equal(timeGridShortcut('ArrowRight'),null);assert.equal(timeGridShortcut('8'),null);
});
