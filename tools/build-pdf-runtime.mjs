import {readFile,copyFile,mkdir,readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const version='4.10.38',prefix=resolve('tools/pdf-runtime'),source=resolve(prefix,'node_modules/pdfjs-dist'),dest=resolve('public/pdf-runtime-'+version);
async function ready(){try{return JSON.parse(await readFile(resolve(source,'package.json'),'utf8')).version===version;}catch{return false;}}
async function copyTree(from,to){
 await mkdir(to,{recursive:true});
 for(const entry of await readdir(from,{withFileTypes:true})){
  const source=resolve(from,entry.name),target=resolve(to,entry.name);
  if(entry.isDirectory())await copyTree(source,target);
  else if(entry.isFile())await copyFile(source,target);
 }
}
export async function buildPdfRuntime(){
 if(!await ready()){
  const args=['install','--prefix','tools/pdf-runtime','--ignore-scripts','--omit=optional','--no-audit','--no-fund','--no-package-lock'];
  const r=process.platform==='win32'?spawnSync('cmd.exe',['/d','/s','/c','npm',...args],{stdio:'inherit'}):spawnSync('npm',args,{stdio:'inherit'});
  if(r.error||r.status!==0||!await ready())throw Error('PDF.js '+version+' installation failed. Check npm connection; deployment stopped.');
 }
 await mkdir(dest,{recursive:true});
 for(const f of ['pdf.mjs','pdf.worker.mjs'])await copyFile(resolve(source,'build',f),resolve(dest,f));
 for(const d of ['cmaps','standard_fonts'])await copyTree(resolve(source,d),resolve(dest,d));
 await copyFile(resolve(source,'LICENSE'),resolve(dest,'LICENSE'));
 console.log('[assets] PDF.js '+version+' prepared (lazy, same-origin).');
}
