import {factKey} from './payroll-fact-model.mjs';
// Identities only: NEVER copy prices, bands, or salaries from existing schemes.
const norm=s=>String(s??'').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/^kpi[\s_:]+/i,'').replace(/[^\p{L}\p{N}%]+/gu,' ').trim();
const unitKey=s=>{const n=norm(s);return ({'шт':'шт','штуки':'шт','штук':'шт','стр':'стр','строк':'стр','строки':'стр','шт дн':'шт дн','шт день':'шт дн','случаев':'случаи','случаи':'случаи','случай':'случаи','тт':'тт'})[n]||n;};
const groups=[
 ['Производительность склада','Производительность склада по отгрузкам, шт/дн'],
 ['Приёмки более 2 дней, %','Процент приемок длительностью более 2-х дней, %'],
 ['Опоздавшие отгрузки, %','Процент отгрузок с опозданием от графика, %','Процент отгрузок со склада с опозданием от графика, %'],
 ['Корректировки заказов','Процент корректировок по заказам (ЗКЛ с корр-ми / отгруж-е ЗКЛ), %','Процент корректировок по заказам'],
 ['Расхождения ЛИ и ПИ','Процент расхождений в ЛИ и ПИ (между фактическим и учетным кол-вом товара), %','Процент расхождений в ЛИ и ПИ'],
 ['Сборка заказов, штуки','Сборка заказов, шт'],['Сборка заказов, строки','Сборка заказов, кол-во строк'],
 ['Комплектация заказов, штуки','Комплектация заказов, шт'],['Комплектация заказов, строки','Комплектация заказов, кол-во строк'],
 ['Приёмка товара, штуки','Приемка товара, шт'],['Приёмка товара, строки','Приемка товара, кол-во строк'],
 ['Пробег','Пробег авто за месяц, км'],['Отгруженные торговые точки','Количество отгруженных ТТ, шт'],
 ['Вес отгруженного товара','Вес отгруженного товара, кг'],['Ошибочно оформленные ТТН и УПД','Количество ошибочно оформленных ТТН и УПД,%'],
 ['Компенсация пройденного пути','Компенсация пройденного пути, км']
];
const aliases=new Map(groups.flatMap(g=>g.map(a=>[norm(a),norm(g[0])])));
const alias=s=>aliases.get(norm(s))||norm(s);
const periodOf=x=>x==='quarter'?'quarter':'month';
const identity=(name,unit,period)=>JSON.stringify([norm(name),unitKey(unit),periodOf(period)]);
// The first source is the employee's current motivation, then accessible
// existing motivations and templates. The list has no employee identifiers.
export function buildMetricCatalog(configs){
 const out=[],seen=new Set();
 const add=(name,unit,period)=>{if(typeof name!=='string'||!name.trim()||typeof unit!=='string')return;const key=identity(name,unit,period);if(seen.has(key))return;seen.add(key);out.push({id:factKey(name,unit,period),name,unit,period:periodOf(period)});};
 for(const config of configs)for(const m of config?.metrics||[]){add(m.name,m.unit||'',m.period);if(m.condition)add(m.condition,'%',m.period);}
 return out;
}
export function matchCatalogField(field,catalog){
 const compatible=catalog.filter(c=>periodOf(c.period)===periodOf(field.period)&&unitKey(c.unit)===unitKey(field.unit));
 const exact=compatible.filter(c=>norm(c.name)===norm(field.name));
 if(exact.length===1)return exact[0];
 // TТ and шт refer to the same count ONLY for this specific metric.
 const candidates=catalog.filter(c=>periodOf(c.period)===periodOf(field.period)&&alias(c.name)===alias(field.name)&&(unitKey(c.unit)===unitKey(field.unit)||alias(c.name)===norm('Отгруженные торговые точки')&&new Set([unitKey(c.unit),unitKey(field.unit)]).size===2&&['тт','шт'].includes(unitKey(c.unit))&&['тт','шт'].includes(unitKey(field.unit))));
 return candidates.length===1?candidates[0]:null;
}
export function compatibleCatalogFields(field,catalog){return catalog.filter(c=>periodOf(c.period)===periodOf(field.period)&&unitKey(c.unit)===unitKey(field.unit));}
export function mapMotivationCatalog(draft,catalog,suggestions=[]){
 const mappings=[],warnings=[...(draft.warnings||[])];
 const suggested=field=>{const s=suggestions.find(s=>s.from===field.name&&s.fromUnit===field.unit&&periodOf(s.period)===periodOf(field.period));return s?compatibleCatalogFields(field,catalog).find(c=>s.toId?c.id===s.toId:c.name===s.to&&c.unit===s.toUnit)||null:null;};
 const config={...draft.config,metrics:draft.config.metrics.map(m=>({...m}))};
 for(const m of config.metrics){
  const from=m.name,hit=matchCatalogField(m,catalog)||suggested(m);
  if(hit){m.name=hit.name;m.unit=hit.unit;}
  mappings.push({from,to:m.name,unit:m.unit,period:periodOf(m.period),matched:!!hit});
  if(m.condition){const condition=m.condition,field={name:condition,unit:'%',period:m.period},quality=matchCatalogField(field,catalog)||suggested(field);if(quality)m.condition=quality.name;mappings.push({from:condition,to:m.condition,unit:'%',period:periodOf(m.period),matched:!!quality,condition:true});}
 }
 const counts=new Map();for(const m of config.metrics){const key=norm(m.name);counts.set(key,(counts.get(key)||0)+1);}
 // Never merge two monetary rules into one or quietly duplicate the fact.
 if([...counts.values()].some(n=>n>1))throw Error('Несколько условий PDF соответствуют одному показателю. Черновик не изменён: уточни правила вручную.');
 
 if(mappings.some(m=>!m.matched))warnings.push('Новые или несопоставленные показатели добавлены с названиями из PDF. Проверь их перед сохранением, чтобы не дублировать существующие факты.');
 return {...draft,config,warnings,mappings};
}

// Bounded data passed to AI: names, units, periods only. No salaries, rules or employee records.
export function cleanCatalog(input){
 if(!Array.isArray(input))return [];
 const fields=input.slice(0,256).filter(c=>c&&typeof c.name==='string'&&c.name.trim()&&c.name.length<=80&&typeof c.unit==='string'&&c.unit.length<=40&&['month','quarter'].includes(c.period));
 return buildMetricCatalog([{metrics:fields}]);
}
export function unresolvedCatalogFields(config,catalog,{includeEmpty=false}={}){
 const fields=[];const seen=new Set();
 const add=(name,unit,period)=>{const field={name,unit,period:periodOf(period)},key=identity(name,unit,period);if(seen.has(key)||matchCatalogField(field,catalog))return;seen.add(key);const candidates=compatibleCatalogFields(field,catalog);if(includeEmpty||candidates.length)fields.push({...field,candidates});};
 for(const m of config.metrics){add(m.name,m.unit,m.period);if(m.condition)add(m.condition,'%',m.period);}
 return fields;
}

// Import is a transaction: every unknown identity must be chosen individually.
// A new fact is allowed only by an explicit decision, never by AI fallback.
export function resolveMotivationCatalog(draft,catalog,decisions=[]){
 const unresolved=unresolvedCatalogFields(draft.config,catalog,{includeEmpty:true});
 if(decisions.length!==unresolved.length)throw Error('Выбери показатель из списка для каждого нераспознанного названия.');
 const suggestions=[];
 for(const [i,f] of unresolved.entries()){
  const d=decisions[i];
  if(d?.create===true)continue;
  const c=f.candidates.find(c=>d?.id?c.id===d.id:c.name===d?.name&&c.unit===d?.unit);
  if(!c)throw Error('Выбери существующий показатель или явно подтверди создание нового.');
  suggestions.push({from:f.name,fromUnit:f.unit,period:f.period,to:c.name,toUnit:c.unit,toId:c.id});
 }
 const result=mapMotivationCatalog(draft,catalog,suggestions);
 result.warnings=result.warnings.filter(w=>!w.startsWith('Новые или несопоставленные показатели')&&!w.startsWith('Сопоставления по смыслу'));
 if(decisions.some(d=>d?.create===true))result.warnings.push('Новые показатели добавлены по твоему подтверждению.');
 return result;
}

// Semantic matches are selected only from compatible facts returned by the actual catalog.
// Unresolved rows still require an explicit choice; no automatic creation.
export function catalogImportDecisions(config,catalog,suggestions=[]){
 return unresolvedCatalogFields(config,catalog,{includeEmpty:true}).map(f=>{
  const hits=suggestions.filter(s=>s.from===f.name&&s.fromUnit===f.unit&&periodOf(s.period)===f.period);
  if(hits.length!==1)return null;
  const s=hits[0];return f.candidates.find(c=>s.toId?c.id===s.toId:c.name===s.to&&c.unit===s.toUnit)||null;
 });
}
