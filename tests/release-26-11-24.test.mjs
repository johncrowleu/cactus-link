import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync,existsSync} from 'node:fs';
import {reportWorkbook} from '../public/report-workbook.mjs';
import {openInventoryWorkbook} from '../public/inventory-import.mjs';
import {countWorkbookSheets,readCountWorkbook} from '../public/revision-worksheet.mjs';
import {filesBinding,readOnlyR2,newFilesBucket} from '../tools/workspace-storage.mjs';
import {normalizeMotivation} from '../src/domain/payroll.mjs';

const form={id:'s1',slot:'first',ruleset:3,version:4,items:[{id:'A',name:'Чай',address:'1'},{id:'B',name:'Сахар'}]};
const read=(sheets,context=form)=>readCountWorkbook(openInventoryWorkbook(reportWorkbook(sheets)),context);
test('Count sheet round trip preserves blanks, zero, sorted rows and exact fractional counts',()=>{
 const sheets=countWorkbookSheets(form,{A:0,B:''});
 const [head,...rows]=sheets[0][1];sheets[0][1]=[head,...rows.reverse()];
 assert.deepEqual(Object.fromEntries(read(sheets)),{A:'0',B:''});
 rows[0][4]='1,25 × 2';assert.equal(read(sheets).get('B'),'1,25 × 2');
 for(const diff of [{id:'s2'},{slot:'second'},{version:5},{ruleset:2}])assert.throws(()=>read(sheets,{...form,...diff}));
 rows[0][4]='1/0';assert.throws(()=>read(sheets));
 rows[0][4]='';rows[0][5]='A';assert.throws(()=>read(sheets));
 sheets[0][1]=[head,rows[1]];assert.throws(()=>read(sheets));
});
test('The R2 backup reader uses the configured bucket and removes its temporary copy',async()=>{
 const cfg={r2_buckets:[{binding:'FILES',bucket_name:newFilesBucket}]};
 assert.equal(filesBinding({vars:{B2_BACKEND:'native'}}),null);
 assert.throws(()=>filesBinding({...cfg,vars:{B2_BACKEND:'native'}}));
 const id='obj_'+crypto.randomUUID();let path;
 const reader=readOnlyR2(cfg,args=>{
   assert.deepEqual(args.slice(0,5),['r2','object','get',newFilesBucket+'/'+id,'--remote']);
   path=args[args.indexOf('--file')+1];writeFileSync(path,'sample');
 },'wrangler.manual.jsonc');
 const obj=await reader.get(id);assert.equal(await new Response(obj.body).text(),'sample');
 assert.equal(obj.size,6);assert.ok(!existsSync(path));await assert.rejects(reader.get('unknown'));
});
test('Two payroll rules cannot silently address the same normalized fact',()=>{
 const rule={name:'Сборка строк',unit:'стр.',mode:'unit',target:1,bonus:1,cap:100};
 assert.throws(()=>normalizeMotivation({mode:'fixed',base:0,metrics:[rule,{...rule,name:'Сборка  строк'}]}),/уникальн/);
});
