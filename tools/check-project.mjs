import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

function files(dir) {
  return readdirSync(dir,{withFileTypes:true}).flatMap(entry => {
    const path=join(dir,entry.name);
    return entry.isDirectory()?files(path):/\.(?:mjs|js)$/.test(path)?[path]:[];
  });
}
function check(args) {
  const result=spawnSync(process.execPath,args,{stdio:'inherit'});
  if(result.error)throw result.error;
  if(result.status!==0)process.exit(result.status??1);
}
for(const file of [...files('src'),...files('public'),...files('tools')])check(['--check',file]);
console.log('Syntax checked. Running regression suite (local only).');
check(['--test',...files('tests').filter(x=>x.endsWith('.test.mjs'))]);
