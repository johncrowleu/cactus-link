// Reuse verified browser bundle when neither its inputs nor outputs have changed.
// Any mismatch forces a real rebuild. Never suppress a build failure.
import {buildPdfRuntime} from './build-pdf-runtime.mjs';
import {buildNetworkProbe} from './build-network-probe.mjs';
import {buildSpaceControls} from './build-space-controls.mjs';
import {buildStyles} from './build-style-bundle.mjs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile,copyFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
process.chdir(root);
const manifest='tools/browser-assets.sha256.json';
const paths=['src/inventory-import.mjs','package-lock.json','package.json','public/inventory-import.mjs','public/licenses/SheetJS.txt'];
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
async function fingerprints(){return Object.fromEntries(await Promise.all(paths.map(async p=>[p,await sha(p)])));}

// CACTUS LINK 26.12.68: make the initial page load independent of dozens of
// simultaneous HTTP/1.1 module requests. Keep readable source modules in place,
// and bundle only the published browser entrypoint. Heavy XLSX helpers remain
// on-demand imports, outside the startup graph.
// Browser-root URLs are not filesystem paths. Keep only these two known lazy
// imports external; unexpected unresolved imports must still fail the build.
export const lazyBrowserImports=Object.freeze(['/report-workbook.mjs','/inventory-import.mjs','/pdf-runtime-4.10.38/pdf.mjs']);
export function startupBuildOptions(){return {
    entryPoints:['public/app.mjs'], outfile:'public/app-fast.mjs', bundle:true, splitting:false,
    format:'esm', platform:'browser', target:'es2022', minify:true,
    sourcemap:false, legalComments:'none', metafile:true, logLevel:'info',
    external:[...lazyBrowserImports]
};}
export function verifyStartupGraph(meta){
  const output=Object.entries(meta.outputs).find(([name])=>name.replaceAll('\\','/').endsWith('/app-fast.mjs'))?.[1];
  if(!output)throw Error('Startup output missing from esbuild metafile.');
  for(const item of output.imports){
    if(!item.external||item.kind!=='dynamic-import'||!lazyBrowserImports.includes(item.path))
      throw Error('Unexpected startup bundle dependency: '+item.path+' ('+item.kind+')');
  }
  for(const path of lazyBrowserImports){
    if(!output.imports.some(item=>item.path===path))throw Error('Lazy browser import missing: '+path);
  }
}
async function buildFastStart(){
  const {build}=await import('esbuild');
  for(const path of lazyBrowserImports)await readFile('public'+path);
  const result=await build(startupBuildOptions());
  verifyStartupGraph(result.metafile);
  const bundled=Object.keys(result.metafile.inputs).length;
  if(bundled<15)throw Error('Unexpectedly small startup bundle: '+bundled+' inputs.');
  // Only activate the optimized entry after the bundle was generated successfully.
  for(const htmlFile of ['public/index.html','public/preview.html']){
    const html=await readFile(htmlFile,'utf8');
    const revised=html.replace(/\/app(?:-fast)?\.mjs\?v=[^"']+/g,'/app-fast.mjs?v=26.12.68').replace(/\/cactus-bundle\.css\?v=[^"']+/g,'/cactus-bundle.css?v=26.12.68');
    if(!revised.includes('src="/app-fast.mjs?v=26.12.68"'))throw Error('Browser entry missing in '+htmlFile);
    if(revised!==html)await writeFile(htmlFile,revised);
  }
  console.log(`[assets] Optimized startup: ${bundled} source modules -> 1 browser request.`);
}

async function main(){
  await buildStyles();
  await buildSpaceControls();
  await buildPdfRuntime();
  await copyFile('src/domain/production-calendar.mjs','public/production-calendar.mjs');
  const check=spawnSync(process.execPath,['--experimental-vm-modules','tools/check-browser-graph.mjs'],{stdio:'inherit'});
  if(check.error||check.status!==0)throw Error('Browser source graph is invalid. Restore the full archive preserving directory paths.');
  await buildFastStart();
  await buildNetworkProbe({includeApp:true});
  if(!process.argv.includes('--force')){
    let old,actual;
    try {old=JSON.parse(await readFile(manifest,'utf8')); actual=await fingerprints();} catch(e) {console.log('[assets] Cache unavailable:',e.code||e.message);}
    if(old?.version===1&&actual&&paths.every(p=>old.files?.[p]===actual[p])){
      console.log('[assets] Excel bundle and license verified (SHA-256); already up to date.');
      return;
    }
  }
  console.log('[assets] Rebuilding Excel browser module with esbuild...');
  const {build}=await import('esbuild');
  await build({entryPoints:['src/inventory-import.mjs'],bundle:true,minify:true,legalComments:'eof',format:'esm',target:'es2022',outfile:'public/inventory-import.mjs',logLevel:'info'});
  await mkdir('public/licenses',{recursive:true});
  await copyFile('node_modules/xlsx/LICENSE','public/licenses/SheetJS.txt');
  await writeFile(manifest,JSON.stringify({version:1,files:await fingerprints()},null,2)+'\n');
  console.log('[assets] Build complete; checksums updated.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error('[assets] FAILED:',e);process.exitCode=1;});
