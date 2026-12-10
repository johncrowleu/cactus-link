import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {cleanupPlan,cleanupCounts,D1_COMPOUND_SELECT_LIMIT} from '../tools/cleanup-schema.mjs';
import {ownerResetSql} from '../tools/owner-reset.mjs';
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const f of readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort())db.exec(readFileSync('migrations/'+f,'utf8'));
 const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(seed.status,0,seed.stderr);db.exec(seed.stdout);db.exec(ownerResetSql('Fixture-Owner-Only7'));
 db.exec("INSERT INTO sessions VALUES('test-session','demo-v24-account-owner',1,100,200,0)");
 return db;
}
function tables(db){return db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(t=>t.name);}
for(const name of ['clean-work','start-work'])test(name+' preflight covers full schema 58, deletes device metadata and retains owner',t=>{
 const db=fixture(t),sql=readFileSync('tools/'+name+'.sql','utf8'),opts={preserveAvatar:name==='clean-work'};
 const names=tables(db);assert.equal(names.length,139);for(const n of ['ai_conversations','academy_courses','academy_versions','academy_rules','academy_enrollments','academy_assets'])assert(names.includes(n));assert(names.includes('secret_santa_games'));assert(names.includes('transport_sheet_links'));assert(names.includes('transport_sheet_jobs'));const cleared=cleanupPlan(sql,[...names,'d1_migrations','_cf_KV'],opts);assert(cleared.includes('session_devices'));assert(cleared.includes('ai_conversations'));db.exec("INSERT INTO ai_conversations(id,employee_id,mode,created,updated) VALUES('sample-chat','demo-v24-owner','chat',1,1)");assert.equal(db.prepare('SELECT count(*) n FROM ai_conversations').get().n,1);
 assert.throws(()=>cleanupPlan(sql,[...names,'unrecognized_table'],opts),/Unknown: unrecognized_table/);
 assert.throws(()=>cleanupPlan(sql,names.filter(x=>x!=='session_devices'),opts),/Missing: session_devices/);
 const password=db.prepare("SELECT * FROM password_records WHERE account_id='demo-v24-account-owner'").get();
 assert.equal(db.prepare('SELECT count(*) n FROM session_devices').get().n,1);
 db.exec('BEGIN');db.exec(sql);db.exec('COMMIT');
 for(const x of cleared)assert.equal(db.prepare(`SELECT count(*) n FROM ${x}`).get().n,x==='document_templates'?9:x==='employee_department_periods'?1:0,x);
 assert.deepEqual(db.prepare('SELECT * FROM password_records').get(),password);assert.equal(db.prepare('SELECT count(*) n FROM employees').get().n,1);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 db.exec('BEGIN');assert.throws(()=>db.exec(sql));db.exec('ROLLBACK');
});

 test('cleanup counts respect the real D1 compound SELECT limit and cover all tables',t=>{
 const db=fixture(t),names=[...cleanupPlan(readFileSync('tools/clean-work.sql','utf8'),tables(db)),'employees','accounts'];
 const calls=[];const read=sql=>{calls.push(sql);assert.ok(sql.split(/UNION ALL/i).length<=5);return db.prepare(sql).all();};
 assert.equal(D1_COMPOUND_SELECT_LIMIT,5);
 const rows=cleanupCounts(names,read);
 assert.deepEqual(rows.map(r=>r.table_name),names);
 assert.equal(calls.length,Math.ceil(names.length/5));
 assert.equal(rows.find(r=>r.table_name==='employees').n,6);
 assert.throws(()=>cleanupCounts(names,sql=>read(sql).slice(1)),/Incomplete/);
 assert.throws(()=>cleanupCounts(names,sql=>read(sql).map(r=>({...r,n:-1}))),/invalid/);
 assert.throws(()=>cleanupCounts(['accounts','accounts'],read),/Invalid/);
 });
