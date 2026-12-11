import {RELEASE} from '../src/diagnostics.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
// Actual HTTP transport and actual Worker on synthetic in-memory SQLite.
// Cloudflare-specific infrastructure (D1 runtime, DO, B2, cron) is not emulated.
test('Launch smoke: real HTTP login, owner sections, role boundaries, logout and session isolation', {timeout:20000}, async t=>{
 const child=spawn(process.execPath,['tests/launch-http-fixture.mjs'],{stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',b=>stderr+=b);t.after(()=>{child.kill();});
 const rl=createInterface({input:child.stdout});const line=await Promise.race([once(rl,'line').then(([l])=>l),once(child,'exit').then(()=>{throw Error(stderr)})]);const {origin,password}=JSON.parse(line);rl.close();assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 const req=(path,cookie,data,headers={})=>fetch(origin+path,{method:data===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'}),...headers},...(data===undefined?{}:{body:JSON.stringify(data)})});
 const get=async(path,cookie,status=200)=>{const r=await req('/api'+path,cookie);assert.equal(r.status,status,path+' '+(await r.clone().text()).slice(0,300));return r.json()};
 const login=async name=>{const r=await req('/api/login',null,{email:name,password});assert.equal(r.status,200,await r.clone().text());assert.match(r.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Strict/);return r.headers.get('set-cookie').split(';')[0];};
 const page=await req('/');assert.equal(page.status,200);const html=await page.text();const entry=html.match(/src="(\/app(?:-fast)?\.mjs\?v=[0-9.]+)"/);assert.ok(entry);assert.ok(entry[1].endsWith(`?v=${RELEASE}`));assert.equal((await req(entry[1])).status,200);assert.equal((await req('/app.mjs?v=26.11.57')).status,200);assert.equal((await req('/cactus-bundle.css?v=26.11.57')).status,200);
 const h=await get('/health');assert.equal(h.release,RELEASE);assert.equal(h.schema,'58');assert.equal(h.port,'local-test');await get('/bootstrap?compact=1',null,401);
 const owner=await login('owner'),picker=await login('picker'),deputy=await login('deputy');
 for(const [role,cookie] of [['owner',owner],['picker',picker],['deputy',deputy]]){const b=await get('/bootstrap?compact=1',cookie);assert.equal(b.user.id,'demo-v24-'+role);await get('/home',cookie);await get('/notifications',cookie);await get('/revisions/cabinet',cookie);await get('/sessions',cookie);}
 for(const p of ['/hr','/plus/month-closing','/plus/payments','/tasks','/tasks/catalogue','/chat','/chat/groups','/analytics','/integrations','/admin/backups','/admin/diagnostics','/admin/control','/directory','/documents','/events','/storage/stats'])await get(p,owner);
 for(const p of ['/analytics','/integrations','/admin/backups','/admin/diagnostics','/admin/control','/directory','/plus/payments'])await get(p,picker,403);
 assert.equal((await req('/api/storage/probe',picker,{})).status,403);const probe=await req('/api/storage/probe',owner,{});assert.equal(probe.status,200,await probe.clone().text());assert.equal((await probe.json()).ok,true);assert.equal((await get('/storage/stats',owner)).objects,0);
 const hr=await get('/hr',picker);assert.ok(hr.employees.length);assert.ok(hr.salary.length);assert.ok(hr.employees.every(x=>x.id==='demo-v24-picker'));assert.ok(hr.salary.every(x=>x.employee_id==='demo-v24-picker'),JSON.stringify(hr.salary));assert.ok(hr.time.every(x=>x.employee_id==='demo-v24-picker'));
 const d=await get('/hr',deputy);assert.deepEqual(d.salary.map(row=>row.employee_id),['demo-v24-deputy']);assert.equal(d.employees.length,6);
 assert.equal((await req('/api/logout',owner,{}, {origin:'https://untrusted.invalid'})).status,403);assert.equal((await req('/api/logout',picker,{}, {'x-cactus-employee':'demo-v24-owner'})).status,401);
 assert.equal((await req('/api/logout',picker,{})).status,200);await get('/bootstrap?compact=1',picker,401);await get('/bootstrap?compact=1',owner);
});

// The new one-window flow orchestrates existing protected endpoints. Exercise the actual Worker, not a mocked response.
test('Onboard employee from an empty catalogue, assign role, activate and sign in by optional login',{timeout:20000},async t=>{
 const child=spawn(process.execPath,['tests/launch-http-fixture.mjs'],{stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',b=>stderr+=b);t.after(()=>child.kill());
 const rl=createInterface({input:child.stdout});const {origin,password}=JSON.parse(await Promise.race([once(rl,'line').then(([l])=>l),once(child,'exit').then(()=>{throw Error(stderr)})]));rl.close();
 const call=async(path,data,cookie,status=200)=>{const r=await fetch(origin+'/api'+path,{method:data===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});const text=await r.text();assert.equal(r.status,status,path+' '+text.slice(0,200));return {data:JSON.parse(text),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const owner=(await call('/login',{email:'owner',password})).cookie,picker=(await call('/login',{email:'picker',password})).cookie;
 const dep=(await call('/directory/departments',{name:'Новый склад',active:true},owner)).data.id;
 await call('/admin/positions',{title:'Комплектовщик',genitive:'комплектовщика',active:true},owner);
 const employee={name:'Иванов Иван',email:'guided@example.org',username:'Guided.User',warehouse:'Новый склад',departmentId:dep,position:'комплектовщика',personnel:{surname:'Иванов',first_name:'Иван',position_title:'Комплектовщик'}};
 await call('/directory/employees',employee,picker,403);
 await call('/directory/employees',{...employee,username:'invalid @'},owner,422);
 const id=(await call('/directory/employees',employee,owner)).data.id;
 await call('/directory/employees',{...employee,email:'guided2@example.org'},owner,409);
 const base='/directory/employees/'+id,access=(await call(base+'/access',undefined,owner)).data;
 await call(base+'/access',{version:access.version,role:'picker',active:true,permissions:[]},owner);
 const invite=(await call(base+'/invite',{},owner,201)).data;
 const activated=(await call('/activate',{code:invite.code,password:'New-Test-Pass-12345'})).data;assert.equal(activated.login,'guided.user');
 const session=await call('/login',{email:'guided.user',password:'New-Test-Pass-12345'});assert.equal(session.data.user.id,id);
 const dir=(await call('/directory',undefined,owner)).data;assert.equal(dir.employees.find(e=>e.id===id).username,'guided.user');assert.equal(dir.employees.filter(e=>e.email===employee.email).length,1);await call('/directory',undefined,session.cookie,403);
});

test('New client PDF attaches to HR case once, retry preserves version and denies other accounts',{timeout:20000},async t=>{
 const {jpegPdf}=await import('../public/scan-core.mjs');const child=spawn(process.execPath,['tests/launch-http-fixture.mjs'],{stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',b=>stderr+=b);t.after(()=>child.kill());const rl=createInterface({input:child.stdout});const {origin,password}=JSON.parse(await Promise.race([once(rl,'line').then(([l])=>l),once(child,'exit').then(()=>{throw Error(stderr)})]));rl.close();
 const call=async(path,body,cookie,status=200)=>{const raw=body instanceof Blob;const r=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(body===undefined?{}:{'content-type':raw?'application/octet-stream':'application/json'})},...(body===undefined?{}:{body:raw?body:JSON.stringify(body)})});assert.equal(r.status,status,path+' '+(await r.clone().text()).slice(0,300));return r;};
 const owner=(await call('/login',{email:'owner',password})).headers.get('set-cookie').split(';')[0],picker=(await call('/login',{email:'picker',password})).headers.get('set-cookie').split(';')[0];const made=await (await call('/documents/cases',{templateId:'hr-memo',employeeId:'demo-v24-owner',fields:{ТЕМА:'Проверка',ТЕКСТ:'Тест скана'}},owner,201)).json();const path='/documents/cases/'+made.id;
 // Tiny JPEG marker payload exercises the upload/attach contract; valid rendered images are covered by browser-scanner-v43.py.
 const pdf=jpegPdf([{bytes:Uint8Array.from([255,216,255,217]),width:10,height:20}]);const obj=await (await call('/storage/upload?purpose=document&name=scan.pdf',pdf,owner,201)).json();const req={objectId:obj.id,version:1};const first=await (await call(path+'/scan',req,owner,201)).json();assert.equal(first.version,2);const retry=await (await call(path+'/scan',req,owner,201)).json();assert.equal(retry.id,first.id);assert.equal(retry.version,2);assert.equal((await (await call(path,undefined,owner)).json()).versions.length,1);await call(path+'/scan',req,picker,403);const file=await call(path+'/versions/'+first.id,undefined,owner);assert.equal(file.headers.get('content-type'),'application/pdf');assert.deepEqual(new Uint8Array(await file.arrayBuffer()),new Uint8Array(await pdf.arrayBuffer()));
});
