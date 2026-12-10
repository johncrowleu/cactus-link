import {all,first,body,json} from './core/http.mjs';
const validId=s=>typeof s==='string'&&s.length>0&&s.length<=100;
const gameId=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
// Rejection sampling avoids modulo bias, even for an odd number of participants.
function randomBelow(n){const range=2**32,limit=range-range%n,a=new Uint32Array(1);do{crypto.getRandomValues(a)}while(a[0]>=limit);return a[0]%n;}
export function drawSanta(ids){if(!Array.isArray(ids)||ids.length<3||ids.length>100||!ids.every(validId)||new Set(ids).size!==ids.length)throw Error('Invalid participants');const cycle=ids.slice();for(let i=cycle.length-1;i>0;i--){const j=randomBelow(i+1);[cycle[i],cycle[j]]=[cycle[j],cycle[i]];}return cycle.map((giver,i)=>({giver,recipient:cycle[(i+1)%cycle.length]}));}
const manages=u=>u.rootOwner===true||u.roleKey==='administrator'||u.owner===true;
const staffSql=`SELECT e.id,e.display_name AS name,e.department FROM employees e WHERE e.active=1 AND EXISTS(SELECT 1 FROM accounts a WHERE a.employee_id=e.id AND a.active=1)`;
const memberSql=`EXISTS(SELECT 1 FROM json_each(g.members_json) m WHERE m.value=?)`;
export async function secretSantaRoute(req,db,user){
 const url=new URL(req.url),id=url.searchParams.get('id');
 if(req.method==='GET'){
  if(id!==null){
   if(!gameId(id))return json({error:'Игра не найдена.'},404);
   // The authenticated employee, not a caller-supplied employee ID, is the sole lookup key.
   const row=await first(db,`SELECT g.id,g.title,g.closed_at,e.display_name AS recipient FROM secret_santa_games g JOIN json_each(g.assignments_json) j ON json_extract(j.value,'$.giver')=? JOIN employees e ON e.id=json_extract(j.value,'$.recipient') WHERE g.id=? AND ${memberSql}`,user.id,id,user.id);
   return row?json(row):json({error:'Игра не найдена.'},404);
  }
  const games=await all(db,`SELECT g.id,g.title,g.created_at,g.closed_at,g.creator_id, json_array_length(g.members_json) AS count, ${memberSql} AS participating, CASE WHEN g.creator_id=? THEN g.members_json END AS roster FROM secret_santa_games g WHERE g.creator_id=? OR ${memberSql} ORDER BY g.created_at DESC LIMIT 100`,user.id,user.id,user.id,user.id);
  // Roster order is input order, never shuffled order. No assignment data in this response.
  const staff=manages(user)?await all(db,staffSql+' ORDER BY e.display_name,e.id'):[];
  return json({canCreate:manages(user),staff,games:games.map(g=>({id:g.id,title:g.title,created_at:g.created_at,closed_at:g.closed_at,count:g.count,participating:!!g.participating,canClose:g.creator_id===user.id,participants:g.roster?JSON.parse(g.roster):undefined}))});
 }
 if(req.method!=='POST')return json({error:'Метод недоступен.'},405);
 const input=await body(req,32000);
 if(!gameId(input?.id))return json({error:'Некорректная игра.'},422);
 if(input.action==='close'){
  const result=await db.prepare('UPDATE secret_santa_games SET closed_at=? WHERE id=? AND creator_id=? AND closed_at IS NULL').bind(Date.now(),input.id,user.id).run();
  return result.meta.changes?json({ok:true}):json({error:'Игра не найдена, уже завершена или нет доступа.'},404);
 }
 if(input.action!=='create'||!manages(user))return json({error:'Нет права создавать игры.'},403);
 const title=typeof input.title==='string'?input.title.trim():'';const ids=input.participants;
 if(!title||title.length>120||/[\u0000-\u001f]/.test(title)||!Array.isArray(ids)||ids.length<3||ids.length>100||!ids.every(validId)||new Set(ids).size!==ids.length)return json({error:'Укажи название и от 3 до 100 разных участников.'},422);
 const existing=await first(db,'SELECT creator_id FROM secret_santa_games WHERE id=?',input.id);
 if(existing)return existing.creator_id===user.id?json({ok:true,id:input.id}):json({error:'Игра уже существует.'},409);
 const staff=await all(db,staffSql+' AND e.id IN (SELECT value FROM json_each(?))',JSON.stringify(ids));
 if(staff.length!==ids.length)return json({error:'У каждого участника должен быть действующий доступ к Линку.'},422);
 const draw=drawSanta(ids);
 // Atomic insert; a retry cannot replace the draw. No assignment in the mutation response.
 await db.prepare('INSERT OR IGNORE INTO secret_santa_games(id,creator_id,title,created_at,members_json,assignments_json) VALUES(?,?,?,?,?,?)').bind(input.id,user.id,title,Date.now(),JSON.stringify(ids),JSON.stringify(draw)).run();
 const saved=await first(db,'SELECT creator_id FROM secret_santa_games WHERE id=?',input.id);
 return saved?.creator_id===user.id?json({ok:true,id:input.id},201):json({error:'Игра уже существует.'},409);
}
