import {resolveMotivationCatalog,unresolvedCatalogFields,cleanCatalog,catalogImportDecisions} from '../motivation-catalog.mjs';
import {prepareMotivationPDF} from '../motivation-pdf.mjs';
import {MAX_PDF,MAX_PDF_MB} from '../motivation-ai-limits.mjs';
// The motivation editor is the only review/save surface. AI never saves rules.
export function bindMotivationAI(form,ctx,{id,employeeName,applyConfig,catalog=[],onApply,isCurrent,hasUnsaved,getDraftStamp}){
 const section=form.closest('details');
 const host=document.createElement('div');host.className='pay-ai-upload';host.id='payMotivationUpload';
 host.innerHTML=`<div class="pay-ai-upload-row"><button type="button" data-ai-open class="btn">Загрузить PDF</button><input type="file" accept="application/pdf,.pdf" data-ai-file hidden aria-label="PDF мотивации"><span class="pay-ai-spinner" aria-hidden="true" hidden></span><span role="status" aria-live="polite" data-ai-status></span></div><small class="muted">Выбор PDF (до ${MAX_PDF_MB} МБ, до 8 страниц) разрешает обработку его содержимого и названий доступных показателей в Cloudflare Workers AI. Только разрешённые компанией документы; в тестовой среде — обезличенные.</small>`;
 (section||form).before(host);
 const review=document.createElement('div');review.className='pay-ai-inline-review';review.hidden=true;form.prepend(review);
 const infoHost=form.querySelector('[data-ai-information]');
 const pending=document.createElement('div');pending.className='pay-ai-inline-review';pending.hidden=true;form.before(pending);
 const file=host.querySelector('[data-ai-file]'),open=host.querySelector('[data-ai-open]'),status=host.querySelector('[data-ai-status]'),spinner=host.querySelector('.pay-ai-spinner');let busy=false;
 open.setAttribute('aria-label','Загрузить PDF мотивации для '+employeeName+' в Workers AI');
 const current=()=>isCurrent()&&host.isConnected&&form.isConnected&&!host.closest('[hidden]');
 const make=(tag,value,cls)=>{const el=document.createElement(tag);el.textContent=value;if(cls)el.className=cls;return el;};
 function renderReview(d){review.replaceChildren();review.hidden=false;
  infoHost?.replaceChildren();
  const info=make('details','','pay-ai-information');info.append(make('summary','Информация об импорте PDF'));
  (infoHost||review).append(info);
  review.append(make('p','PDF заполнен. Проверь условия перед сохранением.','pay-ai-review-note'));
  if(d.warnings?.length||!d.baseKnown){const box=make('div','','pay-ai-warnings');box.append(make('strong','Требуется ручная проверка'));if(!d.baseKnown)box.append(make('p','Основная оплата не определена. Заполни её вручную.'));for(const w of d.warnings||[])box.append(make('p',w));review.append(box);}
  if(d.mappings?.length){const map=make('details','');map.append(make('summary','Сопоставление показателей'));for(const m of d.mappings)map.append(make('p',(m.matched?'Из списка: ':'Новый / проверить: ')+m.from+(m.from!==m.to?' → '+m.to:'')+' ('+m.unit+')'));info.append(map);}
  const evidence=make('details','');evidence.append(make('summary','Источник: строки документа'));for(const e of d.evidence||[])evidence.append(make('strong',e.label),make('blockquote',e.source));const original=make('details','');original.append(make('summary',d.scanned?'Текст, распознанный OCR':'Текст документа'),make('pre',d.sourceText||''));evidence.append(original);info.append(evidence);
 }
 open.onclick=()=>{if(!busy&&current())file.click();};
 file.onchange=async()=>{const f=file.files?.[0];file.value='';if(!f||busy||!current())return;
  if(f.size>MAX_PDF){status.textContent=`PDF больше ${MAX_PDF_MB} МБ.`;return;}if(!/\.pdf$/i.test(f.name)&&f.type!=='application/pdf'){status.textContent='Выбери PDF-файл.';return;}
  if(hasUnsaved?.()&&!confirm('Заменить несохранённые условия данными из PDF?'))return;
  pending.hidden=true;pending.replaceChildren();const stamp=getDraftStamp?.();busy=true;open.disabled=true;spinner.hidden=false;host.setAttribute('aria-busy','true');status.textContent='Идёт сканирование документа…';
  try{const prepared=await prepareMotivationPDF(f,message=>{if(current())status.textContent=message;});
   if(!current())return;status.textContent='Идёт анализ условий оплаты…';
   const result=await ctx.api('/plus/motivation-ai',{id,consent:true,...prepared,catalog:cleanCatalog(catalog)});
   if(!current())return;
   if(getDraftStamp&&getDraftStamp()!==stamp){status.textContent='Мотивация изменилась во время сканирования. Результат не применён. Загрузи PDF повторно.';return;}
   if(!result?.config||!Array.isArray(result.config.metrics)||(!result.baseKnown&&!result.config.metrics.length))throw Error('Условия оплаты не распознаны. Черновик не изменён.');
   function apply(decisions){
    if(!current()||getDraftStamp&&getDraftStamp()!==stamp)throw Error('Мотивация изменилась. Загрузи PDF повторно.');
    const d=resolveMotivationCatalog(result,catalog,decisions);
    if((d.incomplete||!d.baseKnown)&&!confirm('Распознаны не все условия. Применить частичный результат? Несогласованные условия нужно заполнить вручную.')){status.textContent='Частичный результат не применён.';return;}
    applyConfig(d.config);
    if(d.documentPosition&&!d.documentPosition.position)form.elements.motivationPosition.value='';
    if(!d.baseKnown){form.elements.base.value='';const mode=form.elements.mode;if(!Array.from(mode.options).some(o=>o.value==='')){const o=document.createElement('option');o.value='';o.textContent='Выбери способ оплаты';mode.prepend(o);}mode.value='';mode.required=true;mode.dispatchEvent(new Event('input',{bubbles:true}));}
    pending.hidden=true;pending.replaceChildren();renderReview(d);onApply(d);if(section)section.open=true;status.textContent=d.incomplete||!d.baseKnown?'Частичный результат — проверь условия.':'Условия перенесены в форму.';
   }
   const unresolved=unresolvedCatalogFields(result.config,catalog,{includeEmpty:true});
   if(!unresolved.length){apply([]);return;}
   const suggestions=Array.isArray(result.catalogSuggestions)?result.catalogSuggestions:[];
   const auto=catalogImportDecisions(result.config,catalog,suggestions);
   if(auto.every(Boolean)){apply(auto);return;}
   pending.replaceChildren();pending.hidden=false;
   pending.append(make('strong','Уточни показатели из PDF'),make('p','Для остальных условий найдены совпадения. Выбери существующие показатели для строк ниже. Ставки и диапазоны останутся из документа. Пока мотивация не изменена.','muted'));
   const selects=unresolved.map((f,fieldIndex)=>{
    const label=make('label','','lab');label.append(make('span',f.name+' · '+f.unit+' · '+(f.period==='quarter'?'квартал':'месяц')));
    const select=make('select','');select.dataset.nativeControl='true';const addOption=(value,text)=>{const option=make('option',text);option.value=value;select.append(option);};
    addOption('','Выбери показатель из списка');
    const suggestion=suggestions.find(s=>s.from===f.name&&s.fromUnit===f.unit&&s.period===f.period);
    f.candidates.forEach((c,i)=>addOption(String(i),c.name+' ('+c.unit+')'+(suggestion?.to===c.name&&suggestion?.toUnit===c.unit?' — предлагает ИИ':'')));
    addOption('new','Создать новый показатель (нет в списке)');if(auto[fieldIndex])select.value=String(f.candidates.indexOf(auto[fieldIndex]));label.append(select);pending.append(label);return select;
   });
   const buttons=make('div','','pay-ai-upload-row'),commit=make('button','Перенести в мотивацию','btn primary'),cancel=make('button','Отмена','btn');commit.type=cancel.type='button';commit.disabled=selects.some(s=>s.value==='');
   for(const select of selects)select.onchange=()=>{commit.disabled=selects.some(s=>s.value==='');};
   commit.onclick=()=>{try{apply(selects.map((s,i)=>s.value==='new'?{create:true}:unresolved[i].candidates[Number(s.value)]));}catch(e){status.textContent=e.message;}};
   cancel.onclick=()=>{pending.hidden=true;pending.replaceChildren();status.textContent='Импорт отменён. Мотивация не изменена.';};buttons.append(commit,cancel);pending.append(buttons);if(section)section.open=true;status.textContent='Уточни соответствия показателей.';pending.scrollIntoView({block:'nearest',behavior:'instant'});
  }catch(e){if(current())status.textContent=e.message||'Не удалось распознать документ. Попробуй ещё раз.';}
  finally{busy=false;open.disabled=false;spinner.hidden=true;host.removeAttribute('aria-busy');}
 };
 return host;
}
