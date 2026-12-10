import {canApproveVacation,vacationApprovalScope} from './hr.mjs';
import {visibleTasks} from './corporate.mjs';
import {taskAction} from './task-access.mjs';
import {enabled,employeeScope} from './access-policy.mjs';
import {taskDay,addDays} from './task-planning.mjs';
const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
const first=async(db,sql,...args)=>q(db,sql,...args).first();
const all=async(db,sql,...args)=>(await q(db,sql,...args).all()).results;
const num=x=>Number(x||0);
// Use the same visibility predicate and approval rights as task detail. No descriptions,
// staff directory, salary, other employees' vacation details, or private task members.
export async function homeTasks(db,u,today){
 const v=visibleTasks(u),approve=taskAction(u,'task.planning.approve')&&taskAction(u,'task.stage');
 const base=`WITH work AS (SELECT id,title,status,priority,due,updated,
 (assignee_id=? OR EXISTS(SELECT 1 FROM task_members m WHERE m.task_id=company_tasks.id AND m.employee_id=? AND m.kind='coexecutor')) AS mine,
 (?=1 AND (?=1 OR creator_id=?) AND require_approval=1 AND status='На проверке') AS review
 FROM company_tasks WHERE ${v.condition} AND status NOT IN ('Готово','Отменена'))`;
 const args=[u.id,u.id,+approve,+!!u.owner,u.id,...v.bindings];
 const order=`ORDER BY CASE WHEN due IS NOT NULL AND due<? THEN 0 WHEN due=? THEN 1 WHEN priority='Срочно' THEN 2 WHEN due IS NOT NULL THEN 3 ELSE 4 END, due IS NULL,due,CASE priority WHEN 'Срочно' THEN 0 WHEN 'Высокий' THEN 1 WHEN 'Обычный' THEN 2 ELSE 3 END,updated DESC,id`;
 const [counts,items,reviews]=await db.batch([
  q(db,`${base} SELECT sum(mine) active,sum(mine AND due<?) overdue,sum(mine AND due=?) today,sum(mine AND priority='Срочно') urgent,sum(review) review FROM work`,...args,today,today),
  q(db,`${base} SELECT id,title,status,priority,due FROM work WHERE mine ${order} LIMIT 6`,...args,today,today),
  q(db,`${base} SELECT id,title,status,priority,due FROM work WHERE review ${order} LIMIT 5`,...args,today,today)
 ]);
 return {counts:Object.fromEntries(Object.entries(counts.results[0]).map(([k,v])=>[k,num(v)])),items:items.results,reviews:reviews.results,canCreate:taskAction(u,'task.create')};
}
async function homeEvents(db,today){
 const end=addDays(today,14);const rows=await all(db,`SELECT id,title,starts AS start,ends AS end FROM company_events WHERE active=1 AND ends>=? AND starts<=? ORDER BY CASE WHEN starts<=? THEN 0 ELSE 1 END,starts,id LIMIT 6`,today,end,today);return {items:rows.slice(0,5),more:rows.length>5,until:end};
}
async function homeLeave(db,u,today){
 const s=employeeScope(u,'vacation.read','employee_id');
 const own=await all(db,`SELECT starts,ends,status FROM vacations WHERE ${s.sql} AND employee_id=? AND ends>=? AND status IN ('requested','approved') ORDER BY starts,id LIMIT 3`,...s.args,u.id,today);
 // Only a principal who can decide vacation requests receives the outstanding queue count.
 const approval=vacationApprovalScope(u,'employee_id');const queue=canApproveVacation(u)?await first(db,`SELECT count(*) n,min(starts) first FROM vacations WHERE status='requested' AND employee_id<>? AND ${approval.sql}`,u.id,...approval.args):null;
 return {items:own,approval:queue?{count:queue.n,month:queue.first?.slice(0,7)||null}:null};
}
async function homeQuizzes(db,u){const row=await first(db,"SELECT count(*) n FROM quiz_jobs WHERE employee=? AND status<>'Завершён'",u.id);return {pending:row.n};}
export async function homeOverview(db,u,now=Date.now()){
 const today=taskDay(now),jobs={};
 if(u.canTasks)jobs.tasks=()=>homeTasks(db,u,today);
 if(u.canEvents)jobs.events=()=>homeEvents(db,today);
 if(enabled(u,'vacation.read'))jobs.leave=()=>homeLeave(db,u,today);
 if(u.canQuiz)jobs.quizzes=()=>homeQuizzes(db,u);
 if(u.owner)jobs.setup=async()=>({hasDepartment:!!(await first(db,'SELECT 1 AS found FROM departments WHERE active=1 LIMIT 1'))});
 const entries=Object.entries(jobs),results=await Promise.allSettled(entries.map(([,fn])=>fn()));
 const out={today,generatedAt:now};for(let i=0;i<entries.length;i++){const key=entries[i][0],r=results[i];if(r.status==='fulfilled')out[key]=r.value;else{console.warn('CACTUS home section unavailable',key,r.reason?.name);out[key]={unavailable:true};}}return out;
}
