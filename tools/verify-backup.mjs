import {createInterface} from 'node:readline/promises';
import {existsSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {verifyBackup,verifyFiles} from './backup-workspace.mjs';
const rl=createInterface({input:process.stdin,output:process.stdout});
try{
 console.log('Verify only backups created by your own CACTUS tools. No Cloudflare access or modification.');
 const input=(await rl.question('Path to SQL file (with .manifest.json next to it): ')).trim().replace(/^"|"$/g,'');
 if(!input)throw Error('No backup selected.');
 const sql=resolve(input);mkdirSync('private-data',{recursive:true});
 const target=join('private-data','recovery-drill-'+randomUUID()+'.sqlite');
 const data=await verifyBackup(sql,{target});
 console.log('Local recovery verified: schema '+data.schema+', '+data.counts.employees+' employees, '+data.counts.accounts+' accounts.');
 console.log('Recovered private SQLite file: '+target+' (never publish or share).');
 if(existsSync(sql+'.files')){const result=await verifyFiles(sql,sql+'.files');console.log('Files verified: '+result.files);}else console.log('Database only: no attachment backup next to SQL.');
}catch(e){console.error('Recovery verification failed: '+e.message);process.exitCode=1;}finally{rl.close();}
