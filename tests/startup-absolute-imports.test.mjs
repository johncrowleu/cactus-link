import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {startupBuildOptions,lazyBrowserImports,verifyStartupGraph} from '../tools/build-browser-assets.mjs';
const expected=['/report-workbook.mjs','/inventory-import.mjs','/pdf-runtime-4.10.38/pdf.mjs'];
test('Browser-root Excel imports remain external and are available on disk',async()=>{
 assert.deepEqual(lazyBrowserImports,expected);
 assert.deepEqual(startupBuildOptions().external,expected);
 assert.equal(startupBuildOptions().bundle,true);
 for(const name of expected.slice(0,2))assert.ok((await readFile('public'+name)).length>0);
 assert.equal(JSON.parse(await readFile('tools/pdf-runtime/package.json','utf8')).dependencies['pdfjs-dist'],'4.10.38');
});
test('Startup graph accepts only known lazy imports and rejects eager or unknown dependencies',()=>{
 const meta=imports=>({outputs:{'public/app-fast.mjs':{imports}}});
 const lazy=expected.map(path=>({path,external:true,kind:'dynamic-import'}));
 assert.doesNotThrow(()=>verifyStartupGraph(meta(lazy)));
 assert.throws(()=>verifyStartupGraph(meta([...lazy,{path:'/unknown.mjs',external:true,kind:'dynamic-import'}])),/Unexpected/);
 assert.throws(()=>verifyStartupGraph(meta([{...lazy[0],kind:'import-statement'},lazy[1]])),/Unexpected/);
 assert.throws(()=>verifyStartupGraph(meta([lazy[0]])),/missing/);
});
test('Actual esbuild compiles entire startup graph with the lazy browser URLs',async t=>{
 let esbuild;try{esbuild=await import('esbuild');}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'){t.skip('esbuild is not installed');return;}throw e;}
 const result=await esbuild.build({...startupBuildOptions(),write:false,logLevel:'silent'});
 verifyStartupGraph(result.metafile);
 assert.ok(Object.keys(result.metafile.inputs).length>=15);
 assert.ok(result.outputFiles[0].text.includes('/report-workbook.mjs'));
 assert.ok(result.outputFiles[0].text.includes('/inventory-import.mjs'));
 assert.ok(result.outputFiles[0].text.includes('/pdf-runtime-4.10.38/pdf.mjs'));
});
