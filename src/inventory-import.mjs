import {read,utils} from 'xlsx';

const aliases = {
  name: ['номенклатура', 'название', 'наименование', 'товар'],
  variant: ['характеристика', 'вариант', 'модификация'],
  expected: ['по учету', 'остаток', 'остаток по учету', 'количество по учету', 'учет'],
  section: ['участок', 'номер участка', '№ участка'],
  sku: ['sku', 'артикул', 'код товара'],
  address: ['адрес', 'ячейка', 'адрес хранения'],
};
const plain = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const key = value => plain(value).toLowerCase().replaceAll('ё','е').replace(/[:.]+$/,'');
const excelOptions = {type:'array',dense:true,cellFormula:false,cellHTML:false,sheetRows:12025};

async function stockSku(name,variant) {
  const normalized = (name+'\u001f'+variant).normalize('NFC').toLowerCase().replace(/\s+/g,' ').trim();
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(normalized));
  return 'P'+Array.from(new Uint8Array(digest,0,12),byte => byte.toString(16).padStart(2,'0')).join('');
}
function accountingMilli(value,row) {
  if (typeof value==='number') {
    const scaled=value*1000,rounded=Math.round(scaled);
    if(Math.abs(scaled-rounded)<=0.00001&&Math.abs(rounded)<=1e12)return rounded;
  } else {
    if(plain(value)==='')return 0;
    const qty=plain(value).replace(/[\s\u00a0\u202f]/g,'').replace('−','-').replace(',','.');
    if (/^-?\d+(?:\.\d{1,3})?$/.test(qty)&&Math.abs(Number(qty))<=1e9) return Math.round(Number(qty)*1000);
  }
  throw Error('Строка '+row+' — проверь остаток по учёту.');
}
function headerOf(rows) {
  for (let i=0;i<Math.min(20,rows.length);i++) {
    const cells=rows[i].map(key);
    const columns=Object.fromEntries(Object.entries(aliases).map(([field,names])=>[field,cells.findIndex(name=>names.includes(name))]));
    if(columns.name>=0&&columns.expected>=0)return {index:i,columns};
  }
  return null;
}
export function openInventoryWorkbook(buffer) {
  return read(buffer,excelOptions);
}
export async function importInventorySheet(workbook,sheetName) {
  const sheet=workbook.Sheets[sheetName];
  if(!sheet)throw Error('Выбери лист с остатками.');
  const rows=utils.sheet_to_json(sheet,{header:1,raw:true,defval:'',blankrows:true});
  const header=headerOf(rows);
  if(!header)throw Error('На выбранном листе нужны колонки «Номенклатура» и «По учёту».');
  if((sheet['!fullref']&&utils.decode_range(sheet['!fullref']).e.r>=excelOptions.sheetRows)||rows.length>12020)throw Error('В файле больше 12 000 позиций.');
  const records=new Map();
  const get=(row,field)=>row[header.columns[field]];
  for(let i=header.index+1;i<rows.length;i++){
    const row=rows[i],name=plain(get(row,'name')),expectedValue=get(row,'expected');
    if(!name&&plain(expectedValue)==='')continue;
    if(header.columns.sku<0&&/^(итого|всего)$/i.test(name))continue;
    if(!name)throw Error('Строка '+(i+1)+' — укажи номенклатуру.');
    const sectionValue=plain(get(row,'section'));
    const section=sectionValue?Number(sectionValue):0;
    if(!Number.isInteger(section)||section<0||section>12000||sectionValue&&section===0)throw Error('Строка '+(i+1)+' — проверь номер участка.');
    const variant=plain(get(row,'variant')),address=plain(get(row,'address'));
    const sku=plain(get(row,'sku'));
    const normalizedName=(name+'\u001f'+variant).normalize('NFC').toLowerCase().replace(/\s+/g,' ').trim();
    const identifier=section+'\u0000'+(sku||normalizedName);
    const expected=accountingMilli(expectedValue,i+1);
    const existing=records.get(identifier);
    if(existing) {
      if(existing.name!==name||existing.variant!==variant){
        const existingName=(existing.name+'\u001f'+existing.variant).normalize('NFC').toLowerCase().replace(/\s+/g,' ').trim();
        if(existingName!==normalizedName)throw Error('Строка '+(i+1)+' — один артикул указан для разных позиций.');
      }
      existing.expected+=expected;
      if(Math.abs(existing.expected)>1e12)throw Error('Строка '+(i+1)+' — слишком большой суммарный остаток.');
    } else records.set(identifier,{section,sku,name,variant,address,expected});
  }
  if(!records.size||records.size>12000)throw Error('Нужно от 1 до 12 000 позиций.');
  const used=new Set([...records.values()].map(row=>row.section));
  let automatic=1, entered=0;
  while(used.has(automatic))automatic++;
  const result=[...records.values()].map(row=>{
    if(row.section)return row;
    const assigned={...row,section:automatic};
    if(++entered%100===0){do automatic++;while(used.has(automatic));}
    return assigned;
  });
  for(let i=0;i<result.length;i+=200){
    await Promise.all(result.slice(i,i+200).map(async row=>{
      row.sku ||= await stockSku(row.name,row.variant);
      row.expected=String(row.expected/1000);
    }));
  }
  return result;
}
