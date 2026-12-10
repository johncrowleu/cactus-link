import {companyPaper,companyWordXml} from './company-paper.mjs';
import {combinedScope,requireEmployee,allowedIds} from './access-policy.mjs';
import {RequestError} from './core/http.mjs';
import {objectRef} from './storage.mjs';
import {documentFontBytes} from './document-font.mjs';

export const documentTypes={
  vacation:['ДАТА_С','ДАТА_ПО','ДНЕЙ'],
  transfer:['СТАРАЯ_ДАТА_С','СТАРАЯ_ДАТА_ПО','НОВАЯ_ДАТА_С','НОВАЯ_ДАТА_ПО','ДНЕЙ','ОСНОВАНИЕ'],
  dayoff:['ДАТА_С','ДАТА_ПО','ДНЕЙ'],
  dismissal:['ДАТА_УВОЛЬНЕНИЯ'],
  advance:['МЕСЯЦ_АВАНСА','СУММА','ПРИЧИНА'],
  position_transfer:['НОВАЯ_ДОЛЖНОСТЬ','ДАТА_ПЕРЕВОДА'],
  hire:['ДАТА_ПРИЕМА'],memo:['ТЕМА','ТЕКСТ'],explanation:['ДАТА_СОБЫТИЯ','ТЕКСТ'],custom:[]
};
const automatic=['ФИО','ФИО_КОРОТКОЕ','ДОЛЖНОСТЬ','РУКОВОДИТЕЛЬ_КОРОТКО','ОТДЕЛ','ДАТА_ДОКУМЕНТА'];
const permitted=new Set([...automatic,...Object.values(documentTypes).flat()]);
const marker=/\{([А-ЯЁ_]+)\}/g;
const wordType='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const xmlEscape=value=>String(value).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[c]);
const shortName=name=>{const [family,...rest]=name.trim().split(/\s+/u);return family+(rest.length?' '+rest.map(x=>x[0].toUpperCase()+'.').join(''):'');};
const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
const blobSize=value=>value?.byteLength??value?.length??0;
const textDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Vladivostok'}).format(new Date());
const dayCount=(a,b)=>Math.floor((Date.parse(b)-Date.parse(a))/86400000)+1;

export async function ordinaryDocx(bytes,fields) {
  const {unzipSync,zipSync,strFromU8,strToU8}=await import('fflate');
  const files=unzipSync(Uint8Array.from(bytes));
  for(const name of Object.keys(files)) {
    if(!/^word\/(?:document|header\d+|footer\d+)\.xml$/.test(name))continue;
    const xml=strFromU8(files[name]).replace(marker,(full,key)=>{
      if(!Object.hasOwn(fields,key))throw new RequestError(422,'В шаблоне есть незаполненное поле.');
      return xmlEscape(fields[key]);
    });
    files[name]=strToU8(xml);
  }
  return zipSync(files,{level:1});
}

export async function printablePdf(bytes,layout,fontBytes,fields) {
  const [{PDFDocument,rgb},{default:fontkit}]=await Promise.all([import('pdf-lib'),import('@pdf-lib/fontkit')]);
  const pdf=await PDFDocument.load(Uint8Array.from(bytes));
  pdf.registerFontkit(fontkit);
  const font=await completeFont(pdf,fontBytes,fontkit);
  for(const line of layout){
    const page=pdf.getPage(line.page);
    const text=printableText(line.text.replace(marker,(_,key)=>fields[key]??''),font);
    const width=font.widthOfTextAtSize(text,line.size);
    const fit=width>line.width?line.size*line.width/width:line.size;
    if(fit<7)throw new RequestError(422,'Текст слишком длинный для печатной формы. Сократи его или скачай DOCX.');
    const x=line.align==='right'?line.x-font.widthOfTextAtSize(text,fit):line.x;
    page.drawText(text,{x,y:page.getHeight()-line.baseline,size:fit,font,color:rgb(0,0,0)});
  }
  return pdf.save();
}

function documentAccess(user){if(!user.canDocs)throw new RequestError(403,'Раздел «Документы» недоступен.');}
function validDate(value,label='Проверь дату.'){
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\d$/.test(value))throw new RequestError(422,label);
 const d=new Date(value+'T00:00:00Z');if(!Number.isFinite(d.valueOf())||d.toISOString().slice(0,10)!==value)throw new RequestError(422,label);return value;
}
function rawValue(key,value){
 if(typeof value!=='string')throw new RequestError(422,'Заполни поле «'+key+'».');
 const multiline=key==='ТЕКСТ',max=multiline?6000:key==='ОСНОВАНИЕ'||key==='ПРИЧИНА'?500:180;
 value=value.trim();if(!value||value.length>max||(!multiline&&/[\u0000-\u001f]/.test(value))||(multiline&&/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)))throw new RequestError(422,'Заполни поле «'+key+'».');
 if(key.startsWith('ДАТА_')||key.includes('_ДАТА_'))return validDate(value);
 if(key==='ДНЕЙ'&&(!/^[1-9]\d{0,2}$/.test(value)||Number(value)>366))throw new RequestError(422,'Проверь количество дней.');
 if(key==='МЕСЯЦ_АВАНСА'&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))throw new RequestError(422,'Проверь месяц аванса.');
 if(key==='СУММА'&&!/^[0-9]{1,8}(?:[,.][0-9]{1,2})?$/.test(value))throw new RequestError(422,'Проверь сумму.');
 return value;
}
function displayValue(key,value){if(key==='МЕСЯЦ_АВАНСА'&&/^\d{4}-\d{2}$/.test(value)){const months=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];return months[Number(value.slice(5))-1]+' '+value.slice(0,4)+' г.';}return key.startsWith('ДАТА_')||key.includes('_ДАТА_')?value.slice(8,10)+'.'+value.slice(5,7)+'.'+value.slice(0,4):value;}

export async function documentCatalogue(db,user){
  documentAccess(user);
  const scope=combinedScope(user,['documents.generate','documents.print']);
  const [rows,employees]=await db.batch([
    db.prepare('SELECT id,title,kind,fields_json,body_text,updated_at FROM document_templates WHERE active=1 ORDER BY title'),
    db.prepare(`SELECT id,display_name AS name,department FROM employees WHERE active=1 AND ${scope.sql} ORDER BY display_name,id`).bind(...scope.args)
  ]);
  return {templates:rows.results.map(({fields_json,...rest})=>({...rest,fields:JSON.parse(fields_json).filter(f=>!automatic.includes(f)&&permitted.has(f))})),employees:employees.results,
    generateIds:await allowedIds(db,user,'documents.generate'),printIds:await allowedIds(db,user,'documents.print'),canManage:!!user.owner};
}

export async function prefillDocument(db,user,input){
 documentAccess(user);const employeeId=String(input.employeeId||user.id);await requireEmployee(db,user,'documents.generate',employeeId);
 const kind=String(input.kind||'vacation');if(!['vacation','transfer'].includes(kind))throw new RequestError(422,'Автозаполнение доступно для отпуска и переноса.');
 const requested=typeof input.vacationId==='string'&&/^[a-f0-9-]{36}$/.test(input.vacationId)?input.vacationId:null;
 const today=textDay();
 const vacation=requested?await q(db,`SELECT * FROM vacations WHERE id=? AND employee_id=? AND status='approved'`,requested,employeeId).first():
   await q(db,`SELECT * FROM vacations WHERE employee_id=? AND status='approved' ORDER BY CASE WHEN starts>=? THEN 0 ELSE 1 END,CASE WHEN starts>=? THEN starts ELSE NULL END ASC,CASE WHEN starts<? THEN starts ELSE NULL END DESC LIMIT 1`,employeeId,today,today,today).first();
 const year=Number(vacation?.starts?.slice(0,4)||input.year||today.slice(0,4));
 const [entitlement,usedRows]=await db.batch([q(db,'SELECT days FROM vacation_entitlements WHERE employee_id=? AND year=?',employeeId,year),q(db,`SELECT starts,ends FROM vacations WHERE employee_id=? AND status='approved' AND starts<=? AND ends>=?`,employeeId,year+'-12-31',year+'-01-01')]);
 let used=0;for(const row of usedRows.results){const a=row.starts<year+'-01-01'?year+'-01-01':row.starts,b=row.ends>year+'-12-31'?year+'-12-31':row.ends;used+=dayCount(a,b);}
 const entitled=entitlement.results[0]?.days??36,remaining=entitled-used;
 if(!vacation)return {employeeId,year,entitled,used,remaining,vacation:null,fields:{}};
 const days=dayCount(vacation.starts,vacation.ends),fields=kind==='transfer'?{'СТАРАЯ_ДАТА_С':vacation.starts,'СТАРАЯ_ДАТА_ПО':vacation.ends,'ДНЕЙ':String(days),'ОСНОВАНИЕ':vacation.reason||'Перенос запланированного отпуска'}:{'ДАТА_С':vacation.starts,'ДАТА_ПО':vacation.ends,'ДНЕЙ':String(days)};
 return {employeeId,year,entitled,used,remaining,vacation:{id:vacation.id,starts:vacation.starts,ends:vacation.ends,planned_starts:vacation.planned_starts||vacation.starts,planned_ends:vacation.planned_ends||vacation.ends},fields};
}

export async function prepareDocument(db,user,doc,employeeId,inputFields={}){
 const [employee,manager]=await db.batch([db.prepare('SELECT display_name,position_genitive,department,department_id FROM employees WHERE id=? AND active=1').bind(employeeId),db.prepare(`SELECT e.display_name FROM employees e JOIN accounts a ON a.employee_id=e.id WHERE a.role_key='owner' AND a.active=1 AND e.active=1 ORDER BY a.id LIMIT 1`)]);
 const person=employee.results[0],head=manager.results[0];if(!doc||!person)throw new RequestError(404,'Документ или сотрудник недоступен.');
 // A missing addressee must not prevent printing a paper form. HR can complete a blank line on paper.
 const deptHead=person.department_id?await q(db,'SELECT e.display_name FROM departments d JOIN employees e ON e.id=d.leader_id AND e.active=1 WHERE d.id=? AND d.active=1',person.department_id).first():null;
 const documentHead=head?.display_name||deptHead?.display_name||'______________________';
 const raw={},resolved={'ФИО':person.display_name,'ФИО_КОРОТКОЕ':shortName(person.display_name),'ДОЛЖНОСТЬ':person.position_genitive||'______________________','РУКОВОДИТЕЛЬ_КОРОТКО':documentHead.startsWith('_')?documentHead:shortName(documentHead),'ОТДЕЛ':person.department||'Без подразделения','ДАТА_ДОКУМЕНТА':displayValue('ДАТА_ДОКУМЕНТА',textDay())};
 for(const key of JSON.parse(doc.fields_json)){
   if(!permitted.has(key))throw new RequestError(422,'Неизвестное поле исходного шаблона.');
   if(automatic.includes(key))continue;
   raw[key]=rawValue(key,inputFields[key]);resolved[key]=displayValue(key,raw[key]);
 }
 for(const [a,b] of [['ДАТА_С','ДАТА_ПО'],['СТАРАЯ_ДАТА_С','СТАРАЯ_ДАТА_ПО'],['НОВАЯ_ДАТА_С','НОВАЯ_ДАТА_ПО']])if(raw[a]&&raw[b]&&raw[a]>raw[b])throw new RequestError(422,'Дата окончания раньше начала.');
 return {raw,resolved,person};
}

function replaceFields(text,fields){return String(text).replace(marker,(_,key)=>fields[key]??'');}
async function simpleDocx(title,body,fields,paper=null){
 const {zipSync,strToU8}=await import('fflate');
 const paragraphs=replaceFields(body,fields).split('\n').map(line=>`<w:p><w:r><w:t xml:space="preserve">${xmlEscape(line)}</w:t></w:r></w:p>`).join('');
 const document=paper?companyWordXml(paper):`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`;
 return zipSync({'[Content_Types].xml':strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),'_rels/.rels':strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),'word/document.xml':strToU8(document)},{level:1});
}
// The old D1 font may contain only Cyrillic; fall back to the complete bundled font.
async function completeFont(pdf,bytes,fontkit){
 const required=[..."АаЁёЯя0123456789.,«»_— /ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map(c=>c.codePointAt(0));let selected=Uint8Array.from(bytes);
 try{const parsed=fontkit.create(selected);if(required.some(c=>!parsed.hasGlyphForCodePoint(c)))selected=documentFontBytes();}catch{selected=documentFontBytes();}
 return pdf.embedFont(selected,{subset:true});
}
function printableText(text,font){const supported=new Set(font.getCharacterSet());const clean=String(text).replace(/₽/g,'руб.').replace(/[\u00a0\u202f]/g,' ').replace(/\t/g,'    ');for(const c of clean)if(!supported.has(c.codePointAt(0)))throw new RequestError(422,'Печатная форма не поддерживает символ «'+c+'». Скачай DOCX или исправь текст.');return clean;}
function wrapLine(text,font,size,width){
 if(!text)return [''];const words=printableText(text,font).split(/\s+/),lines=[];let line='';
 for(let word of words){if(!word)continue;const next=line?line+' '+word:word;if(font.widthOfTextAtSize(next,size)<=width){line=next;continue;}if(line){lines.push(line);line='';}while(font.widthOfTextAtSize(word,size)>width){let part='';for(const char of word){if(font.widthOfTextAtSize(part+char,size)>width)break;part+=char;}if(!part)part=word.slice(0,1);lines.push(part);word=word.slice(part.length);}line=word;}
 if(line)lines.push(line);return lines.length?lines:[''];
}
async function simplePdf(title,body,fontBytes,fields,paper=null){
 const [{PDFDocument,rgb},{default:fontkit}]=await Promise.all([import('pdf-lib'),import('@pdf-lib/fontkit')]);const pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);const font=await completeFont(pdf,fontBytes,fontkit);
 const width=paper?.width||595.28,height=paper?.height||841.89,m=paper?.margin||{left:50,right:50,top:50,bottom:50},size=paper?.size||11,bodyW=width-m.left-m.right;let page=pdf.addPage([width,height]),y=height-m.top-size;
 const ensure=h=>{if(y-h<m.bottom){page=pdf.addPage([width,height]);y=height-m.top-size;}};
 const draw=(text,x,baseline=y,s=size)=>{text=printableText(text,font);if(text)page.drawText(text,{x,y:baseline,size:s,font,color:rgb(0,0,0)});};
 const block=(text,x,w,first=0)=>{const lines=wrapLine(text,font,size,w-first);for(let i=0;i<lines.length;i++){ensure(16);draw(lines[i],x+(i===0?first:0));y-=16;}};
 if(paper){const headerX=m.left+bodyW*.49;for(const line of paper.header)block(line,headerX,width-m.right-headerX);y-=34;ensure(36);draw(paper.title,m.left+(bodyW-font.widthOfTextAtSize(paper.title,size))/2);y-=38;for(const line of paper.body){block(line,m.left,bodyW,line?24:0);y-=4;}y-=30;ensure(135);draw('«___» __________ 20___ г.',m.left);const sx=m.left+bodyW*.57;draw('______________ /',sx);y-=16;block(paper.name,sx,width-m.right-sx);draw('(подпись / расшифровка)',sx,y,9);y-=38;draw('Согласовано:',m.left);y-=22;draw('____________________________',m.left);const ax=m.left+bodyW*.68;draw('______________',ax);y-=16;draw('(ФИО руководителя подразделения)',m.left,y,9);draw('(подпись)',ax,y,9);}
 else for(const source of replaceFields(body,fields).split('\n'))block(source,m.left,bodyW);
 return pdf.save();
}
async function docxPlainText(bytes){const {unzipSync,strFromU8}=await import('fflate');const files=unzipSync(Uint8Array.from(bytes)),xml=strFromU8(files['word/document.xml']||new Uint8Array());return xml.replace(/<w:tab[^>]*>/g,'\t').replace(/<\/w:p>/g,'\n').replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');}
export async function renderDocument(db,doc,resolved,format){
 const font=await q(db,"SELECT data FROM document_fonts WHERE id='body'").first(),fontBytes=blobSize(font?.data)?font.data:documentFontBytes();
 if(doc.body_text){const paper=companyPaper(doc,resolved);return format==='docx'?simpleDocx(doc.title,doc.body_text,resolved,paper):simplePdf(doc.title,doc.body_text,fontBytes,resolved,paper);}
 if(format==='docx'&&blobSize(doc.docx))return ordinaryDocx(doc.docx,resolved);
 if(format==='pdf'&&blobSize(doc.pdf_base))return printablePdf(doc.pdf_base,JSON.parse(doc.layout_json),fontBytes,resolved);
 if(format==='pdf'&&blobSize(doc.docx))return simplePdf(doc.title,await docxPlainText(doc.docx),fontBytes,resolved);
 throw new RequestError(422,'В шаблоне нет печатного содержимого. Открой редактор шаблона.');
}
function fileResponse(result,title,person,format){const filename=(title+' — '+shortName(person)).replace(/[\\/:*?"<>|\r\n]+/g,' ').slice(0,145)+'.'+format;return new Response(result,{headers:{'content-type':format==='pdf'?'application/pdf':wordType,'content-disposition':(format==='pdf'?'inline':'attachment')+"; filename*=UTF-8''"+encodeURIComponent(filename).replace(/['()]/g,x=>'%'+x.charCodeAt(0).toString(16)),'cache-control':'private, no-store','x-content-type-options':'nosniff','content-security-policy':"sandbox; default-src 'none'"}});}

export async function getDocument(db,user,id,input){
 documentAccess(user);const employeeId=typeof input.employeeId==='string'&&input.employeeId?input.employeeId:user.id;
 if(input.format!=='pdf'&&input.format!=='docx')throw new RequestError(422,'Выбери PDF или DOCX.');
 await requireEmployee(db,user,input.format==='pdf'?'documents.print':'documents.generate',employeeId);
 const doc=await q(db,'SELECT * FROM document_templates WHERE id=? AND active=1',id).first();const {resolved,person}=await prepareDocument(db,user,doc,employeeId,input.fields||{});
 return fileResponse(await renderDocument(db,doc,resolved,input.format),doc.title,person.display_name,input.format);
}

function markersFrom(text){return [...new Set([...String(text).matchAll(marker)].map(x=>x[1]))];}
function validateMarkers(fields){if(!fields.length||fields.some(key=>!permitted.has(key)))throw new RequestError(422,'В тексте есть неизвестные поля. Используй подсказки редактора.');return fields;}
export async function saveTemplate(db,user,input,bucket){
 if(!user.owner)throw new RequestError(403,'Шаблоны меняет владелец.');documentAccess(user);
 const id=input.id?String(input.id):'hr_'+crypto.randomUUID();if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id))throw new RequestError(422,'Некорректный шаблон.');
 const title=typeof input.title==='string'?input.title.trim():'';if(!title||title.length>150||/[\u0000-\u001f]/.test(title))throw new RequestError(422,'Проверь название шаблона.');
 const old=await q(db,'SELECT * FROM document_templates WHERE id=?',id).first();if(input.id&&!old)throw new RequestError(404,'Шаблон не найден.');
 let body=typeof input.body==='string'?input.body.trim():old?.body_text||'',docx=old?.docx||new Uint8Array(),pdf=old?.pdf_base||new Uint8Array(),layout=old?.layout_json||'[]';if(body.length>30000)throw new RequestError(422,'Текст шаблона слишком длинный.');
 if(input.objectId){const obj=await objectRef(db,user,input.objectId,'document');if(obj.mime!==wordType)throw new RequestError(422,'Для фирменного бланка загрузи DOCX.');if(!bucket)throw new RequestError(503,'Файловое хранилище не подключено.');const object=await bucket.get(obj.id);if(!object)throw new RequestError(404,'Файл не найден.');docx=new Uint8Array(await object.arrayBuffer());body='';pdf=new Uint8Array();layout='[]';}
 if(!body&&!blobSize(docx))throw new RequestError(422,'Добавь текст шаблона или DOCX-бланк.');
 let fields;if(body)fields=validateMarkers(markersFrom(body));else{const {unzipSync,strFromU8}=await import('fflate');let files;try{files=unzipSync(Uint8Array.from(docx));}catch{throw new RequestError(422,'DOCX-бланк повреждён.');}fields=validateMarkers([...new Set(Object.keys(files).filter(name=>/^word\/(?:document|header\d+|footer\d+)\.xml$/.test(name)).flatMap(name=>markersFrom(strFromU8(files[name]))))]);}
 const kind=old?.kind||'custom',active=input.active===false?0:1,now=Date.now();
 await q(db,`INSERT INTO document_templates(id,title,kind,active,fields_json,layout_json,docx,pdf_base,body_text,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,active=excluded.active,fields_json=excluded.fields_json,layout_json=excluded.layout_json,docx=excluded.docx,pdf_base=excluded.pdf_base,body_text=excluded.body_text,updated_at=excluded.updated_at,updated_by=excluded.updated_by`,id,title,kind,active,JSON.stringify(fields),layout,docx,pdf,body,now,user.id).run();
 await q(db,'INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) VALUES (?,?,?,?,?,?)',crypto.randomUUID(),user.id,'document.template.save',id,now,JSON.stringify({title,kind,active})).run();return {id};
}
export async function templateDetails(db,user,id){if(!user.owner)throw new RequestError(403,'Шаблоны меняет владелец.');const row=await q(db,'SELECT id,title,kind,active,fields_json,body_text,updated_at,length(docx) docx_size,length(pdf_base) pdf_size FROM document_templates WHERE id=?',id).first();if(!row)throw new RequestError(404,'Шаблон не найден.');return {...row,fields:JSON.parse(row.fields_json),availableFields:[...permitted]};}
export async function templateCatalogue(db,user){if(!user.owner)throw new RequestError(403,'Шаблоны меняет владелец.');return {items:await q(db,'SELECT id,title,kind,active,fields_json,updated_at,length(docx) docx_size,length(pdf_base) pdf_size FROM document_templates ORDER BY active DESC,title').all().then(r=>r.results.map(x=>({...x,fields:JSON.parse(x.fields_json)}))),availableFields:[...permitted]};}
