// Run from the project root after npm run build:check. Uses a fresh, ephemeral workerd.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {pbkdf2Sync,randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {RELEASE,SCHEMA} from '../src/diagnostics.mjs';

const seed=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});
assert.equal(seed.status,0,seed.stderr);
// Use SQLite's parser to recognize complete CREATE TRIGGER statements.
const split=spawnSync('python',['-c',`
from pathlib import Path
import json, sqlite3, sys
sql='\\n'.join(p.read_text(encoding='utf-8') for p in sorted(Path('migrations').glob('*.sql')))+'\\n'+sys.stdin.read()
sql='\\n'.join(line for line in sql.splitlines() if not line.lstrip().startswith('--'))
statements=[]; buf=[]
for ch in sql:
    buf.append(ch)
    if ch==';' and sqlite3.complete_statement(''.join(buf)):
        statements.append(''.join(buf).strip());buf.clear()
assert not ''.join(buf).strip()
print(json.dumps(statements))
`],{input:seed.stdout,encoding:'utf8',maxBuffer:4*1024*1024});
assert.equal(split.status,0,split.stderr);
const mf=new Miniflare(convertV4MiniflareOptions({
  modules:true,scriptPath:resolve('dist/worker.js'),compatibilityDate:'2025-04-01',compatibilityFlags:['nodejs_compat'],
  d1Databases:['DB'],r2Buckets:['FILES'],durableObjects:{CHAT_ROOMS:{className:'ChatChannel',useSQLite:true}},
  bindings:{APP_ENV:'test',SYNTHETIC_TEST:'on',LOCAL_PREVIEW:'on',PORT_READY:'no',CDN_ACCESS:'on',CDN_ORIGIN_KEY:'A'.repeat(43),CDN_PUBLIC_ORIGIN:'https://cactus-link-test.gcdn.co'},host:'127.0.0.1',port:0
}));
try{
  const db=await mf.getD1Database('DB'),statements=JSON.parse(split.stdout);
  for(let i=0;i<statements.length;i+=20)await db.batch(statements.slice(i,i+20).map(s=>db.prepare(s)));
  const password=randomBytes(24).toString('hex'),salt=randomBytes(18).toString('hex'),hash=pbkdf2Sync(password,salt,16000,32,'sha256').toString('hex');
  await db.prepare("UPDATE password_records SET hash=?,salt=? WHERE account_id IN('demo-v24-account-owner','demo-v24-account-driver','demo-v24-account-picker','demo-v24-account-operator')")
    .bind(hash,salt).run();
  const origin='http://localhost',api=(path,options)=>mf.dispatchFetch(origin+'/api'+path,options);
  const health=await (await api('/health')).json();assert.equal(health.release,RELEASE);assert.equal(health.schema,SCHEMA);
  const login=await api('/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({email:'owner',password})});
  assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];
  const cdnKey='A'.repeat(43),cdnOrigin='https://cactus-link-test.gcdn.co',homeUrl='http://temporary.trycloudflare.com';
  const cdnApi=(path,options={})=>mf.dispatchFetch(homeUrl+'/api'+path,{...options,headers:{...options.headers,'x-cactus-cdn-key':cdnKey}});
  const cdnHealth=await (await cdnApi('/health')).json();assert.equal(cdnHealth.release,RELEASE);assert.equal(cdnHealth.schema,SCHEMA);
  const cdnLogin=await cdnApi('/login',{method:'POST',headers:{origin:cdnOrigin,'content-type':'application/json'},body:JSON.stringify({email:'owner',password})});
  assert.equal(cdnLogin.status,200,await cdnLogin.clone().text());const cdnCookie=cdnLogin.headers.get('set-cookie').split(';')[0];
  assert.equal((await cdnApi('/login',{method:'POST',headers:{origin:homeUrl,'content-type':'application/json'},body:'{}'})).status,403);
  assert.equal((await mf.dispatchFetch(homeUrl+'/api/me',{headers:{'x-forwarded-host':'cactus-link-test.gcdn.co'}})).status,503);
  assert.equal((await mf.dispatchFetch(homeUrl+'/api/me',{headers:{'x-cactus-cdn-key':'B'.repeat(43)}})).status,503);
  await db.prepare("INSERT INTO permission_overrides(account_id,permission_key,allowed) VALUES('demo-v24-account-picker','chat.use',1)").run();
  const live=await cdnApi('/chat/live?peer=demo-v24-picker',{headers:{origin:cdnOrigin,cookie:cdnCookie,upgrade:'websocket'}});
  assert.equal(live.status,101,live.status===101?'':'WebSocket handshake failed');assert.ok(live.webSocket);live.webSocket.accept();live.webSocket.close(1000,'test complete');
  const endpoints=['/bootstrap?compact=1','/bootstrap','/plus/payroll?month=2026-11','/tasks','/revisions','/directory',
    '/admin/diagnostics','/notifications/badges','/notifications','/home','/plus/payments?month=2026-11','/plus/month-closing?month=2026-11',
    '/documents','/documents/cases','/documents/templates','/hr/vacation-register?year=2027'];
  for(const path of endpoints){
    const r=await api(path,{headers:{cookie}});assert.equal(r.status,200,path+' '+(r.ok?'':await r.text()));
    if(path==='/notifications/badges')assert.ok(Number.isInteger((await r.json()).unread));
  }
  const post=async(path,data)=>{
    const r=await api(path,{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(data)});
    assert.ok(r.ok,path+' '+(r.ok?'':await r.text()));return r.json();
  };
  const attendance={month:'2026-09',fillEmpty:true,rows:['01','02'].map(d=>({id:'demo-v24-picker',day:'2026-09-'+d,minutes:480,mark:'',version:0}))};
  assert.equal((await post('/plus/time',attendance)).count,2);
  const conflict=await api('/plus/time',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify({...attendance,rows:[{...attendance.rows[0],day:'2026-09-03'},attendance.rows[1]]})});
  assert.equal(conflict.status,409);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM time_entries WHERE employee_id='demo-v24-picker' AND day='2026-09-03'").first('n'),0);
  const {id:revision}=await post('/revisions/native',{title:'Учебная ведомость',departmentId:'demo-v24-dept'});
  const prep='/revisions/'+revision+'/prep';
  const {id:warehouse}=await post(prep+'/warehouse',{name:'Учебный склад'});
  const readPrep=async()=>(await api(prep,{headers:{cookie}})).json();
  await post(prep+'/rows',{warehouse,version:(await readPrep()).version,rows:[{no:1,name:'Чай',variant:'',expected:'2',address:'A1'}]});
  await post(prep+'/begin',{version:(await readPrep()).version,roster:['demo-v24-picker','demo-v24-operator'],weights:[1,1,1]});
  assert.equal((await post(prep+'/generate',{})).done,true);
  assert.equal((await post(prep+'/generate',{})).done,true);
  await post('/revisions/'+revision+'/start',{});
  const revisionLive=await api('/revisions/live?revision='+revision,{headers:{origin,cookie,upgrade:'websocket'}});
  assert.equal(revisionLive.status,101,'Revision WebSocket handshake failed');assert.ok(revisionLive.webSocket);
  revisionLive.webSocket.accept();
  const revisionRefresh=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Revision WebSocket event timeout')),5000);
    revisionLive.webSocket.addEventListener('message',event=>{clearTimeout(timer);resolve(event.data);},{once:true});
  });
  await post('/revisions/'+revision+'/pause',{});
  assert.equal(await revisionRefresh,'refresh');revisionLive.webSocket.close(1000,'test complete');
  await post('/revisions/'+revision+'/resume',{});
  const log=await (await api('/revisions/'+revision+'/assignment-history',{headers:{cookie}})).json();
  assert.deepEqual(log.rows.map(row=>row.slot).sort(),['first','second']);
  const {id:documentCase}=await post('/documents/cases',{templateId:'hr-memo',employeeId:'demo-v24-picker',fields:{ТЕМА:'Runtime smoke',ТЕКСТ:'Проверка PDF, скана и приватного доступа.'}});
  const createdCard=await api('/documents/cases/'+documentCase,{headers:{cookie}});assert.equal(createdCard.status,200);
  const {document:{version:documentVersion}}=await createdCard.json();
  const blank=await api('/documents/cases/'+documentCase+'/print?format=pdf',{headers:{cookie}});
  assert.equal(blank.status,200);assert.equal(Buffer.from(await blank.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  const scanUpload=await api('/storage/upload?purpose=document&name=scan.png',{method:'POST',headers:{origin,cookie,'content-type':'image/png'},body:png});
  assert.equal(scanUpload.status,201,await scanUpload.clone().text());const {id:sourceObject}=await scanUpload.json();
  const scan=await post('/documents/cases/'+documentCase+'/scan',{objectId:sourceObject,version:documentVersion});
  const versionPath='/documents/cases/'+documentCase+'/versions/'+scan.id;
  const versionResponse=await api(versionPath,{headers:{cookie}}),versionBytes=Buffer.from(await versionResponse.arrayBuffer());
  assert.equal(versionResponse.status,200);assert.equal(versionBytes.subarray(0,5).toString(),'%PDF-');
  const stored=await db.prepare('SELECT object_id,source_object_id FROM hr_document_versions WHERE id=?').bind(scan.id).first();
  const bucket=await mf.getR2Bucket('FILES');
  assert.deepEqual(Buffer.from(await (await bucket.get(stored.source_object_id)).arrayBuffer()),png);
  assert.deepEqual(Buffer.from(await (await bucket.get(stored.object_id)).arrayBuffer()),versionBytes);
  const otherLogin=await api('/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({email:'driver',password})});
  assert.equal(otherLogin.status,200);const otherCookie=otherLogin.headers.get('set-cookie').split(';')[0];
  assert.equal((await api(versionPath,{headers:{cookie:otherCookie}})).status,403);
  await post('/documents/cases/'+documentCase+'/send',{recipientId:'demo-v24-deputy',version:scan.version,note:'Проверить в workerd'});
  const bytes=Buffer.from('%PDF-1.7\nlocal test');
  const upload=await api('/storage/upload?purpose=chat&name=probe.pdf',{method:'POST',headers:{origin,cookie,'content-type':'application/octet-stream'},body:bytes});
  assert.equal(upload.status,201,await upload.clone().text());const {id}=await upload.json();
  assert.deepEqual(Buffer.from(await (await bucket.get(id)).arrayBuffer()),bytes);
  assert.equal((await db.prepare('SELECT state FROM storage_objects WHERE id=?').bind(id).first()).state,'ready');
  // Server-backed chat drafts: private/group ACL, revisions, independent users and clearing.
  {
   const login=async email=>{const response=await api('/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({email,password})});assert.equal(response.status,200,await response.clone().text());return response.headers.get('set-cookie').split(';')[0];};
   const call=async(session,body)=>{const response=await api('/chat/drafts',{method:body===undefined?'GET':'POST',headers:{origin,cookie:session,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {response,data:await response.json()};};
   const pickerCookie=await login('picker'),operatorCookie=await login('operator');
   const payload={value:'Черновик с компьютера',quote:null,edit:null};
   let result=await call(cookie,{destinationKey:'p:demo-v24-picker',content:JSON.stringify(payload)});assert.equal(result.response.status,200);assert.equal(result.data.revision,1);
   result=await call(cookie,{destinationKey:'p:demo-v24-picker',content:JSON.stringify({...payload,value:'Обновлено с телефона'})});assert.equal(result.data.revision,2);
   result=await call(cookie);assert.equal(JSON.parse(result.data.drafts.find(row=>row.destinationKey==='p:demo-v24-picker').content).value,'Обновлено с телефона');
   assert.equal((await call(pickerCookie)).data.drafts.length,0,'drafts are private to their author');
   const groupResponse=await api('/chat/groups',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify({title:'Черновики',members:['demo-v24-picker']})});assert.equal(groupResponse.status,201,await groupResponse.clone().text());const group=await groupResponse.json(),groupKey='g:'+group.id;
   assert.equal((await call(cookie,{destinationKey:groupKey,content:JSON.stringify(payload)})).response.status,200);
   assert.equal((await call(pickerCookie,{destinationKey:groupKey,content:JSON.stringify({...payload,value:'Черновик участника'})})).response.status,200);
   assert.equal((await call(operatorCookie,{destinationKey:groupKey,content:JSON.stringify(payload)})).response.status,404);
   assert.equal((await call(cookie,{destinationKey:'p:missing',content:JSON.stringify(payload)})).response.status,404);
   assert.equal((await call(cookie,{destinationKey:groupKey,content:'not-json'})).response.status,422);
   assert.equal((await call(cookie,{destinationKey:'p:demo-v24-picker',content:''})).response.status,200);
   assert.equal((await call(cookie)).data.drafts.some(row=>row.destinationKey==='p:demo-v24-picker'),false);
   console.log('PASS chat drafts real worker: private/group ACL, revisions, sync payload, clear');
  }
  console.log('PASS: workerd, migrations, local and trusted-CDN login, exact Origin enforcement, CDN Durable Object WebSocket, '+endpoints.length+' API reads, two assigned rounds, repeat generation, HR PDF/PNG scan, private document denial, routing and exact R2 bytes.');
}finally{await mf.dispose();}
