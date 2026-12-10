// Public synthetic data and public startup assets only. Never include private data.
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const BLOCK=8192;
export const sha=b=>createHash('sha256').update(b).digest('hex');
export function controlPayload(){return Buffer.concat(Array.from({length:2048},(_,i)=>createHash('sha256').update('CACTUS LINK network probe v1:'+i).digest()));}
export function splitPayload(bytes){return Array.from({length:Math.ceil(bytes.length/BLOCK)},(_,i)=>bytes.subarray(i*BLOCK,(i+1)*BLOCK));}
export async function buildNetworkProbe({includeApp=false}={}){
 const pub=resolve(root,'public'), dir=resolve(pub,'net-probe-42');
 const specs=[['control','Контрольные данные',controlPayload()],['css','Реальный CSS LINK (gzip)',gzipSync(await readFile(resolve(pub,'cactus-bundle.css')),{level:9})]];
 if(includeApp)specs.push(['app','Реальный JavaScript LINK (gzip)',gzipSync(await readFile(resolve(pub,'app-fast.mjs')),{level:9})]);
 const datasets=[];await rm(dir,{recursive:true,force:true});await mkdir(dir,{recursive:true});
 for(const [id,label,bytes] of specs){const hash=sha(bytes),base='/net-probe-42/'+id+'-'+hash.slice(0,16),out=resolve(pub,'.'+base);await mkdir(out,{recursive:true});await writeFile(resolve(out,'whole.bin'),bytes);for(const [i,b] of splitPayload(bytes).entries())await writeFile(resolve(out,i+'.bin'),b);datasets.push({id,label,size:bytes.length,sha:hash,base});}
 const html=(await readFile(resolve(root,'tools/network-probe-template.html'),'utf8')).replace('__DATASETS__',JSON.stringify(datasets));if(Buffer.byteLength(html)>8192)throw Error('Probe HTML exceeds 8 KiB: '+Buffer.byteLength(html));await writeFile(resolve(pub,'network-test.html'),html);console.log('[network probe]',datasets.map(d=>d.id+': '+d.size+' bytes / '+Math.ceil(d.size/BLOCK)+' blocks').join('; '));return datasets;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await buildNetworkProbe({includeApp:process.argv.includes('--app')});
