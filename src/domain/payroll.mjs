import {earnedMetric} from '../../public/payroll-metric.mjs';
import {RequestError} from '../core/http.mjs';
import {decimal,round,add,mul,div,sub,compare,zero,numeric} from './decimal.mjs';
const fail=(status,message)=>{throw new RequestError(status,message)};
const str=(v,max=160,optional=false)=>{if(typeof v!=='string'||(!optional&&!v.trim())||v.length>max||/[\u0000-\u001f]/.test(v))fail(422,'Проверь текстовые поля.');return v.trim()};
const number=(v,max=1e9)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>max)fail(422,'Проверь числовые значения.');return v};
const cents=v=>round(mul(decimal(number(v)),decimal(100)));
// A fixed-result band may explicitly reduce compensation (for example, a documented penalty).
// Rates, adjustments, advances and every other monetary input remain non-negative.
const signedCents=v=>{if(typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1e9)fail(422,'Проверь числовые значения.');return round(mul(decimal(v),decimal(100)))};
export function normalizeMotivation(input){
 if(!input||typeof input!=='object'||!['fixed','prorated','hourly','workdays'].includes(input.mode))fail(422,'Выбери способ начисления.');
 const base=cents(input.base), normMinutes=round(mul(decimal(number(input.normHours??0,744)),decimal(60)));
 if(input.mode==='prorated'&&!normMinutes)fail(422,'Укажи норму часов.');
 if(!Array.isArray(input.metrics)||input.metrics.length>32)fail(422,'До 32 показателей на сотрудника.');
 const names=new Set();const metrics=input.metrics.map(m=>{
   if(!m||typeof m!=='object')fail(422,'Проверь показатель.');const name=str(m.name,80),unit=str(m.unit??'',40,true),key=name.replace(/\s+/g,' ').toLocaleLowerCase('ru');if(names.has(key))fail(422,'Названия показателей должны быть уникальными.');names.add(key);
   if(['band','conditional_unit'].includes(m.mode)){
     if(!Array.isArray(m.tiers)||!m.tiers.length||m.tiers.length>20)fail(422,'Нужно от 1 до 20 диапазонов.');
     const tiers=m.tiers.map(t=>{if(!t||typeof t!=='object')fail(422,'Проверь диапазон.');const min=number(t.min),max=t.max==null?null:number(t.max),minOpen=t.minOpen===true,maxOpen=t.maxOpen===true;if(max!==null&&(max<min||max===min&&(minOpen||maxOpen)))fail(422,'Пустой диапазон.');return {min,max,minOpen,maxOpen,bonusCents:m.mode==='band'?signedCents(t.bonus):cents(t.bonus)};}).sort((a,b)=>a.min-b.min||Number(a.minOpen)-Number(b.minOpen));
     for(let i=1;i<tiers.length;i++){const a=tiers[i-1],b=tiers[i];if(a.max===null||b.min<a.max||b.min===a.max&&!a.maxOpen&&!b.minOpen)fail(422,'Диапазоны пересекаются.');}
     const condition=m.mode==='conditional_unit'?str(m.condition,80):'';
     return {name,unit,mode:m.mode,tiers,...(condition?{condition}:{}),period:m.period==='quarter'?'quarter':'month'};
   }
   if(['unit_tier_all','unit_tier_progressive'].includes(m.mode)){
     if(!Array.isArray(m.tiers)||!m.tiers.length||m.tiers.length>20)fail(422,'Для ступенчатого KPI нужно от 1 до 20 ставок.');
     const tiers=m.tiers.map(t=>{if(!t||typeof t!=='object')fail(422,'Проверь ступень KPI.');return {min:number(t.min),bonusCents:cents(t.bonus)};}).sort((a,b)=>a.min-b.min);
     if(tiers.some((t,i)=>i>0&&t.min===tiers[i-1].min))fail(422,'Пороги KPI не должны повторяться.');
     return {name,unit,mode:m.mode,tiers};
   }
   if(m.mode==='range'){
     if(!Array.isArray(m.tiers)||!m.tiers.length||m.tiers.length>20)fail(422,'Для премии нужно от 1 до 20 диапазонов.');
     const tiers=m.tiers.map(t=>{if(!t||typeof t!=='object')fail(422,'Проверь диапазон.');const min=number(t.min),max=t.max==null?null:number(t.max);if(max!==null&&max<min)fail(422,'Верхняя граница премии меньше нижней.');return {min,max,bonusCents:cents(t.bonus)};}).sort((a,b)=>a.min-b.min);
     for(let i=1;i<tiers.length;i++)if(tiers[i-1].max===null||tiers[i].min<=tiers[i-1].max)fail(422,'Диапазоны премии пересекаются. Границы включены.');
     return {name,unit,mode:'range',tiers};
   }
   const target=m.mode==='unit'?1:number(m.target);if((m.mode==='ratio'&&!target)||!['unit','ratio','threshold'].includes(m.mode))fail(422,'Проверь цель и способ расчёта KPI.');
   return {name,...(unit?{unit}:{}),target,bonusCents:cents(m.bonus),mode:m.mode,cap:number(m.cap??100,1000)};
 });
 return {mode:input.mode,baseCents:base,normMinutes,metrics,...(input.templateName?{templateName:str(input.templateName,100)}:{}),...(input.position?{position:str(input.position,120)}:{})};
}
const unitModes=new Set(['unit','conditional_unit','unit_tier_all','unit_tier_progressive']);
function employmentRules(input){
 const e=input.employment;if(e===undefined)return null;
 if(!e||!['transfer','termination'].includes(e.reason)||!Array.isArray(e.segments)||!e.segments.length||e.segments.length>31)fail(422,'Проверь периоды перевода.');
 const month=input.month,from=month+'-01',until=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),1)).toISOString().slice(0,10),totalDays=Math.round((Date.parse(until)-Date.parse(from))/86400000);
 if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month||''))fail(422,'Для раздельного расчёта нужен месяц.');
 const segments=e.segments.map((segment,index)=>{
  const start=String(segment.segment_start||''),end=String(segment.segment_end||''),days=Math.round((Date.parse(end)-Date.parse(start))/86400000);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||start<from||end>until||!Number.isInteger(days)||days<1||days>31)fail(422,'Период отдела выходит за расчётный месяц.');
  return {departmentId:segment.department_id??null,departmentName:String(segment.department_name||'Без подразделения'),start,end,days,actual:segment.actual};
 }).sort((a,b)=>a.start.localeCompare(b.start));
 for(let i=1;i<segments.length;i++)if(segments[i-1].end!==segments[i].start)fail(422,'Периоды отделов должны быть непрерывными и не пересекаться.');
 if(e.reason==='transfer'&&(segments[0].start!==from||segments.at(-1).end!==until))fail(422,'Перевод должен покрывать весь месяц без неучтённых дней.');
 return {reason:e.reason,segments,totalDays,full:segments[0].start===from&&segments.at(-1).end===until};
}
function allocated(amount,rules){
 const values=rules.segments.map((segment,index)=>index===rules.segments.length-1&&rules.full?0:round(div(mul(decimal(amount),decimal(segment.days)),decimal(rules.totalDays))));
 if(rules.full)values[values.length-1]=amount-values.slice(0,-1).reduce((sum,value)=>sum+value,0);
 return values;
}
// Monetary inputs are rubles; rates and results are stored in kopecks.
// Each earned component is rounded once, never each progressive tier separately.
function safeRound(value) {
  try { return round(value); }
  catch { fail(422,'Начисление выходит за допустимые пределы.'); }
}
export function calculatePay(config, minutes, input, calendar) {
  if (!config) fail(422,'Сначала настрой мотивацию.');
  if (!Number.isInteger(minutes)||minutes<0||minutes>31*1440) fail(422,'Проверь число часов.');
  if (!Array.isArray(input?.actual)||input.actual.length!==config.metrics.length) fail(422,'Заполни все показатели.');
  if (!['fixed','hourly','prorated','workdays'].includes(config.mode)||config.mode==='prorated'&&!config.normMinutes) fail(422,'Некорректная сохранённая мотивация.');
  const workdays = config.mode === 'workdays' ? calendar : null;
  if (config.mode === 'workdays' && (!workdays || !Number.isInteger(workdays.plannedDays)
    || workdays.plannedDays < 1 || workdays.plannedDays > 31 || !Number.isInteger(workdays.creditedDays)
    || workdays.creditedDays < 0 || workdays.creditedDays > workdays.plannedDays)) {
    fail(422,'Проверь рабочие дни и оплачиваемые отметки табеля.');
  }
  const rate = decimal(config.baseCents);
  let base = rate;
  if (workdays) {
    const plannedMinutes=workdays.plannedMinutes??workdays.plannedDays*480;
    const creditedMinutes=workdays.creditedMinutes??workdays.creditedDays*480;
    if(!Number.isInteger(plannedMinutes)||plannedMinutes<workdays.plannedDays||plannedMinutes>workdays.plannedDays*1440||!Number.isInteger(creditedMinutes)||creditedMinutes<workdays.creditedDays||creditedMinutes>workdays.creditedDays*1440||creditedMinutes>plannedMinutes||(!workdays.creditedDays&&creditedMinutes!==0))fail(422,'Проверь норму рабочего времени.');
    const paidMinutes = minutes + creditedMinutes;
    base = div(mul(rate,decimal(paidMinutes)),decimal(plannedMinutes));
  } else if (config.mode !== 'fixed') {
    base = div(mul(rate,decimal(minutes)),decimal(config.mode==='hourly'?60:config.normMinutes));
  }
  base = safeRound(base);
  const employment=employmentRules(input),baseShares=employment&&config.mode==='fixed'?allocated(base,employment):null;
  if(baseShares)base=baseShares.reduce((sum,value)=>sum+value,0);
  const metrics = config.metrics.map((m,i)=>earnedMetric(m,number(input.actual[i],m.mode==='band'&&m.unit?.trim()==='%'?100:1e9),input,fail));
  const departmentBreakdown=employment?.segments.map(segment=>({departmentId:segment.departmentId,departmentName:segment.departmentName,start:segment.start,end:segment.end,days:segment.days,totalDays:employment.totalDays,baseCents:0,metrics:[],unitCents:0,totalCents:0}));
  if(employment)for(let i=0;i<metrics.length;i++){
   const metric=metrics[i],configMetric=config.metrics[i];
   if(unitModes.has(configMetric.mode)){
    const hasSegmentActual=employment.segments.some(segment=>Array.isArray(segment.actual)&&segment.actual[i]!==undefined);
    if(hasSegmentActual){let total=0;for(let j=0;j<employment.segments.length;j++){const segment=employment.segments[j],actual=number(segment.actual?.[i]??0,configMetric.mode==='band'&&configMetric.unit?.trim()==='%'?100:1e9),part=earnedMetric(configMetric,actual,{...input,actual:employment.segments[j].actual},fail).earned;departmentBreakdown[j].unitCents+=part;departmentBreakdown[j].metrics.push({name:metric.name,mode:metric.mode,actual,earned:part});total+=part;}metric.earned=total;}
   }else{
    const parts=allocated(metric.earned,employment);metric.earned=parts.reduce((sum,value)=>sum+value,0);metric.departmentAmounts=parts;
    for(let j=0;j<parts.length;j++)departmentBreakdown[j].metrics.push({name:metric.name,mode:metric.mode,actual:metric.actual,earned:parts[j]});
   }
  }
  if(departmentBreakdown)for(let i=0;i<departmentBreakdown.length;i++){const row=departmentBreakdown[i];row.baseCents=baseShares?.[i]??0;row.totalCents=row.baseCents+row.metrics.reduce((sum,metric)=>sum+metric.earned,0);}

  let adjustments;
  if(input.adjustments!==undefined){
    if(!Array.isArray(input.adjustments)||input.adjustments.length>50)fail(422,'До 50 корректировок.');
    adjustments=input.adjustments.map(a=>{if(!a||!['bonus','deduction'].includes(a.kind))fail(422,'Проверь тип корректировки.');const amountCents=cents(a.amount);if(!amountCents)fail(422,'Укажи сумму корректировки.');return {kind:a.kind,amountCents,comment:str(a.comment,200)};});
  }
  const bonusCents=adjustments?adjustments.filter(a=>a.kind==='bonus').reduce((n,a)=>n+a.amountCents,0):cents(input.bonus??0),deductionCents=adjustments?adjustments.filter(a=>a.kind==='deduction').reduce((n,a)=>n+a.amountCents,0):cents(input.deduction??0);
  const adjustment = bonusCents-deductionCents;
  const advance = cents(input.advance??0);
  const earned = metrics.reduce((total, metric) => total + BigInt(metric.earned), BigInt(base) + BigInt(adjustment));
  const computed = Number(earned);
  if (!Number.isSafeInteger(computed)) fail(422,'Начисление выходит за допустимые пределы.');
  const gross = input.override==null?computed:cents(input.override);
  const reason = input.override==null?'':str(input.reason??'',200,true);
  if (input.override!=null&&!reason) fail(422,'Укажи причину ручной корректировки.');
  if (!Number.isSafeInteger(gross)||gross<0||gross>1e12||advance>gross) fail(422,'Начисление или аванс выходят за допустимые пределы.');
  return {minutes,base,metrics,bonusCents,deductionCents,adjustment,computed,gross,advance,payout:gross-advance,...(workdays?{workdays}:{}),...(employment?{employment:{reason:employment.reason,segments:departmentBreakdown}}:{}),override:input.override??null,reason,bonus:bonusCents/100,deduction:deductionCents/100,...(adjustments?{adjustments}:{})};
}
