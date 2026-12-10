import {factFields} from '../../public/payroll-fact-model.mjs';
export const UNBOUND='[]';
export const mileageFields=config=>factFields(config,'2026-01').filter(f=>/^(км|km|километр(?:ы|ов)?)$/i.test(f.unit.trim())&&f.period==='month');
// A previously bound month retains its key. Never guess between several metrics.
export function resolveMileageKey(fields,keys=[]){
 const prior=[...new Set(keys.filter(k=>k!==UNBOUND))];
 if(prior.length)return prior.length===1&&fields.some(f=>f.key===prior[0])?prior[0]:UNBOUND;
 return fields.length===1?fields[0].key:UNBOUND;
}
// Correlated monthly aggregation preserves vehicle assignment and historical bindings.
export const monthTransportSQL=`SELECT v.employee_id,v.fact_key,
 (SELECT json_group_array(DISTINCT s.fact_key) FROM transport_shifts s WHERE s.employee_id=v.employee_id AND substr(s.day,1,7)=? AND s.ended_at IS NOT NULL) AS month_keys,
 (SELECT coalesce(sum(s.end_km-s.start_km),0) FROM transport_shifts s WHERE s.employee_id=v.employee_id AND substr(s.day,1,7)=? AND s.ended_at IS NOT NULL) AS work_km,
 (SELECT count(*) FROM transport_shifts s WHERE s.employee_id=v.employee_id AND substr(s.day,1,7)=? AND s.ended_at IS NOT NULL) AS closed_count
 FROM transport_vehicles v WHERE v.active_from<=?`;
export const monthTransportArgs=month=>[month,month,month,month];
export const boundKey=(row,config)=>row?resolveMileageKey(mileageFields(config),JSON.parse(row.month_keys||'[]')):UNBOUND;
