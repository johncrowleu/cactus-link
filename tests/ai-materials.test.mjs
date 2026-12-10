import test from 'node:test';
import assert from 'node:assert/strict';
import {materialText} from '../public/views/ai-materials.mjs';
import {openInventoryWorkbook} from '../public/inventory-import.mjs';
import {reportWorkbook} from '../public/report-workbook.mjs';
test('AI import extracts text and Excel values across sheets and refuses oversized materials',async()=>{
 const t=await materialText(new File(['name\tcount\nitem\t5'],'data.tsv'));assert.match(t,/item\t5/);
 const blob=reportWorkbook([['Заказы',[['Товар','Количество'],['ABC',3]]],['Цены',[['ABC',42]]]]);
 const file=new File([blob],'test.xlsx');const s=await materialText(file,openInventoryWorkbook);assert.match(s,/Лист: Заказы/);assert.match(s,/ABC\t3/);assert.match(s,/Лист: Цены/);assert.match(s,/ABC\t42/);
 await assert.rejects(materialText(new File(['x'.repeat(12000)],'big.txt')),/не помещается/);
 await assert.rejects(materialText(new File(['x'],'bad.exe')),/Поддерживаются/);
});
