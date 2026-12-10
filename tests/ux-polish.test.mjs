import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dayMinutes as server} from '../src/domain/production-calendar.mjs';
import {dayMinutes as browser} from '../public/production-calendar.mjs';
test('Browser calendar uses identical production calendar without changing payroll calculations',()=>{
 assert.equal(readFileSync('public/production-calendar.mjs','utf8'),readFileSync('src/domain/production-calendar.mjs','utf8'));
 for(const year of [2026,2027,2028])for(let month=1;month<=12;month++)for(let d=1;d<=28;d++){const key=`${year}-${String(month).padStart(2,'0')}-${String(d).padStart(2,'0')}`;assert.equal(browser(key),server(key));}
 assert.equal(browser('2026-11-04'),0);assert.equal(browser('2027-02-20'),480);
});
