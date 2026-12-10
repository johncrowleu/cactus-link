// Excel clipboard data is TSV with quoted cells (including embedded tabs and line breaks).
export function parseStockClipboard(raw,html='',documentRef=globalThis.document,addressEnabled=false){
 const width=addressEnabled?4:3;let addressFirst=false;
 let cells=[];
 const t=String(raw??'').replace(/^\uFEFF/,'');
 if(t && /[\t\r\n]/.test(t)){
  let row=[],cell='',quoted=false;
  const end=()=>{row.push(cell);cell='';};
  for(let i=0;i<t.length;i++){
   const c=t[i];
   if(quoted){if(c==='"'){if(t[i+1]==='"'){cell+='"';i++;}else if(i+1===t.length||/[\t\r\n]/.test(t[i+1]))quoted=false;else cell+=c;}else cell+=c;continue;}
   if(c==='"'&&!cell){quoted=true;continue;}
   if(c==='\t'){end();continue;}
   if(c==='\r'||c==='\n'){if(c==='\r'&&t[i+1]==='\n')i++;end();cells.push(row);row=[];continue;}
   cell+=c;
  }
  if(quoted)throw Error('Незакрытая кавычка в скопированной таблице.');
  if(row.length||cell){end();cells.push(row);}
 } else if(html&&documentRef){
  const doc=new DOMParser().parseFromString(html,'text/html');
  const table=doc.querySelector('table');
  if(table)cells=Array.from(table.rows,r=>Array.from(r.cells,c=>c.textContent));
 }
 const clean=x=>String(x??'').replace(/[\s\u00a0\u202f]+/g,' ').trim();
 let entries=cells.map((r,i)=>({r:r.map(clean),line:i+1})).filter(x=>x.r.some(Boolean));
 if(!entries.length)throw Error(`Буфер пуст или не содержит таблицу из ${width} столбцов.`);
 if(/^(?:номенклатура|наименование(?: товара)?|товар)$/iu.test(entries[0].r[0])){const num=/^(?:по уч[её]ту|остаток(?: по уч[её]ту)?|количество|кол-?во|количество по уч[её]ту)$/iu;if(num.test(entries[0].r[2]||'')||addressEnabled&&num.test(entries[0].r[3]||'')){addressFirst=addressEnabled&&num.test(entries[0].r[3]||'');entries.shift();}}
 if(!entries.length)throw Error('В буфере только заголовки, без остатков.');
 return entries.map(({r,line})=>{
  // Excel may append empty cells when a wider selection is copied.
  while(r.length>width&&!r.at(-1))r.pop();
  const invalid=reason=>{throw Error(`Строка ${line} скопированного диапазона: ${reason}. Ничего не записано.`);};
  if(r.length!==width)invalid('нужны '+width+' столбца (номенклатура, характеристика, количество'+(addressEnabled?', адрес':'')+')');
  if(addressFirst)[r[2],r[3]]=[r[3],r[2]];
  if(addressEnabled&&(!r[3]||r[3].length>160))invalid('укажи адрес ячейки (до 160 символов)');
  if(!r[0])invalid('пустая номенклатура');
  if(r[0].length>160||r[1].length>160)invalid('название или характеристика длиннее 160 символов');
  let expected=r[2].replace(/\s/g,'').replace(/[−–]/g,'-').replace(/^\+/,'').replace(',','.');
  if(!/^-?\d+(?:\.\d+)?$/.test(expected))invalid('количество не является числом');
  if(expected.includes('.'))expected=expected.replace(/0+$/,'').replace(/\.$/,'');
  if(!/^-?\d+(?:\.\d{1,3})?$/.test(expected)||Math.abs(Number(expected))>1e9)invalid('количество вне допустимой точности или диапазона');
  return {name:r[0],variant:r[1],expected,...(addressEnabled?{address:r[3]}:{})};
 });
}
// Bound values in D1 include a second copy of product names in the normalized product key.
// Keep each batch well below the SQL value limit, including multibyte Unicode and JSON overhead.
export function* stockBatches(rows){
 const enc=new TextEncoder();let batch=[],bytes=0;
 for(const row of rows){const size=enc.encode(JSON.stringify(row)).length+enc.encode(JSON.stringify([row.name??'',row.variant??'',row.address??''])).length*2+160;
  if(batch.length&&(batch.length>=100||bytes+size>48000)){yield batch;batch=[];bytes=0;}
  batch.push(row);bytes+=size;
 }if(batch.length)yield batch;
}

// A rectangular clipboard patch starts exactly at the selected cell. Blank cells are intentional.
export function parseStockPatch(raw,html='',documentRef=globalThis.document,addressEnabled=false,col=0){
 const fields=['name','variant','expected',...(addressEnabled?['address']:[])];
 if(!Number.isInteger(col)||col<0||col>=fields.length)throw Error('Выбери ячейку таблицы.');
 const t=String(raw??'').replace(/^\uFEFF/,'');let rows=[];
 if(html&&documentRef&&/<table\b/i.test(html)){
  const table=new DOMParser().parseFromString(html,'text/html').querySelector('table');
  if(table)rows=Array.from(table.rows,r=>Array.from(r.cells,c=>c.textContent));
 }
 if(!rows.length){let row=[],cell='',quoted=false;const end=()=>{row.push(cell);cell='';};
  for(let i=0;i<t.length;i++){const c=t[i];if(quoted){if(c==='"'){if(t[i+1]==='"'){cell+='"';i++;}else if(i+1===t.length||/[\t\r\n]/.test(t[i+1]))quoted=false;else cell+=c;}else cell+=c;continue;}if(c==='"'&&!cell&&/[\t\r\n]/.test(t)){quoted=true;continue;}if(c==='\t'){end();continue;}if(c==='\r'||c==='\n'){if(c==='\r'&&t[i+1]==='\n')i++;end();rows.push(row);row=[];continue;}cell+=c;}
  if(quoted)throw Error('Незакрытая кавычка в скопированной таблице.');if(row.length||cell||!rows.length){end();rows.push(row);}
 }
 const clean=v=>String(v??'').replace(/[\s\u00a0\u202f]+/g,' ').trim();rows=rows.map(r=>r.map(clean));
 const headers={name:/^(?:номенклатура|наименование(?: товара)?|товар)$/iu,variant:/^(?:характеристика|вариант)$/iu,expected:/^(?:по уч[её]ту|остаток(?: по уч[её]ту)?|количество|кол-?во|количество по уч[её]ту)$/iu,address:/^(?:адрес(?: ячейки)?|ячейка)$/iu};
 let order=fields.slice(col);const first=rows[0]||[];
 // Also accept a full four-column range with the address before quantity if headers identify it.
 if(rows.length>1&&col===0&&addressEnabled&&first.length===4&&headers.name.test(first[0])&&headers.variant.test(first[1])&&headers.address.test(first[2])&&headers.expected.test(first[3])){order=['name','variant','address','expected'];rows.shift();}
 else if(rows.length>1&&first.length>1&&first.length<=order.length&&first.every((v,i)=>headers[order[i]].test(v)))rows.shift();
 if(!rows.length||!rows.some(r=>r.some(Boolean)))throw Error('Буфер обмена пуст.');
 return rows.map((r,i)=>{const invalid=msg=>{throw Error(`Строка ${i+1}: ${msg}. Ничего не записано.`);};if(r.length>order.length)invalid('диапазон выходит за правую границу таблицы');const patch={};r.forEach((v,j)=>{const k=order[j];if(k!=='expected'){if(v.length>160)invalid('значение длиннее 160 символов');patch[k]=v;return;}if(!v){patch[k]='';return;}let n=v.replace(/\s/g,'').replace(/[−–]/g,'-').replace(/^\+/,'').replace(',','.');if(!/^-?\d+(?:\.\d+)?$/.test(n))invalid('в столбце количества нужно число');if(n.includes('.'))n=n.replace(/0+$/,'').replace(/\.$/,'');if(!/^-?\d+(?:\.\d{1,3})?$/.test(n)||Math.abs(Number(n))>1e9)invalid('количество вне допустимой точности или диапазона');patch[k]=n;});return patch;});
}
