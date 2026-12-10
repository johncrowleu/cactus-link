import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,pbkdf2Sync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {newPasswordRecord,verifyPasswordRecord,cloudScheme,cloudRounds,modernScheme,testScheme} from '../src/password-modern.mjs';
import {ownerResetSql} from '../tools/owner-reset.mjs';
import worker from '../src/worker.mjs';
const pepper='7a'.repeat(32),options={cloud:true,pepper},password='Длинный пароль 2026!';
function capped(t){const original=crypto.subtle.deriveBits.bind(crypto.subtle),calls=[];t.mock.method(crypto.subtle,'deriveBits',async(algorithm,...rest)=>{if(algorithm.name==='PBKDF2'){calls.push(algorithm.iterations);if(algorithm.iterations>100000)throw new DOMException('iteration counts above 100000 are not supported','NotSupportedError');}return original(algorithm,...rest);});return calls;}
test('Cloud KDF matches independent Node reference, uses random salt and rejects wrong password or pepper',async t=>{const calls=capped(t),a=await newPasswordRecord(password,15,options),b=await newPasswordRecord(password,15,options);assert.equal(a.scheme,cloudScheme);assert.equal(a.rounds,cloudRounds);assert.notEqual(a.salt,b.salt);assert.notEqual(a.hash,b.hash);const input=createHmac('sha256',Buffer.from(pepper,'hex')).update('CACTUS LINK password v1\0'+password).digest('hex');assert.equal(a.hash,pbkdf2Sync(input,a.salt,100000,32,'sha256').toString('hex'));assert.equal(await verifyPasswordRecord(password,a,false,options),true);assert.equal(await verifyPasswordRecord('wrong',a,false,options),false);assert.equal(await verifyPasswordRecord(password,a,false,{cloud:true,pepper:'aa'.repeat(32)}),false);assert.equal(calls.length,5);assert.ok(calls.every(x=>x===100000));});
test('Missing secret fails closed; original and synthetic hashes still verify in compatible runtime',async()=>{await assert.rejects(newPasswordRecord(password,15,{cloud:true}),{status:503});const a=await newPasswordRecord(password,15,options);await assert.rejects(verifyPasswordRecord(password,a),{status:503});const old=await newPasswordRecord(password);assert.equal(old.scheme,modernScheme);assert.ok(await verifyPasswordRecord(password,old));assert.equal(await verifyPasswordRecord('wrong',old),false);const synthetic=await newPasswordRecord('Fixture-Owner-Only7',4,{synthetic:true});assert.equal(synthetic.scheme,testScheme);assert.equal(await verifyPasswordRecord('Fixture-Owner-Only7',synthetic),false);assert.ok(await verifyPasswordRecord('Fixture-Owner-Only7',synthetic,true));});
function fixture(t){const c=new DatabaseSync(':memory:');t.after(()=>c.close());c.exec('PRAGMA foreign_keys=ON');for(const f of readdirSync('migrations').filter(f=>f.endsWith('.sql')).sort())c.exec(readFileSync('migrations/'+f,'utf8'));const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});assert.equal(seed.status,0,seed.stderr);c.exec(seed.stdout);c.exec(ownerResetSql('Fixture-Owner-Only7'));c.exec(readFileSync('tools/start-work.sql','utf8'));
 const DB={prepare(q){function bind(...args){const exec=()=>({results:c.prepare(q).all(...args)});return {bind,exec,first:async()=>exec().results[0]??null,all:async()=>exec(),run:async()=>exec()};}return bind();},async batch(stmts){c.exec('BEGIN');try{const results=stmts.map(s=>s.exec());c.exec('COMMIT');return results;}catch(e){c.exec('ROLLBACK');throw e;}}};
 const origin='https://cactus-link-v24-manual-test.example.workers.dev',env={APP_ENV:'test',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'off',AUTH_PASSWORD_PEPPER:pepper,DB};
 async function req(path,data,cookie,source){const r=await worker.fetch(new Request(origin+'/api'+path,{method:data===undefined?'GET':'POST',headers:{origin,...(source?{'cf-connecting-ip':source}:{}),...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 return {c,env,req};}
test('HTTP working workspace: invite, retry after unavailable secret, login, change, admin reset and session revocation',async t=>{const calls=capped(t),{c,env,req}=fixture(t);const owner=await req('/login',{email:'exampleowner',password:'Fixture-Owner-Only7'});assert.equal(owner.status,200);const own=(p,d)=>req(p,d,owner.cookie);const e=await own('/directory/employees',{name:'Тестовый сотрудник',email:'test@company.example',warehouse:'Склад'});assert.equal(e.status,200,JSON.stringify(e.body));const path='/directory/employees/'+e.body.id;const inv=await own(path+'/invite',{});assert.equal(inv.status,201);const activate=(p)=>req('/activate',{code:inv.body.code,password:p});assert.equal((await activate('abc')).status,422);
 delete env.AUTH_PASSWORD_PEPPER;assert.equal((await activate(password)).status,503);assert.equal(c.prepare('SELECT used_at FROM account_invites').get().used_at,null);env.AUTH_PASSWORD_PEPPER=pepper;
 const first=await activate(password);assert.equal(first.status,200,JSON.stringify(first.body));assert.equal((await activate(password)).status,409);assert.equal(c.prepare('SELECT scheme FROM password_records p JOIN accounts a ON p.account_id=a.id WHERE a.employee_id=?').get(e.body.id).scheme,cloudScheme);
 const login=p=>req('/login',{email:'test@company.example',password:p});const a=await login(password);assert.equal(a.status,200);const next='Другой надёжный пароль 2026';assert.equal((await req('/profile/password',{current:password,password:next},a.cookie)).status,200);assert.equal((await req('/bootstrap?compact=1',undefined,a.cookie)).status,401);assert.equal((await login(password)).status,401);const b=await login(next);assert.equal(b.status,200);const reset='Новый пароль администратора 2026';assert.equal((await own(path+'/password',{password:reset})).status,200);assert.equal((await req('/bootstrap?compact=1',undefined,b.cookie)).status,401);assert.equal((await login(next)).status,401);assert.equal((await login(reset)).status,200);assert.ok(calls.includes(100000));assert.ok(calls.every(x=>x<=100000));});

test('Four character work password keeps pepper; three consecutive failures persist across aliases, time and IP; admin unlock audited',async t=>{
 const {c,req}=fixture(t);const owner=(await req('/login',{email:'exampleowner',password:'Fixture-Owner-Only7'})).cookie;
 const e=await req('/directory/employees',{name:'Тест блокировки',email:'lock@example.invalid',warehouse:'Склад',username:'lockuser'},owner);assert.equal(e.status,200,JSON.stringify(e.body));
 const path='/directory/employees/'+e.body.id;const inv=await req(path+'/invite',{},owner);assert.equal(inv.status,201);
 assert.equal((await req('/activate',{code:inv.body.code,password:'abc'})).status,422);
 assert.equal((await req('/activate',{code:inv.body.code,password:'Fixture-Owner-Only7'})).status,200);
 const account=c.prepare('SELECT id,username FROM accounts WHERE employee_id=?').get(e.body.id);c.prepare('UPDATE accounts SET username=? WHERE id=?').run('lockuser',account.id);
 assert.equal(c.prepare('SELECT scheme FROM password_records WHERE account_id=?').get(account.id).scheme,cloudScheme);
 let source='192.0.2.1';const login=(email,password='bad!')=>req('/login',{email,password},undefined,source);
 const first=await login('lockuser','Fixture-Owner-Only7');assert.equal(first.status,200);
 assert.equal((await login('lockuser')).status,401);assert.equal((await login('LOCK@example.invalid')).status,401);
 assert.equal((await login('lockuser','Fixture-Owner-Only7')).status,200);assert.equal(c.prepare('SELECT count(*) n FROM account_login_locks').get().n,0);
 assert.equal((await login('lockuser')).status,401);assert.equal((await login('lock@example.invalid')).status,401);assert.equal((await login('lockuser')).status,423);
 c.prepare('DELETE FROM login_limits').run(); source='192.0.2.2'; // simulate a new source and expiry of rate limit window
 assert.equal((await login('lock@example.invalid','Fixture-Owner-Only7')).status,423);
 assert.equal((await req('/admin/login-locks',undefined,first.cookie)).status,403);
 const listed=await req('/admin/login-locks',undefined,owner);assert.equal(listed.status,200);assert.equal(listed.body.rows.length,1);assert.equal(listed.body.rows[0].id,e.body.id);assert.equal(listed.body.rows[0].failures,3);assert.equal('hash' in listed.body.rows[0],false);
 assert.equal((await req('/admin/login-locks/unlock',{employeeId:e.body.id},first.cookie)).status,403);
 assert.equal((await req('/admin/login-locks/unlock',{employeeId:e.body.id},owner)).status,200);
 assert.equal(c.prepare("SELECT count(*) n FROM audit_events WHERE event_type='account.login_unlock'").get().n,1);
 assert.equal((await login('lockuser','Fixture-Owner-Only7')).status,200);
 assert.equal((await req(path+'/password',{password:'123'},owner)).status,422);
 assert.equal((await req(path+'/password',{password:'5678'},owner)).status,200);
 const signed=await login('lockuser','5678');assert.equal(signed.status,200);
 assert.equal((await req('/profile/password',{current:'5678',password:'abcd'},signed.cookie)).status,200);
 assert.equal((await login('lockuser','abcd')).status,200);
});

test('Employee email is optional; username is required as the sign-in identity when email is absent',async t=>{
 const {c,req}=fixture(t);const owner=(await req('/login',{email:'exampleowner',password:'Fixture-Owner-Only7'})).cookie;
 const created=await req('/directory/employees',{name:'Сотрудник без почты',email:'',username:'noemailuser',warehouse:'Склад'},owner);
 assert.equal(created.status,200,JSON.stringify(created.body));
 const account=c.prepare('SELECT email,username FROM accounts WHERE employee_id=?').get(created.body.id);
 assert.equal(account.username,'noemailuser');
 assert.equal(account.email,created.body.id+'@no-email.cactus.invalid');
 const directory=await req('/directory',undefined,owner);
 assert.equal(directory.status,200);
 const listed=directory.body.employees.find(x=>x.id===created.body.id);
 assert.equal(listed.email,null);
 assert.equal(listed.username,'noemailuser');
 const invite=await req('/directory/employees/'+created.body.id+'/invite',{},owner);
 assert.equal(invite.status,201);
 const activated=await req('/activate',{code:invite.body.code,password:'Fixture-Owner-Only7'});
 assert.equal(activated.status,200,JSON.stringify(activated.body));
 const signed=await req('/login',{email:'noemailuser',password:'Fixture-Owner-Only7'});
 assert.equal(signed.status,200);
 const profile=await req('/profile',undefined,signed.cookie);
 assert.equal(profile.status,200);
 assert.equal(profile.body.email,null);
 const existing=await req('/directory/employees',{name:'Почту убираем',email:'remove@example.invalid',username:'oldmailuser',warehouse:'Склад'},owner);
 assert.equal(existing.status,200,JSON.stringify(existing.body));
 const edited=await req('/directory/employees',{id:existing.body.id,name:'Почту убираем',email:'',username:'newmailuser',warehouse:'Склад'},owner);
 assert.equal(edited.status,200,JSON.stringify(edited.body));
 const changed=c.prepare('SELECT email,username FROM accounts WHERE employee_id=?').get(existing.body.id);
 assert.equal(changed.username,'newmailuser');
 assert.equal(changed.email,existing.body.id+'@no-email.cactus.invalid');
 const noLogin=await req('/directory/employees',{name:'Нет почты и логина',email:'',username:'',warehouse:'Склад'},owner);
 assert.equal(noLogin.status,422);
});
