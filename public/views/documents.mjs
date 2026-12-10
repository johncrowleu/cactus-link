import {pickerMarkup,picked} from '../people-picker.mjs?v=26.11.68';
// documents: isolated view module. All dependencies are supplied by the application shell.
export function createDocumentsViews(appContext) {
const documentLabels={
  'ДАТА_С':'Начало','ДАТА_ПО':'Окончание','ДНЕЙ':'Количество дней','СТАРАЯ_ДАТА_С':'Прежняя дата начала',
  'СТАРАЯ_ДАТА_ПО':'Прежняя дата окончания','НОВАЯ_ДАТА_С':'Новая дата начала',
  'НОВАЯ_ДАТА_ПО':'Новая дата окончания','ОСНОВАНИЕ':'Основание','ДАТА_УВОЛЬНЕНИЯ':'Дата увольнения',
  'МЕСЯЦ_АВАНСА':'Месяц аванса','СУММА':'Сумма','ПРИЧИНА':'Причина',
  'НОВАЯ_ДОЛЖНОСТЬ':'Новая должность в родительном падеже','ДАТА_ПЕРЕВОДА':'Дата перевода'
};

async function documentsView(ticket,selected=null){
 const data=appContext.snapshot.documents??await appContext.api('/documents');if(ticket!==appContext.viewNo)return;
 const template=data.templates.find(document=>document.id===selected);
 appContext.layout(`<h1>Оформление документов</h1><details class="doc-secondary-tools"><summary>Дополнительно · документы</summary><div class="row section-links"><a class="btn" href="#library">Библиотека · загрузка документов</a>${appContext.user.owner?'<a class="btn" href="#hrarchive">Архив HR</a>':''}</div></details>
 <section class="panel section doc-template-list" ${template?'hidden':''}>${data.templates.length>6?'<label class="lab">Поиск бланка<input id="docSearch" type="search" placeholder="Название документа"></label>':''}${data.templates.length?data.templates.map(d=>`<button class="doc-choice" data-template="${appContext.esc(d.id)}">${appContext.esc(d.title)}</button>`).join(''):'<p>Шаблоны документов пока не загружены.</p>'}</section>
 ${template?`<section class="panel section"><h2>${appContext.esc(template.title)}</h2><form id="printDocument">
   <label class="lab">Сотрудник<select name="employeeId" required>${appContext.options(data.employees.map(e=>[e.id,e.name]),appContext.user.id)}</select></label>
   ${template.fields.map(key=>`<label class="lab">${appContext.esc(documentLabels[key]??key)}<input name="${appContext.esc(key)}" type="${key.includes('ДАТА_')?'date':'text'}" maxlength="180" required></label>`).join('')}
   <div class="row"><button type="submit" name="format" value="pdf" class="primary" ${data.printIds?.length===0?'hidden':''}>Печать / PDF</button><button type="submit" name="format" value="docx" ${data.generateIds?.length===0?'hidden':''}>Скачать DOCX</button></div>
 </form><div id="docReady" class="row"></div></section>`:''}`);
 const search=appContext.$('docSearch');
 if(search)search.oninput=()=>{const term=search.value.trim().toLocaleLowerCase('ru');for(const b of appContext.root.querySelectorAll('[data-template]'))b.hidden=!b.textContent.toLocaleLowerCase('ru').includes(term);};
 for(const b of appContext.root.querySelectorAll('[data-template]'))b.onclick=()=>{location.hash='documents/'+encodeURIComponent(b.dataset.template);};
 const form=document.getElementById('printDocument');if(!form)return;
 let revision=0;
 const invalidate=()=>{revision++;appContext.$('docReady').replaceChildren();if(appContext.documentUrl){URL.revokeObjectURL(appContext.documentUrl);appContext.documentUrl=null;}};
 form.addEventListener('input',invalidate);form.addEventListener('change',invalidate);
 for(const [start,end] of [['ДАТА_С','ДАТА_ПО'],['СТАРАЯ_ДАТА_С','СТАРАЯ_ДАТА_ПО'],['НОВАЯ_ДАТА_С','НОВАЯ_ДАТА_ПО']]){
   const from=form.elements[start],to=form.elements[end];if(from&&to)from.addEventListener('input',()=>{to.min=from.value;});
 }
 const checkFormats=()=>{for(const b of form.querySelectorAll('[name=format]')){const ids=b.value==='pdf'?data.printIds:data.generateIds;b.disabled=!!ids&&!ids.includes(form.elements.employeeId.value);}};form.elements.employeeId.onchange=checkFormats;checkFormats();
 form.onsubmit=async event=>{
   event.preventDefault();
   const preparedRevision=revision;
   const format=event.submitter?.value||'pdf', {employeeId,...fields}=appContext.formValues(form);
   const buttons=Array.from(form.querySelectorAll('button'));buttons.forEach(b=>b.disabled=true);
   try{
     const gen=appContext.sessionGen;const response=await fetch('/api/documents/'+encodeURIComponent(template.id)+'/generate',{method:'POST',signal:appContext.sessionAbort.signal,
       headers:{'Content-Type':'application/json','X-Cactus-Employee':appContext.user.id},body:JSON.stringify({format,employeeId,fields})});
     if(gen!==appContext.sessionGen)throw new DOMException('Сессия изменилась','AbortError');
     if(!response.ok){const data=await response.json();throw Error(data.error||'Ошибка печати.');}
     if(ticket!==appContext.viewNo||!form.isConnected)return;
     const blob=await response.blob();
     if(preparedRevision!==revision||gen!==appContext.sessionGen||ticket!==appContext.viewNo||!form.isConnected)return;
     if(appContext.documentUrl)URL.revokeObjectURL(appContext.documentUrl);
     appContext.documentUrl=URL.createObjectURL(blob);
     const link=document.createElement('a');link.className='btn';link.href=appContext.documentUrl;
     if(format==='pdf'){link.textContent='Скачать PDF';link.download='CACTUS-document.pdf';const preview=document.createElement('iframe');preview.className='workspace-file-preview';preview.title='Предпросмотр PDF';preview.src=appContext.documentUrl;const external=document.createElement('a');external.className='btn';external.href=appContext.documentUrl;external.target='_blank';external.rel='noopener';external.textContent='Открыть отдельно / печать';document.getElementById('docReady').replaceChildren(link,external,preview);return;}
     else{link.textContent='Скачать готовый DOCX';link.download=decodeURIComponent(response.headers.get('content-disposition').split("''").at(-1));}
     document.getElementById('docReady').replaceChildren(link);
     if(format==='docx')link.click();
   }catch(e){appContext.error(e);}finally{checkFormats();}
 };
}

async function libraryView(ticket,selected=null){const data=await appContext.api('/plus/library'),dir=data.canWrite?await appContext.api('/directory'):null;if(ticket!==appContext.viewNo)return;
 if(selected){const doc=data.documents.find(x=>x.id===selected);if(!doc)throw Error('Документ недоступен.');return await libraryPreview(ticket,doc);}
 const visibilityLabels=[['private','Частный · только загрузивший и владелец'],['public','Публичный · все сотрудники'],['restricted','Выборочный · отделы и сотрудники']];const recipients=(doc={})=>`<div class="share-recipients" data-picker-group="multiple" hidden><div class="plus-grid">${pickerMarkup(dir.departments.filter(d=>d.active),doc.departments||[],'departments','Отделы',appContext.esc)}${pickerMarkup(dir.employees.filter(e=>e.active),doc.employees||[],'employees','Сотрудники',appContext.esc)}</div><p>Доступ к отделу проверяется при каждом открытии.</p></div>`;
 appContext.layout(appContext.pageTitle('Библиотека документов','Загружай документы, управляй доступностью и открывай для печати.')+`<div class="row section-links"><a class="btn" href="#documents">Шаблоны документов</a></div>${data.canWrite?`<details class="panel section compact-upload"><summary>＋ Добавить документ</summary><form id="libraryUpload">${appContext.field('Название','name="title" required maxlength="150"')}<label class="lab">Файл до 50 МиБ<input type="file" name="file" required accept=".pdf,.docx,.xlsx,.png,.jpg,.jpeg"></label><label class="lab">Доступ<select name="visibility">${appContext.options(visibilityLabels,'private')}</select></label>${recipients()}<button type="submit" class="primary">Загрузить документ</button></form></details>`:''}<section class="panel section"><h2>Документы</h2>${data.documents.map(d=>`<article class="item-card"><div class="row between"><div><strong>${appContext.esc(d.title)}</strong><p>${appContext.esc(d.filename)} · ${Math.ceil(d.size/1024)} КБ · ${visibilityLabels.find(x=>x[0]===d.visibility)?.[1]||''}</p></div><a class="btn" href="#library/${appContext.esc(d.id)}">Открыть</a></div>${data.canWrite?`<details><summary>Изменить доступ</summary><form data-share="${appContext.esc(d.id)}"><label class="lab">Видимость<select name="visibility">${appContext.options(visibilityLabels,d.visibility)}</select></label>${recipients(d)}<button type="submit">Сохранить доступ</button></form></details>`:''}</article>`).join('')||'<p>Документов пока нет.</p>'}</section>`);
 function wire(f,fn){const sync=()=>{f.querySelector('.share-recipients').hidden=f.elements.visibility.value!=='restricted';};f.elements.visibility.onchange=sync;sync();f.onsubmit=appContext.run(f.querySelector('[type=submit]'),async()=>{const d=new FormData(f),visibility=d.get('visibility'),access={visibility,departments:visibility==='restricted'?picked(f,'departments'):[],employees:visibility==='restricted'?picked(f,'employees'):[]};await fn(d,access);await libraryView(++appContext.viewNo);});}const up=appContext.$('libraryUpload');if(up)wire(up,async(d,access)=>{const f=d.get('file');if(access.visibility==='public'&&!confirm('Документ станет доступен всем авторизованным сотрудникам. Продолжить?'))return;await appContext.api('/plus/library',{title:d.get('title'),...await appContext.uploadFile(f,'document'),...access});});appContext.root.querySelectorAll('[data-share]').forEach(f=>{wire(f,async(d,a)=>{if(a.visibility==='public'&&!confirm('Открыть доступ всем сотрудникам?'))return;await appContext.api('/plus/library/'+f.dataset.share,a);});});}
async function libraryPreview(ticket,doc){
 const path='/api/plus/library/'+encodeURIComponent(doc.id),g=appContext.sessionGen;
 const canPreview=['application/pdf','image/jpeg','image/png'].includes(doc.mime);
 appContext.layout(appContext.pageTitle(doc.title,doc.filename)+`<section class="panel section"><div class="row actions"><a class="btn primary" href="${path}" download>Скачать</a>${canPreview?`<a class="btn" href="${path}" target="_blank" rel="noopener">Открыть отдельно / печать</a>`:''}</div><div id="libraryPreview" role="status">${canPreview?'Загрузка предпросмотра…':'Формат доступен для скачивания.'}</div></section>`);
 if(!canPreview)return;
 const host=appContext.$('libraryPreview');
 try{const res=await fetch(path,{signal:appContext.sessionAbort.signal,headers:{'X-Cactus-Employee':appContext.user.id}});if(!res.ok)throw Error('Не удалось открыть документ.');const blob=await res.blob();if(ticket!==appContext.viewNo||g!==appContext.sessionGen||!host.isConnected)return;if(blob.type.split(';')[0]!==doc.mime)throw Error('Формат файла не совпадает с заявленным.');if(appContext.documentUrl)URL.revokeObjectURL(appContext.documentUrl);appContext.documentUrl=URL.createObjectURL(blob);const el=document.createElement(doc.mime==='application/pdf'?'iframe':'img');el.className='workspace-file-preview';if(el.tagName==='IFRAME')el.title=doc.title;else el.alt=doc.title;el.src=appContext.documentUrl;host.replaceChildren(el);}
 catch(e){if(ticket===appContext.viewNo&&g===appContext.sessionGen&&host.isConnected)host.textContent=e.name==='AbortError'?'':'Предпросмотр недоступен. Скачай файл или открой отдельно.';}
}
return {documentsView, libraryView, documentLabels};
}
