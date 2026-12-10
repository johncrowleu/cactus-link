import {first,fail} from '../core/http.mjs';

// Independently recompute aggregates from canonical rows rather than trusting
// the materialized metrics. A finished section and its rows are immutable.
export async function revisionIntegrity(db,id) {
  const result=await first(db,`WITH target AS (
     SELECT id,number,stage FROM sections WHERE revision_id=?
   ), planned AS (
     SELECT p.section_id,count(*) n FROM positions p JOIN target t ON t.id=p.section_id GROUP BY p.section_id
   ), facts AS (
     SELECT f.section_id,count(*) n,sum(f.fact) units,sum(f.outside=0) listed,
       sum(f.fact>f.expected) plus_n,sum(max(f.fact-f.expected,0)) plus_units,
       sum(f.fact<f.expected) minus_n,sum(max(f.expected-f.fact,0)) minus_units,
       sum(f.first<>f.fact) first_errors,sum(abs(f.first-f.fact)) first_error_units,
       sum(f.second<>f.fact) second_errors,sum(abs(f.second-f.fact)) second_error_units,
       sum(f.fact<0 OR f.first<0 OR f.second<0 OR coalesce(f.checked,0)<0 OR coalesce(f.arbitration,0)<0 OR f.fact<>coalesce(f.arbitration,f.checked,f.first)
         OR (f.outside=1 AND f.expected<>0)
         OR (f.outside=0 AND (p.id IS NULL OR p.expected<>f.expected OR p.name<>f.name OR p.variant<>f.variant OR p.address<>f.address
           OR f.first IS NOT json_extract(sa.payload,'$.counts.'||f.item_key||'.total')
           OR f.second IS NOT json_extract(sb.payload,'$.counts.'||f.item_key||'.total')
           OR f.checked IS NOT json_extract(sc.payload,'$.counts.'||f.item_key||'.total')
           OR f.arbitration IS NOT json_extract(sd.payload,'$.counts.'||f.item_key||'.total')))) bad_rows
     FROM revision_final_rows f JOIN target t ON t.id=f.section_id LEFT JOIN positions p ON p.id=f.item_key AND p.section_id=f.section_id
     LEFT JOIN submissions sa ON sa.section_id=f.section_id AND sa.slot='first'
     LEFT JOIN submissions sb ON sb.section_id=f.section_id AND sb.slot='second'
     LEFT JOIN submissions sc ON sc.section_id=f.section_id AND sc.slot='check'
     LEFT JOIN submissions sd ON sd.section_id=f.section_id AND sd.slot='arb'
     GROUP BY f.section_id
   ), issues AS (
     SELECT t.number FROM target t LEFT JOIN planned p ON p.section_id=t.id LEFT JOIN facts f ON f.section_id=t.id
     LEFT JOIN revision_final_metrics m ON m.section_id=t.id
     WHERE (t.stage='done' AND (m.section_id IS NULL OR f.section_id IS NULL OR coalesce(p.n,0)<>f.listed OR f.bad_rows<>0
       OR m.positions<>f.n OR m.units<>f.units OR m.plus_positions<>f.plus_n OR m.plus_units<>f.plus_units
       OR m.minus_positions<>f.minus_n OR m.minus_units<>f.minus_units OR m.first_errors<>f.first_errors
       OR m.first_error_units<>f.first_error_units OR m.second_errors<>f.second_errors OR m.second_error_units<>f.second_error_units))
       OR (t.stage<>'done' AND (m.section_id IS NOT NULL OR f.section_id IS NOT NULL))
   ) SELECT (SELECT count(*) FROM target) sections,(SELECT count(*) FROM target WHERE stage='done') completed,
      (SELECT count(*) FROM issues) invalid,(SELECT min(number) FROM issues) first_invalid,
      CAST(coalesce((SELECT sum(units) FROM facts),0) AS TEXT) units,
      CAST(coalesce((SELECT sum(plus_units) FROM facts),0) AS TEXT) plus_units,
      CAST(coalesce((SELECT sum(minus_units) FROM facts),0) AS TEXT) minus_units,
      CAST(coalesce((SELECT sum(first_error_units) FROM facts),0) AS TEXT) first_error_units,
      CAST(coalesce((SELECT sum(second_error_units) FROM facts),0) AS TEXT) second_error_units`,id);
  const exact=['units','plus_units','minus_units','first_error_units','second_error_units'].every(k=>BigInt(result[k])<=BigInt(Number.MAX_SAFE_INTEGER));
  return {ok:result.invalid===0&&exact,sections:result.sections,completed:result.completed,invalid:result.invalid,firstInvalid:result.first_invalid,exact};
}
export function requireIntegrity(result,complete=false) {
  if(!result.exact)fail(409,'Итоговые количества выходят за пределы точного расчёта. Раздели ревизию на меньшие части.');
  if(result.invalid)fail(409,'Контроль итогов обнаружил несогласованные данные участка №'+result.firstInvalid+'. Отчёт и закрытие заблокированы.');
  if(complete&&result.completed!==result.sections)fail(409,'Сначала закончи все ведомости и проверки.');
}
