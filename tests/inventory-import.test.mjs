import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {utils,write} from 'xlsx';
import {openInventoryWorkbook,importInventorySheet} from '../src/inventory-import.mjs';

for (const bookType of ['biff8','xlsx']) test('Original stock columns, signed stock and blank expected in '+bookType,async()=>{
  const book=utils.book_new(), sheet=utils.aoa_to_sheet([
    ['Склад'],['Номенклатура','По учету','По факту','Отклонение','Характеристика','Адрес'],
    ['Товар А',-1,20,21,'Б','B-12'],
    ['Товар А',1.25,99,97.75,'Б','B-13'],
    ['Товар Б',,52,52],
    ['Товар В','2,1',1,-1.1],
    ['Итого',2.35],
  ]);
  utils.book_append_sheet(book,sheet,'Остатки');
  utils.book_append_sheet(book,utils.aoa_to_sheet([['Пустой лист']]),'Другой лист');
  const loaded=openInventoryWorkbook(write(book,{type:'array',bookType}));
  const rows=await importInventorySheet(loaded,'Остатки');
  assert.deepEqual(rows.map(x=>[x.name,x.expected,x.address,x.section]),[
    ['Товар А','0.25','B-12',1],['Товар Б','0','',1],['Товар В','2.1','',1]
  ]);
  assert.equal(rows[0].sku,'P'+createHash('sha256').update('товар а\u001fб').digest('hex').slice(0,24));
  await assert.rejects(importInventorySheet(loaded,'Другой лист'),/Номенклатура/);
});
test('Explicit sections and item ordering survive automatically numbered sections',async()=>{
  const book=utils.book_new();
  const data=[['Номенклатура','По учёту','Артикул','Участок'],['Зарезервирован',-1,'RES',1],...Array.from({length:101},(_,i)=>['Товар '+(i+1),i,'A'+i])];
  utils.book_append_sheet(book,utils.aoa_to_sheet(data),'Остатки');
  const rows=await importInventorySheet(book,'Остатки');
  assert.equal(rows.length,102);
  assert.deepEqual(rows.slice(0,3).map(x=>[x.section,x.expected]),[[1,'-1'],[2,'0'],[2,'1']]);
  assert.equal(rows.at(-1).section,3);
});
