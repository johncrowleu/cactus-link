import test from 'node:test';import assert from 'node:assert/strict';
import {analyzeMotivation,validateDraft,MODEL,motivationAIRoute,MAX_PDF} from '../src/motivation-ai.mjs';
import {calculatePay} from '../src/domain/payroll.mjs';
const text='Фиксированный оклад 40000 рублей независимо от отработанного времени. Сборка: 5 рублей за заказ. Качество: от 90 до 100% премия 3000 рублей.';
const raw={base:{mode:'fixed',base:40000,source:'Фиксированный оклад 40000 рублей независимо от отработанного времени.'},metrics:[{name:'Сборка',unit:'заказ',mode:'unit',bonus:5,source:'Сборка: 5 рублей за заказ.'},{name:'Качество',unit:'%',mode:'range',tiers:[{min:90,max:100,bonus:3000}],source:'Качество: от 90 до 100% премия 3000 рублей.'}],warnings:[]};
const ai={async toMarkdown(files){assert.equal(files[0].blob.type,'application/pdf');assert.equal(await files[0].blob.text(),'%PDF-1.7 test');return [{format:'markdown',data:text}];},async run(model,opts){assert.equal(model,MODEL);assert.equal(opts.response_format.type,'json_object');assert.equal(JSON.parse(opts.messages[1].content).document,text);return {response:JSON.stringify(raw)};}};
test('PDF -> conversion -> structured draft -> existing payroll calculator (AI mocked)',async()=>{const d=await analyzeMotivation({kind:'pdf',pdf:btoa('%PDF-1.7 test')},ai);assert.equal(d.config.baseCents,4000000);assert.equal(d.config.metrics[0].bonusCents,500);assert.equal(d.config.metrics[1].tiers[0].bonusCents,300000);assert.equal(d.evidence.length,3);assert.equal(d.warnings.length,1);assert.match(d.warnings[0],/Должность/);assert.equal(calculatePay(d.config,0,{actual:[100,95]}).gross,4350000);});
test('bad quote, overlapping ranges, duplicates and unsupported quarterly rules do not enter draft',()=>{const d=validateDraft({...raw,base:{...raw.base,source:'not in source'},metrics:[raw.metrics[0],raw.metrics[0],{...raw.metrics[1],tiers:[{min:0,max:100,bonus:1},{min:90,max:100,bonus:2}]},{...raw.metrics[0],name:'Квартал',period:'quarter'},{...raw.metrics[0],name:'Нет цитаты',source:'invented'}]},text);assert.equal(d.baseKnown,false);assert.equal(d.config.metrics.length,1);assert.equal(d.warnings.length,5);});
test('partial, invalid, oversized and empty documents fail safely',async()=>{await assert.rejects(analyzeMotivation({kind:'pdf',pdf:btoa('not pdf')},ai),e=>e.status===422);await assert.rejects(analyzeMotivation({kind:'text',text:'short'},ai),e=>e.status===422);await assert.rejects(analyzeMotivation({kind:'text',text:'a'.repeat(24001)},ai),e=>e.status===413);await assert.rejects(analyzeMotivation({kind:'text',text},null),e=>e.status===503);await assert.rejects(analyzeMotivation({kind:'text',text},{run:async()=>({response:'{broken'})}),e=>e.status===422);await assert.rejects(analyzeMotivation({kind:'text',text},{run:async()=>{throw Object.assign(Error('quota'),{status:429})}}),e=>e.status===429);});
test('permission check precedes parsing and AI, foreign staff and consent rejected',async()=>{const req=new Request('https://test.invalid/api/plus/motivation-ai',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:'target',consent:true,kind:'text',text})});await assert.rejects(motivationAIRoute(req,null,{owner:false},{}),e=>e.status===403);const db={prepare(){return{bind(){return{first:async()=>null}}}}};await assert.rejects(motivationAIRoute(req,db,{owner:true},{}),e=>e.status===403);});
import {spawn} from 'node:child_process';import {once} from 'node:events';import {createInterface} from 'node:readline';
test('HTTP: analysis is scoped, requires consent, returns draft without writing motivation', {timeout:20000},async t=>{
 const child=spawn(process.execPath,['tests/launch-http-fixture.mjs'],{env:{...process.env,CACTUS_AI_TEST:'1'},stdio:['ignore','pipe','pipe']});let err='';child.stderr.on('data',b=>err+=b);t.after(()=>child.kill());const rl=createInterface({input:child.stdout});const {origin,password}=JSON.parse(await Promise.race([once(rl,'line').then(([l])=>l),once(child,'exit').then(()=>{throw Error(err)})]));rl.close();
 const call=async(path,data,cookie,status=200)=>{const r=await fetch(origin+'/api'+path,{method:data===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});assert.equal(r.status,status,path+' '+(await r.clone().text()).slice(0,200));return r;};
 const owner=(await call('/login',{email:'owner',password})).headers.get('set-cookie').split(';')[0],picker=(await call('/login',{email:'picker',password})).headers.get('set-cookie').split(';')[0];
 const data={id:'demo-v24-picker',consent:true,kind:'pdf',pdf:btoa('%PDF-1.7 test')};await call('/plus/motivation-ai',data,null,401);await call('/plus/motivation-ai',data,picker,403);await call('/plus/motivation-ai',{...data,consent:false},owner,422);
 const before=await (await call('/plus/payroll?month=2026-11',undefined,owner)).json();const d=await (await call('/plus/motivation-ai',data,owner)).json();assert.equal(d.config.baseCents,4000000);assert.equal(d.config.metrics[0].bonusCents,500);const after=await (await call('/plus/payroll?month=2026-11',undefined,owner)).json();assert.deepEqual(after.motivations,before.motivations);
 const file=n=>{const b=Buffer.alloc(n,32);b.write('%PDF-1.7');return b.toString('base64');};
 const big=await call('/plus/motivation-ai',{...data,pdf:file(MAX_PDF)},owner);assert.equal((await big.json()).baseKnown,true);
 await call('/plus/motivation-ai',{...data,pdf:file(MAX_PDF+1)},owner,413);
});

test('5 MiB PDF boundary: accepted at limit; rejected one byte above before conversion',async()=>{
 const file=n=>{const b=Buffer.alloc(n,32);b.write('%PDF-1.7');return b.toString('base64');};
 let calls=0;const service={...ai,async toMarkdown(files){calls++;assert.equal(files[0].blob.size,MAX_PDF);return [{format:'markdown',data:text}];}};
 assert.equal(MAX_PDF,5*1024*1024);
 assert.equal((await analyzeMotivation({kind:'pdf',pdf:file(MAX_PDF)},service)).baseKnown,true);
 for(const n of [MAX_PDF+1,MAX_PDF+4])await assert.rejects(analyzeMotivation({kind:'pdf',pdf:file(n)},service),e=>e.status===413&&e.message.includes('5 МБ'));
 assert.equal(calls,1);
});

test('Ordinary monthly salary is calendar based even if AI calls it fixed; payroll details are not a motivation warning',()=>{
 const source='Фиксированный оклад 70 000 рублей.';
 const d=validateDraft({base:{mode:'fixed',base:70000,source},metrics:[],warnings:['Не уточнён порядок начисления за неполный месяц.','В KPI отсутствует диапазон между 0 и 0,1.']},source);
 assert.equal(d.config.mode,'workdays');assert.equal(d.config.baseCents,7000000);assert.deepEqual(d.warnings,['В KPI отсутствует диапазон между 0 и 0,1.']);
 const calendar={plannedDays:20,creditedDays:0,plannedMinutes:9600,creditedMinutes:0};
 assert.equal(calculatePay(d.config,15*480,{actual:[]},calendar).base,5250000);
 assert.equal(calculatePay(d.config,20*480,{actual:[]},calendar).base,7000000);
});
