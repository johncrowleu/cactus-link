// Test-only bridge for the actual Worker, real SQLite queries and real static assets.
// Not a Workerd/D1 emulator and never connects to Cloudflare. Temporary credentials,
// synthetic data and all file objects are held in memory. No public listener.
import {createServer} from 'node:http';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import {randomBytes,pbkdf2Sync} from 'node:crypto';
import worker from '../src/worker.mjs';
const root=resolve(fileURLToPath(new URL('../public',import.meta.url))),c=new DatabaseSync(':memory:');
c.exec('PRAGMA foreign_keys=ON');for(const n of readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort())c.exec(readFileSync('migrations/'+n,'utf8'));
const s=spawnSync(process.execPath,['tools/test-environment.mjs','seed-check'],{encoding:'utf8'});if(s.status!==0)throw Error(s.stderr);c.exec(s.stdout);
if(process.env.CACTUS_SHIFT_TEST==='1'){
 // A minimal valid Word template for the end-to-end download scenario.
 const {zipSync,strToU8}=await import('fflate');
 const docx=zipSync({
   '[Content_Types].xml':strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
   '_rels/.rels':strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
   'word/document.xml':strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>{ФИО} · {ДАТА_С} — {ДАТА_ПО}</w:t></w:r></w:p></w:body></w:document>')
 });
 c.prepare('INSERT INTO document_templates(id,title,kind,active,fields_json,layout_json,docx,pdf_base) VALUES(?,?,?,1,?,?,?,?)').run('shift-doc','Учебное заявление','vacation','["ФИО","ДАТА_С","ДАТА_ПО"]','[]',docx,new Uint8Array(0));
 const people=[['admin','Администратор','administrator'],['manager','Руководитель','manager'],['finance','Бухгалтер','employee'],['staff','Исполнитель','employee']];
 for(const [login,name,role] of people){
   const id='demo-v24-'+login,account='demo-v24-account-'+login;
   c.prepare("INSERT INTO employees(id,display_name,warehouse,department,department_id,active) VALUES(?,?,'Учебный склад','Учебный склад','demo-v24-dept',1)").run(id,name);
   c.prepare('INSERT INTO accounts(id,employee_id,email,username,role_key,active) VALUES(?,?,?,?,?,1)').run(account,id,login+'@example.invalid',login,role);
   c.prepare("INSERT INTO password_records SELECT ?,'cl21-pbkdf2',salt,rounds,hash FROM password_records LIMIT 1").run(account);
 }
 for(const [login,grants] of Object.entries({manager:['revision.manage','tasks.write'],finance:['acl:v1',...['payroll.manage','time.write','time.read','payments.read','payments.write','salary.read','documents.generate'].map(s=>'acl:scope:'+s+':department')],staff:['tasks.write'],driver:['tasks.write']})){
   for(const grant of grants)c.prepare('INSERT INTO permission_overrides VALUES(?,?,1)').run('demo-v24-account-'+login,grant);
 }
}
if(process.env.CACTUS_PROFILE_GEOMETRY==='1'){
 // Synthetic hierarchy for checking which controls each person actually sees.
 c.exec(`UPDATE accounts SET role_key='administrator' WHERE username='deputy';
 UPDATE accounts SET role_key='manager' WHERE username IN ('driver','controller');
 INSERT INTO departments(id,name,active,leader_id) VALUES('logistics','Логистика',1,'demo-v24-controller');
 UPDATE departments SET parent_id='logistics',leader_id='demo-v24-driver' WHERE id='demo-v24-dept';`);
}
const password=randomBytes(21).toString('base64url');for(const {username:login} of c.prepare('SELECT username FROM accounts').all()){const salt=randomBytes(18).toString('hex');c.prepare('UPDATE password_records SET salt=?,hash=? WHERE account_id=?').run(salt,pbkdf2Sync(password,salt,16000,32,'sha256').toString('hex'),'demo-v24-account-'+login);}
const DB={prepare(query){function bind(...args){const exec=()=>{const stmt=c.prepare(query);const rows=stmt.all(...args);return{results:rows,meta:{changes:c.prepare('SELECT changes() AS n').get().n},success:true};};return{bind,exec,first:async col=>{const r=exec().results[0];return r?(col?r[col]:r):null;},all:async()=>exec(),run:async()=>exec(),raw:async()=>exec().results.map(Object.values)};}return bind()},async batch(stmts){c.exec('BEGIN');try{const out=stmts.map(x=>x.exec());c.exec('COMMIT');return out;}catch(e){c.exec('ROLLBACK');throw e;}}};
const content={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'};
const ASSETS={async fetch(req){const f=resolve(root,'.'+decodeURIComponent(new URL(req.url).pathname));if(!f.startsWith(root+sep))return new Response(null,{status:404});try{if(!statSync(f).isFile())throw Error();return new Response(req.method==='HEAD'?null:readFileSync(f),{headers:{'content-type':content[extname(f)]||'application/octet-stream'}});}catch{return new Response(null,{status:404});}}};
const objects=new Map(),FILES={async put(id,b){objects.set(id,new Uint8Array(await new Response(b).arrayBuffer()));},async get(id){const b=objects.get(id);return b?{body:b,size:b.length,arrayBuffer:async()=>b.slice().buffer}:null;},async delete(id){objects.delete(id);}};
const env={APP_ENV:'test',PORT_READY:'no',LOCAL_PREVIEW:'on',SYNTHETIC_TEST:'off',DB,ASSETS,FILES};
if(process.env.CACTUS_PULL_TEST==='1'){env.AI_LOCAL_TOKEN='p'.repeat(43);env.AI_LOCAL_URL='https://obsolete-test.trycloudflare.com';env.AI={async run(){throw Error('Cloud must not run when local host answers');}};}
if(process.env.CACTUS_AI_TEST==='1'){env.AI={async toMarkdown(){return [{format:'markdown',data:'Фиксированный оклад 40000 рублей. Сборка: 5 рублей за заказ.'}]},async run(){return {response:{base:{mode:'fixed',base:40000,source:'Фиксированный оклад 40000 рублей.'},metrics:[{name:'Сборка',unit:'заказ',mode:'unit',bonus:5,source:'Сборка: 5 рублей за заказ.'}],warnings:[]}}}};}

// Chromium's virtual authenticator rejects an IP as a WebAuthn RP ID; passkey tests opt into localhost.
const testHost=process.env.CACTUS_TEST_HOST==='localhost'?'localhost':'127.0.0.1';
const server=createServer(async(req,res)=>{try{const chunks=[];for await(const b of req)chunks.push(b);const r=await worker.fetch(new Request('http://'+testHost+':'+server.address().port+req.url,{method:req.method,headers:req.headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})}),env,{waitUntil(p){p.catch(()=>{});}});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){console.error(e);res.writeHead(500);res.end('Test bridge error');}});
server.listen(0,'127.0.0.1',()=>console.log(JSON.stringify({origin:'http://'+testHost+':'+server.address().port,password})));for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>server.close(()=>{c.close();process.exit(0);}));
