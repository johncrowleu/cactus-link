import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,cpSync,readFileSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {ownerResetSql} from '../tools/owner-reset.mjs';

test('full cleanup under D1 five-term limit recovers from schema-read failure, exports before one deletion, verifies owner',t=>{
 const dir=mkdtempSync(join(tmpdir(),'cactus cleanup with spaces '));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 for(const p of ['wrangler.jsonc','src','tools','public'])cpSync(p,join(dir,p),{recursive:true});
 const uuid='12345678-1234-1234-1234-123456789abc',cfg=JSON.parse(readFileSync('wrangler.jsonc','utf8'));cfg.d1_databases[0].database_id=uuid;Object.assign(cfg.vars,{SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off'});writeFileSync(join(dir,'wrangler.manual.jsonc'),JSON.stringify(cfg));
 const db=new DatabaseSync(join(dir,'mock.sqlite'));db.exec('PRAGMA foreign_keys=ON');for(const f of readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort())db.exec(readFileSync('migrations/'+f,'utf8'));
 const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(seed.status,0,seed.stderr);db.exec(seed.stdout);db.exec(ownerResetSql('Fixture-Owner-Only7'));db.exec("INSERT INTO app_meta(key,value) VALUES('storage_backend','b2-native-v1') ON CONFLICT(key) DO UPDATE SET value=excluded.value");const password=db.prepare('SELECT * FROM password_records WHERE account_id=?').get('demo-v24-account-owner');db.close();
 const bin=join(dir,'node_modules','wrangler','bin');mkdirSync(bin,{recursive:true});writeFileSync(join(bin,'wrangler.js'),`const fs=require('node:fs');const {DatabaseSync}=require('node:sqlite');const a=process.argv.slice(2);fs.appendFileSync('commands',JSON.stringify(a)+'\\n');
 if(a[0]==='d1'&&a[1]==='list')console.log(JSON.stringify([{name:'cactus-link-v24-manual-test',uuid:${JSON.stringify(uuid)}}]));
 else if(a[0]==='secret'&&a[1]==='list')console.log(JSON.stringify([{name:'B2_KEY_ID'},{name:'B2_APPLICATION_KEY'}]));
 else if(a[0]==='d1'&&a[1]==='export'){fs.copyFileSync('mock.sqlite',a[a.indexOf('--output')+1]);fs.appendFileSync(a[a.indexOf('--output')+1],'demo-v24-account-owner');}
 else if(a[0]==='d1'&&a[1]==='execute'){const db=new DatabaseSync('mock.sqlite');db.exec('PRAGMA foreign_keys=ON');if(a.includes('--file')){db.exec('BEGIN');db.exec(fs.readFileSync(a[a.indexOf('--file')+1],'utf8'));db.exec('COMMIT');}else{const sql=a[a.indexOf('--command')+1];if(sql.split(/UNION ALL/i).length>5){console.error('D1: maximum compound SELECT terms exceeded');db.close();process.exit(1);}if(sql.includes("name NOT LIKE")&&!fs.existsSync('failed-once')){fs.writeFileSync('failed-once','1');db.close();process.exit(3);}console.log(JSON.stringify([{success:true,results:db.prepare(sql).all()}]));}db.close();}else throw Error('unexpected command');`);
 const result=spawnSync(process.execPath,['tools/test-environment.mjs','clean-work'],{cwd:dir,input:'RESET CACTUS\n',encoding:'utf8',timeout:60000});assert.equal(result.status,0,result.stderr+result.stdout);assert.match(result.stdout,/CLEANUP OK/);assert.match(result.stderr,/Retrying read only/);
 const commands=readFileSync(join(dir,'commands'),'utf8').trim().split('\n').map(JSON.parse),writes=commands.filter(a=>a.includes('--file'));assert.equal(writes.length,1);assert.ok(commands.findIndex(a=>a[1]==='export')<commands.findIndex(a=>a.includes('--file')));assert.equal(commands.filter(a=>a.some(v=>v.includes('name NOT LIKE'))).length,2);const countCommands=commands.filter(a=>a.some(v=>v.includes('AS table_name,count(*) AS n')));assert.ok(countCommands.length>30);assert.ok(countCommands.every(a=>a[a.indexOf('--command')+1].split(/UNION ALL/i).length<=5));assert.match(result.stdout,/Preview: \d+\/\d+ tables checked/);assert.match(result.stdout,/Verification: \d+\/\d+ tables checked/);
 const after=new DatabaseSync(join(dir,'mock.sqlite'));assert.equal(after.prepare('SELECT count(*) AS n FROM employees').get().n,1);assert.deepEqual(after.prepare('SELECT * FROM password_records').get(),password);assert.deepEqual(after.prepare('PRAGMA foreign_key_check').all(),[]);after.close();
 const again=spawnSync(process.execPath,['tools/test-environment.mjs','clean-work'],{cwd:dir,encoding:'utf8'});assert.equal(again.status,0,again.stderr);assert.match(again.stdout,/Cleanup already completed/);assert.equal(readFileSync(join(dir,'commands'),'utf8').trim().split('\n').map(JSON.parse).filter(a=>a.includes('--file')).length,1);
});
