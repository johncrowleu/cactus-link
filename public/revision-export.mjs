const fields=['positions','units','plus_positions','plus_units','minus_positions','minus_units'];
const integer=(v)=>{if(!Number.isSafeInteger(v))throw Error('Некорректное или слишком большое количество в отчёте.');return BigInt(v);};
// Validate every row, including exact totals in thousandths, and reject repeated
// positions across pages. Never export a truncated/mixed snapshot as final.
export function revisionExportAudit() {
  const keys=new Set(), totals=Object.fromEntries(fields.map(k=>[k,0n]));
  return {
    add(row){
      if(typeof row.section_id!=='string'||!row.section_id||typeof row.item_key!=='string'||!row.item_key)throw Error('В отчёте нет идентификатора позиции.');
      const key=JSON.stringify([row.section_id,row.item_key]);
      if(keys.has(key))throw Error('В отчёте найдена повторяющаяся позиция.');
      const expected=integer(row.expected),fact=integer(row.fact),difference=integer(row.difference);
      if([row.first,row.second,...[row.checked,row.arbitration].filter(x=>x!=null)].some(x=>integer(x)<0n)||fact<0n||fact-expected!==difference||integer(row.arbitration??row.checked??row.first)!==fact)throw Error('Итог позиции не соответствует подсчётам.');
      keys.add(key);totals.positions++;totals.units+=fact;
      if(difference>0n){totals.plus_positions++;totals.plus_units+=difference;}
      if(difference<0n){totals.minus_positions++;totals.minus_units-=difference;}
    },
    verify(metrics){for(const k of fields)if(totals[k]!==integer(metrics[k]))throw Error('Контрольные суммы отчёта не совпали с итогами ревизии. Повтори выгрузку.');return keys.size;}
  };
}
