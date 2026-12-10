import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {pbkdf2Sync,randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const origin=process.env.CACTUS_E2E_ORIGIN||'http://127.0.0.1:8791';
assert.match(origin,/^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const state=process.env.CACTUS_LOCAL_STATE;
assert.ok(state,'Use a clean local D1 state directory for the load test.');
const key='burst-'+randomUUID().slice(0,8);
const password=randomBytes(25).toString('base64url');
const ids=Array.from({length:50},(_,i)=>key+'-'+i);
const salt=randomBytes(16).toString('hex');
const hash=pbkdf2Sync(password,salt,16000,32,'sha256').toString('hex');
const revision=randomUUID(),stamp=new Date().toISOString();
const sections=Array.from({length:25},()=>randomUUID());
const positions=sections.map(()=>Array.from({length:20},()=>randomUUID()));
const rows=ids.map((id,i)=>`
INSERT INTO employees(id,display_name,warehouse,active) VALUES ('${id}','Сотрудник QA ${i}','Учебный склад',1);
INSERT INTO accounts(id,employee_id,email,username,role_key,active) VALUES ('acct-${id}','${id}','${id}@example.invalid','${id}','picker',1);
INSERT INTO password_records VALUES ('acct-${id}','cl21-pbkdf2','${salt}',16000,'${hash}');
INSERT INTO permission_overrides VALUES ('acct-${id}','chat.use',1),('acct-${id}','quiz.use',1),('acct-${id}','tasks.read',1),('acct-${id}','events.read',1),('acct-${id}','documents.use',1);
`).join('\n');
const revisionRows=`INSERT INTO revisions VALUES ('${revision}','QA Live','Учебный склад','${ids[0]}','active',2,'${stamp}');\n`+
  sections.map((id,index)=>`INSERT INTO sections(id,revision_id,number,worker_1,worker_2) VALUES ('${id}','${revision}',${index+1},'${ids[2*index]}','${ids[2*index+1]}');\n`+
    positions[index].map((position,i)=>`INSERT INTO positions VALUES ('${position}','${id}','QA-${i}','Позиция ${i}','','',${1000*(i+1)});`).join('\n')).join('\n');
const temp=mkdtempSync(join(tmpdir(),'cactus-load-'));
try{
  const file=join(temp,'qa.sql');
  writeFileSync(file,rows+revisionRows,{mode:0o600});
  const seed=spawnSync('./node_modules/.bin/wrangler',['d1','execute','DB','--local','--persist-to',state,'--file',file],{encoding:'utf8'});
  assert.equal(seed.status,0,'Local synthetic data load failed.');
}finally{rmSync(temp,{recursive:true,force:true});}

const metrics={};
async function request(path,body,cookie,expected=200){
  const start=performance.now(), headers=body?{origin,'content-type':'application/json'}:{};
  if(cookie)headers.cookie=cookie;
  const r=await fetch(origin+'/api'+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined});
  const output=await r.json();
  assert.equal(r.status,expected,JSON.stringify(output));
  return {output,cookie:r.headers.get('set-cookie')?.split(';')[0],ms:performance.now()-start};
}
async function batch(name,work){
  const result=await Promise.all(ids.map(work));
  const values=result.map(r=>r.ms).sort((a,b)=>a-b);
  metrics[name]=Object.fromEntries([0.5,0.95,1].map(p=>['p'+100*p,Math.round(values[Math.ceil(values.length*p)-1])]));
  return result;
}

const logins=await batch('login',email=>request('/login',{email,password}));
const boots=await batch('bootstrap',(_,i)=>request('/bootstrap',null,logins[i].cookie));
for(const [i,r] of boots.entries()){
  assert.deepEqual(r.output.revisions.map(x=>x.id),[revision]);
  assert.deepEqual(r.output.hr.employees.map(x=>x.id),[ids[i]]);
}
const sectionPath=i=>'/sections/'+sections[Math.floor(i/2)];
const forms=await batch('openWorksheet',(_,i)=>request(sectionPath(i),null,logins[i].cookie));
function payload(i){
  const form=forms[i].output;
  assert.equal(form.items.length,20);
  return {version:form.version,slot:form.slot,extras:[],counts:Object.fromEntries(form.items.map((item,index)=>[item.id,index+'+1']))};
}
await batch('saveDraft',(_,i)=>request(sectionPath(i)+'/draft',payload(i),logins[i].cookie));
await batch('submitWorksheet',(_,i)=>request(sectionPath(i)+'/submit',payload(i),logins[i].cookie));
const checked=await batch('readAfterSubmission',(_,i)=>request(sectionPath(i),null,logins[i].cookie));
assert.ok(checked.every(r=>!r.output.canWrite&&r.output.stage==='done'&&r.output.saved));
console.log(JSON.stringify({users:ids.length,sections:sections.length,positions:sections.length*20,localElapsedMs:metrics},null,2));
