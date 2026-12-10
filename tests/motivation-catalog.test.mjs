import test from 'node:test';import assert from 'node:assert/strict';
import {buildMetricCatalog,mapMotivationCatalog,matchCatalogField,cleanCatalog,resolveMotivationCatalog,unresolvedCatalogFields,catalogImportDecisions} from '../public/motivation-catalog.mjs';
import {builtinPresets,warehouseOperations} from '../public/payroll-presets.mjs';
import {parseMotivationTable} from '../src/motivation-table.mjs';
import {analyzeMotivation,OCR_MODEL,MODEL,extractDocumentPosition} from '../src/motivation-ai.mjs';
import {hasTextLayer,layoutText,prepareMotivationPDF} from '../public/motivation-pdf.mjs';
import {earnedMetric} from '../public/payroll-metric.mjs';
const catalog=buildMetricCatalog([{metrics:[{name:'Новые обработанные заявки',unit:'шт.',mode:'unit',bonusCents:99999}]},...builtinPresets.map(t=>t.config),{metrics:warehouseOperations}]);
const header='Мотивация\nГрафик 5/2\nДолжность | Оклад\nСотрудник | 63 000\nДополнительная мотивация';
const matrix=(levels,rates)=>`${header}\nKPI_Процент отгрузок с опозданием от графика, %\nНаименование складской операции\n${levels.join(' | ')}\nСборка заказов, шт | ${rates.join(' | ')}`;
test('Catalog identity is dynamic; import preserves new PDF values, number of tiers and field units',()=>{
 for(const [labels,rates] of [[['0 %','> 0 %'],['0,17','0,05']],[['0 %','1 %','2 %','> 2 %'],['0,27','0,17','0,10','0,01']]]){
  const draft=mapMotivationCatalog(parseMotivationTable(matrix(labels,rates)),catalog),m=draft.config.metrics[0];
  assert.equal(draft.config.baseCents,6300000);assert.equal(m.name,'Сборка заказов, штуки');assert.equal(m.unit,'шт.');assert.equal(m.condition,'Опоздавшие отгрузки, %');assert.deepEqual(m.tiers.map(t=>t.bonusCents),rates.map(r=>Math.round(Number(r.replace(',','.'))*100)));assert.equal(earnedMetric(m,100,{conditions:{[m.condition]:0}}).earned,100*m.tiers[0].bonusCents);
 }
 const expanded=parseMotivationTable(matrix(['0 %','> 0 %'],['0,17','0,05'])+'\nСборка заказов, кол-во строк | 1,21 | 0,32');
 assert.deepEqual(mapMotivationCatalog(expanded,catalog).config.metrics.map(m=>[m.name,m.tiers[0].bonusCents]),[['Сборка заказов, штуки',17],['Сборка заказов, строки',121]]);
 const extra=parseMotivationTable(`${header}\nKPI_Новые обработанные заявки, шт | Размер премии, руб.\n0 | 100\n> 0 | 420`);
 assert.equal(extra.config.metrics[0].tiers[1].bonusCents,42000);
 const c=buildMetricCatalog([{metrics:[{name:'Новые обработанные заявки, шт',unit:'шт.'}]}]);assert.equal(mapMotivationCatalog(extra,c).config.metrics[0].unit,'шт.');
});
test('Unknown and incompatible measurements are not silently assigned; semantic match requires exact candidate',()=>{
 const raw={config:{metrics:[{name:'Непривычное название',unit:'шт',mode:'unit',bonusCents:17}]},warnings:[]};
 assert.equal(mapMotivationCatalog(raw,catalog).mappings[0].matched,false);
 assert.equal(matchCatalogField({name:'Сборка заказов, шт',unit:'строк'},catalog),null);
 assert.equal(matchCatalogField({name:'Опоздавшие отгрузки, %',unit:'%',period:'quarter'},catalog),null);
 const d=mapMotivationCatalog(raw,catalog,[{from:'Непривычное название',fromUnit:'шт',period:'month',to:'Новые обработанные заявки',toUnit:'шт.'}]);assert.equal(d.config.metrics[0].name,'Новые обработанные заявки');assert.equal(d.config.metrics[0].bonusCents,17);
 assert.equal(cleanCatalog(catalog)[0].bonusCents,undefined);
});
test('Only semantic identity is proposed by AI, and new rates remain from the PDF',async()=>{
 const text=`${header}\nKPI_Новые обработанные заявки, шт | Размер премии, руб.\n0 | 100\n> 0 | 420`;
 const cat=buildMetricCatalog([{metrics:[{name:'Заявки обработанные',unit:'шт.'}]}]);
 const ai={run:async(model,opts)=>{assert.equal(model,MODEL);const {fields}=JSON.parse(opts.messages[1].content);assert.equal(fields[0].candidates[0].name,'Заявки обработанные');return {response:JSON.stringify({matches:[{id:0,candidate:0},{id:9,candidate:9}]})};}};
 const d=await analyzeMotivation({kind:'pages',pages:[{text}],catalog:cat},ai);assert.equal(d.catalogSuggestions.length,1);assert.equal(d.config.metrics[0].name,'Новые обработанные заявки, шт');const applied=mapMotivationCatalog(d,cat,d.catalogSuggestions);assert.equal(applied.config.metrics[0].name,'Заявки обработанные');assert.equal(applied.config.metrics[0].tiers[1].bonusCents,42000);
});
test('Text extraction groups rows; watermark alone selects OCR; two-page OCR joins continuation (mock Workers AI)',async()=>{
 const item=(str,x,y,width)=>({str,width,height:10,transform:[1,0,0,10,x,y]});assert.equal(layoutText([item('420',120,90,20),item('0',0,90,5),item('Оклад',0,100,30)]),'Оклад\n0 | 420');assert.equal(hasTextLayer('AnyScanner'),false);
 const pages=[`${header}\nKPI_Вес отгруженного товара, кг | Размер премии, руб.\n> 3000 | 4100\n1000 - 3000 | 2100`,`< 1000 | 0\nKPI_Процент отгрузок с опозданием от графика, % | Размер премии, руб.\n0 % | 4100\n0 % - 2 % | 0\n> 2 % | -3500`];
 let i=0;const service={run:async(model,opts)=>{assert.equal(model,OCR_MODEL);assert.equal(opts.messages[0].content[1].type,'image_url');return {choices:[{message:{content:pages[i++]}}]};}};
 const d=await analyzeMotivation({kind:'pages',pages:pages.map(()=>({image:'data:image/jpeg;base64,/9j/AA=='}))},service);assert.equal(d.scanned,2);assert.equal(d.config.metrics[0].tiers[0].bonusCents,0);assert.equal(d.config.metrics[1].tiers[2].bonusCents,-350000);
 await assert.rejects(analyzeMotivation({kind:'pages',pages:[{image:'data:image/jpeg;base64,/9j/AA=='}]},{run:async()=>({response:'[НЕЧИТАЕМО]'})}),e=>e.status===422);
});
test('Empty result and conversion metadata do not clear motivation',async()=>{
 const ai={toMarkdown:async()=>[{format:'markdown',data:'## Metadata\n- Title=Мотивация\n- Producer=macOS 11.7.10\n## Contents\n### Page 1'}],run:async()=>({response:JSON.stringify({base:null,metrics:[],warnings:[]})})};
 await assert.rejects(analyzeMotivation({kind:'pdf',pdf:btoa('%PDF-1.7')},ai),e=>e.status===422);
});

test('Unknown fact requires individual choice; never creates new facts implicitly',()=>{
 const raw={config:{metrics:[{name:'Незнакомое название',unit:'шт',mode:'unit',bonusCents:17},{name:'Особый факт',unit:'пакет',mode:'unit',bonusCents:81}]},warnings:[]};
 assert.equal(unresolvedCatalogFields(raw.config,catalog,{includeEmpty:true}).length,2);
 assert.throws(()=>resolveMotivationCatalog(raw,catalog,[]));
 assert.throws(()=>resolveMotivationCatalog(raw,catalog,[{name:'Опоздавшие отгрузки, %',unit:'%'},{create:true}]));
 const d=resolveMotivationCatalog(raw,catalog,[{name:'Новые обработанные заявки',unit:'шт.'},{create:true}]);
 assert.deepEqual(d.config.metrics.map(m=>[m.name,m.bonusCents]),[['Новые обработанные заявки',17],['Особый факт',81]]);
 assert.ok(d.warnings.some(w=>w.includes('по твоему подтверждению')));
 assert.equal(raw.config.metrics[0].name,'Незнакомое название');
});

import {normalizeMotivation} from '../src/domain/payroll.mjs';
import {factKey} from '../public/payroll-fact-model.mjs';
test('Document position is extracted separately and persists through normal save; ambiguous role stays unresolved',async()=>{
 const text=matrix(['0 %','> 0 %'],['0,17','0,05']).replace('Мотивация\n','Мотивация Сборщик\n').replace('Сотрудник | 63 000','Оператор | 63 000');
 const d=await analyzeMotivation({kind:'text',text,catalog},{run:async()=>({response:{matches:[]}})});
 assert.equal(d.config.position,'Оператор');assert.ok(d.warnings.some(w=>w.includes('Сборщик')&&w.includes('Оператор')));
 assert.equal(normalizeMotivation({position:d.config.position,mode:'workdays',base:63000,metrics:[]}).position,'Оператор');
 assert.equal(extractDocumentPosition('Должность | График\nВодитель | 5/2\nДолжность | Оклад\nКладовщик | 70 000').ambiguous,true);
});
test('Dynamic semantic choices use actual fact IDs and never alter imported rates or invent new identities',()=>{
 const cat=buildMetricCatalog([{metrics:[{name:'Новый показатель из учёта',unit:'шт.',period:'month'}]}]);
 const raw={config:{metrics:[{name:'Иное название факта',unit:'шт',mode:'unit',bonusCents:125}]},warnings:[]};
 assert.equal(cat[0].id,factKey(cat[0].name,cat[0].unit,'month'));
 const proposal={from:'Иное название факта',fromUnit:'шт',period:'month',toId:cat[0].id};
 assert.deepEqual(catalogImportDecisions(raw.config,cat,[{...proposal,toId:'invalid'}]),[null]);
 const d=resolveMotivationCatalog(raw,cat,catalogImportDecisions(raw.config,cat,[proposal]));
 assert.equal(d.config.metrics[0].name,cat[0].name);assert.equal(d.config.metrics[0].bonusCents,125);assert.deepEqual(d.warnings,[]);
});

test('A monthly salary table needs neither work schedule nor proration policy; real KPI gaps remain visible',async()=>{
 const text='Мотивация Старший кладовщик\nДолжность | Оклад\nСтарший кладовщик | 70 000\nДополнительная мотивация\nKPI_Процент отгрузок с опозданием от графика, % | Размер премии, руб.\n0 % | 5000\n0 % - 3 % | 3000\n> 3 % | 0';
 const service={run:async()=>{throw Error('Known table needs no model');}};
 const d=await analyzeMotivation({kind:'text',text},service);
 assert.equal(d.config.mode,'workdays');assert.equal(d.config.baseCents,7000000);assert.equal(d.config.position,'Старший кладовщик');assert.deepEqual(d.warnings,[]);
 const gap=parseMotivationTable(text.replace('0 % - 3 %','0,1 % - 3 %'));
 assert.equal(gap.warnings.length,1);assert.match(gap.warnings[0],/отсутствует диапазон/);
});
