import {payrollRecordsRoute} from './payroll-records.mjs';
import {payrollTimeSummary} from './domain/payroll-timesheet.mjs';
import {employeeScope,combinedScope,requireEmployee,enabled,financialMonthScope} from './access-policy.mjs';
import {body, json, RequestError} from './core/http.mjs';
import {reportMonth,currentMonth} from './hr.mjs';
const q=(db,sql,...args)=>db.prepare(sql).bind(...args),fail=(s,m)=>{throw new RequestError(s,m)};
const key=v=>{if(typeof v!=='string'||!/^[-\w]{1,128}$/.test(v))fail(422,'Некорректный идентификатор.');return v;};
const amount=(v,positive=false)=>{if(!Number.isSafeInteger(v)||v<(positive?1:0)||v>1e12)fail(422,'Укажи корректную сумму в копейках.');return v;};
const note=(v,max=500)=>{if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f]/.test(v))fail(422,'Укажи комментарий.');return v.trim()};
const date=v=>{if(typeof v!=='string'||!/^20\d\d-\d\d-\d\d$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail(422,'Проверь дату.');return v;};
const eligible=alias=>`(EXISTS(SELECT 1 FROM accounts a WHERE a.employee_id=${alias}.id AND (a.role_key IN ('owner','administrator','deputy','manager') OR EXISTS(SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.allowed=1 AND p.permission_key IN ('revision.manage','acl:scope:accountable.write:self','acl:scope:accountable.read:self')))) OR EXISTS(SELECT 1 FROM departments d WHERE d.active=1 AND d.leader_id=${alias}.id) OR EXISTS(SELECT 1 FROM accountable_entries a WHERE a.employee_id=${alias}.id))`;
// A saved calculation remains payable only while the pay rules and timesheet agree.
const motivationMatches=`(json_extract(c.calculation,'$.config')=json(pm.config))`;
const freshCalculation=(employee,month)=>`EXISTS(
 SELECT 1 FROM payroll_calculations c JOIN salary_history h USING(employee_id,month)
 JOIN time_month_state m ON m.month=c.month AND m.locked=1
 JOIN payroll_motivations pm ON pm.employee_id=c.employee_id
 WHERE c.employee_id=${employee} AND c.month=${month}
 AND json_extract(c.calculation,'$.gross')=h.cents
 AND ${motivationMatches}
 AND json_extract(c.calculation,'$.factVersion') IS (SELECT f.updated_at FROM payroll_month_facts f WHERE f.employee_id=c.employee_id AND f.month=c.month)
 AND EXISTS(SELECT 1 FROM (${payrollTimeSummary('c.employee_id','c.month')}) totals
   WHERE json_extract(c.calculation,'$.minutes')=totals.minutes
   AND (json_extract(c.calculation,'$.config.mode') IS NOT 'workdays' OR (json_extract(c.calculation,'$.workdays.creditedDays')=totals.credited_days AND json_extract(c.calculation,'$.workdays.plannedDays')=totals.planned_days AND json_extract(c.calculation,'$.workdays.plannedMinutes')=totals.planned_minutes AND json_extract(c.calculation,'$.workdays.creditedMinutes')=totals.credited_minutes AND json_extract(c.calculation,'$.workdays.verified')=1)))
)`;
const monthOf=v=>reportMonth(v||currentMonth());
const readable=(u,read,write)=>enabled(u,read)||enabled(u,write);
export async function paymentsList(db,u,month){
 if(!readable(u,'payments.read','payments.write'))fail(403,'Нет доступа к выплатам.');
 const s=financialMonthScope(u,['payments.read','payments.write'],'e.id',month),w=employeeScope(u,'payments.write','e.id');
 const rows=(await q(db,`SELECT e.id,e.display_name name,e.department,e.active,CASE WHEN ${w.sql} THEN 1 ELSE 0 END can_write, h.cents accrued,coalesce((SELECT sum(a.cents) FROM payroll_adjustments a WHERE a.employee_id=h.employee_id AND a.month=h.month),0) correction_cents,EXISTS(SELECT 1 FROM payroll_adjustments a WHERE a.employee_id=h.employee_id AND a.month=h.month) has_corrections,h.advance_cents previous_advance, h.payout_cents previous_salary, c.employee_id IS NOT NULL calculated, CASE WHEN p.salary_at IS NOT NULL OR ${freshCalculation("e.id","c.month")} THEN 1 ELSE 0 END calculation_current, p.gross_cents,p.advance_cash,p.advance_bank,p.salary_cash,p.salary_bank,p.advance_at,p.salary_at,p.version,p.updated_at, a.display_name advance_name,b.display_name salary_name FROM employees e LEFT JOIN salary_history h ON h.employee_id=e.id AND h.month=? LEFT JOIN payroll_calculations c ON c.employee_id=e.id AND c.month=? LEFT JOIN payroll_payments p ON p.employee_id=e.id AND p.month=? LEFT JOIN employees a ON a.id=p.advance_by LEFT JOIN employees b ON b.id=p.salary_by WHERE ${s.sql} AND (e.active=1 OR h.employee_id IS NOT NULL) ORDER BY e.department,e.display_name`,...w.args,month,month,month,...s.args).all()).results;
 return {month,rows,admin:!!u.owner};
}
export async function monthClosing(db,u,month){
 const keys=['time.write','payroll.manage','payments.read','payments.write'];
 if(!keys.some(key=>enabled(u,key)))fail(403,'Нет доступа к закрытию месяца.');
 const scope=combinedScope(u,keys,'e.id');
 const time=combinedScope(u,['time.read','time.write','payroll.manage'],'e.id');
 const payroll=financialMonthScope(u,['payroll.manage'],'e.id',month);
 const payments=financialMonthScope(u,['payments.read','payments.write'],'e.id',month);
 const paymentWrite=employeeScope(u,'payments.write','e.id');
 const [period,employees]=await db.batch([
   q(db,'SELECT locked FROM time_month_state WHERE month=?',month),
   q(db,`SELECT e.id,e.display_name name,e.department,e.active,(${time.sql}) time_access,
     (${payroll.sql}) payroll_access,(${payments.sql}) payments_access,(${paymentWrite.sql}) payment_write,
     pm.employee_id IS NOT NULL motivated,c.employee_id IS NOT NULL calculated,
     NOT ${motivationMatches} motivation_changed,
     CASE WHEN (${payroll.sql}) OR (${payments.sql}) THEN ${freshCalculation('e.id','c.month')} ELSE 0 END calculation_current,
     p.salary_at IS NOT NULL paid,p.advance_at IS NOT NULL advance_paid,
     (p.version IS NOT NULL AND p.gross_cents IS h.cents) distributed
     FROM employees e LEFT JOIN payroll_motivations pm ON pm.employee_id=e.id
     LEFT JOIN payroll_calculations c ON c.employee_id=e.id AND c.month=?
     LEFT JOIN salary_history h ON h.employee_id=e.id AND h.month=?
     LEFT JOIN payroll_payments p ON p.employee_id=e.id AND p.month=?
     WHERE ${scope.sql} AND (e.active=1 OR h.employee_id IS NOT NULL OR p.employee_id IS NOT NULL)
     ORDER BY e.department,e.display_name,e.id`,
     ...time.args,...payroll.args,...payments.args,...paymentWrite.args,...payroll.args,...payments.args,month,month,month,...scope.args)
 ]);
 const locked=!!period.results[0]?.locked;
 return {month,locked,rows:employees.results.map(row=>{
   const {id,name,department,active,time_access,payroll_access,payments_access,payment_write}=row;
   const access={time:!!time_access&&!!active,payroll:!!payroll_access&&!!active,payments:!!payments_access};
   const status=monthClosingStatus(row,locked);
   return {id,name,department,active:!!active,access,status,
     ...(status==='recalculate'&&access.payroll?{reason:row.motivation_changed?'motivation':'source'}:{}),needsAction:
     ['motivation','time','calculate','recalculate'].includes(status)?status==='time'?access.time:access.payroll:
     ['distribution','advance','payment'].includes(status)&&!!payment_write};
 })};
}
function monthClosingStatus(row,locked){
 if(row.paid&&(row.payroll_access||row.payments_access))return 'paid';
 if(!row.payroll_access&&!row.payments_access)return locked?'time_locked':'time';
 if(row.payroll_access&&row.active&&!row.motivated)return 'motivation';
 if(!locked)return 'time';
 if(!row.active&&!row.calculation_current)return 'inactive';
 if(!row.calculated)return 'calculate';
 if(!row.calculation_current)return 'recalculate';
 if(!row.payments_access)return 'calculated';
 if(!row.distributed)return 'distribution';
 if(!row.advance_paid)return 'advance';
 return 'payment';
}

export async function paymentChange(db,u,input){
 const id=key(input.id),month=monthOf(input.month),action=input.action;
 if(action==='reopen'){if(!u.owner)fail(403,'Исправление выплат доступно только администратору.');}else await requireEmployee(db,u,'payments.write',id);
 if(!['save','advance','salary','reopen','reset'].includes(action))fail(422,'Неизвестная операция.');
 const current=await q(db,'SELECT * FROM payroll_payments WHERE employee_id=? AND month=?',id,month).first();
 if((current?.version??null)!==(input.version??null))fail(409,'Выплата изменилась. Обнови данные.');
 const version=crypto.randomUUID(),stamp=Date.now();let row;
 if(action==='save'){
  const amounts=['advanceCash','advanceBank','salaryCash','salaryBank'].map(k=>amount(input[k]));
  const total=amount(amounts.reduce((s,v)=>s+v,0));
  if(current?.salary_at)fail(409,'Выплаты закрыты. Только администратор может открыть их для исправления.');
  if(current?.advance_at&&(amounts[0]!==current.advance_cash||amounts[1]!==current.advance_bank))fail(409,'Выданный аванс менять нельзя.');
  const source=await q(db,`SELECT h.cents FROM salary_history h JOIN payroll_calculations c USING(employee_id,month) WHERE h.employee_id=? AND h.month=?`,id,month).first();
  if(source&&total!==source.cents)fail(422,'Наличные и безналичные выплаты должны в сумме равняться начислению.');
  row=await q(db,`INSERT INTO payroll_payments(employee_id,month,gross_cents,advance_cash,advance_bank,salary_cash,salary_bank,version,updated_at,updated_by) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ((?=1 AND EXISTS(SELECT 1 FROM salary_history h JOIN payroll_calculations c USING(employee_id,month) WHERE h.employee_id=? AND h.month=? AND h.cents=?)) OR (?=0 AND NOT EXISTS(SELECT 1 FROM payroll_calculations WHERE employee_id=? AND month=?))) AND ((? IS NULL AND NOT EXISTS(SELECT 1 FROM payroll_payments WHERE employee_id=? AND month=?)) OR EXISTS(SELECT 1 FROM payroll_payments WHERE employee_id=? AND month=? AND version=?)) ON CONFLICT(employee_id,month) DO UPDATE SET gross_cents=excluded.gross_cents,advance_cash=excluded.advance_cash,advance_bank=excluded.advance_bank,salary_cash=excluded.salary_cash,salary_bank=excluded.salary_bank,version=excluded.version,updated_at=excluded.updated_at,updated_by=excluded.updated_by,correction_reason='' WHERE payroll_payments.version=? AND payroll_payments.salary_at IS NULL AND (payroll_payments.advance_at IS NULL OR (payroll_payments.advance_cash=excluded.advance_cash AND payroll_payments.advance_bank=excluded.advance_bank)) RETURNING version`,id,month,total,...amounts,version,stamp,u.id,+!!source,id,month,total,+!!source,id,month,input.version??null,id,month,id,month,input.version??null,input.version??null).first();
 }else{
  if(!current)fail(409,'Сначала сохрани распределение выплат.');
  if(action==='reset'){
   if(current.advance_at||current.salary_at)fail(409,'Нельзя сбросить выданные выплаты.');
   const [changed,deleted]=await db.batch([q(db,`UPDATE payroll_payments SET updated_by=?,updated_at=? WHERE employee_id=? AND month=? AND version=? AND advance_at IS NULL AND salary_at IS NULL RETURNING version`,u.id,stamp,id,month,current.version),q(db,`DELETE FROM payroll_payments WHERE employee_id=? AND month=? AND version=? AND advance_at IS NULL AND salary_at IS NULL RETURNING version`,id,month,current.version)]);row=deleted.results[0];
  }else if(action==='reopen'){
   const reason=note(input.reason,300);if(await q(db,'SELECT 1 FROM payroll_adjustments WHERE employee_id=? AND month=?',id,month).first())fail(409,'Есть дополнительные выплаты или возвраты. Исходную выплату открывать нельзя.');if(!current.advance_at&&!current.salary_at)fail(409,'Выплата уже открыта.');
   row=await q(db,`UPDATE payroll_payments SET advance_at=NULL,advance_by=NULL,salary_at=NULL,salary_by=NULL,version=?,updated_at=?,updated_by=?,correction_reason=? WHERE employee_id=? AND month=? AND version=? AND NOT EXISTS(SELECT 1 FROM payroll_adjustments a WHERE a.employee_id=payroll_payments.employee_id AND a.month=payroll_payments.month) RETURNING version`,version,stamp,u.id,reason,id,month,current.version).first();
  }else{
   const advance=action==='advance';
   if(advance?current.advance_at:current.salary_at||!current.advance_at)fail(409,advance?'Аванс уже отмечен.':'Сначала отметь аванс (даже если он нулевой).');
   if(!advance&&!await q(db,`SELECT 1 FROM payroll_payments p WHERE p.employee_id=? AND p.month=? AND ${freshCalculation('p.employee_id','p.month')}`,id,month).first())fail(409,'Изменились мотивация или табель. Повтори расчёт зарплаты по закрытому табелю.');
   const prefix=advance?'advance':'salary';
   row=await q(db,`UPDATE payroll_payments SET ${prefix}_at=?,${prefix}_by=?,version=?,updated_at=?,updated_by=?,correction_reason='' WHERE employee_id=? AND month=? AND version=? AND ${prefix}_at IS NULL ${advance?'':'AND advance_at IS NOT NULL'} ${advance?'':`AND EXISTS(SELECT 1 FROM salary_history h JOIN payroll_calculations c USING(employee_id,month) WHERE h.employee_id=payroll_payments.employee_id AND h.month=payroll_payments.month AND h.cents=payroll_payments.gross_cents) AND ${freshCalculation("payroll_payments.employee_id","payroll_payments.month")}`} RETURNING version`,stamp,u.id,version,stamp,u.id,id,month,current.version).first();
  }
 }
 if(!row)fail(409,'Данные изменились. Обнови страницу.');return {ok:true,version};
}
export async function accountableList(db,u,params){
 if(!readable(u,'accountable.read','accountable.write'))fail(403,'Нет доступа к подотчёту.');
 const s=combinedScope(u,['accountable.read','accountable.write'],'e.id'),w=employeeScope(u,'accountable.write','e.id');
 const people=(await q(db,`SELECT e.id,e.display_name name,e.department,CASE WHEN ${w.sql} THEN 1 ELSE 0 END can_write,coalesce((SELECT sum(CASE a.kind WHEN 'income' THEN a.cents ELSE -a.cents END) FROM accountable_entries a WHERE a.employee_id=e.id),0) balance FROM employees e WHERE ${s.sql} AND ${eligible('e')} AND (e.active=1 OR EXISTS(SELECT 1 FROM accountable_entries a WHERE a.employee_id=e.id)) ORDER BY e.department,e.display_name`,...w.args,...s.args).all()).results;
 const id=params.get('id')||people.find(p=>p.id===u.id)?.id||people[0]?.id||null;
 if(!id)return {people,id:null,rows:[],page:1,more:false};if(!people.some(p=>p.id===id))fail(403,'Нет доступа к этому подотчёту.');
 const page=Number(params.get('page')||1);if(!Number.isSafeInteger(page)||page<1||page>10000)fail(422,'Проверь номер страницы.');
 const rows=(await q(db,`SELECT a.*,e.display_name author,EXISTS(SELECT 1 FROM accountable_entries r WHERE r.reversal_of=a.id) reversed FROM accountable_entries a JOIN employees e ON e.id=a.created_by WHERE a.employee_id=? ORDER BY a.day DESC,a.created_at DESC,a.id DESC LIMIT 101 OFFSET ?`,id,(page-1)*100).all()).results;
 return {people,id,rows:rows.slice(0,100),page,more:rows.length>100};
}
export async function accountableChange(db,u,input){
 const id=key(input.employeeId);await requireEmployee(db,u,'accountable.write',id);
 const txn=key(input.id),day=date(input.day),comment=note(input.comment),stamp=Date.now();
 if(input.reversalOf){
  const old=key(input.reversalOf);
  const row=await q(db,`INSERT INTO accountable_entries(id,employee_id,day,kind,cents,comment,created_at,created_by,reversal_of) SELECT ?,employee_id,?,CASE kind WHEN 'income' THEN 'expense' ELSE 'income' END,cents,?,?,?,id FROM accountable_entries WHERE id=? AND employee_id=? AND reversal_of IS NULL AND NOT EXISTS(SELECT 1 FROM accountable_entries r WHERE r.reversal_of=?) ON CONFLICT DO NOTHING RETURNING id`,txn,day,comment,stamp,u.id,old,id,old).first();
  if(!row)fail(409,'Операция уже сторнирована или недоступна.');return {id:txn};
 }
 if(!['income','expense'].includes(input.kind))fail(422,'Выбери приход или расход.');const cents=amount(input.cents,true);if(cents>1e11)fail(422,'Сумма слишком большая.');
 const row=await q(db,`INSERT INTO accountable_entries(id,employee_id,day,kind,cents,comment,created_at,created_by) SELECT ?,id,?,?,?,?,?,? FROM employees e WHERE id=? AND active=1 AND ${eligible('e')} ON CONFLICT DO NOTHING RETURNING id`,txn,day,input.kind,cents,comment,stamp,u.id,id).first();
 if(!row)fail(409,'Операция уже записана или сотрудник неактивен. Обнови журнал.');return {id:txn};
}
export async function accountingRoute(req,db,u){const url=new URL(req.url),path=url.pathname,post=req.method==='POST';if(!post&&req.method!=='GET')return null;if(path==='/api/plus/month-closing'&&!post){
 const result=await monthClosing(db,u,monthOf(url.searchParams.get('month')));
 if(url.searchParams.get('summary')==='1')return json({month:result.month,locked:result.locked,pending:result.rows.filter(r=>r.needsAction).length});
 return json(result);
 }if(path==='/api/plus/payments')return json(post?await paymentChange(db,u,await body(req)):await paymentsList(db,u,monthOf(url.searchParams.get('month'))));if(path==='/api/plus/accountable')return json(post?await accountableChange(db,u,await body(req)):await accountableList(db,u,url.searchParams));return payrollRecordsRoute(req,db,u);}
