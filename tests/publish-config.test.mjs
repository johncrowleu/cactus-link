import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,cpSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import worker,{ChatChannel} from '../src/worker.mjs';
const uuid='12345678-1234-1234-1234-123456789abc';
const NAME='cactus-link-v24-manual-test';
const root=process.cwd();
test('publish config points to the real Worker and assets binding',()=>{
 const cfg=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
 assert.equal(cfg.main,'src/worker.mjs');assert.match(cfg.compatibility_date,/^\d{4}-\d{2}-\d{2}$/);
 assert.equal(cfg.assets.binding,'ASSETS');assert.equal(cfg.assets.html_handling,'none');assert.equal(typeof worker.fetch,'function');assert.equal(typeof ChatChannel,'function');
});
for(const backend of ['b2','r2'])test('repair generated '+backend+' TEST config before dry-run; retain storage, verified UUID and chat migration',()=>{
 const dir=mkdtempSync(join(tmpdir(),'cactus-publish-config-'));
 try{
  for(const name of ['wrangler.jsonc','src','tools','public'])cpSync(join(root,name),join(dir,name),{recursive:true});
  const base=JSON.parse(readFileSync(join(dir,'wrangler.jsonc'),'utf8'));const broken=structuredClone(base);
  delete broken.main;delete broken.compatibility_date;delete broken.assets.binding;delete broken.assets.html_handling;broken.assets.run_worker_first=['/','/api/*'];
  broken.d1_databases[0].database_id=uuid;Object.assign(broken.vars,{LOCAL_PREVIEW:'off',SYNTHETIC_TEST:'on'});
  if(backend==='r2')broken.r2_buckets=[{binding:'FILES',bucket_name:'my-verified-files'}];
  writeFileSync(join(dir,'wrangler.manual.jsonc'),JSON.stringify(broken));
  const old={...broken,main:'src/worker.mjs',compatibility_date:'2025-05-01',migrations:[{tag:'existing-chat-test',new_sqlite_classes:['ChatChannel']}]};
  writeFileSync(join(dir,'wrangler.manual.jsonc.before-b2'),JSON.stringify(old));
  const fake=join(dir,'node_modules','wrangler','bin');mkdirSync(fake,{recursive:true});
  writeFileSync(join(fake,'wrangler.js'),`const fs=require('node:fs');const a=process.argv.slice(2);let out;
if(a[0]==='d1'&&a[1]==='list')out=[{name:${JSON.stringify(NAME)},uuid:${JSON.stringify(uuid)}}];
else if(a[0]==='d1'&&a[1]==='execute'){const sql=a[a.indexOf('--command')+1];let rows;if(sql.includes("name IN ('employees'"))rows=['employees','accounts','app_meta','import_runs'].map(name=>({name}));else if(sql.includes('bad_employees'))rows=[{marker:'manual-v1',bad_employees:0,bad_accounts:0,imported:0,employees:6,accounts:6}];else if(sql.includes('sqlite_master'))rows=[{name:'storage_objects'}];else if(sql.includes('storage_backend'))rows=[{backend:${JSON.stringify(backend==='r2'?'r2:my-verified-files':'b2-native-v1')},objects:3}];else if(sql.includes('manual_synthetic_test'))rows=[{value:'manual-v1'}];else throw Error(sql);out=[{success:true,results:rows}];}
else if(${backend==='r2'}&&a.slice(0,4).join(' ')==='r2 bucket info my-verified-files')out={};
else if(${backend==='b2'}&&a[0]==='secret'&&a[1]==='list')out=[{name:'B2_KEY_ID'},{name:'B2_APPLICATION_KEY'}];
else if(a[0]==='deploy'&&a.includes('--dry-run')){const c=JSON.parse(fs.readFileSync(a[a.indexOf('--config')+1],'utf8'));if(c.main!=='src/worker.mjs'||c.assets.binding!=='ASSETS'||c.assets.html_handling!=='none'||!['/','/index.html','/preview','/preview.html','/api/*'].every(x=>c.assets.run_worker_first.includes(x))||c.compatibility_date!=='2025-05-01'||c.d1_databases[0].database_id!==${JSON.stringify(uuid)}||c.migrations[0].tag!=='existing-chat-test'||(${backend==='r2'}?(c.r2_buckets?.[0]?.bucket_name!=='my-verified-files'||!!c.vars.B2_BACKEND):c.vars.B2_BACKEND!=='native'))throw Error('bad generated config');fs.writeFileSync('mock-dryrun-verified','yes');process.exit(7);}
else throw Error('Unexpected command '+a.join(' '));console.log(JSON.stringify(out));`);
  const result=spawnSync(process.execPath,['tools/test-environment.mjs','deploy'],{cwd:dir,encoding:'utf8'});
  assert.equal(result.status,1,result.stdout+result.stderr);assert.equal(readFileSync(join(dir,'mock-dryrun-verified'),'utf8'),'yes');
  assert.match(result.stderr,/Wrangler failed: deploy --dry-run/);assert.deepEqual(JSON.parse(readFileSync(join(dir,'wrangler.manual.jsonc.before-update07-repair'),'utf8')),broken);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
