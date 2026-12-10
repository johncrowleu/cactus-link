import {decimal,round,mul} from './domain/decimal.mjs';
import {body,json,RequestError} from './core/http.mjs';
import {combinedScope,requireEmployee,requireFinancialMonth,financialMonthScope} from './access-policy.mjs';
import {reportMonth,currentMonth} from './hr.mjs';
const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
const fail=(status,message)=>{throw new RequestError(status,message);};
const idOf=id=>{if(typeof id!=='string'||!/^[-\w]{1,128}$/.test(id))fail(422,'Проверь идентификатор.');return id;};
function previousMonth(month){const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-1);return d.toISOString().slice(0,7);}
async function canRead(db,u,id){
 const scope=combinedScope(u,['salary.read','payroll.manage'],'id');
 if(!await q(db,`SELECT 1 FROM employees WHERE id=? AND ${scope.sql}`,id,...scope.args).first())fail(403,'Нет доступа к расчётному листку.');
}
export async function statement(db,u,id,month){
 await canRead(db,u,id);await requireFinancialMonth(db,u,['salary.read','payroll.manage'],[id],month);
 const prev=financialMonthScope(u,['salary.read','payroll.manage'],'h.employee_id',previousMonth(month));
 const [person,earnings,calculation,payments,adjustments,previous]=await db.batch([
 q(db,'SELECT display_name name,department FROM employees WHERE id=?',id),
 q(db,'SELECT cents,advance_cents,payout_cents FROM salary_history WHERE employee_id=? AND month=?',id,month),
 q(db,'SELECT calculation,updated_at FROM payroll_calculations WHERE employee_id=? AND month=?',id,month),
 q(db,'SELECT gross_cents,advance_cash,advance_bank,salary_cash,salary_bank,advance_at,salary_at FROM payroll_payments WHERE employee_id=? AND month=?',id,month),
 q(db,'SELECT id,cents,method,reason,created_at FROM payroll_adjustments WHERE employee_id=? AND month=? ORDER BY created_at,id',id,month),
 q(db,`SELECT h.cents+coalesce((SELECT sum(a.cents) FROM payroll_adjustments a WHERE a.employee_id=h.employee_id AND a.month=h.month),0) cents FROM salary_history h WHERE employee_id=? AND month=? AND ${prev.sql}`,id,previousMonth(month),...prev.args)]);
 const c=calculation.results[0],p=payments.results[0]??null,h=earnings.results[0]??null;
 const delta=adjustments.results.reduce((n,r)=>n+r.cents,0);
 const transferred=p?(p.advance_at!=null?p.advance_cash+p.advance_bank:0)+(p.salary_at!=null?p.salary_cash+p.salary_bank:0):0;
 const calc=c?JSON.parse(c.calculation):null;
 if(calc){calc.bonusCents??=round(mul(decimal(calc.bonus??0),decimal(100)));calc.deductionCents??=round(mul(decimal(calc.deduction??0),decimal(100)));}
 return {id,month,person:person.results[0],earnings:h,calculation:calc,calculatedAt:c?.updated_at??null,payment:p,adjustments:adjustments.results,delta,final:h?h.cents+delta:null,transferred:transferred+delta,previous:previous.results[0]?.cents??null,canAdjust:!!u.owner&&p?.salary_at!=null};
}
export async function history(db,u,id,month,page=1){
 await requireEmployee(db,u,'payroll.manage',id);await requireFinancialMonth(db,u,['payroll.manage'],[id],month);
 if(!Number.isSafeInteger(page)||page<1||page>10000)fail(422,'Проверь страницу.');
 const rows=(await q(db,`SELECT a.id,a.event_type,a.created_at,a.detail_json,coalesce(e.display_name,'Система') author FROM audit_events a LEFT JOIN employees e ON e.id=a.actor_id WHERE a.entity_id=? AND (a.event_type LIKE 'payroll.motivation.%' OR (a.event_type LIKE 'payroll.%' AND json_extract(a.detail_json,'$.month')=?)) ORDER BY a.created_at DESC,a.id DESC LIMIT 51 OFFSET ?`,id,month,(page-1)*50).all()).results;
 return {page,more:rows.length>50,rows:rows.slice(0,50).map(({detail_json,...r})=>({...r,detail:JSON.parse(detail_json)}))};
}
export async function adjustment(db,u,input){
 if(!u.owner)fail(403,'Корректировки выплаченной зарплаты доступны только владельцу.');
 const id=idOf(input.id),employee=idOf(input.employeeId),month=reportMonth(input.month),cents=input.cents,method=input.method;
 const reason=typeof input.reason==='string'?input.reason.trim():'';
 if(!Number.isSafeInteger(cents)||!cents||Math.abs(cents)>1e12||!['cash','bank'].includes(method)||!reason||reason.length>300||/[\u0000-\u001f]/.test(reason))fail(422,'Укажи сумму, способ оплаты и причину корректировки.');
 const row=await q(db,`INSERT INTO payroll_adjustments(id,employee_id,month,cents,method,reason,created_at,created_by)
 SELECT ?,?,?,?,?,?,?,? FROM payroll_payments p JOIN salary_history h USING(employee_id,month)
 WHERE p.employee_id=? AND p.month=? AND p.salary_at IS NOT NULL AND h.cents=p.gross_cents
 AND h.cents+coalesce((SELECT sum(cents) FROM payroll_adjustments WHERE employee_id=p.employee_id AND month=p.month),0)+? BETWEEN 0 AND 1000000000000
 ON CONFLICT DO NOTHING RETURNING id`,id,employee,month,cents,method,reason,Date.now(),u.id,employee,month,cents).first();
 if(!row){const existing=await q(db,'SELECT employee_id,month,cents,method,reason FROM payroll_adjustments WHERE id=?',id).first();if(existing&&existing.employee_id===employee&&existing.month===month&&existing.cents===cents&&existing.method===method&&existing.reason===reason)return {id};fail(409,'Выплата не закрыта, сумма выходит за допустимые пределы или операция уже записана.');}
 return {id};
}
export async function payrollRecordsRoute(req,db,u){
 const url=new URL(req.url),path=url.pathname,params=url.searchParams;
 if(path==='/api/plus/payroll-adjustment'&&req.method==='POST')return json(await adjustment(db,u,await body(req)));
 if(req.method!=='GET'||!['/api/plus/payroll-statement','/api/plus/payroll-history'].includes(path))return null;
 const id=idOf(params.get('id')),month=reportMonth(params.get('month')||currentMonth());
 return json(path.endsWith('statement')?await statement(db,u,id,month):await history(db,u,id,month,Number(params.get('page')||1)));
}
