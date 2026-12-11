// Format v1, local parsing only. The server independently validates the complete test.
const names={single:'single',multi:'multi',order:'order',boolean:'boolean',text:'text',number:'number','один ответ':'single','несколько ответов':'multi','последовательность':'order','верно / неверно':'boolean','свободный текст':'text','числовой ответ':'number'};
export function validateQuestions(raw){if(!Array.isArray(raw)||!raw.length||raw.length>100)throw Error('Нужно от 1 до 100 вопросов.');return raw.map((q,i)=>{const bad=m=>{throw Error('Вопрос '+(i+1)+': '+m)};if(!q||typeof q!=='object')bad('неверная структура');const type=names[String(q.type||'single').trim().toLowerCase()],title=String(q.title??'').trim(),points=Number(q.points??1),options=Array.isArray(q.options)?q.options.map(x=>String(x??'').trim()):[],correct=Array.isArray(q.correct)?q.correct.map(Number):[];if(typeof type!=='string'||!title||title.length>1000||!Number.isInteger(points)||points<1||points>1000)bad('проверь тип, формулировку и баллы');if(options.length<(['text','number'].includes(type)?1:2)||options.length>8||options.some(x=>!x||x.length>250))bad('проверь варианты ответа');if(type==='number'&&(options.length!==1||! /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(options[0])))bad('неверный числовой ответ');if(type==='boolean'&&(options.length!==2||options[0]!=='Верно'||options[1]!=='Неверно'))bad('варианты должны быть Верно / Неверно');if(correct.some(n=>!Number.isInteger(n)||n<0||n>=options.length)||new Set(correct).size!==correct.length)bad('неверный номер правильного ответа');if(['single','boolean'].includes(type)&&correct.length!==1||type==='multi'&&!correct.length||type==='order'&&(correct.length!==options.length||correct.some((x,j)=>x!==j)))bad('проверь правильные ответы');return {title,type,points,options,correct};});}
export function parseQuizJson(text){const raw=JSON.parse(text.replace(/^\uFEFF/,''));return {title:typeof raw.title==='string'?raw.title:'',description:typeof raw.description==='string'?raw.description:'',questions:validateQuestions(Array.isArray(raw)?raw:raw.questions)};}
export function csvRows(text){text=text.replace(/^\uFEFF/,'');const delimiter=detectDelimiter(text);const rows=[];let row=[],cell='',quoted=false,closed=false;for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}if(c==='"'&&!cell&&!closed){quoted=true;continue;}if(c===delimiter||c==='\n'||c==='\r'){row.push(cell);cell='';closed=false;if(c!==delimiter){rows.push(row);row=[];if(c==='\r'&&text[i+1]==='\n')i++;}continue;}if(closed)throw Error('Некорректные кавычки CSV.');cell+=c;}if(quoted)throw Error('Незакрытые кавычки CSV.');if(cell||row.length)rows.push([...row,cell]);return rows;}
export function parseQuizRows(rows){const key=x=>String(x??'').trim().toLowerCase().replace(/ё/g,'е');const headers=rows[0]?.map(key)||[];const col=(...labels)=>headers.findIndex(h=>labels.includes(h));const title=col('вопрос','question','title'),type=col('тип','type'),points=col('баллы','points'),correct=col('правильные ответы','правильный ответ','correct');if(title<0||correct<0)throw Error('Нужны колонки «Вопрос» и «Правильные ответы».');const opt=Array.from({length:8},(_,i)=>col('ответ '+(i+1),'вариант '+(i+1),'option '+(i+1),'option'+(i+1)));if(opt[0]<0)throw Error('Нужна колонка «Ответ 1».');const qs=[],errors=[];
 for(const [index,row] of rows.slice(1).entries()){
   const r=row??[];
   if(!r.some(x=>String(x??'').trim()))continue;
   try{
     const t=names[key(r[type]||'single')];
     if(!Object.hasOwn(names,key(r[type]||'single')))throw Error('неизвестный тип');
     const options=opt.map(j=>String(r[j]??'').trim());
     while(options.length&&!options.at(-1))options.pop();
     const raw=String(r[correct]??'').trim();
     if(!['text','number','order'].includes(t)&&!/^\d+(?:\s*[,;| ]\s*\d+)*$/.test(raw))throw Error('правильные ответы укажи номерами от 1');
     const answers=t==='order'?options.map((_,j)=>j):['text','number'].includes(t)?[]:raw.split(/[,;|\s]+/).map(x=>Number(x)-1);
     qs.push(...validateQuestions([{title:r[title],type:t,points:r[points]===''?1:r[points]??1,options,correct:answers}]));
   }catch(err){errors.push('Строка '+(index+2)+': '+err.message.replace(/^Вопрос 1: /,''));}
 }
 if(errors.length)throw Error(errors.join('\n'));
 return {questions:validateQuestions(qs)};}
export async function readQuizFile(file){
 if(!file||file.size>2_000_000)throw Error('Выбери файл размером до 2 МБ.');
 let format,source;
 if(/\.json$/i.test(file.name)){format='json';source=await file.text();}
 else if(/\.csv$/i.test(file.name)){format='csv';source=await file.text();}
 else if(/\.xlsx?$/i.test(file.name)){
   const buffer=await file.arrayBuffer();
   if(/\.xlsx$/i.test(file.name))checkWorkbookSize(buffer);
   const {openInventoryWorkbook}=await import('/inventory-import.mjs');
   const book=openInventoryWorkbook(buffer),sheet=book.Sheets[book.SheetNames[0]],data=sheet?.['!data'];
   if(!Array.isArray(data))throw Error('В первом листе Excel нет данных.');
   if(data.length>101||sheet['!fullref'])throw Error('В файле больше 100 строк вопросов.');
   const rows=Array.from(data,row=>Array.from({length:Math.min(row?.length||0,256)},(_,i)=>row[i]?.v??''));
   try{return parseQuizRows(rows);}catch(err){
     format='csv';source=rows.map(r=>r.map(x=>'"'+String(x).replaceAll('"','""')+'"').join(';')).join('\n');
     err.draft={format,source};throw err;
   }
 }else throw Error('Поддерживаются JSON, CSV и Excel.');
 try{return parseQuizDraft(format,source);}catch(err){err.draft={format,source};throw err;}
}
export const parseQuizDraft=(format,source)=>format==='json'?parseQuizJson(source):parseQuizRows(csvRows(source));

// Check the ZIP directory before the spreadsheet library materializes worksheets.
function checkWorkbookSize(buffer){
 const view=new DataView(buffer),end=buffer.byteLength;
 let footer=end-22;
 while(footer>=Math.max(0,end-65557)&&(view.getUint32(footer)!==0x504b0506||footer+22+view.getUint16(footer+20,true)!==end))footer--;
 if(footer<Math.max(0,end-65557))throw Error('Повреждён контейнер XLSX.');
 const count=view.getUint16(footer+10,true);let offset=view.getUint32(footer+16,true),bytes=0;
 if(count>2000)throw Error('Слишком много компонентов книги Excel.');
 for(let i=0;i<count;i++){
   if(offset+46>footer||view.getUint32(offset)!==0x504b0102)throw Error('Повреждена структура XLSX.');
   bytes+=view.getUint32(offset+24,true);
   if(bytes>32*1024*1024)throw Error('Распакованная книга превышает 32 МБ.');
   offset+=46+view.getUint16(offset+28,true)+view.getUint16(offset+30,true)+view.getUint16(offset+32,true);
 }
}

function detectDelimiter(text){
 let quoted=false;
 for(let i=0;i<text.length;i++){
   const ch=text[i];
   if(ch==='"'){if(quoted&&text[i+1]==='"')i++;else quoted=!quoted;}
   else if(!quoted){if(ch===','||ch===';')return ch;if(ch==='\n'||ch==='\r')break;}
 }
 return ';';
}
