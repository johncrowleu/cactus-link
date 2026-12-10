import {test} from 'node:test';
import assert from 'node:assert/strict';
import {revisionDraftStore,draftAsPayload,recoverAutomatically} from '../public/revision-drafts.mjs';
import {revisionExportAudit} from '../public/revision-export.mjs';
import {nativeFinal,checkTargets,extraKey} from '../src/domain/revision-count.mjs';
import {draftToken} from '../src/domain/revision-draft.mjs';

class MemoryStorage {
  data=new Map();
  get length(){return this.data.size;}
  key(i){return [...this.data.keys()][i]??null;}
  getItem(k){return this.data.get(k)??null;}
  setItem(k,v){this.data.set(k,v);}
  removeItem(k){this.data.delete(k);}
}
const values=(raw='1')=>({version:7,counts:{a:raw},extras:[{name:' X ',variant:' S ',address:' А-1 ',qty:' 0,5 '}]});
test('Separate local editors, other users isolated, no deletion of a newer local write',()=>{
 const disk=new MemoryStorage(),a=revisionDraftStore('user-a:s:first',[disk],'tab-a'),b=revisionDraftStore('user-a:s:first',[disk],'tab-b');
 assert.equal(a.write({token:null,data:values('1')}),'durable');b.write({token:null,data:values('2')});
 const records=a.list();assert.equal(records.length,2);
 const own=records.find(x=>x.key.endsWith('tab-a')),other=records.find(x=>x.key.endsWith('tab-b'));
 a.adopt(other);b.write({token:null,data:values('3')});a.clear();
 assert.equal(a.list().length,1);assert.equal(a.list()[0].value.data.counts.a,'3');
 assert.equal(revisionDraftStore('user-b:s:first',[disk],'tab-a').list().length,0);
 assert.ok(own);
});
test('Recovery distinguishes a changed server baseline, address metadata, lost response and changed assignment',()=>{
 const data=values(),payload=draftAsPayload(data,true);
 assert.equal(payload.extras[0].address,'А-1');assert.equal(payload.extras[0].raw,'0,5');
 const form={version:7,addressEnabled:true,draft:payload,draftToken:'new'};
 assert.equal(recoverAutomatically({token:'old',data},form),true);
 assert.equal(recoverAutomatically({token:'old',data:values('4'),sent:data},form),true);
 assert.equal(recoverAutomatically({token:'old',data:values('4')},form),false);
 assert.equal(recoverAutomatically({token:'new',data:values('4')},{...form,version:8}),false);
});
test('Fallback to session storage and explicit failure, not a false saved message',()=>{
 const blocked=new MemoryStorage();blocked.setItem=()=>{throw Error('quota');};const session=new MemoryStorage();
 const store=revisionDraftStore('a',[blocked,session],'tab');assert.equal(store.write({data:values()}),'session');assert.equal(store.list().length,1);
 assert.equal(revisionDraftStore('a',[blocked],'tab').write({data:values()}),'unavailable');
});
test('Tokens are stable and differ for changed contents',async()=>{
 assert.equal(await draftToken(null),null);assert.equal(await draftToken('abc'),await draftToken('abc'));assert.notEqual(await draftToken('abc'),await draftToken('aBc'));
});
const one={section_id:'s',item_key:'a',expected:1250,first:1000,second:1000,checked:1250,arbitration:null,fact:1250,difference:0};
const two={...one,item_key:'b',expected:1000,first:1250,checked:1250,arbitration:1500,fact:1500,difference:500};
const three={...one,item_key:'c',expected:2000,first:1000,checked:1000,arbitration:750,fact:750,difference:-1250};
const metrics={positions:3,units:3500,plus_positions:1,plus_units:500,minus_positions:1,minus_units:1250};
test('Export audit compares exact quantities and counts across all pages',()=>{
 const audit=revisionExportAudit();for(const row of [one,two,three])audit.add(row);assert.equal(audit.verify(metrics),3);
 for(const k of Object.keys(metrics))assert.throws(()=>audit.verify({...metrics,[k]:metrics[k]+1}),/Контрольные суммы/);
});
test('Export audit rejects duplicate identities, missing identifiers, false fact, fractional milliunits',()=>{
 const audit=revisionExportAudit();audit.add(one);assert.throws(()=>audit.add(one),/повторяющаяся/);
 for(const row of [{...two,item_key:''},{...two,fact:1501},{...two,difference:499},{...two,first:NaN,checked:null,arbitration:null},{...two,fact:1500.1}])assert.throws(()=>revisionExportAudit().add(row));
});
test('Zero is a real arbitration result; negative accounting and extras with decimal counts remain exact',()=>{
 const p={id:'p',name:'Товар',variant:'',address:'А-1',expected:-125},x={name:'Дополнительный',variant:'',address:'А-2',total:500};
 const rounds={first:{counts:{p:{total:125}},extras:[x]},second:{counts:{p:{total:250}},extras:[]},check:{counts:{p:{total:125},[extraKey(x)]:{total:500}},extras:[]},arb:{counts:{p:{total:0},[extraKey(x)]:{total:0}},extras:[]}};
 assert.equal(checkTargets([p],rounds,'arb',3).length,2);
 assert.deepEqual(nativeFinal([p],rounds).map(x=>[x[3],x[8]]),[[-125,0],[0,0]]);
});

test('Final workbook round-trips exact decimal counts, zeros, differences and Cyrillic addresses through the embedded Excel parser',async()=>{
 const {reportWorkbook}=await import('../public/report-workbook.mjs');
 const {openInventoryWorkbook}=await import('../public/inventory-import.mjs');
 const headers=['Участок','Адрес','Учёт','Первый','Второй','Проверка','Арбитраж','Факт','Разница'];
 const records=[one,two,three];const audit=revisionExportAudit();records.forEach(audit.add);audit.verify(metrics);
 const rows=[headers,...records.map((x,i)=>[i+1,'А-'+(i+1),...['expected','first','second','checked','arbitration','fact','difference'].map(k=>x[k]==null?'':x[k]/1000)])];
 const bytes=reportWorkbook([['Позиции 1',rows],['Итоги',[['Количество',metrics.positions],['Факт',metrics.units/1000]]]]);
 const book=openInventoryWorkbook(bytes),sheet=book.Sheets['Позиции 1']['!data'];
 assert.equal(sheet.length,4);assert.equal(sheet[1][1].v,'А-1');
 for(let i=1;i<rows.length;i++)for(let j=2;j<9;j++)if(rows[i][j]!==''){assert.equal(sheet[i][j].t,'n');assert.equal(sheet[i][j].v,rows[i][j]);}
 assert.equal(book.Sheets['Итоги']['!data'][1][1].v,3.5);
});
