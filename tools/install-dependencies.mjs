// Local setup only. Never contacts Cloudflare or changes a database.
import {existsSync, readFileSync, writeFileSync, copyFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve, dirname} from 'node:path';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
process.chdir(root);
const template=JSON.parse(readFileSync('tools/package.template.json','utf8'));
const required={...template.dependencies,...template.devDependencies};
const require=createRequire(resolve('package.json'));
const lock=()=>existsSync('package-lock.json')?JSON.parse(readFileSync('package-lock.json','utf8')):null;
function missing(){return Object.keys(required).filter(name=>{
  try{
    if(name==='wrangler'&&!existsSync('node_modules/wrangler/bin/wrangler.js'))return true;
    const local=JSON.parse(readFileSync('node_modules/'+name+'/package.json','utf8'));
    const expected=lock()?.packages?.['node_modules/'+name]?.version;
    if(expected&&local.version!==expected)return true;
    if(name!=='wrangler')require.resolve(name);
    return false;
  }catch{return true;}
});}
function npm(args){
  // All args below are fixed strings, not user input.
  const r=process.platform==='win32'
    ?spawnSync('cmd.exe',['/d','/s','/c','npm',...args],{stdio:'inherit'})
    :spawnSync('npm',args,{stdio:'inherit'});
  if(r.error||r.status!==0)throw Error('npm '+args[0]+' failed. Existing configuration and cloud data were not changed.');
}
try{
  const [major,minor]=process.versions.node.split('.').map(Number);
  if(major<22||(major===22&&minor<13))throw Error('Install Node.js 22.13 or newer.');
  let generated=false;
  if(!existsSync('package.json')){
    if(existsSync('package-lock.json'))throw Error('Original package.json is missing but its lock file exists. Restore the original manifest, or install in a separate folder.');
    copyFileSync('tools/package.template.json','package.json',1);generated=true;
    console.log('[setup] Created package.json from the included dependency template.');
  }
  const manifest=JSON.parse(readFileSync('package.json','utf8'));
  const declared={...manifest.dependencies,...manifest.devDependencies,...manifest.optionalDependencies};
  const undeclared=Object.keys(required).filter(n=>!declared[n]);
  if(undeclared.length){
    // Do not silently rewrite an existing manifest/lock. An older package may have
    // unrelated scripts, version constraints or a lock from the user's machine.
    throw Error('Original package.json does not declare: '+undeclared.join(', ')+'. Preserve it; install in a separate folder using the supplied template.');
  }
  if(!generated&&!missing().length){console.log('[setup] Existing dependencies found; no reinstall.');}
  else{
    npm(existsSync('package-lock.json')?['ci','--no-audit','--no-fund','--include=dev']:['install','--no-audit','--no-fund','--include=dev']);
    const absent=missing();if(absent.length)throw Error('Missing dependencies after npm: '+absent.join(', '));
  }
  console.log('[setup] Dependencies ready.');
}catch(e){console.error('[setup] '+e.message);process.exitCode=1;}
