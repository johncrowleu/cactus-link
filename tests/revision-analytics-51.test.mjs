import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {once} from 'node:events';import {createInterface} from 'node:readline';import {priceCents,priceKey,money} from '../src/revision-analytics.mjs';import {chartMarkup} from '../public/views/revision-analytics.mjs';
async function fixture(t){const child=spawn(process.execPath,['tests/launch-http-fixture.mjs'],{stdio:['ignore','pipe','pipe']});let errors='';child.stderr.on('data',b=>errors+=b);t.after(()=>child.kill());const rl=createInterface({input:child.stdout});const line=await Promise.race([once(rl,'line').then(([l])=>l),once(child,'exit').then(()=>{throw Error(errors);})]);rl.close();const {origin,password}=JSON.parse(line);const call=async(path,cookie,data)=>{const r=await fetch(origin+'/api'+path,{method:data===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data)});return {status:r.status,result:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};};const login=async name=>{const r=await call('/login',null,{email:name,password});assert.equal(r.status,200);return r.cookie;};const good=async(...args)=>{const r=await call(...args);assert.ok(r.status<300,args[0]+' '+JSON.stringify(r.result)+' '+errors);return r.result;};return {call,login,good};}
test('Money math: blank vs zero, decimal and normalized product',()=>{assert.equal(priceCents(''),null);assert.equal(priceCents('0'),0);assert.equal(priceCents('1 234,56'),123456);assert.equal(money(1250,101),126n);assert.equal(priceKey('  ТОВАР ','Синий'),priceKey('товар','синий'));assert.throws(()=>priceCents('-1'));assert.throws(()=>priceCents('1.234'));});
test('Chart values have semantic labels, visible lines and interaction points',()=>{const x=chartMarkup([{label:'2026-11',plus:100,minus:400}],s=>s,'₽');assert.match(x,/raReveal/);assert.match(x,/ra-line ra-plot-plus/);assert.match(x,/data-chart-index="0"/);assert.match(x,/2026-11/);});
test('HTTP: price snapshot, edits after submission, new sheet, role permission, staff errors, close lock, period',async t=>{const {good,call,login}=await fixture(t),owner=await login('owner'),picker=await login('picker'),operator=await login('operator'),checker=await login('controller'),users={'demo-v24-picker':picker,'demo-v24-operator':operator};const {id}=await good('/revisions/native',owner,{title:'Финансовая ревизия',warehouse:'Учебный склад'}),base='/revisions/'+id,p=base+'/prep',prices=base+'/prices',stock=base+'/stock-edit';const {id:w}=await good(p+'/warehouse',owner,{name:'Склад'});await good(p+'/rows',owner,{warehouse:w,version:(await good(p,owner)).version,rows:[{no:1,name:'Товар А',variant:'Синий',expected:'5'},{no:2,name:'Товар Б',expected:'2'}]});let d=await good(prices,owner);assert.equal(d.rows.length,2);const a=await good(prices,owner,{action:'type',name:'Закупочная',version:d.version});const b=await good(prices,owner,{action:'type',name:'Оптовая',version:a.version});assert.equal((await call(prices,picker,{action:'type',name:'Запрещено',version:b.version})).status,404);assert.equal((await call(prices,owner,{action:'type',name:'  закупочная ',version:b.version})).status,409);await good(prices,owner,{action:'rows',version:b.version,rows:[{name:'товар а',variant:'синий',values:{[a.id]:'100.50',[b.id]:'150'}},{name:'Товар Б',variant:'',values:{[a.id]:'0',[b.id]:''}},{name:'Товар В',variant:'',values:{[a.id]:'10',[b.id]:'20'}}]});d=await good(prices,owner);assert.equal(d.total,3);assert.equal(d.rows.find(x=>x.name.toLowerCase()==='товар а').values[a.id],10050);let prep=await good(p,owner);await good(p+'/begin',owner,{roster:['demo-v24-owner','demo-v24-picker','demo-v24-operator','demo-v24-controller'],participantRoles:{'demo-v24-owner':'leader','demo-v24-controller':'checker'},version:prep.version});await good(p+'/generate',owner,{});let s=await good(stock,owner),row=s.rows.find(x=>x.name==='Товар Б');await good(stock,owner,{action:'edit',id:row.id,sectionVersion:row.version,version:s.version,name:row.name,variant:row.variant,expected:'3'});s=await good(stock,owner);assert.equal(s.rows.find(x=>x.name==='Товар Б').effective,3000);await good(base+'/start',owner,{});let detail=await good(base,owner),section=detail.sections[0],path='/sections/'+section.id;const payload=(slot,f,fn)=>({slot,version:f.version,draftToken:f.draftToken,counts:Object.fromEntries(f.items.map(x=>[x.id,fn(x)])),extras:[]});let f=await good(path,users[section.worker_1]);await good(path+'/submit',users[section.worker_1],payload('first',f,x=>x.name==='Товар А'?4:3));s=await good(stock,owner);row=s.rows.find(x=>x.name==='Товар А');assert.equal(row.locked,1);assert.equal((await call(stock,owner,{action:'edit',id:row.id,sectionVersion:row.version,version:s.version,name:'Не тот товар',variant:row.variant,expected:'6'})).status,409);const amended=await good(stock,owner,{action:'edit',id:row.id,sectionVersion:row.version,version:s.version,name:row.name,variant:row.variant,expected:'6'});assert(amended.amendment);s=await good(stock,owner);row=s.rows.find(x=>x.name==='Товар А');assert.equal(row.expected,5000);assert.equal(row.effective,6000);f=await good(path,users[section.worker_2]);await good(path+'/submit',users[section.worker_2],payload('second',f,x=>x.name==='Товар А'?3:3));f=await good(path,checker);await good(path+'/submit',checker,payload('check',f,()=>4));f=await good(path,checker);await good(path+'/submit',checker,payload('arb',f,()=>4));s=await good(stock,owner);const add=await good(stock,owner,{action:'add',version:s.version,name:'Товар В',variant:'',expected:'1',group:w,first:'demo-v24-picker',second:'demo-v24-operator'});const added='/sections/'+add.section;f=await good(added,picker);await good(added+'/submit',picker,payload('first',f,()=>1));f=await good(added,operator);await good(added+'/submit',operator,payload('second',f,()=>1));assert.equal((await good(base+'/native-integrity',owner)).ok,true);assert.equal((await good(base+'/native-results',owner)).rows.find(x=>x.name==='Товар А').difference,-2000);assert.equal((await good(base+'/native-stats',owner)).metrics.minus_units,2000);await good(base+'/close',owner,{});d=await good(prices,owner);assert.equal(d.editable,false);assert.equal((await call(prices,owner,{action:'rows',version:d.version,rows:[]})).status,409);s=await good(stock,owner);assert.equal(s.editable,false);assert.equal((await call(stock,owner,{action:'edit',version:s.version})).status,409);const query='/revisions/analytics?from=2020-01-01&to=2099-12-31&revision='+id;const report=await good(query,owner);assert.equal(report.revisions.length,1);assert.equal(report.totals.positions,3);assert.equal(report.totals.minus,2000);assert.equal(report.financial.find(x=>x.name==='Закупочная').minus,'20100');assert.equal(report.financial.find(x=>x.name==='Оптовая').minus,'30000');assert.equal(report.details[0].expected,6000);assert.equal(report.details[0].original,5000);const staff=await good(query+'&detail=staff',owner);assert.equal(staff.detailTotal,1);assert.equal(staff.details[0].employee,section.worker_2);assert.equal(staff.details[0].error,-1000);assert.equal(staff.details[0].prices['закупочная'],'10050');assert.equal((await good(query,picker)).revisions.length,0);assert.equal((await good(query+'&prices=закупочная',owner)).financial.length,1);assert.equal((await good('/revisions/analytics?from=2020-01-01&to=2020-01-02',owner)).revisions.length,0);});

test('Global catalogue, active analytics and found report use shared and local prices correctly',async t=>{
 const {good,call,login}=await fixture(t),owner=await login('owner'),picker=await login('picker'),operator=await login('operator'),checker=await login('controller');
 const users={'demo-v24-owner':owner,'demo-v24-picker':picker,'demo-v24-operator':operator,'demo-v24-controller':checker};
 const create=async(title,rows)=>{
  const {id}=await good('/revisions/native',owner,{title,warehouse:'Учебный склад'}),base='/revisions/'+id,prep=base+'/prep';
  const {id:warehouse}=await good(prep+'/warehouse',owner,{name:'Склад'});
  await good(prep+'/rows',owner,{warehouse,version:(await good(prep,owner)).version,rows});
  return {id,base,prep,prices:base+'/prices'};
 };
 const first=await create('Источник общих цен',[{no:1,name:'Товар А',variant:'Синий',expected:'5'}]);
 let data=await good(first.prices,owner);
 const type=await good(first.prices,owner,{action:'type',name:'Закупочная',version:data.version});
 await good(first.prices,owner,{action:'rows',version:type.version,rows:[
  {name:'Товар А',variant:'Синий',values:{[type.id]:'100.50'}},
  {name:'Товар вне текущего просчёта',variant:'XL',values:{[type.id]:'10'}},
  {name:'Найденный товар',variant:'',values:{[type.id]:'100.50'}}
 ]});
 const second=await create('Наследник общих цен',[{no:1,name:'Товар А',variant:'Синий',expected:'5'}]);
 data=await good(second.prices,owner);
 const secondType=await good(second.prices,owner,{action:'type',name:' закупочная ',version:data.version});
 data=await good(second.prices,owner);
 assert.equal(data.rows.find(x=>x.name==='Товар А').values[secondType.id],10050,'global price is visible in another revision');
 assert.equal(data.rows.find(x=>x.name==='Товар вне текущего просчёта').values[secondType.id],1000,'catalogue contains a product outside the current count');
 let prep=await good(second.prep,owner);
 await good(second.prep+'/begin',owner,{roster:Object.keys(users),participantRoles:{'demo-v24-owner':'leader','demo-v24-controller':'checker'},version:prep.version});
 await good(second.prep+'/generate',owner,{});
 await good(second.base+'/start',owner,{});
 const detail=await good(second.base,owner),section=detail.sections[0],sectionPath='/sections/'+section.id;
 const form=await good(sectionPath,users[section.worker_1]);
 await good(sectionPath+'/submit',users[section.worker_1],{slot:'first',version:form.version,draftToken:form.draftToken,counts:Object.fromEntries(form.items.map(x=>[x.id,'5'])),extras:[{name:'Найденный товар',variant:'',qty:'2'}]});
 let found=await good(second.base+'/found',owner);
 assert.equal(found.priceTypeName,'закупочная');
 assert.equal(found.rows[0].cents,10050);
 assert.equal(found.rows[0].amount,'20100');
 assert.equal(found.amount,'20100');
 const analytics=await good('/revisions/analytics?from=2020-01-01&to=2099-12-31&revision='+second.id,owner);
 assert.equal(analytics.available.find(x=>x.id===second.id)?.state,'active',JSON.stringify({available:analytics.available,revisions:analytics.revisions,second:second.id}));
 assert.equal(analytics.revisions.length,1);
 assert.equal(analytics.revisions[0].id,second.id);
 data=await good(second.prices,owner);
 const saved=await good(second.prices,owner,{action:'rows',version:data.version,rows:[{name:'Найденный товар',variant:'',values:{[secondType.id]:'200'}}]});
 assert.ok(saved.version>data.version);
 found=await good(second.base+'/found?priceType='+encodeURIComponent('закупочная'),owner);
 assert.equal(found.rows[0].cents,20000,'revision-local price wins over the shared price');
 assert.equal(found.rows[0].amount,'40000');
 data=await good(first.prices,owner);
 assert.equal(data.rows.find(x=>x.name==='Найденный товар').values[type.id],10050,'another revision does not overwrite the local snapshot');
 data=await good(second.prices,owner);
 await good(second.prices,owner,{action:'rows',version:data.version,rows:[{name:'Найденный товар',variant:'',values:{[secondType.id]:''}}]});
 found=await good(second.base+'/found',owner);
 assert.equal(found.rows[0].cents,null);
 assert.equal(found.rows[0].amount,null);
 assert.equal((await call(second.base+'/found',picker)).status,403);
});
