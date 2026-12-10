import {factKey} from './payroll-fact-model.mjs';
import {decimal,round,add,mul,div,sub,compare,zero,numeric} from './payroll-decimal.mjs';
export function earnedMetric(m, actual, input, fail = (_status,message)=>{throw Error(message)}) {
  const number=(v,max=1e9)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>max)fail(422,'Проверь числовые значения.');return v};
  const safeRound=value=>{try{return round(value)}catch{fail(422,'Начисление выходит за допустимые пределы.')}};
  actual=number(actual,m.mode==='band'&&m.unit?.trim()==='%'?100:1e9);
  if(m.period==='quarter'&&!/-(03|06|09|12)$/.test(input.month||''))return {...m,actual,earned:0,skipped:true};
  if(m.mode==='band'||m.mode==='conditional_unit'){
    const fact=m.mode==='conditional_unit'?number(Object.hasOwn(input.conditions??{},factKey(m.condition,'%',m.period))?input.conditions[factKey(m.condition,'%',m.period)]:Object.hasOwn(input.conditions??{},m.condition)?input.conditions[m.condition]:undefined,100):actual;
    const matchedTier=m.tiers.find(t=>(t.minOpen?fact>t.min:fact>=t.min)&&(t.max===null||(t.maxOpen?fact<t.max:fact<=t.max)))??null;
    if(!matchedTier)fail(422,'Для показателя «'+m.name+'» не задан диапазон для '+fact+'. Проверь мотивацию.');
    return {...m,actual,...(m.condition?{conditionActual:fact}:{}),matchedTier,earned:m.mode==='band'?(matchedTier?.bonusCents??0):safeRound(mul(decimal(actual),decimal(matchedTier?.bonusCents??0)))};
  }
  const volume = decimal(actual);
  if (m.mode === 'range') {
    const matchedTier = m.tiers.find(t => actual >= t.min && (t.max === null || actual <= t.max)) ?? null;
    return {...m, actual, matchedTier, earned: matchedTier?.bonusCents ?? 0};
  }
  if (m.mode === 'unit_tier_all') {
    const matchedTier = m.tiers.filter(t => actual >= t.min).at(-1) ?? null;
    return {...m, actual, matchedTier, earned: safeRound(mul(volume, decimal(matchedTier?.bonusCents ?? 0)))};
  }
  if (m.mode === 'unit_tier_progressive') {
    let total = zero;
    const breakdown = m.tiers.map((tier, index) => {
      const end = Math.min(actual,m.tiers[index+1]?.min ?? actual);
      const quantity = end <= tier.min ? zero : sub(decimal(end),decimal(tier.min));
      total = add(total,mul(quantity,decimal(tier.bonusCents)));
      return {quantity:numeric(quantity),rateCents:tier.bonusCents};
    });
    return {...m,actual,breakdown,earned:safeRound(total)};
  }
  let factor;
  if (m.mode === 'unit') factor = volume;
  else if (m.mode === 'threshold') factor = decimal(actual >= m.target ? 1 : 0);
  else if (m.mode === 'ratio' && m.target > 0) {
    const ratio = div(volume,decimal(m.target));
    const cap = div(decimal(m.cap),decimal(100));
    factor = compare(ratio,cap)>0 ? cap : ratio;
  } else fail(422,'Некорректная сохранённая мотивация.');
  return {...m,actual,earned:safeRound(mul(decimal(m.bonusCents),factor))};
}
