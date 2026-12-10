// Text extraction is deliberately bounded. No silent sampling or truncation.
export async function materialText(file,openWorkbook){
 if(!file||file.size>2*1024*1024)throw Error('Файл должен быть не больше 2 МБ.');
 const ext=file.name.split('.').at(-1).toLowerCase();let content='';
 if(['xlsx','xls'].includes(ext)){
  const open=openWorkbook||(await import('/inventory-import.mjs')).openInventoryWorkbook;
  const wb=open(await file.arrayBuffer());let count=0;
  for(const name of wb.SheetNames){const sheet=wb.Sheets[name];if(sheet['!fullref']&&sheet['!fullref']!==sheet['!ref'])throw Error('Таблица слишком велика: выбери диапазон в Excel и вставь его в чат.');content+='\nЛист: '+name+'\n';
   const rows=sheet['!data'];if(!Array.isArray(rows))throw Error('Не удалось прочитать лист. Сохрани файл как XLSX.');
   for(const [i,row] of rows.entries()){if(!row)continue;const values=Array.from(row,cell=>String(cell?.w??cell?.v??'').replace(/[\r\n\t]/g,' '));if(values.some(Boolean)){content+=`${i+1}\t${values.join('\t')}\n`;count++;}if(content.length>12000||count>12000)throw Error('Материал не помещается в запрос. Выбери меньший диапазон в Excel.');}
  }
 }else if(['txt','csv','tsv','md','json'].includes(ext))content=await file.text();else throw Error('Поддерживаются Excel, TXT, CSV, TSV, MD и JSON.');
 const text=`\n--- Материал: ${file.name} ---\n${content}\n--- Конец материала ---\n`;
 if(text.length>12000)throw Error('Материал не помещается в запрос. Выбери меньший диапазон.');return text;
}
