import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

export const newFilesBucket='cactus-link-v24-manual-test-files';

// An existing binding identifies the user's bucket. Never replace it with the default.
export function filesBinding(cfg){
 const buckets=cfg.r2_buckets;
 if(!buckets?.length)return null;
 const binding=buckets[0];
 if(buckets.length!==1||binding.binding!=='FILES'||!/^[-a-z0-9]{3,63}$/.test(binding.bucket_name)
    ||binding.bucket_name==='cactus-link-v24-backups'||cfg.vars?.B2_BACKEND)
   throw Error('Ambiguous attachment storage. Verify the existing FILES binding and backend before updating.');
 return binding;
}

export function readOnlyR2(cfg,run,configPath){
 const binding=filesBinding(cfg);
 if(!binding)throw Error('Missing R2 FILES binding.');
 return {async get(id){
   if(!/^obj_[a-f0-9-]{36}$/.test(id))throw Error('Invalid attachment ID.');
   const dir=mkdtempSync(join(tmpdir(),'cactus-object-')),file=join(dir,'attachment');
   try{
     run(['r2','object','get',binding.bucket_name+'/'+id,'--remote','--file',file,'--config',configPath],{capture:true});
     const size=statSync(file).size;
     if(size>50*1024*1024)throw Error('Attachment exceeds the supported limit.');
     return {size,body:new Response(readFileSync(file)).body};
   }finally{rmSync(dir,{recursive:true,force:true});}
 }};
}
