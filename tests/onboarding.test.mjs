import test from 'node:test';
import assert from 'node:assert/strict';
import {guideSteps,guideHelp,guideWelcome} from '../public/onboarding.mjs';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import {onboardingState,saveOnboarding} from '../src/onboarding.mjs';
const basic=[['home','Главная'],['revisionCabinet','Кабинет ревизий'],['vacation','Отпуска'],['timesheet','Табель'],['salary','Зарплата']];
test('Guide is generated from effective visible sections, not job title or assumed privileges',()=>{
 const staff=guideSteps(basic,{role:'employee',owner:false});
 assert.deepEqual(staff.map(s=>s.id),['navigation','revisions','personal','profile']);
 assert.deepEqual(staff.flatMap(s=>s.links.map(l=>l.id)),['revisionCabinet','timesheet','salary','vacation','profile','settings']);
 assert.match(guideHelp(staff),/назначенные именно тебе/);assert.doesNotMatch(guideHelp(staff),/Арбитраж|Управление|#accounting|#tasks|#messages/);
 const leader=guideSteps([...basic,['tasks','Задачи']],{role:'manager',owner:false});
 assert.match(guideHelp(leader),/Арбитраж/);assert.match(guideHelp(leader),/href="#tasks"/);assert.doesNotMatch(guideHelp(leader),/href="#management"/);
 const owner=guideSteps([...basic,['accounting','Бухгалтерия'],['directory','Сотрудники'],['departments','Отделы']],{role:'admin',owner:true});
 assert.match(guideHelp(owner),/href="#management"/);assert.match(guideHelp(owner),/href="#accounting"/);
 assert.match(guideWelcome({status:'new'}),/Начать знакомство/);for(const status of ['skipped','completed',null])assert.equal(guideWelcome({status}), '');
});
function schema(){const sqlite=new DatabaseSync(':memory:'); sqlite.exec('PRAGMA foreign_keys=ON');for(const name of readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort().filter(n=>n<'0033'))sqlite.exec(readFileSync('migrations/'+name,'utf8'));for(const id of ['a','b'])sqlite.prepare('INSERT INTO employees(id,display_name,warehouse,active) VALUES(?,?,?,1)').run(id,id,'Склад');sqlite.prepare("INSERT INTO preferences VALUES('a','glass')").run();sqlite.exec(readFileSync('migrations/0033_onboarding.sql','utf8'));const db={prepare(sql){return {bind(...params){return {first:async()=>sqlite.prepare(sql).get(...params),run:async()=>sqlite.prepare(sql).run(...params)}}}}};return {sqlite,db};}
test('Migration 33 preserves user data, only adds an empty personal guide table',()=>{const {sqlite}=schema();assert.equal(sqlite.prepare("SELECT theme FROM preferences WHERE user_id='a'").get().theme,'glass');assert.equal(sqlite.prepare('SELECT count(*) n FROM employees').get().n,2);assert.equal(sqlite.prepare('SELECT count(*) n FROM onboarding_progress').get().n,0);assert.equal(sqlite.prepare("SELECT value FROM app_meta WHERE key='schema_version'").get().value,'33');assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);});
test('Tour decisions are account-specific, idempotent and completion cannot be downgraded',async()=>{const {db,sqlite}=schema();assert.deepEqual(await onboardingState(db,{id:'a'}),{version:1,status:'new'});assert.deepEqual(await saveOnboarding(db,{id:'a'},{version:1,status:'skipped'}),{version:1,status:'skipped'});assert.equal((await onboardingState(db,{id:'b'})).status,'new');assert.equal((await saveOnboarding(db,{id:'a'},{version:1,status:'completed'})).status,'completed');assert.equal((await saveOnboarding(db,{id:'a'},{version:1,status:'skipped'})).status,'completed');assert.equal(sqlite.prepare('SELECT count(*) n FROM onboarding_progress').get().n,1);sqlite.prepare("DELETE FROM preferences WHERE user_id='a'").run();sqlite.prepare("DELETE FROM employees WHERE id='a'").run();assert.equal(sqlite.prepare('SELECT count(*) n FROM onboarding_progress').get().n,0);});
test('Guide rejects invented statuses, unknown versions and attempts to target another employee',async()=>{const {db,sqlite}=schema();for(const input of [{version:1,status:'completed',employeeId:'b'},{version:2,status:'completed'},{version:1,status:'new'},{version:'1',status:'skipped'},{}])await assert.rejects(saveOnboarding(db,{id:'a'},input),e=>e.status===422);assert.equal(sqlite.prepare('SELECT count(*) n FROM onboarding_progress').get().n,0);});
