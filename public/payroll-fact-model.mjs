// A fact is identified by the normalized label, unit and reporting period, never by its amount or input position.
const norm=s=>String(s??'').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
export const factKey=(name,unit='',period='month')=>JSON.stringify([norm(name),norm(unit),period==='quarter'?'quarter':'month']);
export const isDue=(m,month)=>m.period!=='quarter'||/-(03|06|09|12)$/.test(month);
export function factFields(config,month){
 const map=new Map();
 for(const m of config?.metrics||[]){
   if(!isDue(m,month))continue;
   const period=m.period==='quarter'?'quarter':'month',key=factKey(m.name,m.unit,period);
   if(!map.has(key))map.set(key,{key,name:m.name,unit:m.unit||'',period,max:m.mode==='band'&&m.unit?.trim()==='%'?100:1e9});
   if(m.condition){const k=factKey(m.condition,'%',period);const old=map.get(k);map.set(k,{key:k,name:old?.name||m.condition,unit:'%',period,max:100,quality:true});}
 }
 return [...map.values()];
}
export function legacyFact(calculation,key){
 for(const m of calculation?.metrics||[]){
   if(m.skipped)continue;
   if(factKey(m.name,m.unit,m.period)===key&&Number.isFinite(m.actual))return {value:m.actual,comment:'',scope:'individual'};
   if(m.condition&&factKey(m.condition,'%',m.period)===key&&Number.isFinite(m.conditionActual))return {value:m.conditionActual,comment:'',scope:'individual'};
 }
 return {value:null,comment:'',scope:'individual'};
}
export function readFact(record,last,key){return Object.hasOwn(record?.facts||{},key)?record.facts[key]:legacyFact(last,key);}
export function applyStoredFacts(config,month,input,facts={}){
 const actual=[...(input.actual||[])],conditions={...(input.conditions||{})};
 for(const [i,m] of (config?.metrics||[]).entries()){
   if(!isDue(m,month))continue;
   const key=factKey(m.name,m.unit,m.period);
   if(Object.hasOwn(facts,key))actual[i]=facts[key].value===null?undefined:facts[key].value;
   if(m.condition){const k=factKey(m.condition,'%',m.period);if(Object.hasOwn(facts,k))conditions[k]=facts[k].value===null?undefined:facts[k].value;}
 }
 return {...input,actual,conditions};
}
export function factReadiness(config,month,record,last){const fields=factFields(config,month),missing=fields.filter(f=>readFact(record,last,f.key).value===null);return {fields,missing,ready:missing.length===0};}
