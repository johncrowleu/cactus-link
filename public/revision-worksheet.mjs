import {arithmetic} from './arithmetic.mjs';
// The final report has its own layout. This editable sheet contains only positions
// the signed-in crew already sees. Sorting rows preserves identity through the last column.
const columns=['Номенклатура','Характеристика','Адрес','Артикул','Фактически','Код позиции'];
const identity=f=>[f.id,f.slot,String(f.version)];
export function countWorkbookSheets(f,counts){
 return [
   ['Подсчёт',[columns,...f.items.map(x=>[x.name,x.variant||'',x.address||'',x.sku||'',counts[x.id]??'',x.id])]],
   ['Ведомость',[['Участок','Круг','Версия'],identity(f)]]
 ];
}

function sheetRows(book,name){
 const sheet=book.Sheets[name];
 if(!sheet||!Array.isArray(sheet['!data'])||sheet['!fullref']&&sheet['!fullref']!==sheet['!ref'])
   throw Error('Нужен исходный файл ведомости с листом «'+name+'».');
 return sheet['!data'].map(row=>Array.from(row||[],cell=>cell?.v??''));
}

export function readCountWorkbook(book,f){
 const meta=sheetRows(book,'Ведомость')[1]||[];
 if(identity(f).some((v,i)=>String(meta[i])!==v))
   throw Error('Файл относится к другой ведомости, версии или кругу. Скачай текущую ведомость.');
 const [header,...rows]=sheetRows(book,'Подсчёт');
 if(!header||columns.some((label,i)=>header[i]!==label))throw Error('Восстанови заголовки из исходной ведомости.');
 const byId=new Map(f.items.map(x=>[x.id,x])),counts=new Map();
 for(const row of rows){
   if(!row||row.every(x=>x===''))continue;
   const item=byId.get(row[5]);
   if(!item||counts.has(item.id)||[item.name,item.variant,item.address,item.sku].some((v,i)=>String(v??'')!==String(row[i]??'')))
     throw Error('Состав позиций изменён. При сортировке перемещай строки целиком.');
   const raw=String(row[4]??'').trim();
   if(raw){
     const scaled=arithmetic(raw)?.scaled(3);
     const legacy=f.ruleset<3&&!/^\d+(?:[.,]\d{1,3})?(?:\s*[+−-]\s*\d+(?:[.,]\d{1,3})?)*$/.test(raw);
     if(raw.length>80||scaled==null||scaled<0||scaled>1e12||legacy)
       throw Error('Проверь количество для «'+item.name+'».');
   }
   counts.set(item.id,raw);
 }
 if(counts.size!==byId.size)throw Error('В файле отсутствуют строки исходной ведомости.');
 return counts;
}
