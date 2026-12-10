// Strict parser for the common payroll table format. No role presets, no stored
// salaries: numbers are taken from cells, and unknown layouts go to AI review.
import {normalizeMotivation} from './domain/payroll.mjs';
const clean=s=>s.replace(/[\u00a0\u202f]/g,' ').trim();
const cells=s=>clean(s).replace(/^\|\s*|\s*\|$/g,'').split(/\s*\|\s*| {2,}|\t+/).map(clean).filter(Boolean);
const numeric=/^[+−-]?(?:\d{1,3}(?: \d{3})+|\d+)(?:[,.]\d+)?$/;
const num=s=>numeric.test(clean(s))?Number(clean(s).replace(/ /g,'').replace('−','-').replace(',','.')):null;
const nameOf=s=>clean(s.replace(/^KPI[\s_:]+/i,'').replace(/\s+/g,' '));
const nameLimit=s=>{if(s.length<=80)return s;const shorter=s.replace(/\s*\([^)]*\)/g,'').replace(/кол-во выявленных случаев/gi,'случаи').replace(/кол-во док-ов/gi,'документы').trim();if(shorter.length<=80)return shorter;return shorter.slice(0,79).replace(/\s+\S*$/,'')+'…';};
const unitOf=s=>/%|процент|уровень сервиса/i.test(s)?'%':/шт\s*\/\s*дн/i.test(s)?'шт/дн':/строк/i.test(s)?'строк':/(?:^|[ ,])км(?:$|[ ,])|пробег/i.test(s)?'км':/,\s*кг|вес/i.test(s)?'кг':/шт/i.test(s)?'шт':'случаев';
function bounds(s){
 const t=clean(s).replace(/(?:%|км|кг|тт|шт\.?)/gi,'').replace(/\s+/g,'').replace(/[–—−]/g,'-').replace(/≥/g,'>=').replace(/≤/g,'<=').replace(/,/g,'.');
 const n='(\\d+(?:\\.\\d+)?)';let m;
 if((m=t.match(new RegExp('^(>=|>|<=|<)'+n+'$')))){const x=Number(m[2]);return m[1][0]==='>'?{min:x,max:null,minOpen:m[1]==='>',maxOpen:false,kind:'cmp'}:{min:0,max:x,minOpen:false,maxOpen:m[1]==='<',kind:'cmp'};}
 if((m=t.match(new RegExp('^'+n+'-'+n+'$'))))return {min:Number(m[1]),max:Number(m[2]),minOpen:false,maxOpen:false,kind:'interval'};
 if((m=t.match(new RegExp('^'+n+'$'))))return {min:Number(m[1]),max:Number(m[1]),minOpen:false,maxOpen:false,kind:'point'};
 return null;
}
function tiersOf(labels,bonuses,label,warnings){
 const ts=labels.map((s,i)=>{const b=bounds(s);if(!b||bonuses[i]===null)throw Error('unknown tier');return {...b,bonus:bonuses[i]};}).sort((a,b)=>a.min-b.min||Number(a.minOpen)-Number(b.minOpen)||(a.max??Infinity)-(b.max??Infinity));
 for(let i=1;i<ts.length;i++){
  const a=ts[i-1],b=ts[i];if(a.max===null||a.max>b.min)throw Error('overlap');
  if(a.max===b.min&&!a.maxOpen&&!b.minOpen){
   if(a.kind==='interval'&&b.kind!=='interval')a.maxOpen=true;
   else if(b.kind==='interval'&&a.kind!=='interval')b.minOpen=true;
   else throw Error('ambiguous overlap');
   // Explicit point/comparator takes precedence over a shorthand adjacent interval.
  }
  if(a.max<b.min&&(unitOf(label)==='%'||b.min-a.max>1))warnings.push(`«${label}»: в PDF отсутствует диапазон между ${a.max} и ${b.min}. Необходимо уточнить; расчёт вне заданных диапазонов остановится.`);
 }
 return ts.map(({kind,...t})=>t);
}
const isSignature=s=>/^(?:ознакомлен|с мотивацией ознакомлен|подпись|расшифровка|anyscanner|_{3,})/i.test(s);
const isMarker=s=>/^\[Страница \d+\]$/i.test(s);
const isIntro=s=>/^(?:рассчитывается путем|зависимости от значения|дополнительная мотивация|сборка заказов$)/i.test(s);
const isPrice=s=>/цена за единицу/i.test(s);
const isReward=s=>/размер премии/i.test(s);
const isKPI=s=>/^KPI[\s_:]/i.test(s);
function stripHead(s){return nameOf(cells(s).filter(x=>!isReward(x)&&!isPrice(x)&&!/^руб\.?$/i.test(x)).join(' '));}
export function parseMotivationTable(text){
 try{
  const lines=String(text).split(/\r?\n|\f/).map(clean).filter(s=>s&&!isMarker(s)&&!/^anyscanner$/i.test(s));
  const salaryHeader=lines.findIndex(s=>cells(s).some(x=>/^оклад$/i.test(x))&&/должность/i.test(s));
  const premium=lines.findIndex(s=>/дополнительная мотивация/i.test(s));
  if(salaryHeader<0||premium<=salaryHeader||premium-salaryHeader>5)return null;
  const salaryRow=lines.slice(salaryHeader+1,premium).find(s=>cells(s).length===2&&num(cells(s)[1])!==null);
  if(!salaryRow)return null;const base=num(cells(salaryRow)[1]);if(base<=0)return null;
  const warnings=[];
  // Monthly salary needs no schedule or proration clause in the motivation.
  // Explicit exceptional pay rules go to semantic analysis rather than being ignored.
  if(/независимо от|без уч[её]та|не зависит от|руб\.?\s*\/\s*час|почасов|норм[ауы] часов/i.test(lines.slice(0,premium).join(' ')))return null;
  // Unusual pay periods or additional base clauses require semantic analysis.
  if(/квартал|полугоди|годов(?:ая|ой|ые)/i.test(text))return null;
  const metrics=[],evidence=[{label:'Основная оплата',source:lines[salaryHeader]+'\n'+salaryRow}];
  const add=(m,source)=>{metrics.push(m);evidence.push({label:m.name,source});};
  const body=lines.slice(premium+1);const end=body.findIndex(isSignature);if(end>=0)body.splice(end);
  // Matrix: a quality KPI column header, a variable number of range cells, then one rate row per operation.
  const operationHeader=body.findIndex(s=>/наименование складской операции/i.test(s));
  const rangeRow=body.findIndex((s,i)=>operationHeader>=0&&i>operationHeader&&body.slice(0,i).some(isKPI)&&!body.slice(0,i).some(isPrice)&&cells(s).length>=1&&cells(s).every(x=>bounds(x)));
  if(rangeRow>=0){
   const cond=body.slice(0,rangeRow).find(isKPI);if(!cond)return null;
   const condition=nameLimit(stripHead(cond)),labels=cells(body[rangeRow]);if(unitOf(condition)!=='%')return null;
   for(const row of body.slice(rangeRow+1)){
    const c=cells(row);if(c.length!==labels.length+1||c.slice(1).some(x=>num(x)===null))return null;
    const name=nameLimit(nameOf(c[0]));add({name,unit:unitOf(name),mode:'conditional_unit',condition,period:'month',tiers:tiersOf(labels,c.slice(1).map(num),condition,warnings)},[cond,body[rangeRow],row].join('\n'));
   }
  }else{
   let group=null;
   const flush=()=>{
    if(!group)return;const {kind,heads,rows}=group;group=null;if(!rows.length)throw Error('empty group');
    const heading=nameOf(heads.map(stripHead).filter(Boolean).join(' '));
    if(kind==='price'){
     for(const row of rows){const c=cells(row),rate=num(c[1]);let name=heading,unit;
      if(/наименование складской операции/i.test(heading)||!heading){name=nameOf(c[0]);unit=unitOf(name);}
      else{if(!/^1\s*(?:км|кг|шт\.?|ед\.?)$/i.test(c[0]))throw Error('unknown unit rate');unit=unitOf(c[0].replace(/^1\s*/,', '));}
      add({name:nameLimit(name),unit,mode:'unit',bonus:rate},[...heads,row].join('\n'));
     }
    }else{
     const name=nameLimit(heading);if(!name)throw Error('missing name');
     if(rows.length===1&&/^за каждый выявленный случай$/i.test(cells(rows[0])[0]))add({name,unit:'случаев',mode:'unit',bonus:num(cells(rows[0])[1])},[...heads,...rows].join('\n'));
     else add({name,unit:unitOf(heading),mode:'band',period:'month',tiers:tiersOf(rows.map(r=>cells(r)[0]),rows.map(r=>num(cells(r)[1])),heading,warnings)},[...heads,...rows].join('\n'));
    }
   };
   for(const row of body){
    if(isIntro(row))continue;
    const c=cells(row),data=c.length===2&&num(c[1])!==null;
    if(data){if(!group)throw Error('row outside group');group.rows.push(row);continue;}
    if(isKPI(row)||isReward(row)||isPrice(row)){
     if(group?.rows.length)flush();
     if(!group)group={kind:isPrice(row)?'price':'reward',heads:[],rows:[]};
     if(isPrice(row))group.kind='price';group.heads.push(row);continue;
    }
    if(group&&!group.rows.length){group.heads.push(row);continue;}
    if(!group&&/^(?:наименование складской операции|руб\.?$)/i.test(row)){group={kind:'price',heads:[row],rows:[]};continue;}
    // An unrecognised continuation must never be silently ignored.
    throw Error('unknown row');
   }
   flush();
  }
  if(!metrics.length)return null;
  const config=normalizeMotivation({mode:'workdays',base,metrics});
  return {config,baseKnown:true,evidence,warnings:[...new Set(warnings)],sourceText:text,method:'table',incomplete:false};
 }catch{return null;}
}
