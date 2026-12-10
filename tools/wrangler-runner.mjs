import {spawnSync} from 'node:child_process';

// Only explicitly recognized, read-only commands may be retried.
export function isReadOnlyWrangler(args) {
 if(args[0]==='d1'&&args[1]==='list')return true;
 if(args[0]==='secret'&&args[1]==='list')return true;
 if(args[0]!=='d1'||args[1]!=='execute'||args.includes('--file'))return false;
 const i=args.indexOf('--command');
 const sql=i>=0?String(args[i+1]??'').trim():'';
 // Our internal SELECTs are single statements. No multiple statements or comments.
 return /^SELECT\s/i.test(sql)&&!/[;]/.test(sql)&&!/(?:--|\/\*)/.test(sql);
}
function describe(r){
 const fields=[];
 if(r.error)fields.push(`${r.error.code||r.error.name||'spawn error'}: ${r.error.message||'process could not start'}`);
 if(r.signal)fields.push(`signal=${r.signal}`);
 if(r.status!==null&&r.status!==undefined)fields.push(`exit=${r.status}`);
 // Do not print stdout: a successful partial JSON response can contain private data.
 const stderr=typeof r.stderr==='string'?r.stderr.trim():'';
 if(stderr)fields.push(stderr.slice(0,4000));
 return fields.join(' | ')||'No diagnostic output from child process.';
}
export function runWrangler(cli,args,{capture=false,quiet=false,launch=spawnSync,log=console.error,sleep=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms)}={}){
 const label=args.slice(0,3).join(' '),attempts=capture&&isReadOnlyWrangler(args)?3:1;
 for(let attempt=1;attempt<=attempts;attempt++){
  let r;
  try{r=launch(process.execPath,[cli,...args],{stdio:capture?['ignore','pipe','pipe']:'inherit',encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024,env:{...process.env,WRANGLER_SEND_METRICS:'false'}});}
  catch(error){r={error};}
  if(!r.error&&r.status===0)return r.stdout;
  const detail=describe(r);
  if(attempt<attempts){if(!quiet)log(`[Wrangler] ${label}: read attempt ${attempt}/${attempts} failed: ${detail}. Retrying read only.`);sleep(attempt*500);continue;}
  if(!quiet)log(`[Wrangler] ${label}: ${detail}`);
  throw Error(`Wrangler failed: ${label}. ${detail}${attempts>1?' (read attempts: '+attempts+')':''}`);
 }
}
