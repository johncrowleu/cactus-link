// Shared (browser and tests) Excel/TSV mapping for individual motivation rules.
export const modeLabels=[['prorated','По норме часов'],['workdays','По рабочим дням (ОТ и К)'],['fixed','Фиксированный оклад'],['hourly','Почасовая ставка']];
export const metricLabels=[['unit','KPI · оплата за единицу'],['unit_tier_all','KPI · ступени за весь объём'],['unit_tier_progressive','KPI · прогрессивные ступени'],['range','Премия · диапазон'],['threshold','Премия · при достижении цели'],['ratio','Старый режим · пропорционально цели']];
const oldHeader=['Код сотрудника','ФИО','Тип расчёта','Ставка, ₽','Норма часов','KPI','Цель','Премия, ₽','Метод KPI','Предел, %'];
const v6Header=['Код сотрудника','ФИО','Тип начисления','Оклад / ставка, ₽','Норма часов','Показатель','Цель (для премии)','Ставка за ед. / премия, ₽','Вид показателя','Предел, % (старый)'];
export const motivationHeader=['Код сотрудника','ФИО','Тип начисления','Оклад / ставка, ₽','Норма часов','Показатель','Единица измерения','Вид показателя','От (включительно)','До (включительно)','Ставка за единицу / премия, ₽','Предел, % (старый)'];
const modeName=Object.fromEntries(modeLabels),metricName=Object.fromEntries(metricLabels);
const extendedHeader=[...motivationHeader,'Код расширенного правила (JSON)'];
export function motivationRows(employees,configs){const extended=[...configs.values()].some(c=>c.templateName||c.metrics.some(m=>['band','conditional_unit'].includes(m.mode)));return [extended?extendedHeader:motivationHeader,...employees.flatMap(e=>{const c=configs.get(e.id),base=[e.id,e.name,modeName[c?.mode||'workdays'],c?c.baseCents/100:'',c?c.normMinutes/60:''];return (c?.metrics.length?c.metrics:[null]).flatMap(m=>{
 if(!m)return [[...base,'','','','','','','']];
 if(['band','conditional_unit'].includes(m.mode))return [[...base,m.name,m.unit||'',m.mode,'','','','',JSON.stringify(m)]];
 if(['range','unit_tier_all','unit_tier_progressive'].includes(m.mode))return m.tiers.map(t=>[...base,m.name,m.unit||'',metricName[m.mode],t.min,t.max??'',t.bonusCents/100,'']);
 return [[...base,m.name,m.unit||'',metricName[m.mode],m.mode==='unit'?'':m.target,'',m.bonusCents/100,m.mode==='ratio'?m.cap:'']];
 });})];}
export function motivationImport(text){
 const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(r=>r.trim()).map(r=>r.split('\t'));const type=lines[0]?.join('|')===extendedHeader.join('|')?'extended':lines[0]?.join('|')===motivationHeader.join('|')?'new':[oldHeader.join('|'),v6Header.join('|')].includes(lines[0]?.join('|'))?'legacy':null;
 if(!type)throw Error('Используй заголовки скачанного шаблона.');if(lines.length>20001)throw Error('Слишком много строк в одном импорте. Раздели файл.');
 const grouped=new Map(),num=(s,line)=>{if(s===undefined||s.trim()==='')throw Error(`Строка ${line}: заполни числовое поле.`);const v=Number(s.replace(',','.'));if(!Number.isFinite(v)||v<0)throw Error(`Строка ${line}: проверь число.`);return v;};
 const code=(labels,v)=>labels.find(([k,label])=>k===v||label===v)?.[0];
 for(let i=1;i<lines.length;i++){
   const row=lines[i].map(x=>x.trim()),line=i+1;
   let [id,,modeText,base,norm,metric,unit,kind,from,to,amount,cap]=row;
   if(type==='legacy'){unit='';from=row[6];to='';amount=row[7];kind=row[8];cap=row[9];}
   if(!base&&!metric)continue;
   const mode=code(modeLabels,modeText);if(!id||!mode)throw Error(`Строка ${line}: проверь код сотрудника и тип начисления.`);
   const c={mode,base:num(base,line),normHours:norm?num(norm,line):0,metrics:[]};if(!grouped.has(id))grouped.set(id,c);const g=grouped.get(id);
   if(g.mode!==mode||g.base!==c.base||g.normHours!==c.normHours)throw Error(`Строка ${line}: основная ставка одного сотрудника должна совпадать.`);
   if(!metric)continue;if(type==='extended'&&row[12]){let m;try{m=JSON.parse(row[12]);}catch{throw Error(`Строка ${line}: повреждено расширенное правило.`);}if(!['band','conditional_unit'].includes(m.mode)||m.name!==metric||!Array.isArray(m.tiers)||g.metrics.some(x=>x.name===m.name))throw Error(`Строка ${line}: проверь расширенное правило.`);g.metrics.push({...m,tiers:m.tiers.map(t=>({...t,bonus:t.bonusCents/100}))});continue;}const method=code(metricLabels,kind);if(!method)throw Error(`Строка ${line}: выбери вид показателя.`);
   if(['range','unit_tier_all','unit_tier_progressive'].includes(method)){
     let m=g.metrics.find(x=>x.name.toLocaleLowerCase('ru')===metric.toLocaleLowerCase('ru'));
     if(!m){m={name:metric,unit:unit||'',mode:method,tiers:[]};g.metrics.push(m);}
     if(m.mode!==method||m.unit!==(unit||''))throw Error(`Строка ${line}: у одного показателя должны совпадать вид и единица.`);
     if(method!=='range'&&to)throw Error(`Строка ${line}: для ступеней KPI поле «До» оставь пустым.`);m.tiers.push({min:num(from,line),...(method==='range'?{max:to?num(to,line):null}:{}),bonus:num(amount,line)});
   }else{if(g.metrics.some(m=>m.name.toLocaleLowerCase('ru')===metric.toLocaleLowerCase('ru')))throw Error(`Строка ${line}: повтор показателя ${metric}.`);g.metrics.push({name:metric,unit:unit||'',target:method==='unit'?1:num(from,line),bonus:num(amount,line),mode:method,cap:cap?num(cap,line):100});}
 }
 if(!grouped.size)throw Error('Нет заполненных сотрудников для импорта.');return [...grouped].map(([id,config])=>({id,config}));
}
const bandInfo=t=>`${t.minOpen?'>' :'≥'} ${t.min}${t.max===null?'':` / ${t.maxOpen?'<':'≤'} ${t.max}`}`;
export function metricInfo(m,money){if(['band','conditional_unit'].includes(m.mode))return (m.condition?m.condition+' · ':m.period==='quarter'?'Квартал · ':'')+m.tiers.map(t=>`${bandInfo(t)}: ${money(t.bonusCents)}${m.condition?'/ед.':''}`).join('; ');const u=m.unit||'ед.';if(m.mode==='unit')return `${money(m.bonusCents)} за 1 ${u}`;if(['unit_tier_all','unit_tier_progressive'].includes(m.mode))return (m.mode==='unit_tier_all'?'Весь объём: ':'Прогрессивно: ')+m.tiers.map(t=>`от ${t.min} ${u}: ${money(t.bonusCents)}/ед.`).join('; ');if(m.mode==='range')return m.tiers.map(t=>`${t.max===null?'от '+t.min:t.min+'–'+t.max} ${u}: ${money(t.bonusCents)}`).join('; ');if(m.mode==='threshold')return `от ${m.target} ${u}: ${money(m.bonusCents)}`;return `Цель ${m.target} ${u} · предел ${m.cap}%`;}

export function metricResultInfo(m,money){if(m.skipped)return 'Начисляется в конце квартала';if(m.mode==='conditional_unit')return `${m.condition}: ${m.conditionActual}% · ${m.actual} × ${money(m.matchedTier?.bonusCents??0)}`;if(m.mode==='band')return m.matchedTier?`${bandInfo(m.matchedTier)}: ${money(m.earned)}`:'Нет диапазона';if(m.mode==='unit_tier_all')return m.matchedTier?`${m.actual} × ${money(m.matchedTier.bonusCents)}`:'Порог не достигнут';if(m.mode==='unit_tier_progressive')return (m.breakdown||[]).filter(t=>t.quantity>0).map(t=>`${t.quantity} × ${money(t.rateCents)}`).join(' + ')||'0';return metricInfo(m,money);}
