// Parse and link the browser entry without running the application or network calls.
// Invoked with --experimental-vm-modules by the build and regression test.
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve,relative,isAbsolute} from 'node:path';
const root=resolve(process.argv[2]||fileURLToPath(new URL('../public/',import.meta.url))); 
const modules=new Map();
function load(url){
 const id=url.href;
 if(modules.has(id))return modules.get(id);
 const path=fileURLToPath(url),rel=relative(root,path);
 if(rel.startsWith('..')||isAbsolute(rel))throw Error('Browser module outside public: '+path);
 const m=new vm.SourceTextModule(readFileSync(path,'utf8'),{identifier:id});
 modules.set(id,m);return m;
}
const entry=load(pathToFileURL(resolve(root,'app.mjs')));
await entry.link((specifier,from)=>{
 if(specifier.startsWith('/'))return load(new URL('.'+specifier,pathToFileURL(root+'/')));
 if(!specifier.startsWith('./')&&!specifier.startsWith('../'))throw Error('Unexpected bare browser import: '+specifier+' in '+from.identifier);
 return load(new URL(specifier,from.identifier));
});
console.log('[assets] Browser ESM graph parsed and linked: '+modules.size+' modules.');
