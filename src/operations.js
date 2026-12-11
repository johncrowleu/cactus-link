import {revisionAnalyticsRoute,priceKey,money} from './revision-analytics.mjs';
import {revisionIntegrity,requireIntegrity} from './domain/revision-integrity.mjs';
import {draftToken,draftConflict} from './domain/revision-draft.mjs';
import {submissionsBySlot,pooledProductKey,extraKey,extraTotals,outsideItems,checkTargets,nativeFinal} from './domain/revision-count.mjs';
import {RequestError,fail,text,optional,quantity,computedQuantity,expectedStock,now,json,stmt,all,first,body} from './core/http.mjs';
import {crewHistory,nativeRoute,canManageRevision as manager,canManageInstance as manageInstance} from './revision-native.mjs';
import {reportWorkbook} from './xlsx.js';
import {workspace} from './workspace.js';
import {quizService} from './quiz.js';
const quizzes=quizService({text,fail,first,all,stmt,now,body,manager});
const services=workspace({text,fail,first,all,stmt,now,body});
function stockKey(row){
  return JSON.stringify([row.name,row.variant,row.reason,row.status].map(v=>v.toLocaleLowerCase('ru')));
}
function stockConfig(d){
  if(d==null)return null;
  const settings={};
  for(const [key,label] of [['reasons','основание'],['statuses','статус']]){
    if(!Array.isArray(d[key])||!d[key].length||d[key].length>30)fail(422,`Нужно от 1 до 30 значений «${label}».`);
    settings[key]=d[key].map(v=>text(v,label,70));
    if(new Set(settings[key].map(v=>v.toLocaleLowerCase('ru'))).size!==settings[key].length)fail(422,`Убери повторяющиеся значения «${label}».`);
  }
  return settings;
}
function stockItems(rows,config,allowZero,ruleset=2){
  if(!Array.isArray(rows)||rows.length>(allowZero?100:80))fail(422,'Слишком много строк в бланке.');
  const seen=new Set();
  return rows.map(r=>{
    if(!r||!config.reasons.includes(r.reason)||!config.statuses.includes(r.status))fail(422,'Выбери основание и статус из настроек ревизии.');
    const item={name:text(r.name,'номенклатура',140),variant:optional(r.variant,'характеристика'),reason:r.reason,status:r.status,total:(ruleset>=3?computedQuantity:quantity)(r.qty)};
    if(!allowZero&&item.total===0)fail(422,'Пустую позицию можно удалить. Количество должно быть больше нуля.');
    const k=stockKey(item);
    if(seen.has(k))fail(422,'Объедини одинаковые позиции.');
    seen.add(k);
    return {...item,key:k};
  });
}
// Pause is an append-only event, not a new revision state. Existing drafts and assignments survive.
const pauseGate=alias=>`coalesce((SELECT action FROM revision_events WHERE revision_id=${alias}.id AND action IN ('break:start','break:end') ORDER BY seq DESC LIMIT 1),'')<>'break:start'`;
export function revisionClock(events,at=new Date().toISOString()){
 let started=null,finished=null,pausedAt=null,breakMs=0,breaks=0;
 for(const e of events){if(e.action==='state:active'&&!started)started=e.at;else if(e.action==='break:start'&&started&&!finished&&!pausedAt){pausedAt=e.at;breaks++;}else if(e.action==='break:end'&&pausedAt){breakMs+=Math.max(0,Date.parse(e.at)-Date.parse(pausedAt));pausedAt=null;}else if(e.action==='state:closed'){finished=e.at;if(pausedAt){breakMs+=Math.max(0,Date.parse(e.at)-Date.parse(pausedAt));pausedAt=null;}}}
 if(pausedAt)breakMs+=Math.max(0,Date.parse(at)-Date.parse(pausedAt));
 return {started,finished,pausedAt,breaks,breakMs,workMs:started?Math.max(0,Date.parse(finished||at)-Date.parse(started)-breakMs):0};
}
async function revisionTiming(db,id){return revisionClock(await all(db,"SELECT action,at FROM revision_events WHERE revision_id=? AND action IN ('state:active','state:closed','break:start','break:end') ORDER BY seq",id));}
async function changeBreak(db,user,id,action){
 const r=await revision(db,user,id);if(!manageInstance(user,r))fail(403,'Перерыв объявляет руководитель ревизии.');
 const resume=action==='resume';
 const changed=await stmt(db,`INSERT INTO revision_events(revision_id,user_id,action,detail,at) SELECT r.id,?,?,?,? FROM revisions r WHERE r.id=? AND r.state='active' AND NOT EXISTS(SELECT 1 FROM revision_registry a WHERE a.revision_id=r.id AND a.visibility<>'active') AND ${resume?'NOT ':''}(${pauseGate('r')}) RETURNING seq`,user.id,resume?'break:end':'break:start','{}',now(),id).first();
 if(!changed)fail(409,'Ревизия неактивна или состояние перерыва уже изменилось.');return revisionTiming(db,id);
}
async function stockState(db,r){
  const c=await first(db,'SELECT * FROM unreceived_config WHERE revision_id=?',r.id);
  if(!c)return null;
  const config={reasons:JSON.parse(c.reasons),statuses:JSON.parse(c.statuses)};
  const [participants,forms,control,max]=await Promise.all([
    all(db,`SELECT u.id,u.name,NOT EXISTS(
      SELECT 1 FROM sections s WHERE s.revision_id=? AND (
      (s.worker_1=u.id AND NOT EXISTS(SELECT 1 FROM submissions x WHERE x.section_id=s.id AND x.slot='first')) OR
      (s.worker_2=u.id AND NOT EXISTS(SELECT 1 FROM submissions x WHERE x.section_id=s.id AND x.slot='second')))
      ) AS eligible FROM users u WHERE u.id IN (
        SELECT worker_1 FROM sections WHERE revision_id=? UNION SELECT worker_2 FROM sections WHERE revision_id=? UNION SELECT m.value FROM revision_preparation p,json_each(p.roster) m WHERE p.revision_id=? AND coalesce((SELECT value FROM json_each(p.participant_roles_json) WHERE key=m.value),'counter')='counter'
      ) ORDER BY u.id`,r.id,r.id,r.id,r.id),
    all(db,'SELECT participant,payload FROM unreceived_forms WHERE revision_id=?',r.id),
    all(db,'SELECT number,stage,payload FROM unreceived_control WHERE revision_id=?',r.id),
    first(db,'SELECT max(number) AS maximum FROM sections WHERE revision_id=?',r.id)
  ]);
  const submitted=new Map(forms.map(row=>[row.participant,JSON.parse(row.payload)]));
  const ready=participants.length>0&&participants.every(p=>submitted.has(p.id));
  const groups=[], final=[];
  if(ready){
    const union=new Map();
    participants.forEach((p,i)=>submitted.get(p.id).forEach(row=>{
      const key=stockKey(row);
      if(!union.has(key))union.set(key,{...row,counts:Array(participants.length).fill(0)});
      union.get(key).counts[i]=row.total;
    }));
    const pending=[];
    for(const [key,row] of union){
      if(row.counts.every(q=>q===row.counts[0]))final.push({...row,total:row.counts[0]});
      else pending.push([key,row]);
    }
    for(let offset=0;offset<pending.length;offset+=30){
      const number=(max.maximum||0)+Math.floor(offset/30)+1;
      const original=new Map(pending.slice(offset,offset+30));
      const check=control.find(row=>row.number===number&&row.stage==='check');
      const arb=control.find(row=>row.number===number&&row.stage==='arb');
      if(!check){groups.push({number,stage:'check',items:[...original.values()]});continue;}
      const conflict=[];
      for(const row of JSON.parse(check.payload)){
        const counts=original.get(stockKey(row))?.counts??Array(participants.length).fill(0);
        if(counts.includes(row.total))final.push({...row,counts,checked:row.total,number});
        else conflict.push({...row,counts,checked:row.total});
      }
      if(conflict.length&&!arb){groups.push({number,stage:'arb',items:conflict});continue;}
      if(arb){for(const row of JSON.parse(arb.payload)){const prev=conflict.find(x=>stockKey(x)===stockKey(row));final.push({...row,counts:prev?.counts??Array(participants.length).fill(0),checked:prev?.checked,arbitrage:row.total,number});}}
      groups.push({number,stage:'done',items:[]});
    }
  }
  return {config,participants,submitted,ready,groups,final,done:ready&&groups.every(g=>g.stage==='done')};
}
async function stockPublic(db,user,r){
  const s=await stockState(db,r);
  if(!s)return null;
  const control=manageInstance(user,r)||r.local_role==='checker', mine=s.participants.find(p=>p.id===user.id);
  return {config:s.config,canWrite:!!mine?.eligible&&!s.submitted.has(user.id)&&r.state==='active',eligible:!!mine?.eligible,isParticipant:!!mine,submitted:s.submitted.has(user.id),received:s.participants.filter(p=>s.submitted.has(p.id)).length,total:s.participants.length,done:s.done,
    groups:control?s.groups:[],participants:control?s.participants.map(p=>p.name):[],
    missing:control?s.participants.filter(p=>!s.submitted.has(p.id)).map(p=>p.name):[],isControl:control};
}
async function stockSubmit(db,user,r,req,forControl){
  if(r.state!=='active')fail(409,'Ревизия закрыта для записи.');
  if((await revisionTiming(db,r.id)).pausedAt)fail(409,'Объявлен перерыв. Сдай бланк после возобновления.');
  const s=await stockState(db,r);
  if(!s)fail(404,'Бланк неоприходованного товара выключен.');
  const data=await body(req);
  const payload=JSON.stringify(stockItems(data.rows,s.config,forControl,r.ruleset));
  if(!forControl){
    const p=s.participants.find(p=>p.id===user.id);
    if(!p?.eligible)fail(403,'Сначала сдай свои основные ведомости.');
    if(!s.submitted.has(user.id)){
      await stmt(db,`INSERT INTO unreceived_forms SELECT r.id,?,?,? FROM revisions r WHERE r.id=? AND r.state='active'
        AND ${pauseGate('r')}
        AND NOT EXISTS(SELECT 1 FROM revision_registry a WHERE a.revision_id=r.id AND a.visibility<>'active')
        AND (EXISTS (SELECT 1 FROM sections s WHERE s.revision_id=r.id AND (s.worker_1=? OR s.worker_2=?)) OR EXISTS(SELECT 1 FROM revision_preparation p,json_each(p.roster) m WHERE p.revision_id=r.id AND m.value=?))
        AND NOT EXISTS (SELECT 1 FROM sections s WHERE s.revision_id=r.id AND (
          (s.worker_1=? AND NOT EXISTS(SELECT 1 FROM submissions x WHERE x.section_id=s.id AND x.slot='first')) OR
          (s.worker_2=? AND NOT EXISTS(SELECT 1 FROM submissions x WHERE x.section_id=s.id AND x.slot='second'))))
        ON CONFLICT DO NOTHING`,user.id,payload,now(),r.id,user.id,user.id,user.id,user.id,user.id).run();
    }
    const current=await first(db,'SELECT payload FROM unreceived_forms WHERE revision_id=? AND participant=?',r.id,user.id);
    if(current?.payload!==payload)fail(409,'Бланк уже сдан или назначение изменилось.');
    return {ok:true};
  }
  if(r.local_role?r.local_role!=='checker':!manageInstance(user,r))fail(403,'Проверку ведёт контрольный просчёт.');
  const number=Number(data.number), stage=data.stage;
  if(!Number.isInteger(number)||!['check','arb'].includes(stage))fail(422,'Проверь участок и этап.');
  const existing=await first(db,'SELECT payload FROM unreceived_control WHERE revision_id=? AND number=? AND stage=?',r.id,number,stage);
  if(existing){if(existing.payload!==payload)fail(409,'Проверка уже сдана.');return {ok:true,duplicate:true};}
  const group=s.groups.find(g=>g.number===number&&g.stage===stage);
  if(!group)fail(409,'Этап изменился. Обнови страницу.');
  const rows=JSON.parse(payload), keys=new Set(rows.map(stockKey));
  if(group.items.some(x=>!keys.has(stockKey(x))))fail(422,'Заполни все позиции участка.');
  if(stage==='arb'&&rows.some(row=>!group.items.some(x=>stockKey(x)===stockKey(row))))fail(422,'Арбитраж содержит только спорные строки.');
  if(stage==='check'){
    const original=new Set(group.items.map(stockKey));
    const elsewhere=new Set([...s.final,...s.groups.filter(g=>g.number!==number).flatMap(g=>g.items)].map(stockKey));
    if(rows.some(x=>!original.has(stockKey(x))&&elsewhere.has(stockKey(x))))fail(409,'Позиция уже есть в другом участке.');
  }
  await stmt(db,`INSERT INTO unreceived_control SELECT r.id,?,?,?,?,? FROM revisions r WHERE r.id=? AND r.state='active'
        AND ${pauseGate('r')}
        AND NOT EXISTS(SELECT 1 FROM revision_registry a WHERE a.revision_id=r.id AND a.visibility<>'active')
    AND NOT EXISTS (
      SELECT 1 FROM unreceived_control c,json_each(c.payload) prev,json_each(?) incoming
      WHERE c.revision_id=r.id AND c.number<>?
        AND json_extract(prev.value,'$.key')=json_extract(incoming.value,'$.key')
    ) ON CONFLICT DO NOTHING`,number,stage,user.id,payload,now(),r.id,payload,number).run();
  const recorded=await first(db,'SELECT payload FROM unreceived_control WHERE revision_id=? AND number=? AND stage=?',r.id,number,stage);
  if(recorded?.payload!==payload)fail(409,'Бланк уже сдан или этап изменился.');
  return {ok:true};
}
function stockTotals(s){
  const counts=new Map();
  const add=(status,reason,total)=>{
    const key=JSON.stringify([status,reason]);
    const row=counts.get(key)??{status,reason,items:0,total:0};
    row.items++;
    row.total+=total;
    counts.set(key,row);
  };
  const rows=s.final.filter(row=>row.total>0);
  for(const row of rows){add(row.status,row.reason,row.total);add(row.status,null,row.total);add(null,row.reason,row.total);add(null,null,row.total);}
  const result=(status,reason)=>counts.get(JSON.stringify([status,reason]))??{status,reason,items:0,total:0};
  return {rows,total:result(null,null),byStatus:s.config.statuses.map(status=>result(status,null)),
    byReason:s.config.reasons.map(reason=>result(null,reason)),
    pairs:s.config.statuses.flatMap(status=>s.config.reasons.map(reason=>result(status,reason)))};
}
function stockReport(s,pricing=null){
  if(!s)return [];
  const data=stockTotals(s);
  const totals=[['Статус','Основание','Позиций','Количество'],
    ...[data.total,...data.byStatus,...data.byReason,...data.pairs].map(x=>[x.status??'Всего',x.reason??'Всего',x.items,x.total/1000])];
  if(pricing)totals.push(['Сумма · '+(pricing.priceTypeName||'выбранная цена'),'Всего','',Number(pricing.amount)/100]);
  const rows=[['Участок','Номенклатура','Характеристика','Основание','Статус',...s.participants.map(p=>p.name),'Проверка','Арбитраж','Итог',...(pricing?['Цена','Сумма']:[])]];
  for(const [index,x] of data.rows.entries()){const priced=pricing?.rows[index];rows.push([x.number??'',x.name,x.variant,x.reason,x.status,...x.counts.map(q=>q/1000),x.checked==null?'':x.checked/1000,x.arbitrage==null?'':x.arbitrage/1000,x.total/1000,...(pricing?[priced?.cents==null?'':priced.cents/100,priced?.amount==null?'':Number(priced.amount)/100]:[])]);}
  return [['Неоприходованный товар',rows],['Итоги по статусам',totals]];
}
async function unreceivedReport(db,user,id,excel){
  const r=await revision(db,user,id,true);
  if(!manageInstance(user,r))fail(403,'Отчёт доступен руководителю.');
  const data=await stockState(db,r);
  if(!data)fail(404,'Бланк неоприходованного товара выключен.');
  if(!data.done)fail(409,'Отчёт появится после сверки всех бланков.');
  if(excel){const pricing=await revisionPricing(db,r,stockTotals(data).rows,new URLSearchParams());return downloadWorkbook(stockReport(data,pricing),'CACTUS-unreceived.xlsx');}
  const {rows,...summary}=stockTotals(data),pricing=await revisionPricing(db,r,rows,new URLSearchParams());
  return json({name:r.name,warehouse:r.warehouse,...summary,amount:pricing.amount,priceType:pricing.priceType,priceTypeName:pricing.priceTypeName,
    rows:pricing.rows.map(({name,variant,reason,status,total,cents,amount})=>({name,variant,reason,status,total,cents,amount}))});
}
function downloadWorkbook(sheets,name){
  return new Response(reportWorkbook(sheets),{headers:{
    'content-type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'content-disposition':'attachment; filename="'+name+'"','cache-control':'no-store'}});
}



const SLOTS = ['first', 'second', 'check', 'arb'];
const LIMIT = 12000;
const SECTION_LIMIT = 250;

function managementScope(user){return JSON.stringify(user.role==='manager'?user.revisionWarehouses:[]);}
function person(user) { return {id:user.id, name:user.name, role:user.role, warehouse:user.warehouse,
  ...(user.role==='manager'?{revisionWarehouses:user.revisionWarehouses}:{}),theme:user.theme??null}; }
async function listRevisions(db, user) {
  return all(db, `SELECT r.id,r.name,r.warehouse,r.state,r.ruleset,r.created,
    count(s.id) AS sections, sum(CASE WHEN s.stage='done' THEN 1 ELSE 0 END) AS done
    FROM revisions r LEFT JOIN sections s ON s.revision_id=r.id AND (? OR s.worker_1=? OR s.worker_2=? OR (?=1 AND s.checker_id=? AND s.stage<>'count') OR r.warehouse IN (SELECT value FROM json_each(?)))
    WHERE NOT EXISTS(SELECT 1 FROM revision_registry a WHERE a.revision_id=r.id AND a.visibility<>'active')
      AND (? OR r.warehouse IN (SELECT value FROM json_each(?)) OR (r.state<>'draft' AND (s.id IS NOT NULL OR EXISTS(SELECT 1 FROM revision_preparation p,json_each(p.roster) m WHERE p.revision_id=r.id AND m.value=?))))
    GROUP BY r.id ORDER BY r.created DESC LIMIT 200`,
    user.role==='admin' ? 1 : 0, user.id,user.id,Number(user.canCheckRevisions),user.id,managementScope(user),user.role==='admin'?1:0,managementScope(user),user.id);
}
// Personal counting cabinet: never return quantities or other crews' assignments.
async function revisionCabinet(db,user,query){
  const page=Number(query.get('page')||0),filter=query.get('filter')||'all';
  if(!Number.isSafeInteger(page)||page<0||page>10000000||!['all','ready'].includes(filter))fail(422,'Некорректный фильтр ведомостей.');
  const args=[user.id,user.id,Number(user.canCheckRevisions),user.id];
  const personal=`WITH me AS (SELECT ? id,? can_check), base AS (
    SELECT s.id,s.number,r.id revision_id,r.created,r.name title,r.warehouse,r.ruleset,s.worker_1,s.worker_2,s.checker_id,s.stage,NOT (${pauseGate('r')}) paused,
      (SELECT group_name FROM revision_section_groups g WHERE g.section_id=s.id) group_name,
      (SELECT j.value FROM revision_preparation p,json_each(p.participant_roles_json) j WHERE p.revision_id=r.id AND j.key=me.id) local_role,
      me.id employee,me.can_check,
      (SELECT user_id FROM submissions x WHERE x.section_id=s.id AND x.slot='first') first_author,
      (SELECT user_id FROM submissions x WHERE x.section_id=s.id AND x.slot='second') second_author,
      (SELECT user_id FROM submissions x WHERE x.section_id=s.id AND x.slot='check') check_author,
      (SELECT user_id FROM submissions x WHERE x.section_id=s.id AND x.slot='arb') arb_author
    FROM sections s JOIN revisions r ON r.id=s.revision_id CROSS JOIN me WHERE r.state='active' AND NOT EXISTS(SELECT 1 FROM revision_registry z WHERE z.revision_id=r.id AND z.visibility<>'active')
  ), sheets AS (
    SELECT *, 'first' slot,first_author IS NOT NULL done,0 waiting FROM base WHERE first_author=employee OR (first_author IS NULL AND worker_1=employee)
    UNION ALL SELECT *, 'second',second_author IS NOT NULL,ruleset>=3 AND first_author IS NULL FROM base WHERE second_author=employee OR (second_author IS NULL AND worker_2=employee)
    UNION ALL SELECT *, 'check',check_author IS NOT NULL,0 FROM base WHERE check_author=employee OR (check_author IS NULL AND stage='check' AND (local_role IS NULL OR checker_id=employee OR (worker_1 IS NOT employee AND worker_2 IS NOT employee)) AND ((local_role='checker' AND (checker_id IS NULL OR checker_id=employee)) OR (local_role IS NULL AND can_check AND checker_id=employee)))
    UNION ALL SELECT *, 'arb',arb_author IS NOT NULL,(ruleset>=3 AND EXISTS(SELECT 1 FROM sections x WHERE x.revision_id=base.revision_id AND x.stage IN('count','check'))) FROM base WHERE arb_author=employee OR (arb_author IS NULL AND stage='arb' AND local_role='checker' AND (checker_id=employee OR (worker_1 IS NOT employee AND worker_2 IS NOT employee)) AND (checker_id IS NULL OR checker_id=employee))
  )`;
  const bindings=[user.id,Number(user.canCheckRevisions)];
  const readyOnly=filter==='ready'?'WHERE NOT done AND NOT waiting AND NOT paused':'';
  const infoQuery=stmt(db,`${personal} SELECT count(*) total,coalesce(sum(NOT done),0) pending,coalesce(sum(NOT done AND NOT waiting AND NOT paused),0) ready FROM sheets`,...bindings);
  if(query.get('summary')==='1'){const c=await infoQuery.first();return {...c,total:filter==='ready'?c.ready:c.total};}
  const [info,list]=await db.batch([
    infoQuery,
    stmt(db,`${personal} SELECT id,number,revision_id,title,warehouse,group_name,slot,done,waiting,paused FROM sheets ${readyOnly}
      ORDER BY created DESC,revision_id,CASE WHEN worker_1=? THEN 0 ELSE 1 END,number LIMIT 100 OFFSET ?`,...bindings,user.id,page*100)
  ]);
  // Manager status does not grant personal assignment; roster membership permits arbitration preview.
  const own=await all(db,`SELECT r.id,r.name,r.warehouse,NOT (${pauseGate('r')}) paused,(SELECT count(*) FROM sections t WHERE t.revision_id=r.id AND t.stage='arb' AND (r.ruleset<3 OR NOT EXISTS(SELECT 1 FROM sections z WHERE z.revision_id=r.id AND z.stage IN('count','check')))) arbitration FROM revisions r WHERE r.state='active'  AND NOT EXISTS(SELECT 1 FROM revision_registry z WHERE z.revision_id=r.id AND z.visibility<>'active') AND (EXISTS(SELECT 1 FROM sections s WHERE s.revision_id=r.id AND (s.worker_1=? OR s.worker_2=? OR (?=1 AND s.checker_id=? AND s.stage='check'))) OR EXISTS(SELECT 1 FROM revision_preparation p,json_each(p.roster) m WHERE p.revision_id=r.id AND m.value=?)) ORDER BY r.created DESC LIMIT 200`,...args,user.id);
  const counts=info.results[0];
  return {...counts,total:filter==='ready'?counts.ready:counts.total,page,active:own,
    rows:list.results.map(row=>({...row,done:!!row.done,waiting:!!row.waiting}))};
}
// Control queue: only managed departments, and arbitration only after all checks in its revision.
async function revisionControlCabinet(db,user,query){
  if(!['admin','manager'].includes(user.role))fail(403,'Нет прав управлять ревизиями.');
  const stage=query.get('stage')||'check',page=Number(query.get('page')||0);
  if(!['check','arb'].includes(stage)||!Number.isSafeInteger(page)||page<0||page>10000000)fail(422,'Некорректный фильтр.');
  const active=`r.state='active' AND NOT EXISTS(SELECT 1 FROM revision_registry z WHERE z.revision_id=r.id AND z.visibility<>'active') AND (?=1 OR r.warehouse IN(SELECT value FROM json_each(?)))`;
  const args=[scopePredicate(user),managementScope(user)];
  const available=`(s.stage='check' OR (s.stage='arb' AND (r.ruleset<3 OR NOT EXISTS(SELECT 1 FROM sections x WHERE x.revision_id=r.id AND x.stage IN('count','check')))))`;
  const [a,c,p]=await db.batch([
    stmt(db,`SELECT count(*) n FROM revisions r WHERE ${active}`,...args),
    stmt(db,`SELECT s.stage,count(*) n FROM revisions r JOIN sections s ON s.revision_id=r.id WHERE ${active} AND ${available} GROUP BY s.stage`,...args),
    stmt(db,`SELECT count(*) n FROM revisions r JOIN sections s ON s.revision_id=r.id WHERE ${active} AND s.stage='arb' AND NOT ${available}`,...args)
  ]);
  const summary={activeCount:a.results[0].n,check:c.results.find(x=>x.stage==='check')?.n||0,arb:c.results.find(x=>x.stage==='arb')?.n||0,waitingArb:p.results[0].n};
  if(query.get('summary')==='1')return summary;
  const rows=await all(db,`SELECT s.id,s.number,r.id revision_id,r.name title,r.warehouse,s.stage,(SELECT group_name FROM revision_section_groups g WHERE g.section_id=s.id) group_name FROM revisions r JOIN sections s ON s.revision_id=r.id WHERE ${active} AND ${available} AND s.stage=? ORDER BY r.created DESC,r.id,s.number LIMIT 100 OFFSET ?`,...args,stage,page*100);
  return {rows,page,stage,...summary};
}
async function revision(db, user, id, allowHidden=false) {
  const r=await first(db,`SELECT r.*,coalesce(x.visibility,'active') AS visibility,(SELECT j.value FROM revision_preparation p,json_each(p.participant_roles_json) j WHERE p.revision_id=r.id AND j.key=?) local_role FROM revisions r
    LEFT JOIN revision_registry x ON x.revision_id=r.id WHERE r.id=?`,user.id,id);
  if(!r||r.visibility==='trashed'&&(!allowHidden||!manageInstance(user,r))||r.visibility==='archived'&&(!allowHidden||r.state!=='closed'&&!manageInstance(user,r)))fail(404,'Ревизия не найдена.');
  if (!manageInstance(user,r)) {
    const assigned = await first(db,"SELECT id FROM sections WHERE revision_id=? AND (worker_1=? OR worker_2=? OR (?=1 AND checker_id=? AND stage<>'count'))",id,user.id,user.id,Number(user.canCheckRevisions),user.id);
    const member=r.ruleset>=3&&await first(db,'SELECT 1 FROM revision_preparation p,json_each(p.roster) x WHERE p.revision_id=? AND x.value=?',id,user.id);
    if ((!assigned&&!member) || r.state==='draft') fail(404,'Ревизия не найдена.');
  }
  return r;
}
async function section(db, user, id) {
  const s = await first(db,'SELECT s.*,r.warehouse,r.state,r.ruleset,r.owner,r.name revision_name,(SELECT j.value FROM revision_preparation p,json_each(p.participant_roles_json) j WHERE p.revision_id=r.id AND j.key=?) local_role,coalesce((SELECT participant_roles_json<>\'{}\' FROM revision_preparation WHERE revision_id=r.id),0) explicit_roles,coalesce((SELECT address_enabled FROM revision_preparation WHERE revision_id=r.id),0) address_enabled,(SELECT group_name FROM revision_section_groups g WHERE g.section_id=s.id) AS group_name FROM sections s JOIN revisions r ON r.id=s.revision_id WHERE s.id=? AND NOT EXISTS(SELECT 1 FROM revision_registry x WHERE x.revision_id=r.id AND x.visibility<>\'active\')',user.id,id);
  if (!s) fail(404,'Участок не найден.');
  if (!manageInstance(user,s) && (s.state==='draft' || ![s.worker_1,s.worker_2].includes(user.id)&&!(mayReview(user,s)&&s.stage!=='count')&&!mayArbitrate(user,s)&&!await first(db,'SELECT 1 FROM submissions WHERE section_id=? AND user_id=?',id,user.id))) fail(404,'Участок не найден.');
  return s;
}
// Explicit legacy/role-exchange assignments remain readable; a counting participant is never picked as an implicit reviewer of their own section.
function mayReview(user,s){if(s.local_role&&s.checker_id!==user.id&&[s.worker_1,s.worker_2].includes(user.id))return false;return s.local_role==='checker'?(s.checker_id===user.id||!s.checker_id):!s.local_role&&user.canCheckRevisions&&s.checker_id===user.id;}
function mayArbitrate(user,s){return (s.checker_id===user.id||![s.worker_1,s.worker_2].includes(user.id))&&s.local_role==='checker'&&s.stage==='arb'&&(!s.checker_id||s.checker_id===user.id);}
function canUseSlot(user,s,slot){if(slot==='first'||slot==='second')return s[slot==='first'?'worker_1':'worker_2']===user.id;if(s.local_role)return s.local_role==='checker'&&mayReview(user,s);return manageInstance(user,s)||(slot==='check'&&mayReview(user,s));}
function slotFor(user,s){if(s.stage==='check'&&canUseSlot(user,s,'check'))return 'check';if(s.stage==='arb'&&canUseSlot(user,s,'arb'))return 'arb';if(user.id===s.worker_1)return 'first';if(user.id===s.worker_2)return 'second';return null;}
function scopePredicate(user) { return user.role==='admin' ? 1 : 0; }
async function revisionReviewers(db,r){return all(db,`SELECT u.id,u.name FROM users u JOIN accounts a ON a.employee_id=u.id WHERE u.active=1 AND a.active=1 AND ((EXISTS(SELECT 1 FROM revision_preparation p,json_each(p.participant_roles_json) j WHERE p.revision_id=? AND j.key=u.id AND j.value='checker')) OR (NOT EXISTS(SELECT 1 FROM revision_preparation p WHERE p.revision_id=? AND p.participant_roles_json<>'{}') AND u.warehouse=? AND (a.role_key IN ('controller','manager') OR EXISTS(SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.permission_key='revision.check' AND p.allowed=1)))) ORDER BY u.name`,r.id,r.id,r.warehouse);}
async function detail(db, user, id, query=new URLSearchParams()) {
  const r=await revision(db,user,id,true);
  if(r.visibility==='trashed')fail(404,'Ревизия не найдена.');
  const manages=manageInstance(user,r);
  const page=Number(query.get('page')||0);if(!Number.isSafeInteger(page)||page<0||page>Number.MAX_SAFE_INTEGER/100)fail(422,'Некорректная страница.');
  const scope=[id,manages?1:0,user.id,user.id,Number(user.canCheckRevisions),user.id];
  const filter=query.get('filter')||'all';let extra='';if(r.ruleset>=3){if(manages&&['count','check','arb','done'].includes(filter)){extra=' AND s.stage=?';scope.push(filter);}else if(!manages&&['first','second'].includes(filter)){extra=filter==='first'?' AND s.worker_1=?':' AND s.worker_2=?';scope.push(user.id);}else if(!manages&&filter==='available'){extra=` AND ((s.worker_1=? AND NOT EXISTS(SELECT 1 FROM submissions a WHERE a.section_id=s.id AND a.slot='first')) OR (s.worker_2=? AND EXISTS(SELECT 1 FROM submissions a WHERE a.section_id=s.id AND a.slot='first') AND NOT EXISTS(SELECT 1 FROM submissions b WHERE b.section_id=s.id AND b.slot='second'))) `;scope.push(user.id,user.id);}}
  const predicate=`s.revision_id=? AND (? OR s.worker_1=? OR s.worker_2=? OR (?=1 AND s.checker_id=? AND s.stage<>'count')${r.local_role==='checker'?" OR (s.stage='check' AND (s.checker_id IS NULL OR s.checker_id=?)) OR (s.stage='arb' AND (s.checker_id IS NULL OR s.checker_id=?))":''})`+extra;if(r.local_role==='checker')scope.splice(6,0,user.id,user.id);
  const pageInfo=r.ruleset>=3?await first(db,`SELECT count(*) total,coalesce(sum(s.stage='done'),0) done FROM sections s WHERE ${predicate}`,...scope):null;
  const sections=await all(db,`SELECT s.id,s.number,s.stage,s.version,s.worker_1,s.worker_2,s.checker_id,a.name AS first_name,b.name AS second_name,(SELECT group_name FROM revision_section_groups g WHERE g.section_id=s.id) AS group_name,
    EXISTS(SELECT 1 FROM submissions x WHERE x.section_id=s.id AND x.slot='first') AS first_done,
    EXISTS(SELECT 1 FROM submissions x WHERE x.section_id=s.id AND x.slot='second') AS second_done
    FROM sections s LEFT JOIN users a ON a.id=s.worker_1 LEFT JOIN users b ON b.id=s.worker_2
    WHERE ${predicate} ORDER BY s.number${r.ruleset>=3?' LIMIT 100 OFFSET ?':''}`,...scope,...(r.ruleset>=3?[page*100]:[]));
  if (!manages) {
    for (const s of sections) {
      s.local_role=r.local_role;s.mine=mayArbitrate(user,s)?'arb':s.stage==='check'&&mayReview(user,s)?'check':s.worker_1===user.id?'first':'second';
      s.mine_done=['check','arb'].includes(s.mine)?s.stage!==s.mine:s.mine==='first'?s.first_done:s.second_done;
      s.waiting=r.ruleset>=3&&s.mine==='second'&&!s.first_done;
      delete s.worker_1; delete s.worker_2; delete s.checker_id; delete s.first_name; delete s.second_name; delete s.first_done; delete s.second_done;
    }
  }
  const staff=manages?await all(db,`SELECT u.id,u.name FROM users u WHERE u.active=1 ${r.ruleset>=3?'AND u.id IN(SELECT x.value FROM revision_preparation p,json_each(p.roster) x WHERE p.revision_id=?)':'AND u.warehouse=?'} ORDER BY u.name`,r.ruleset>=3?id:r.warehouse):[];
  const [stock,arbitration]=await Promise.all([stockPublic(db,user,r),first(db,
    "SELECT 1 AS pending FROM sections WHERE revision_id=? AND stage='arb' LIMIT 1",id)]);
  const reviewers=manages?await revisionReviewers(db,r):[];
  const timing=await revisionTiming(db,id);
  const participants=manages?await all(db,`WITH activity AS (SELECT x.user_id,x.slot FROM submissions x JOIN sections s ON s.id=x.section_id WHERE s.revision_id=? UNION ALL SELECT participant,'stock' FROM unreceived_forms WHERE revision_id=? UNION ALL SELECT author,'stock-'||stage FROM unreceived_control WHERE revision_id=?) SELECT e.display_name name,x.slot,count(*) sheets FROM activity x JOIN employees e ON e.id=x.user_id GROUP BY x.user_id,x.slot,e.display_name ORDER BY e.display_name,x.slot`,id,id,id):[];
  const prep=manages?await first(db,"SELECT status FROM revision_preparation WHERE revision_id=?",id):null;
  const arbOpen=!!arbitration&&(r.ruleset<3||!await first(db,"SELECT 1 FROM sections WHERE revision_id=? AND stage IN('count','check') LIMIT 1",id));
  const completion=manages&&r.state==='active'&&r.visibility==='active'?await revisionCompletion(db,r,stock):null;
  return {revision:r,sections,staff,reviewers,manages,stock,arbitration:arbOpen,timing,participants,prep:prep?.status,pageInfo,completion};
}

async function revisionCompletion(db,r,stock){
  const rows=await all(db,`WITH remaining AS (
      SELECT 'first' slot,s.worker_1 employee FROM sections s WHERE s.revision_id=? AND s.stage='count'
        AND NOT EXISTS(SELECT 1 FROM submissions x WHERE x.section_id=s.id AND x.slot='first')
      UNION ALL SELECT 'second',s.worker_2 FROM sections s WHERE s.revision_id=? AND s.stage='count'
        AND NOT EXISTS(SELECT 1 FROM submissions x WHERE x.section_id=s.id AND x.slot='second')
      UNION ALL SELECT 'check',coalesce(s.checker_id,?) FROM sections s WHERE s.revision_id=? AND s.stage='check'
      UNION ALL SELECT 'arb',? FROM sections s WHERE s.revision_id=? AND s.stage='arb'
      UNION ALL SELECT 'final',NULL FROM sections s WHERE s.revision_id=? AND s.stage='done' AND ?=1
        AND NOT EXISTS(SELECT 1 FROM revision_final_metrics m WHERE m.section_id=s.id)
    ) SELECT x.slot,x.employee,e.display_name name,count(*) remaining FROM remaining x LEFT JOIN employees e ON e.id=x.employee
      GROUP BY x.slot,x.employee,e.display_name ORDER BY e.display_name`,r.id,r.id,r.owner,r.id,r.owner,r.id,r.id,+(r.ruleset>=3));
  const stockPending=!!stock&&!stock.done;
  return {ready:!rows.length&&!stockPending,rows,stockPending};
}

async function assignmentHistory(db,user,id,params){
  const r=await revision(db,user,id,true);
  if(!manageInstance(user,r)||r.visibility==='trashed')fail(403,'Журнал доступен руководителю ревизии.');
  const before=Number(params.get('before')??Number.MAX_SAFE_INTEGER);
  if(!Number.isSafeInteger(before)||before<1)fail(422,'Проверь страницу журнала.');
  const rows=await all(db,`SELECT ev.seq,ev.at,ev.action,s.number,actor.display_name author,
    json_extract(ev.detail,'$.slot') slot,old.display_name previous,next.display_name employee,
    json_extract(ev.detail,'$.sections') sections
    FROM revision_events ev LEFT JOIN sections s ON s.id=ev.section_id
    LEFT JOIN employees actor ON actor.id=ev.user_id
    LEFT JOIN employees old ON old.id=json_extract(ev.detail,'$.previous')
    LEFT JOIN employees next ON next.id=json_extract(ev.detail,'$.employee')
    WHERE ev.revision_id=? AND ev.seq<? AND ev.action IN ('assignment','assignment:bulk') AND json_valid(ev.detail)
    ORDER BY ev.seq DESC LIMIT 51`,id,before);
  return {rows:rows.slice(0,50),before:rows.length>50?rows[49].seq:null};
}

async function revisionWorksheets(db,user,id,params){
  const r=await revision(db,user,id,true);
  if(r.visibility==='trashed')fail(404,'Ревизия не найдена.');
  if(!manageInstance(user,r))fail(403,'Список ведомостей доступен руководителю.');
  const crew=params.get('crew'),round=params.get('round'),pending=params.get('status')==='pending',page=Number(params.get('page')||0);
  if(crew!==null&&(!crew||crew.length>128)||round!==null&&!['first','second','check','arb'].includes(round)
    ||!Number.isSafeInteger(page)||page<0||page>100000)fail(422,'Проверь фильтры ведомостей.');
  const assigned=`WITH sheets AS (
    SELECT id,number,version,stage,worker_1 employee,worker_2 other,checker_id,'first' slot FROM sections WHERE revision_id=?
    UNION ALL
    SELECT id,number,version,stage,worker_2 employee,worker_1 other,checker_id,'second' slot FROM sections WHERE revision_id=?
    UNION ALL
    SELECT s.id,s.number,s.version,s.stage,coalesce((SELECT x.user_id FROM submissions x WHERE x.section_id=s.id AND x.slot='check'),s.checker_id,r.owner) employee,NULL other,s.checker_id,'check' slot
      FROM sections s JOIN revisions r ON r.id=s.revision_id WHERE s.revision_id=? AND s.stage<>'count'
      AND (s.stage='check' OR EXISTS(SELECT 1 FROM submissions x WHERE x.section_id=s.id AND x.slot='check'))
    UNION ALL
    SELECT s.id,s.number,s.version,s.stage,coalesce((SELECT x.user_id FROM submissions x WHERE x.section_id=s.id AND x.slot='arb'),s.checker_id,r.owner) employee,NULL other,s.checker_id,'arb' slot
      FROM sections s JOIN revisions r ON r.id=s.revision_id WHERE s.revision_id=?
      AND (s.stage='arb' OR EXISTS(SELECT 1 FROM submissions x WHERE x.section_id=s.id AND x.slot='arb'))
  )`;
  const filters='(? IS NULL OR a.employee=?) AND (? IS NULL OR a.slot=?)'+(pending?" AND NOT EXISTS(SELECT 1 FROM submissions y WHERE y.section_id=a.id AND y.slot=a.slot)":'');
  const [counts,rows,pageInfo,people,reviewers]=await db.batch([
    stmt(db,`${assigned} SELECT a.employee,a.slot,count(*) assigned,count(x.created) submitted,e.display_name name
      FROM sheets a LEFT JOIN submissions x ON x.section_id=a.id AND x.slot=a.slot LEFT JOIN employees e ON e.id=a.employee
      GROUP BY a.employee,a.slot,e.display_name`,id,id,id,id),
    stmt(db,`${assigned} SELECT a.*,e.display_name name,g.group_name,x.created submitted,x.user_id actual_employee,actual.display_name actual_name,
      CASE WHEN d.section_id IS NULL THEN 0 ELSE 1 END has_draft,
      CASE WHEN a.slot='second' AND ?=1 AND NOT EXISTS(SELECT 1 FROM submissions f WHERE f.section_id=a.id AND f.slot='first') THEN 1 ELSE 0 END waiting
      FROM sheets a LEFT JOIN employees e ON e.id=a.employee LEFT JOIN revision_section_groups g ON g.section_id=a.id
      LEFT JOIN submissions x ON x.section_id=a.id AND x.slot=a.slot LEFT JOIN employees actual ON actual.id=x.user_id
      LEFT JOIN drafts d ON d.section_id=a.id AND d.slot=a.slot
      WHERE ${filters} ORDER BY a.number,a.slot LIMIT 50 OFFSET ?`,id,id,id,id,+(r.ruleset>=3),crew,crew,round,round,page*50),
    stmt(db,`${assigned} SELECT count(*) total FROM sheets a WHERE ${filters}`,id,id,id,id,crew,crew,round,round),
    stmt(db,r.ruleset>=3?`SELECT e.id,e.display_name name,coalesce((SELECT CAST(value AS INTEGER) FROM json_each(p.crew_numbers_json) WHERE key=m.value),CAST(m.key AS INTEGER)+1) number,coalesce((SELECT value FROM json_each(p.participant_roles_json) WHERE key=e.id),'counter') revision_role,
      coalesce(p.status='ready' AND u.active AND (CASE WHEN p.department_id IS NULL THEN u.warehouse=? ELSE e.department_id=p.department_id END),0) eligible
      FROM revision_preparation p,json_each(p.roster) m JOIN employees e ON e.id=m.value
      LEFT JOIN users u ON u.id=e.id WHERE p.revision_id=? ORDER BY number`:
      "SELECT id,name,NULL number,1 eligible FROM users WHERE warehouse=? AND active=1 ORDER BY name",
      r.warehouse,...(r.ruleset>=3?[id]:[])),
    stmt(db,`SELECT u.id,u.name FROM users u JOIN accounts a ON a.employee_id=u.id
      WHERE u.warehouse=? AND u.active=1 AND (a.role_key IN ('controller','manager') OR EXISTS(
      SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.permission_key='revision.check' AND p.allowed=1)) ORDER BY u.name`,r.warehouse)
  ]);
  const crews=new Map(people.results.filter(p=>p.number!=null).map(p=>[p.id,{id:p.id,name:p.name,number:p.number,role:p.revision_role}]));
  for(const row of counts.results){
    if(!row.employee)continue;
    if(!crews.has(row.employee))crews.set(row.employee,{id:row.employee,name:row.name,number:null});
    crews.get(row.employee)[row.slot]={assigned:row.assigned,submitted:row.submitted};
  }
  const changesAllowed=r.visibility==='active'&&r.state!=='closed';
  return {name:r.name,state:r.state,warehouse:r.warehouse,prep:r.ruleset>=3,timing:await revisionTiming(db,id),clearsDraft:false,crews:[...crews.values()],total:pageInfo.results[0].total,page,
    eligible:changesAllowed?people.results.filter(x=>x.eligible).map(({id,name,number,revision_role})=>({id,name,number,role:revision_role})):[],
    reviewers:changesAllowed?await revisionReviewers(db,r):[],
    rows:rows.results.map(row=>({...row,canAssign:changesAllowed&&!row.submitted&&(['first','second'].includes(row.slot)?row.stage==='count':['check','arb'].includes(row.slot)&&row.stage===row.slot)}))};
}
async function revisionProgress(db,user,id){
  const r=await revision(db,user,id);
  if(!manageInstance(user,r))fail(403,'Ход ревизии доступен руководителю.');
  if(r.ruleset>=3)return {native:true,...await nativeStats(db,user,r)};
  const rows=await all(db,`WITH assigned AS (
      SELECT id,number,stage,worker_1 AS employee,'first' AS slot FROM sections WHERE revision_id=?
      UNION ALL SELECT id,number,stage,worker_2,'second' FROM sections WHERE revision_id=?
    ), expected AS (
      SELECT p.section_id,count(*) AS total FROM positions p JOIN sections s ON s.id=p.section_id WHERE s.revision_id=? GROUP BY p.section_id
    )
    SELECT a.number,a.stage,a.slot,a.employee,e.display_name AS name,t.total,u.created AS submitted,
      coalesce((SELECT count(*) FROM json_each(coalesce(u.payload,d.payload),'$.counts')),0) AS entered
    FROM assigned a JOIN expected t ON t.section_id=a.id
    LEFT JOIN employees e ON e.id=a.employee
    LEFT JOIN submissions u ON u.section_id=a.id AND u.slot=a.slot
    LEFT JOIN drafts d ON d.section_id=a.id AND d.slot=a.slot
    ORDER BY a.number,a.slot`,id,id,id);
  const totals={assigned:0,submitted:0,entered:0,remaining:0};
  for(const row of rows){
    totals.assigned+=Number(Boolean(row.employee));
    totals.submitted+=Number(Boolean(row.submitted));
    totals.entered+=row.entered;
    totals.remaining+=Math.max(row.total-row.entered,0);
  }
  return {name:r.name,warehouse:r.warehouse,state:r.state,timing:await revisionTiming(db,id),totals,rows};
}
async function arbitrationPreview(db,user,id,number){
  const r=await revision(db,user,id), manages=manageInstance(user,r)||r.local_role==='checker';
  if(r.local_role&&r.local_role!=='checker'&&!manageInstance(user,r))fail(403,'Арбитраж доступен контролю и руководителю.');
  const candidates=(number==null?await all(db,"SELECT id,number,checker_id,worker_1,worker_2 FROM sections WHERE revision_id=? AND stage='arb' ORDER BY number",id):await all(db,"SELECT id,number,checker_id,worker_1,worker_2 FROM sections WHERE revision_id=? AND stage='arb' AND number=?",id,Number(number))).filter(x=>r.local_role!=='checker'||x.checker_id===user.id||(!x.checker_id&&![x.worker_1,x.worker_2].includes(user.id)));
  if(r.ruleset>=3&&await first(db,"SELECT 1 FROM sections WHERE revision_id=? AND stage IN('count','check') LIMIT 1",id)){if(number!=null)fail(409,'Арбитраж откроется после всех проверок.');return {sections:[],manages,waiting:true};}
  if(number==null)return {sections:candidates.map(section=>section.number),manages};
  const target=candidates.find(x=>x.number===Number(number));
  if(!target)fail(404,'Арбитраж участка уже недоступен.');
  const [positions,rounds]=await db.batch([
    stmt(db,'SELECT * FROM positions WHERE section_id=? ORDER BY rowid',target.id),
    stmt(db,'SELECT slot,payload FROM submissions WHERE section_id=?',target.id)
  ]);
  const submitted=submissionsBySlot(rounds.results);
  const items=checkTargets(positions.results,submitted,'arb',r.ruleset).map(item=>({
    name:item.name,variant:item.variant,address:item.address,
    first:item.outside?item.first:submitted.first?.counts[item.id]?.total,
    second:item.outside?item.second:submitted.second?.counts[item.id]?.total,
    checked:item.outside?item.checked:submitted.check?.counts[item.id]?.total,
  }));
  return {number:target.number,items,sectionId:manages?target.id:null,manages};
}
async function form(db, user, id, round=null) {
  const s=await section(db,user,id);
  const manages=manageInstance(user,s);
  if(round!==null&&!SLOTS.includes(round))fail(422,'Неверный круг.');
  const historical=round!==null&&!!await first(db,'SELECT 1 FROM submissions WHERE section_id=? AND slot=? AND user_id=?',id,round,user.id);
  if(round!==null&&!manages&&!historical&&!canUseSlot(user,s,round))fail(403,'Чужие ведомости доступны руководителю.');
  const slot=round??slotFor(user,s)??(manages&&['check','arb'].includes(s.stage)?s.stage:null);
  if(!slot&&!manages)fail(404,'Ведомость не назначена.');
  if(['check','arb'].includes(slot)&&!manages&&!historical&&!canUseSlot(user,s,slot))fail(404,'Контрольная ведомость не назначена.');
  const positions=await all(db,'SELECT * FROM positions WHERE section_id=? ORDER BY rowid',id);
  const rows=await all(db,'SELECT slot,payload,user_id,created FROM submissions WHERE section_id=?',id);
  const results=submissionsBySlot(rows);
  const owns=slot && ['first','second'].includes(slot);
  const saved=slot?results[slot]:null;
  const ownCount=['first','second'].includes(slot)&&canUseSlot(user,s,slot);
  const d=slot&&(!round||ownCount||!manages&&canUseSlot(user,s,slot))?await first(db,'SELECT payload FROM drafts WHERE section_id=? AND slot=?',id,slot):null;
  const target=(slot==='check'||slot==='arb')?(results.first&&results.second&&(slot==='check'||results.check)?checkTargets(positions,results,slot,s.ruleset):[]):positions;
  const publicItems=target.map(p=>{
    const {expected,...entry}=p;
    if (owns||!manages&&!historical&&!mayReview(user,s)&&!mayArbitrate(user,s)) return entry;
    if(p.outside)return p;
    return {...entry,expected, first:results.first?.counts[p.id]?.total, second:results.second?.counts[p.id]?.total, checked:results.check?.counts[p.id]?.total};
  });
  const assigned=['first','second'].includes(slot)?(slot==='first'?s.worker_1:s.worker_2):null;
  const responsible=assigned||(slot==='check'||slot==='arb'&&s.explicit_roles?s.checker_id||(s.local_role==='checker'?user.id:s.owner):s.owner);
  const crew=responsible?await first(db,`SELECT coalesce((SELECT CAST(value AS INTEGER) FROM json_each(p.crew_numbers_json) WHERE key=m.value),CAST(m.key AS INTEGER)+1) AS no FROM revision_preparation p,json_each(p.roster) m
    WHERE p.revision_id=? AND m.value=?`,s.revision_id,responsible):null;
  const submission=slot?rows.find(row=>row.slot===slot):null,executorId=submission?.user_id||responsible;
  const executor=executorId?await first(db,'SELECT display_name name FROM employees WHERE id=?',executorId):null;
  const waiting=s.ruleset>=3&&(slot==='second'&&!results.first||slot==='arb'&&!!await first(db,"SELECT 1 FROM sections WHERE revision_id=? AND stage IN('count','check') LIMIT 1",s.revision_id));
  return {timing:await revisionTiming(db,s.revision_id),id:s.id,revision_id:s.revision_id,revision_name:s.revision_name,ruleset:s.ruleset,number:s.number,group_name:s.group_name,assigned:round?assigned:null,addressEnabled:!!s.address_enabled,crew:crew?.no??null,executor_id:executorId,executor_name:executor?.name||'Руководитель ревизии',submitted_at:submission?.created||null,waiting,stage:s.stage,slot,version:s.version,canWrite:(!round||ownCount||!manages&&!historical)&&!waiting&&!!slot&&canUseSlot(user,s,slot)&&!saved&&s.state==='active'&&(!owns||s.stage==='count'),items:publicItems,saved,draft:d?JSON.parse(d.payload):null,draftToken:await draftToken(d?.payload),
    controlExtras:manages?Object.fromEntries(Object.entries(results).map(([key,value])=>[key,value.extras])):null};
}
async function createRevision(db,user,req) {
  const d=await body(req,3200000);
  const warehouse=user.role==='admin'||d.warehouse!=null?text(d.warehouse,'склад'):user.warehouse;
  if (!manager(user,warehouse)) fail(403,'Нет прав создать ревизию.');
  const title=text(d.title,'название ревизии');
  const stock=stockConfig(d.stock);
  if (!Array.isArray(d.rows)||!d.rows.length||d.rows.length>LIMIT) fail(422,`Загрузи от 1 до ${LIMIT} позиций.`);
  const id=crypto.randomUUID(), order=new Map(), size=new Map(), rows=[];
  for (const item of d.rows) {
    if(!item||typeof item!=='object')fail(422,'Проверь строки остатков.');
    const no=Number(item.section);
    if (!Number.isInteger(no)||no<1||no>LIMIT) fail(422,'Проверь номер участка.');
    if (!order.has(no)) order.set(no,crypto.randomUUID());
    size.set(no,(size.get(no)??0)+1);
    if(size.get(no)>SECTION_LIMIT)fail(422,'Раздели участок '+no+'. Максимум '+SECTION_LIMIT+' позиций на ведомость.');
    rows.push([crypto.randomUUID(),order.get(no),text(item.sku,'артикул'),text(item.name,'номенклатура'),optional(item.variant,'характеристика'),optional(item.address,'адрес'),expectedStock(item.expected)]);
  }
  const positionInserts=[];
  for(let offset=0;offset<rows.length;offset+=300)positionInserts.push(stmt(db,"INSERT INTO positions SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),json_extract(value,'$[3]'),json_extract(value,'$[4]'),json_extract(value,'$[5]'),json_extract(value,'$[6]') FROM json_each(?)",JSON.stringify(rows.slice(offset,offset+300))));
  await db.batch([
    stmt(db,"INSERT INTO revisions VALUES (?,?,?,?, 'draft',2,?)",id,title,warehouse,user.id,now()),
    stmt(db,"INSERT INTO sections (id,revision_id,number) SELECT json_extract(value,'$[1]'),?,json_extract(value,'$[0]') FROM json_each(?)",id,JSON.stringify([...order])),
    ...(stock?[stmt(db,'INSERT INTO unreceived_config VALUES (?,?,?)',id,JSON.stringify(stock.reasons),JSON.stringify(stock.statuses))]:[]),
    ...positionInserts
  ]);
  return {id};
}
async function assign(db,user,id,req) {
  const s=await section(db,user,id);
  if (!manageInstance(user,s)) fail(403,'Назначения меняет руководитель.');
  const d=await body(req), slot=d.slot;
  if (slot!=='first'&&slot!=='second') fail(422,'Выбери бригаду.');
  const emp=text(d.user,'сотрудник');
  if(d.version!==undefined&&d.version!==s.version)fail(409,'Назначение уже изменилось. Обнови список ведомостей.');
  const eligible=s.ruleset>=3?`SELECT 1 FROM revision_preparation p,json_each(p.roster) x
    JOIN users u ON u.id=x.value JOIN employees e ON e.id=u.id
    WHERE p.revision_id=? AND p.status='ready' AND u.id=? AND u.active=1
    AND (CASE WHEN p.department_id IS NULL THEN u.warehouse=? ELSE e.department_id=p.department_id END)`:
    "SELECT 1 FROM users WHERE id=? AND warehouse=? AND active=1";
  const eligibility=s.ruleset>=3?[s.revision_id,emp,s.warehouse]:[emp,s.warehouse];
  if(!await first(db,eligible,...eligibility))fail(422,'Выбери действующего участника из состава ревизии.');
  const col=slot==='first'?'worker_1':'worker_2',other=slot==='first'?'worker_2':'worker_1';
  const previous=s[col];
  const stamp=now();
  const event=JSON.stringify({slot,employee:emp,previous,change:crypto.randomUUID()});
  const happened=`EXISTS(SELECT 1 FROM revision_events WHERE revision_id=? AND section_id=? AND action='assignment' AND detail=?)`;
  const eventArgs=[s.revision_id,id,event];
  const changedCrew=previous!==emp;
  const statements=[
    stmt(db,`UPDATE sections SET ${col}=?,version=version+1 WHERE id=? AND stage='count' AND version=?
      AND (${other} IS NULL OR ${other}<>?) AND checker_id IS NOT ? AND EXISTS(SELECT 1 FROM revisions r WHERE r.id=sections.revision_id AND r.state<>'closed'
        AND NOT EXISTS(SELECT 1 FROM revision_registry a WHERE a.revision_id=r.id AND a.visibility<>'active'))
      AND NOT EXISTS (SELECT 1 FROM submissions WHERE section_id=sections.id AND slot=?)
      AND (?=0 OR NOT EXISTS(SELECT 1 FROM drafts WHERE section_id=sections.id AND slot=?)) AND EXISTS(${eligible}) RETURNING id`,
      emp,id,s.version,emp,emp,slot,+(d.emptyDraftOnly===true),slot,...eligibility),
    stmt(db,'INSERT INTO revision_events(revision_id,section_id,user_id,action,detail,at) SELECT ?,?,?,?,?,? WHERE changes()=1',
      s.revision_id,id,user.id,'assignment',event,stamp)
  ];
  if(s.ruleset>=3&&changedCrew){
    const prefix='rv-assignment:'+id+':'+slot+':';
    const second='rv-second:'+id;
    const outdated=`(key GLOB ? OR (?='second' AND key=?))`;
    const outdatedArgs=[prefix+'*',slot,second];
    if(previous){
      statements.push(
        stmt(db,`DELETE FROM push_queue WHERE id IN(SELECT key||':'||employee FROM revision_notices WHERE employee=? AND ${outdated}) AND ${happened}`,previous,...outdatedArgs,...eventArgs),
        stmt(db,`DELETE FROM revision_notices WHERE employee=? AND ${outdated} AND ${happened}`,previous,...outdatedArgs,...eventArgs)
      );
    }
    if(s.state==='active'){
      const key=prefix+(s.version+1);
      const title=`Назначена ведомость №${s.number} · ${slot==='first'?'первый круг':'второй круг'}`;
      statements.push(
        stmt(db,`INSERT INTO revision_notices SELECT ?,?,?,?,?,? WHERE ${happened}`,key,emp,title,'s/'+id,stamp,s.revision_id,...eventArgs),
        stmt(db,`INSERT INTO push_queue(id,employee_id,kind,created) SELECT ?,?,'notification',? WHERE ${happened}`,key+':'+emp,emp,Date.now(),...eventArgs)
      );
    }
  }
  const [result]=await db.batch(statements);
  if(!result.results.length)fail(409,'Обнови список: назначение или состояние ведомости изменилось либо выбранная бригада считает другой круг. Черновик сохраняется при передаче.');
  return {ok:true};
}

async function assignReviewer(db,user,id,request){
  const s=await section(db,user,id);
  if(!manageInstance(user,s))fail(403,'Проверяющего назначает руководитель.');
  const data=await body(request), employee=data.employee?text(data.employee,'проверяющий',128):null;
  if(employee&&!(await revisionReviewers(db,{id:s.revision_id,warehouse:s.warehouse})).some(x=>x.id===employee))fail(422,'Выбери участника с ролью «Контрольный просчёт».');
  if(data.version!=null&&data.version!==s.version)fail(409,'Назначения уже изменились. Обнови ведомость.');
  if(employee&&s.explicit_roles&&[s.worker_1,s.worker_2].includes(employee))fail(409,'Нельзя проверять собственный подсчёт. Назначь другого проверяющего.');
  const stamp=now(),changed=s.checker_id!==employee,slot=s.stage==='arb'?'arb':'check';
  const happened=`EXISTS(SELECT 1 FROM revision_events WHERE revision_id=? AND section_id=? AND action='assignment' AND detail=?)`;
  const event=JSON.stringify({slot,previous:s.checker_id,employee,change:crypto.randomUUID()}),eventArgs=[s.revision_id,id,event];
  const statements=[
    stmt(db,`UPDATE sections SET checker_id=?,version=version+1
      WHERE id=? AND stage IN ('count','check','arb') AND version=? AND (? IS NULL OR ((worker_1 IS NOT ? OR EXISTS(SELECT 1 FROM submissions WHERE section_id=sections.id AND slot='first')) AND (worker_2 IS NOT ? OR EXISTS(SELECT 1 FROM submissions WHERE section_id=sections.id AND slot='second'))))
        AND EXISTS(SELECT 1 FROM revisions r WHERE r.id=sections.revision_id AND r.state IN ('draft','active'))
        AND NOT EXISTS(SELECT 1 FROM revision_registry a WHERE a.revision_id=sections.revision_id AND a.visibility<>'active')
        AND (? IS NULL OR EXISTS(SELECT 1 FROM users u JOIN accounts a ON a.employee_id=u.id WHERE u.id=? AND u.active=1 AND a.active=1 AND (EXISTS(SELECT 1 FROM revision_preparation p,json_each(p.participant_roles_json) j WHERE p.revision_id=sections.revision_id AND j.key=u.id AND j.value='checker') OR (NOT EXISTS(SELECT 1 FROM revision_preparation p WHERE p.revision_id=sections.revision_id AND p.participant_roles_json<>'{}') AND u.warehouse=? AND (a.role_key IN ('controller','manager') OR EXISTS(SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.permission_key='revision.check' AND p.allowed=1))))))
      RETURNING id`,employee,id,s.version,employee,employee,employee,employee,employee,s.warehouse),
    stmt(db,`INSERT INTO revision_events(revision_id,section_id,user_id,action,detail,at)
      SELECT ?,?,?,'assignment',?,? WHERE changes()=1`,s.revision_id,id,user.id,event,stamp)
  ];
  if(changed&&s.checker_id)statements.push(
    stmt(db,`DELETE FROM push_queue WHERE id=? AND ${happened}`,'rv-check:'+id+':'+s.checker_id,...eventArgs),
    stmt(db,`DELETE FROM revision_notices WHERE key=? AND employee=? AND ${happened}`,'rv-check:'+id,s.checker_id,...eventArgs)
  );
  const recipient=employee||s.owner;
  if(changed&&s.state==='active'&&['check','arb'].includes(s.stage)&&recipient)statements.push(
    stmt(db,`INSERT INTO revision_notices SELECT ?,?,?,?,?,? WHERE ${happened} ON CONFLICT(key,employee) DO UPDATE SET created=excluded.created`,'rv-check:'+id,recipient,(slot==='arb'?'Арбитраж: участок №':'Проверка: участок №')+s.number,'s/'+id,stamp,s.revision_id,...eventArgs),
    stmt(db,`INSERT INTO push_queue(id,employee_id,kind,created) SELECT ?,?,'notification',? WHERE ${happened}`,'rv-check:'+id+':'+recipient,recipient,Date.now(),...eventArgs)
  );
  if(employee)statements.push(stmt(db,`UPDATE revision_preparation SET roster=json_insert(roster,'$[#]',?)
    WHERE revision_id=? AND NOT EXISTS(SELECT 1 FROM json_each(revision_preparation.roster) x WHERE x.value=?)
    AND EXISTS(SELECT 1 FROM revision_events e WHERE e.revision_id=? AND e.section_id=? AND e.action='assignment' AND e.detail=?)`,employee,s.revision_id,employee,...eventArgs));
  const [updated]=await db.batch(statements);
  if(!updated.results.length)fail(409,'Назначение или этап изменились. Обнови ведомость и проверь исполнителя. Черновик проверки сохраняется.');
  return {ok:true};
}
async function assignCrews(db,user,id,request){
  const r=await revision(db,user,id);
  if(!manageInstance(user,r))fail(403,'Назначения меняет руководитель.');
  if(r.state!=='draft'||r.ruleset>=3)fail(409,'Для этой ревизии распределение выполняется в подготовке.');
  const data=await body(request);
  if(!Array.isArray(data.employees)||data.employees.length>50)fail(422,'Выбери от 2 до 50 сотрудников.');
  const ids=Array.from(new Set(data.employees.map(id=>text(id,'сотрудник',128))));
  if(ids.length<2)fail(422,'Выбери хотя бы двух сотрудников.');
  const [roster,read]=await db.batch([
    stmt(db,`SELECT id FROM users WHERE warehouse=? AND active=1
      AND id IN (SELECT value FROM json_each(?))`,r.warehouse,JSON.stringify(ids)),
    stmt(db,`SELECT s.id,s.version,s.number,s.worker_1,s.worker_2,s.checker_id,count(p.id) AS units FROM sections s
      JOIN positions p ON p.section_id=s.id WHERE s.revision_id=? GROUP BY s.id ORDER BY units DESC,s.number`,id)
  ]);
  if(roster.results.length!==ids.length)fail(422,'Один из сотрудников недоступен для назначения.');
  const workload=new Map(ids.map(person=>[person,0]));
  for(const s of read.results)for(const person of [s.worker_1,s.worker_2]){
    if(workload.has(person))workload.set(person,workload.get(person)+s.units);
  }
  function next(excluded,checker){
    return ids.reduce((best,person)=>{
      if(person===excluded||person===checker)return best;
      return !best||workload.get(person)<workload.get(best)?person:best;
    },null);
  }
  const changes=[];
  for(const s of read.results){
    if(s.worker_1&&s.worker_2)continue;
    const a=s.worker_1||next(s.worker_2,s.checker_id), b=s.worker_2||next(a,s.checker_id);
    if(!a||!b)fail(422,'Добавь сотрудников, которые не проверяют эти участки.');
    if(!s.worker_1)workload.set(a,workload.get(a)+s.units);
    if(!s.worker_2)workload.set(b,workload.get(b)+s.units);
    changes.push([s.id,s.version,a,b]);
  }
  if(!changes.length)return {assigned:0};
  const previousCrews=new Map(read.results.map(s=>[s.id,s]));
  const serialized=JSON.stringify(changes);
  const queues=`SELECT json_extract(value,'$[0]') AS id,json_extract(value,'$[1]') AS version,
    json_extract(value,'$[2]') AS a,json_extract(value,'$[3]') AS b FROM json_each(?)`;
  const [updated]=await db.batch([
    stmt(db,`WITH delta AS MATERIALIZED (${queues}), safe AS MATERIALIZED (
      SELECT 1 FROM revisions r WHERE r.id=? AND r.state='draft'
      AND NOT EXISTS(SELECT 1 FROM revision_registry y WHERE y.revision_id=r.id AND y.visibility<>'active')
      AND NOT EXISTS(SELECT 1 FROM delta d LEFT JOIN sections s ON s.id=d.id WHERE s.id IS NULL OR s.version<>d.version)
    )
    UPDATE sections SET worker_1=(SELECT a FROM delta WHERE delta.id=sections.id),worker_2=(SELECT b FROM delta WHERE delta.id=sections.id),
      version=version+1 WHERE id IN (SELECT id FROM delta) AND EXISTS(SELECT 1 FROM safe) RETURNING id`,serialized,id),
    crewHistory(db,id,user.id,changes.map(([section,,a,b])=>{
      const old=previousCrews.get(section);
      return {id:section,slots:{first:[old.worker_1,a],second:[old.worker_2,b]}};
    }),changes.length),
    stmt(db,`INSERT INTO revision_events(revision_id,user_id,action,detail,at)
      SELECT ?,?,?,?,? WHERE changes()>0`,id,user.id,'assignment:bulk',JSON.stringify({sections:changes.length}),now())
  ]);
  if(updated.results.length!==changes.length)fail(409,'Назначения изменились. Обнови ревизию.');
  return {assigned:changes.length};
}
async function updateState(db,user,id,next) {
  const r=await revision(db,user,id);
  if (!manageInstance(user,r)) fail(403,'Нет прав изменить ревизию.');
  if(next==='closed'){
    if((await revisionTiming(db,id)).pausedAt)fail(409,'Сначала заверши перерыв.');
    if(r.ruleset>=3)requireIntegrity(await revisionIntegrity(db,id),true);
    const stock=await stockState(db,r);
    if(stock&&!stock.done)fail(409,'Дождись бланков и проверок по неоприходованному товару.');
  }
  const condition=next==='active'
    ? "state='draft' AND EXISTS (SELECT 1 FROM sections s WHERE s.revision_id=revisions.id) AND NOT EXISTS (SELECT 1 FROM revision_preparation p WHERE p.revision_id=revisions.id AND p.status<>'ready') AND NOT EXISTS (SELECT 1 FROM sections s WHERE s.revision_id=revisions.id AND (s.worker_1 IS NULL OR s.worker_2 IS NULL))"
    : "state='active' AND NOT EXISTS (SELECT 1 FROM sections s WHERE s.revision_id=revisions.id AND (s.stage<>'done' OR revisions.ruleset>=3 AND NOT EXISTS(SELECT 1 FROM revision_final_metrics m WHERE m.section_id=s.id)))";
  const [changed]=await db.batch([
    stmt(db,`UPDATE revisions SET state=? WHERE id=? AND ${condition}
      AND ${next==='closed'?pauseGate('revisions'):'1=1'} AND NOT EXISTS(SELECT 1 FROM revision_registry a WHERE a.revision_id=revisions.id AND a.visibility<>'active') RETURNING id`,next,id),
    stmt(db,`INSERT INTO revision_events(revision_id,user_id,action,detail,at)
      SELECT ?,?,?,?,? WHERE changes()=1`,id,user.id,'state:'+next,'{}',now())
  ]);
  if(!changed.results.length)fail(409,next==='active'?'Назначь обе бригады на каждый участок.':'Сначала закончи все ведомости и проверки.');
  return {ok:true};
}
function submittedPayload(input, items, strict, ruleset=2, addressEnabled=false) {
  const parse=ruleset>=3?computedQuantity:quantity;
  if (!input.counts || typeof input.counts!=='object' || Array.isArray(input.counts)) fail(422,'Количества отсутствуют.');
  const inputKeys=Object.keys(input.counts), targets=new Set(items.map(i=>i.id));
  if (inputKeys.some(k=>!targets.has(k))) fail(409,'Список позиций изменился. Обнови ведомость.');
  const counts={};
  for (const item of items) {
    const raw=String(input.counts[item.id]??'').trim();
    if (!raw&&!strict) continue;
    if(raw.length>80)fail(422,'Количество должно содержать до 80 символов.');
    counts[item.id]={raw,total:strict?parse(raw):null};
  }
  const extras=input.extras??[];
  if (!Array.isArray(extras)||extras.length>30) fail(422,'Допустимо до 30 позиций вне списка.');
  return {counts,extras:extras.map(e=>{
    if(!e||typeof e!=='object'||Array.isArray(e))fail(422,'Проверь позицию вне списка.');
    const raw=String(e.qty??'').trim(), name=optional(e.name,'номенклатура');
    if(raw.length>80||strict&&!name)fail(422,'Проверь позицию вне списка.');
    const address=addressEnabled?optional(e.address,'адрес'):'';if(addressEnabled&&strict&&!address)fail(422,'Укажи адрес позиции вне списка.');const total=strict?parse(raw):null;
    if(ruleset>=3&&strict&&total===0)fail(422,'Позицию вне списка с нулевым количеством убери.');
    return {name,variant:optional(e.variant,'характеристика'),...(addressEnabled?{address}:{}),total,raw};
  })};
}
const advance = `UPDATE sections SET stage=CASE
 WHEN stage='count' AND (SELECT count(*) FROM submissions WHERE section_id=sections.id AND slot IN ('first','second'))=2 THEN CASE WHEN EXISTS (
   SELECT 1 FROM positions p JOIN submissions a ON a.section_id=p.section_id AND a.slot='first' JOIN submissions b ON b.section_id=p.section_id AND b.slot='second'
   WHERE p.section_id=sections.id AND (json_extract(a.payload,'$.counts.'||p.id||'.total')<>p.expected OR json_extract(b.payload,'$.counts.'||p.id||'.total')<>p.expected)
 ) OR (SELECT ruleset FROM revisions WHERE id=sections.revision_id)>=2 AND EXISTS (
   SELECT 1 FROM submissions z,json_each(z.payload,'$.extras') e WHERE z.section_id=sections.id
     AND z.slot IN ('first','second') AND json_extract(e.value,'$.total')>0
 ) THEN 'check' ELSE 'done' END
 WHEN stage='check' AND EXISTS(SELECT 1 FROM submissions WHERE section_id=sections.id AND slot='check') THEN CASE WHEN EXISTS (
   SELECT 1 FROM positions p JOIN submissions c ON c.section_id=p.section_id AND c.slot='check' WHERE p.section_id=sections.id
   AND json_extract(c.payload,'$.counts.'||p.id||'.total')<>p.expected
 ) OR (SELECT ruleset FROM revisions WHERE id=sections.revision_id)>=2 AND EXISTS (
   SELECT 1 FROM submissions z WHERE z.section_id=sections.id AND z.slot='check' AND (EXISTS (
     SELECT 1 FROM json_each(z.payload,'$.counts') e WHERE substr(e.key,1,9)='external_' AND json_extract(e.value,'$.total')>0
   ) OR EXISTS (SELECT 1 FROM json_each(z.payload,'$.extras') e WHERE json_extract(e.value,'$.total')>0))
 ) THEN 'arb' ELSE 'done' END
 WHEN stage='arb' AND EXISTS(SELECT 1 FROM submissions WHERE section_id=sections.id AND slot='arb') THEN 'done'
 ELSE stage END WHERE id=?`;
function metricStatements(db,s,user,slot,payload,draft,positions,saved){
 if(s.ruleset<3)return [];
 const rr={...saved,[slot]:draft},quantities=[...Object.values(draft.counts),...draft.extras];const out=[stmt(db,`INSERT OR IGNORE INTO revision_round_metrics SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM submissions WHERE section_id=? AND slot=? AND payload=?)`,s.id,slot,user.id,quantities.length,quantities.reduce((sum,x)=>sum+x.total,0),s.id,slot,payload)];
 const final=nativeFinal(positions,rr);if(!final)return out;
 for(const line of final){const address=line.pop();line.push(line[1].normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru'),address);}
 const gate=`EXISTS(SELECT 1 FROM sections z WHERE z.id=? AND z.stage='done') AND EXISTS(SELECT 1 FROM submissions WHERE section_id=? AND slot=? AND payload=?)`;
 const vals=final.reduce((a,x)=>{const [,,,exp,f,s,c,d,actual]=x,delta=actual-exp;a[0]++;a[1]+=actual;if(delta>0){a[2]++;a[3]+=delta;}if(delta<0){a[4]++;a[5]-=delta;}if(f!==actual){a[6]++;a[7]+=Math.abs(f-actual);}if(s!==actual){a[8]++;a[9]+=Math.abs(s-actual);}return a;},Array(10).fill(0));
 out.push(stmt(db,`INSERT OR IGNORE INTO revision_final_rows SELECT ?,${Array.from({length:12},(_,i)=>`json_extract(value,'$[${i}]')`).join(',')} FROM json_each(?) WHERE ${gate}`,s.id,JSON.stringify(final),s.id,s.id,slot,payload));
 out.push(stmt(db,`INSERT OR IGNORE INTO revision_final_metrics SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${gate}`,s.id,...vals,s.id,s.id,slot,payload));return out;
}
function nativeNotices(db,s,slot,user,payload){
 if(s.ruleset<3)return [];
 const checkKey='rv-check:'+s.id,arbKey='rv-arb:'+s.revision_id,secondKey='rv-second:'+s.id,at=now(),gate=`EXISTS(SELECT 1 FROM submissions WHERE section_id=? AND slot=? AND payload=?)`;
 const result=[];
 if(slot==='first')result.push(stmt(db,`INSERT OR IGNORE INTO revision_notices SELECT ?,z.worker_2,'Второй круг: участок №'||z.number,'s/'||z.id,?,z.revision_id FROM sections z WHERE z.id=? AND ${gate}`,secondKey,at,s.id,s.id,slot,payload));
 if(slot==='second')result.push(stmt(db,`INSERT OR IGNORE INTO revision_notices SELECT ?,coalesce(z.checker_id,r.owner),'Проверка: участок №'||z.number,'s/'||z.id,?,z.revision_id FROM sections z JOIN revisions r ON r.id=z.revision_id WHERE z.id=? AND z.stage='check' AND ${gate}`,checkKey,at,s.id,s.id,slot,payload));
 if(slot==='second'||slot==='check')result.push(stmt(db,`INSERT OR IGNORE INTO revision_notices SELECT ?,e.id,'Открыт арбитраж: '||r.name,'arbitration/'||r.id,?,r.id FROM revisions r JOIN revision_preparation p ON p.revision_id=r.id JOIN employees e ON (e.id=r.owner OR e.id IN(SELECT value FROM json_each(p.roster))) WHERE r.id=? AND e.active=1 AND EXISTS(SELECT 1 FROM sections z WHERE z.revision_id=r.id AND z.stage='arb') AND NOT EXISTS(SELECT 1 FROM sections z WHERE z.revision_id=r.id AND z.stage IN('count','check')) AND ${gate}`,arbKey,at,s.revision_id,s.id,slot,payload));
 result.push(stmt(db,`INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created) SELECT key||':'||employee,employee,'notification',? FROM revision_notices WHERE key IN(?,?,?) AND created=?`,Date.now(),checkKey,arbKey,secondKey,at));return result;
}
async function changeForm(db,user,id,req,submit) {
  const s=await section(db,user,id);
  const input=await body(req);
  if (!SLOTS.includes(input.slot)) fail(422,'Неверная ведомость.');
  const slot=input.slot;
  const canUse=canUseSlot(user,s,slot);
  if (!canUse) fail(403,'Ведомость назначена другому сотруднику.');
  const existing=await first(db,'SELECT payload FROM submissions WHERE section_id=? AND slot=?',id,slot);
  const saved=existing?JSON.parse(existing.payload):null;
  if (saved && !submit) fail(409,'Ведомость уже сдана.');
  if (!saved&&s.ruleset>=3&&slot==='arb'&&await first(db,"SELECT 1 FROM sections WHERE revision_id=? AND stage IN('count','check') LIMIT 1",s.revision_id))fail(409,'Арбитраж откроется после всех проверок.');
  if (!saved && s.ruleset>=3&&slot==='second'&&!await first(db,"SELECT 1 FROM submissions WHERE section_id=? AND slot='first'",id))fail(409,'Первый круг по этому участку ещё не сдан.');
  if (!saved && (s.state!=='active' || s.version!==Number(input.version) || slotFor(user,s)!==slot || (s.stage!=='count' && slot!==s.stage))) fail(409,'Этап или назначение изменились. Обнови ведомость.');
  const positions=await all(db,'SELECT * FROM positions WHERE section_id=? ORDER BY rowid',id);
  const allSaved=submissionsBySlot(await all(db,'SELECT slot,payload FROM submissions WHERE section_id=?',id));
  const entries=checkTargets(positions,allSaved,slot,s.ruleset);
  const draft=submittedPayload(input,entries,submit,s.ruleset,!!s.address_enabled);
  if(!submit&&input.cursor!=null){const cursor=String(input.cursor);if(cursor.length>160||!entries.some(item=>item.id===cursor))fail(422,'Текущая позиция не относится к ведомости.');draft.cursor=cursor;}
  if(s.ruleset>=3&&submit){if([...extraTotals(draft).values()].some(x=>x.total>1e12))fail(422,'Суммарное количество одного товара вне списка слишком большое.');const listed=new Set(positions.map(extraKey));if(draft.extras.some(x=>listed.has(extraKey(x))))fail(422,'Товар уже есть в этой ведомости. Внеси количество в его строку.');if(slot==='arb'&&draft.extras.length)fail(422,'Арбитраж содержит только позиции из проверочной ведомости.');}
  if(s.ruleset>=2&&['check','arb'].includes(slot)){
    const ids=new Set(entries.filter(item=>item.outside).map(item=>item.id));
    if(draft.extras.some(item=>ids.has(extraKey(item))))fail(422,'Для позиции вне списка уже есть строка проверки.');
  }
  const payload=JSON.stringify(draft);
  const claims=s.ruleset>=3?[...new Set(draft.extras.map(pooledProductKey))]:[];
  if(submit&&!saved&&claims.length){const duplicate=await first(db,`SELECT t.number FROM revision_product_claims c JOIN sections t ON t.id=c.section_id WHERE c.group_id=(SELECT group_id FROM revision_section_groups WHERE section_id=?) AND c.section_id<>? AND c.product_key IN(SELECT value FROM json_each(?)) LIMIT 1`,id,id,JSON.stringify(claims));if(duplicate)fail(409,'Товар уже относится к ведомости №'+duplicate.number+'. Сообщи руководителю, чтобы не задвоить итог.');}
  if (saved) {
    if (payload!==existing.payload) fail(409,'Ведомость уже сдана с другими значениями.');
    return {ok:true,duplicate:true,stage:s.stage};
  }
  const previousDraft=await first(db,'SELECT payload FROM drafts WHERE section_id=? AND slot=?',id,slot);
  const previousPayload=previousDraft?.payload??null;
  const previousToken=await draftToken(previousPayload);
  if ((input.draftToken??null)!==previousToken) {
    // A lost acknowledgement is safe to retry, but only for identical draft data.
    if(!submit&&previousPayload===payload)return {ok:true,draftToken:previousToken,draft:JSON.parse(payload),duplicate:true};
    fail(409,draftConflict);
  }
  if(submit&&(await revisionTiming(db,s.revision_id)).pausedAt)fail(409,'Объявлен перерыв. Черновик можно сохранить, сдать — после возобновления.');
  const gate=`FROM sections s JOIN revisions r ON r.id=s.revision_id WHERE s.id=? AND s.version=? AND r.state='active' AND ${submit?pauseGate('r'):'1=1'}
    AND NOT EXISTS(SELECT 1 FROM revision_registry a WHERE a.revision_id=r.id AND a.visibility<>'active')
    AND ((?='first' AND s.stage='count' AND s.worker_1=?) OR (?='second' AND s.stage='count' AND s.worker_2=?)
    OR (? IN ('check','arb') AND s.stage=? AND (? OR r.warehouse IN (SELECT value FROM json_each(?)) OR (?='check' AND s.checker_id=? AND ?=1) OR EXISTS(SELECT 1 FROM revision_preparation p,json_each(p.participant_roles_json) j WHERE p.revision_id=r.id AND j.key=? AND j.value='checker' AND (s.checker_id IS NULL OR s.checker_id=?)))))
    AND (SELECT j.value FROM revision_preparation p,json_each(p.participant_roles_json) j WHERE p.revision_id=r.id AND j.key=?) IS ?
    AND (r.ruleset<3 OR ?<>'arb' OR NOT EXISTS(SELECT 1 FROM sections p WHERE p.revision_id=r.id AND p.stage IN('count','check')))
    AND (r.ruleset<3 OR ?<>'second' OR EXISTS(SELECT 1 FROM submissions f WHERE f.section_id=s.id AND f.slot='first'))
    AND NOT EXISTS(SELECT 1 FROM submissions x WHERE x.section_id=s.id AND x.slot=?)
    AND (SELECT d.payload FROM drafts d WHERE d.section_id=s.id AND d.slot=?) IS ?
    AND (r.ruleset<3 OR NOT EXISTS(SELECT 1 FROM revision_product_claims c JOIN revision_section_groups g ON g.group_id=c.group_id WHERE g.section_id=s.id AND c.section_id<>s.id AND c.product_key IN(SELECT value FROM json_each(?))))`;
  const args=[id,s.version,slot,user.id,slot,user.id,slot,slot,scopePredicate(user),managementScope(user),slot,user.id,Number(user.canCheckRevisions),user.id,user.id,user.id,s.local_role,slot,slot,slot,slot,previousPayload,JSON.stringify(submit?claims:[])];
  if (!submit) {
    const savedDraft=await stmt(db,`INSERT INTO drafts SELECT s.id,?,?,s.version ${gate}
      ON CONFLICT(section_id,slot) DO UPDATE SET payload=excluded.payload,version=excluded.version RETURNING section_id`,slot,payload,...args).first();
    if (!savedDraft) fail(409,draftConflict+' Назначение тоже могло измениться.');
    return {ok:true,draftToken:await draftToken(payload),draft};
  }
  const result=await db.batch([
    stmt(db,`INSERT INTO submissions SELECT s.id,?,?,?,? ${gate} ON CONFLICT(section_id,slot) DO NOTHING RETURNING section_id`,slot,user.id,payload,now(),...args),
    stmt(db,'INSERT INTO revision_events(revision_id,section_id,user_id,action,detail,at) SELECT ?,?,?,?,?,? WHERE changes()=1',s.revision_id,id,user.id,'submitted',slot,now()),
    ...(claims.length?[stmt(db,`INSERT OR IGNORE INTO revision_product_claims SELECT g.group_id,x.value,g.section_id FROM revision_section_groups g,json_each(?) x WHERE g.section_id=? AND EXISTS(SELECT 1 FROM submissions z WHERE z.section_id=? AND z.slot=? AND z.payload=?)`,JSON.stringify(claims),id,id,slot,payload)]:[]),
    stmt(db,'DELETE FROM drafts WHERE section_id=? AND slot=? AND EXISTS(SELECT 1 FROM submissions z WHERE z.section_id=? AND z.slot=?)',id,slot,id,slot),
    stmt(db,advance,id),
    ...metricStatements(db,s,user,slot,payload,draft,positions,allSaved),
    ...nativeNotices(db,s,slot,user,payload)
  ]);
  const current=await first(db,'SELECT stage FROM sections WHERE id=?',id);
  if (!result[0].results.length) {
    const duplicate=await first(db,'SELECT payload FROM submissions WHERE section_id=? AND slot=?',id,slot);
    if (duplicate?.payload!==payload){if((await revisionTiming(db,s.revision_id)).pausedAt)fail(409,'Объявлен перерыв. Черновик можно сохранить, сдать — после возобновления.');fail(409,draftConflict+' Сдача или назначение тоже могли измениться.');}
    return {ok:true,duplicate:true,stage:current.stage};
  }
  return {ok:true,stage:current.stage};
}
async function nativeWorksheetActivity(db,rows){
 if(!rows.length)return;
 const ids=JSON.stringify(rows.map(row=>row.id));
 const [positionRows,draftRows,submissionRows]=await Promise.all([
  all(db,'SELECT id,section_id,name,variant,address,expected FROM positions WHERE section_id IN(SELECT value FROM json_each(?)) ORDER BY section_id,rowid',ids),
  all(db,'SELECT section_id,slot,payload FROM drafts WHERE section_id IN(SELECT value FROM json_each(?))',ids),
  all(db,'SELECT section_id,slot,payload FROM submissions WHERE section_id IN(SELECT value FROM json_each(?))',ids)
 ]);
 const positions=new Map(),drafts=new Map(),submissions=new Map();
 for(const item of positionRows){if(!positions.has(item.section_id))positions.set(item.section_id,[]);positions.get(item.section_id).push(item);}
 for(const item of draftRows)drafts.set(item.section_id+':'+item.slot,JSON.parse(item.payload));
 for(const item of submissionRows){if(!submissions.has(item.section_id))submissions.set(item.section_id,[]);submissions.get(item.section_id).push(item);}
 for(const row of rows){
  const items=positions.get(row.id)||[],saved=submissionsBySlot(submissions.get(row.id)||[]);
  for(const slot of SLOTS){
   const ready=slot==='check'?saved.first&&saved.second:slot==='arb'?saved.check:true;
   const targets=ready?checkTargets(items,saved,slot,3):[];
   const submitted=saved[slot],draft=drafts.get(row.id+':'+slot),source=submitted||draft;
   const entered=targets.reduce((sum,item)=>sum+Number(String(source?.counts?.[item.id]?.raw??'').trim()!==''),0);
   row[slot+'_total']=targets.length;row[slot+'_entered']=entered;row[slot+'_current']=null;
   if(submitted||!draft||!targets.length)continue;
   const valid=new Set(targets.map(item=>item.id));let currentId=valid.has(draft.cursor)?draft.cursor:null;
   if(!currentId)for(let i=targets.length-1;i>=0;i--)if(String(draft.counts?.[targets[i].id]?.raw??'').trim()){currentId=targets[i].id;break;}
   if(!currentId&&entered===0)currentId=targets[0].id;
   const index=targets.findIndex(item=>item.id===currentId);if(index<0)continue;
   const current=targets[index];row[slot+'_current']={id:current.id,name:current.name,variant:current.variant||'',address:current.address||'',index:index+1,total:targets.length};
  }
 }
}
async function nativeWorksheets(db,id,query=new URLSearchParams()){
 const stage=query.get('stage')||'all',page=Number(query.get('page')||0);
 if(!['all','count','check','arb','done'].includes(stage)||!Number.isSafeInteger(page)||page<0||page>100000)fail(422,'Проверь фильтр мониторинга.');
 const where='s.revision_id=?'+ (stage==='all'?'':' AND s.stage=?');
 const args=stage==='all'?[id]:[id,stage];
 const [rows,total]=await db.batch([
  stmt(db,`SELECT s.id,s.number,s.stage,s.version,g.group_name,s.worker_1,s.worker_2,s.checker_id,
   a.display_name first_name,b.display_name second_name,reviewer.display_name checker_name,
   f.user_id first_actor,fa.display_name first_actor_name,f.created first_submitted,
   b2.user_id second_actor,ba.display_name second_actor_name,b2.created second_submitted,
   c.user_id check_actor,ca.display_name check_actor_name,c.created check_submitted,
   ar.user_id arb_actor,ara.display_name arb_actor_name,ar.created arb_submitted,
   (SELECT coalesce((SELECT CAST(value AS INTEGER) FROM json_each(p.crew_numbers_json) WHERE key=m.value),CAST(m.key AS INTEGER)+1) FROM revision_preparation p,json_each(p.roster) m WHERE p.revision_id=s.revision_id AND m.value=s.worker_1) crew_1,
   (SELECT coalesce((SELECT CAST(value AS INTEGER) FROM json_each(p.crew_numbers_json) WHERE key=m.value),CAST(m.key AS INTEGER)+1) FROM revision_preparation p,json_each(p.roster) m WHERE p.revision_id=s.revision_id AND m.value=s.worker_2) crew_2,
   (SELECT coalesce((SELECT CAST(value AS INTEGER) FROM json_each(p.crew_numbers_json) WHERE key=m.value),CAST(m.key AS INTEGER)+1) FROM revision_preparation p,json_each(p.roster) m WHERE p.revision_id=s.revision_id AND m.value=coalesce(s.checker_id,r.owner)) check_crew,
   (SELECT count(*) FROM positions p WHERE p.section_id=s.id) total,
   (SELECT count(*) FROM json_each(coalesce(f.payload,df.payload,'{"counts":{}}'),'$.counts')) first_entered,
   (SELECT count(*) FROM json_each(coalesce(b2.payload,db2.payload,'{"counts":{}}'),'$.counts')) second_entered,
   (SELECT count(*) FROM json_each(coalesce(c.payload,dc.payload,'{"counts":{}}'),'$.counts')) check_entered,
   (SELECT count(*) FROM json_each(coalesce(ar.payload,da.payload,'{"counts":{}}'),'$.counts')) arb_entered,
   CASE WHEN f.section_id IS NOT NULL AND b2.section_id IS NOT NULL THEN (SELECT count(*) FROM positions p WHERE p.section_id=s.id AND
     (json_extract(f.payload,'$.counts.'||p.id||'.total') IS NOT json_extract(b2.payload,'$.counts.'||p.id||'.total') OR
      json_extract(f.payload,'$.counts.'||p.id||'.total') IS NOT p.expected)) ELSE 0 END round_discrepancies,
   coalesce(m.plus_positions+m.minus_positions,0) final_differences,
   coalesce(ar.created,c.created,b2.created,f.created,'') updated
   FROM sections s JOIN revisions r ON r.id=s.revision_id
   LEFT JOIN revision_section_groups g ON g.section_id=s.id
   LEFT JOIN employees a ON a.id=s.worker_1 LEFT JOIN employees b ON b.id=s.worker_2 LEFT JOIN employees reviewer ON reviewer.id=s.checker_id
   LEFT JOIN submissions f ON f.section_id=s.id AND f.slot='first' LEFT JOIN employees fa ON fa.id=f.user_id LEFT JOIN drafts df ON df.section_id=s.id AND df.slot='first'
   LEFT JOIN submissions b2 ON b2.section_id=s.id AND b2.slot='second' LEFT JOIN employees ba ON ba.id=b2.user_id LEFT JOIN drafts db2 ON db2.section_id=s.id AND db2.slot='second'
   LEFT JOIN submissions c ON c.section_id=s.id AND c.slot='check' LEFT JOIN employees ca ON ca.id=c.user_id LEFT JOIN drafts dc ON dc.section_id=s.id AND dc.slot='check'
   LEFT JOIN submissions ar ON ar.section_id=s.id AND ar.slot='arb' LEFT JOIN employees ara ON ara.id=ar.user_id LEFT JOIN drafts da ON da.section_id=s.id AND da.slot='arb'
   LEFT JOIN revision_final_metrics m ON m.section_id=s.id
   WHERE ${where} ORDER BY updated DESC,s.number LIMIT 60 OFFSET ?`,...args,page*60),
  stmt(db,`SELECT count(*) n FROM sections s WHERE ${where}`,...args)
 ]);
 const output=rows.results;await nativeWorksheetActivity(db,output);
 return {rows:output,total:total.results[0].n,page,stage};
}
async function nativePositionGrid(db,r,query){
 const cursor=query.get('gridAfter')||'',differences=query.get('gridDifferences')==='1';
 let afterNumber=0,afterSource=0,afterRowid=0;
 if(cursor){
  const match=cursor.match(/^(\d+):([01]):(\d+)$/);if(!match)fail(422,'Некорректная страница мониторинга.');
  afterNumber=Number(match[1]);afterSource=Number(match[2]);afterRowid=Number(match[3]);
  if(!Number.isSafeInteger(afterNumber)||!Number.isSafeInteger(afterRowid))fail(422,'Некорректная страница мониторинга.');
 }
 const expected='coalesce(a.expected,p.expected)',firstValue="json_extract(f.payload,'$.counts.'||p.id||'.total')",secondValue="json_extract(b.payload,'$.counts.'||p.id||'.total')";
 const difference=`CASE WHEN fr.item_key IS NOT NULL THEN fr.fact-${expected} WHEN f.section_id IS NOT NULL AND b.section_id IS NOT NULL THEN ${secondValue}-${firstValue} ELSE NULL END`;
 const differenceOnly=`(fr.item_key IS NOT NULL AND fr.fact<>${expected} OR fr.item_key IS NULL AND f.section_id IS NOT NULL AND b.section_id IS NOT NULL AND (${firstValue} IS NOT ${secondValue} OR ${firstValue} IS NOT ${expected}))`;
 const listedQuery=all(db,`SELECT p.id item_key,s.id section_id,s.number,s.stage,g.group_name warehouse,p.name,p.variant,p.address,0 outside,0 source_order,p.rowid sort_rowid,
  (SELECT count(*) FROM positions q WHERE q.section_id=p.section_id AND q.rowid<=p.rowid) line_number,
  ${expected} expected,${firstValue} first,${secondValue} second,
  json_extract(c.payload,'$.counts.'||p.id||'.total') checked,json_extract(ar.payload,'$.counts.'||p.id||'.total') arbitration,fr.fact,
  nullif(trim(json_extract(df.payload,'$.counts.'||p.id||'.raw')),'') first_draft,
  nullif(trim(json_extract(db2.payload,'$.counts.'||p.id||'.raw')),'') second_draft,
  nullif(trim(json_extract(dc.payload,'$.counts.'||p.id||'.raw')),'') check_draft,
  nullif(trim(json_extract(da.payload,'$.counts.'||p.id||'.raw')),'') arb_draft,
  f.section_id IS NOT NULL first_saved,b.section_id IS NOT NULL second_saved,c.section_id IS NOT NULL check_saved,ar.section_id IS NOT NULL arb_saved,
  ${difference} difference
  FROM positions p JOIN sections s ON s.id=p.section_id
  LEFT JOIN revision_section_groups g ON g.section_id=s.id
  LEFT JOIN revision_expected_amendments a ON a.position_id=p.id
  LEFT JOIN submissions f ON f.section_id=s.id AND f.slot='first' LEFT JOIN submissions b ON b.section_id=s.id AND b.slot='second'
  LEFT JOIN submissions c ON c.section_id=s.id AND c.slot='check' LEFT JOIN submissions ar ON ar.section_id=s.id AND ar.slot='arb'
  LEFT JOIN drafts df ON df.section_id=s.id AND df.slot='first' LEFT JOIN drafts db2 ON db2.section_id=s.id AND db2.slot='second'
  LEFT JOIN drafts dc ON dc.section_id=s.id AND dc.slot='check' LEFT JOIN drafts da ON da.section_id=s.id AND da.slot='arb'
  LEFT JOIN revision_final_rows fr ON fr.section_id=s.id AND fr.item_key=p.id
  WHERE s.revision_id=? AND (s.number>? OR s.number=? AND (0>? OR 0=? AND p.rowid>?)) ${differences?'AND '+differenceOnly:''}
  ORDER BY s.number,p.rowid LIMIT 501`,r.id,afterNumber,afterNumber,afterSource,afterSource,afterRowid);
 const outsideQuery=all(db,`SELECT fr.item_key,s.id section_id,s.number,s.stage,g.group_name warehouse,fr.name,fr.variant,fr.address,1 outside,1 source_order,fr.rowid sort_rowid,
  (SELECT count(*) FROM positions q WHERE q.section_id=s.id)+(SELECT count(*) FROM revision_final_rows q WHERE q.section_id=s.id AND q.outside=1 AND q.rowid<=fr.rowid) line_number,
  fr.expected,fr.first,fr.second,fr.checked,fr.arbitration,fr.fact,NULL first_draft,NULL second_draft,NULL check_draft,NULL arb_draft,
  fr.first IS NOT NULL first_saved,fr.second IS NOT NULL second_saved,fr.checked IS NOT NULL check_saved,fr.arbitration IS NOT NULL arb_saved,fr.fact-fr.expected difference
  FROM revision_final_rows fr JOIN sections s ON s.id=fr.section_id LEFT JOIN revision_section_groups g ON g.section_id=s.id
  WHERE s.revision_id=? AND fr.outside=1 AND (s.number>? OR s.number=? AND (1>? OR 1=? AND fr.rowid>?)) ${differences?'AND fr.fact<>fr.expected':''}
  ORDER BY s.number,fr.rowid LIMIT 501`,r.id,afterNumber,afterNumber,afterSource,afterSource,afterRowid);
 const [listed,outside]=await Promise.all([listedQuery,outsideQuery]);
 const rows=[...listed,...outside].sort((a,b)=>a.number-b.number||a.source_order-b.source_order||a.sort_rowid-b.sort_rowid),visible=rows.slice(0,500),last=visible.at(-1);
 return {rows:visible,next:rows.length>500&&last?last.number+':'+last.source_order+':'+last.sort_rowid:null,differences};
}
async function nativeStats(db,user,r,query=new URLSearchParams()){
 const manages=manageInstance(user,r);if(!manages&&r.state!=='closed')fail(403,'Мониторинг доступен руководителю.');
 const id=r.id;
 const [stages,rounds,groups,metrics,staff,possible,stock,worksheets,timing,positionGrid]=await Promise.all([
  all(db,"SELECT stage,count(*) n FROM sections WHERE revision_id=? GROUP BY stage",id),
  all(db,`SELECT m.slot,count(*) sheets,coalesce(sum(m.positions),0) positions,coalesce(sum(m.units),0) units FROM revision_round_metrics m JOIN sections s ON s.id=m.section_id WHERE s.revision_id=? GROUP BY m.slot`,id),
  all(db,`SELECT g.group_name name,count(*) sheets,sum(s.stage='done') done,sum(s.stage='check') checks,sum(s.stage='arb') arb FROM sections s JOIN revision_section_groups g ON g.section_id=s.id WHERE s.revision_id=? GROUP BY g.group_id,g.group_name ORDER BY g.group_name`,id),
  first(db,`SELECT count(*) positions,coalesce(sum(f.fact),0) units,coalesce(sum(f.fact>coalesce(a.expected,f.expected)),0) plus_positions,coalesce(sum(max(f.fact-coalesce(a.expected,f.expected),0)),0) plus_units,coalesce(sum(f.fact<coalesce(a.expected,f.expected)),0) minus_positions,coalesce(sum(max(coalesce(a.expected,f.expected)-f.fact,0)),0) minus_units FROM revision_final_rows f JOIN sections s ON s.id=f.section_id LEFT JOIN revision_expected_amendments a ON a.position_id=f.item_key AND f.outside=0 WHERE s.revision_id=?`,id),
  all(db,`WITH assignments AS (SELECT worker_1 employee,'first' slot,id FROM sections WHERE revision_id=? UNION ALL SELECT worker_2,'second',id FROM sections WHERE revision_id=?), plan AS (SELECT a.employee,a.slot,count(*) planned,sum(m.section_id IS NOT NULL) sheets,sum(f.section_id IS NOT NULL) verified_sheets,coalesce(sum(CASE WHEN f.section_id IS NOT NULL THEN m.positions ELSE 0 END),0) verified_positions,coalesce(sum(m.positions),0) positions,coalesce(sum(m.units),0) units,coalesce(sum(CASE WHEN a.slot='first' THEN f.first_errors>0 ELSE f.second_errors>0 END),0) wrong_sheets,coalesce(sum(CASE WHEN a.slot='first' THEN f.first_errors ELSE f.second_errors END),0) wrong_positions,coalesce(sum(CASE WHEN a.slot='first' THEN f.first_error_units ELSE f.second_error_units END),0) wrong_units FROM assignments a LEFT JOIN revision_round_metrics m ON m.section_id=a.id AND m.slot=a.slot LEFT JOIN revision_final_metrics f ON f.section_id=a.id GROUP BY a.employee,a.slot) SELECT e.display_name name,p.* FROM plan p JOIN employees e ON e.id=p.employee ORDER BY e.display_name,p.slot`,id,id),
  r.state==='closed'?first(db,`WITH bysku AS (SELECT g.group_id,f.family,f.variant, sum(f.fact-coalesce(a.expected,f.expected)) delta FROM revision_final_rows f JOIN sections s ON s.id=f.section_id JOIN revision_section_groups g ON g.section_id=s.id LEFT JOIN revision_expected_amendments a ON a.position_id=f.item_key AND f.outside=0 WHERE s.revision_id=? GROUP BY g.group_id,f.family,f.variant), families AS (SELECT group_id,family,sum(max(delta,0)) plus,sum(max(-delta,0)) minus FROM bysku GROUP BY group_id,family HAVING plus>0 AND minus>0) SELECT count(*) families,coalesce(sum(min(plus,minus)),0) units FROM families`,id):null,
  r.state==='closed'?stockState(db,r):null,
  nativeWorksheets(db,id,query),
  revisionTiming(db,id),
  nativePositionGrid(db,r,query)
 ]);
 const count=await first(db,`SELECT count(*) AS positions FROM positions p JOIN sections s ON s.id=p.section_id WHERE s.revision_id=?`,id);
 const warehouseCount=await first(db,`SELECT count(*) AS warehouses FROM revision_virtual_warehouses WHERE revision_id=?`,id);
 const addressMode=await first(db,"SELECT address_enabled FROM revision_preparation WHERE revision_id=?",id);
 const totalSheets=stages.reduce((sum,x)=>sum+x.n,0),totalDone=stages.find(x=>x.stage==='done')?.n||0;
 return {name:r.name,warehouse:r.warehouse,state:r.state,manages,addressEnabled:!!addressMode?.address_enabled,stages:Object.fromEntries(stages.map(x=>[x.stage,x.n])),rounds,groups,metrics,staff,possible,worksheets,timing,positionGrid,stock:stock?.done?(({total,byReason,byStatus})=>({total,byReason,byStatus}))(stockTotals(stock)):null,totalSheets,totalDone,sourcePositions:count.positions,warehouses:warehouseCount.warehouses};
}
async function revisionPricing(db,r,rows,query){
 const own=await all(db,'SELECT id,name,name_key FROM revision_price_types WHERE revision_id=? ORDER BY rowid',r.id),global=await all(db,'SELECT DISTINCT type_key name_key,type_name name FROM inventory_price_values ORDER BY type_name');
 const types=[...new Map([...global,...own].map(x=>[x.name_key,{key:x.name_key,name:x.name}])).values()],selected=query.get('priceType')||own[0]?.name_key||types[0]?.key||'';
 const keys=JSON.stringify([...new Set(rows.map(x=>priceKey(x.name,x.variant)))]),specific=selected?await all(db,`SELECT v.product_key,v.cents FROM revision_price_values v JOIN revision_price_types t ON t.id=v.type_id WHERE t.revision_id=? AND t.name_key=? AND v.product_key IN(SELECT value FROM json_each(?))`,r.id,selected,keys):[];
 const shared=selected?await all(db,'SELECT product_key,cents FROM inventory_price_values WHERE type_key=? AND product_key IN(SELECT value FROM json_each(?))',selected,keys):[];
 const local=new Map(specific.map(x=>[x.product_key,x.cents])),fallback=new Map(shared.map(x=>[x.product_key,x.cents]));
 const priced=rows.map(x=>{const key=priceKey(x.name,x.variant),cents=local.get(key)??fallback.get(key)??null;return {...x,cents,amount:cents==null||x.total==null?null:String(money(x.total,cents))};});
 return {rows:priced,priceTypes:types,priceType:selected,priceTypeName:types.find(x=>x.key===selected)?.name||'',amount:String(priced.reduce((sum,x)=>sum+BigInt(x.amount||'0'),0n))};
}
// Submitted quantities are observations, not additive inventory facts.
async function revisionFound(db,user,r,query){
 if(!manageInstance(user,r))fail(403,'Результаты доступны руководителю.');
 const page=Number(query.get('page')||0);if(!Number.isSafeInteger(page)||page<0||page>100000)fail(422,'Некорректная страница.');
 const rows=await all(db,`WITH found AS (
  SELECT 'Лист №'||s.number source,json_extract(j.value,'$.name') name,json_extract(j.value,'$.variant') variant,json_extract(j.value,'$.address') address,
   x.slot round,coalesce(e.display_name,u.name,'') employee,json_extract(j.value,'$.total') total,
   CASE WHEN s.stage='done' THEN 'Лист завершён' ELSE 'На сверке' END status, x.created sort_at,s.number sort_number,x.slot sort_slot,j.key sort_key,x.user_id sort_actor
  FROM submissions x JOIN sections s ON s.id=x.section_id LEFT JOIN employees e ON e.id=x.user_id LEFT JOIN users u ON u.id=x.user_id,json_each(x.payload,'$.extras') j WHERE s.revision_id=?
  UNION ALL
  SELECT 'Неучтённый товар',json_extract(j.value,'$.name'),json_extract(j.value,'$.variant'),NULL,'stock',coalesce(e.display_name,u.name,''),json_extract(j.value,'$.total'),'Сдано', f.created,0,'stock',j.key,f.participant
  FROM unreceived_forms f LEFT JOIN employees e ON e.id=f.participant LEFT JOIN users u ON u.id=f.participant,json_each(f.payload) j WHERE f.revision_id=?
  UNION ALL
  SELECT 'Неучтённый товар №'||c.number,json_extract(j.value,'$.name'),json_extract(j.value,'$.variant'),NULL,'stock-'||c.stage,coalesce(e.display_name,u.name,''),json_extract(j.value,'$.total'),'Сверка сдана',c.created,c.number,c.stage,j.key,c.author
  FROM unreceived_control c LEFT JOIN employees e ON e.id=c.author LEFT JOIN users u ON u.id=c.author,json_each(c.payload) j WHERE c.revision_id=?
 ) SELECT source,name,variant,address,round,employee,total,status FROM found ORDER BY sort_at DESC,sort_number,sort_slot,sort_actor,sort_key LIMIT 61 OFFSET ?`,r.id,r.id,r.id,page*60);
 const labels={first:'Первый круг',second:'Второй круг',check:'Проверка',arb:'Арбитраж',stock:'Бланк','stock-check':'Проверка бланка','stock-arb':'Арбитраж бланка'};
 const stock=await stockState(db,r),visible=rows.slice(0,60).map(x=>({...x,round:labels[x.round]||x.round})),pricing=await revisionPricing(db,r,visible,query),stockData=stock?.done?stockTotals(stock):null,stockPricing=stockData?await revisionPricing(db,r,stockData.rows,query):null;
 return {...pricing,rows:pricing.rows,more:rows.length>60,page,stockDone:!!stock?.done,stockTotal:stockData?.total||null,stockAmount:stockPricing?.amount||null};
}
async function nativeResults(db,user,r,query){
 if(r.ruleset<3)fail(404,'Доступно в новых ревизиях.');
 if(!manageInstance(user,r)&&r.state!=='closed')fail(403,'Доступно после завершения.');
 const after=Number(query.get('after')||0);if(!Number.isSafeInteger(after)||after<0||after>Number.MAX_SAFE_INTEGER-25)fail(422,'Некорректная страница.');
 const max=await first(db,'SELECT coalesce(max(number),0) n FROM sections WHERE revision_id=?',r.id);
 const differences=query.get('differences')==='1';
 if(query.get('live')==='1'){
  const matched=await all(db,`SELECT s.id,s.number FROM sections s
   JOIN submissions f ON f.section_id=s.id AND f.slot='first' JOIN submissions b ON b.section_id=s.id AND b.slot='second'
   WHERE s.revision_id=? AND s.number>? AND (EXISTS(SELECT 1 FROM positions p WHERE p.section_id=s.id AND
    (json_extract(f.payload,'$.counts.'||p.id||'.total') IS NOT json_extract(b.payload,'$.counts.'||p.id||'.total') OR json_extract(f.payload,'$.counts.'||p.id||'.total') IS NOT p.expected))
    OR EXISTS(SELECT 1 FROM json_each(f.payload,'$.extras') x WHERE json_extract(x.value,'$.total')>0)
    OR EXISTS(SELECT 1 FROM json_each(b.payload,'$.extras') x WHERE json_extract(x.value,'$.total')>0))
   ORDER BY s.number LIMIT 26`,r.id,after);
  const selected=matched.slice(0,25),last=selected.at(-1)?.number??after,next=matched.length>25?last:null;
  if(!selected.length)return {rows:[],next:null,max:max.n,last,live:true};
  const ids=JSON.stringify(selected.map(x=>x.id)),[positions,saved,groups]=await Promise.all([
   all(db,'SELECT * FROM positions WHERE section_id IN(SELECT value FROM json_each(?)) ORDER BY rowid',ids),
   all(db,'SELECT section_id,slot,payload FROM submissions WHERE section_id IN(SELECT value FROM json_each(?))',ids),
   all(db,'SELECT section_id,group_name FROM revision_section_groups WHERE section_id IN(SELECT value FROM json_each(?))',ids)
  ]);
  const groupName=new Map(groups.map(x=>[x.section_id,x.group_name])),output=[];
  for(const section of selected){
   const rounds=submissionsBySlot(saved.filter(x=>x.section_id===section.id));
   for(const item of checkTargets(positions.filter(x=>x.section_id===section.id),rounds,'check',3))output.push({
    number:section.number,section_id:section.id,item_key:item.id,warehouse:groupName.get(section.id)||'',name:item.name,variant:item.variant,address:item.address,
    expected:item.expected,first:rounds.first.counts[item.id]?.total??item.first??0,second:rounds.second.counts[item.id]?.total??item.second??0,
    checked:rounds.check?.counts[item.id]?.total??item.checked??null,arbitration:rounds.arb?.counts[item.id]?.total??null,fact:null,
    difference:(rounds.second.counts[item.id]?.total??item.second??0)-(rounds.first.counts[item.id]?.total??item.first??0),outside:!!item.outside});
  }
  return {rows:output,next,max:max.n,last,live:true};
 }
 const scope=`FROM sections s JOIN revision_final_rows f ON f.section_id=s.id LEFT JOIN revision_expected_amendments a ON a.position_id=f.item_key AND f.outside=0
   WHERE s.revision_id=? AND s.number>?${differences?' AND f.fact<>coalesce(a.expected,f.expected)':''}`;
 const matched=differences?await all(db,`SELECT DISTINCT s.number ${scope} ORDER BY s.number LIMIT 26`,r.id,after):[];
 const last=differences?(matched[Math.min(24,matched.length-1)]?.number??after):Math.min(after+25,max.n);
 const next=differences?(matched.length>25?last:null):(last>after&&last<max.n?last:null);
 const rows=last<=after?[]:await all(db,`SELECT s.number,s.id AS section_id,f.item_key,g.group_name AS warehouse,f.name,f.variant,f.address,
   coalesce(a.expected,f.expected) expected,f.expected original_expected,f.first,f.second,f.checked,f.arbitration,f.fact,f.fact-coalesce(a.expected,f.expected) difference,f.outside
   FROM sections s JOIN revision_final_rows f ON f.section_id=s.id JOIN revision_section_groups g ON g.section_id=s.id LEFT JOIN revision_expected_amendments a ON a.position_id=f.item_key AND f.outside=0
   WHERE s.revision_id=? AND s.number>? AND s.number<=?${differences?' AND f.fact<>coalesce(a.expected,f.expected)':''}
   ORDER BY s.number,f.item_key`,r.id,after,last);
 return {rows,next,max:max.n,last};
}
async function revisionReportData(db,user,id) {
  const r=await revision(db,user,id,true);
  if (!manageInstance(user,r)) fail(403,'Отчёт доступен руководителю.');
  if(r.ruleset>=3)requireIntegrity(await revisionIntegrity(db,id));
  const positions=await all(db,'SELECT p.*,s.number,s.stage,coalesce(a.expected,p.expected) effective_expected FROM positions p JOIN sections s ON s.id=p.section_id LEFT JOIN revision_expected_amendments a ON a.position_id=p.id WHERE s.revision_id=? ORDER BY s.number,p.rowid',id);
  const rows=await all(db,'SELECT x.* FROM submissions x JOIN sections s ON s.id=x.section_id WHERE s.revision_id=?',id);
  const canonical=r.ruleset>=3?await all(db,`SELECT f.*,s.number FROM revision_final_rows f JOIN sections s ON s.id=f.section_id WHERE s.revision_id=? AND s.stage='done' ORDER BY s.number,f.item_key`,id):[];
  const finalBySection=new Map();for(const row of canonical){if(!finalBySection.has(row.section_id))finalBySection.set(row.section_id,new Map());finalBySection.get(row.section_id).set(row.item_key,row);}
  const saved=new Map();
  for (const x of rows) {
    if (!saved.has(x.section_id)) saved.set(x.section_id,{});
    saved.get(x.section_id)[x.slot]=JSON.parse(x.payload);
  }
  const native=r.ruleset>=3;
  const warehouses=native?new Map((await all(db,`SELECT s.number, g.group_name FROM revision_section_groups g
    JOIN sections s ON s.id=g.section_id WHERE s.revision_id=?`,id)).map(row=>[row.number,row.group_name])):null;
  const output=[['Участок','Артикул','Номенклатура','Характеристика','Адрес','По учёту','Бригада 1','Бригада 2','Проверка','Арбитраж','Итог',...(native?['Склад / группа остатков','Разница']:[])]];
  const extras=[['Участок','Этап','Номенклатура','Характеристика','Количество',...(r.ruleset>=3?['Адрес','Склад / группа остатков']:[])]];
  const toNum=x=>x==null?'':x/1000;
  const seen=new Set();
  for (const p of positions) {
    const result=saved.get(p.section_id)||{};
    const [a,b,c,d]=SLOTS.map(slot=>result[slot]?.counts[p.id]?.total);const finalRow=finalBySection.get(p.section_id)?.get(p.id);
    const fact=p.stage==='done'?(finalRow?.fact??d??c??a):null;
    output.push([p.number,p.sku,p.name,p.variant,p.address,toNum(p.effective_expected),toNum(a),toNum(b),toNum(c),toNum(d),toNum(fact),
      ...(native?[warehouses.get(p.number)??'',fact==null?'':toNum(fact-p.effective_expected)]:[])]);
    if (seen.has(p.section_id)) continue;
    seen.add(p.section_id);
    if(r.ruleset>=3&&p.stage==='done'&&finalBySection.has(p.section_id)){
      const fields=[['first','Бригада 1'],['second','Бригада 2'],['checked','Проверка'],['arbitration','Арбитраж'],['fact','Итог']];
      for(const item of finalBySection.get(p.section_id).values())if(item.outside){
        for(const [key,label] of fields)if(item[key]!=null)extras.push([p.number,label,item.name,item.variant,toNum(item[key]),item.address,warehouses.get(p.number)??'']);
      }
      continue;
    }
    for (const [slot,s] of Object.entries(result)) for (const x of s.extras) extras.push([p.number,{first:'Бригада 1',second:'Бригада 2',check:'Проверка',arb:'Арбитраж'}[slot],x.name,x.variant,toNum(x.total),...(native?[x.address||'',warehouses.get(p.number)??'']:[])]);
    if(r.ruleset>=2&&result.check){
      const original=outsideItems(result,'check'), found=extraTotals(result.check);
      const final=extraTotals(result.arb??result.check);
      for(const item of original){
        extras.push([p.number,'Проверка',item.name,item.variant,toNum(result.check.counts[item.id]?.total??item.checked),...(native?[item.address||'',warehouses.get(p.number)??'']:[])]);
      }
      for(const item of [...original,...found.values()]){
        const correction=result.arb?.counts[item.id]?.total;
        if(correction!=null)extras.push([p.number,'Арбитраж',item.name,item.variant,toNum(correction),...(native?[item.address||'',warehouses.get(p.number)??'']:[])]);
        if(p.stage==='done'){
          const count=correction??item.checked??item.total;
          if(count)extras.push([p.number,'Итог',item.name,item.variant,toNum(count),...(native?[item.address||'',warehouses.get(p.number)??'']:[])]);
          final.delete(item.id);
        }
      }
      if(p.stage==='done'){
        for(const item of final.values())if(item.total)extras.push([p.number,'Итог',item.name,item.variant,toNum(item.total),...(native?[item.address||'',warehouses.get(p.number)??'']:[])]);
      }
    }
  }
  const [timing,actors]=await Promise.all([
   revisionTiming(db,id),
   all(db,`SELECT s.number,s.stage,g.group_name,x.slot,x.created,e.display_name executor,
    (SELECT coalesce((SELECT CAST(value AS INTEGER) FROM json_each(p.crew_numbers_json) WHERE key=m.value),CAST(m.key AS INTEGER)+1) FROM revision_preparation p,json_each(p.roster) m WHERE p.revision_id=s.revision_id AND m.value=x.user_id) crew
    FROM submissions x JOIN sections s ON s.id=x.section_id JOIN employees e ON e.id=x.user_id
    LEFT JOIN revision_section_groups g ON g.section_id=s.id WHERE s.revision_id=? ORDER BY s.number,
    CASE x.slot WHEN 'first' THEN 1 WHEN 'second' THEN 2 WHEN 'check' THEN 3 ELSE 4 END`,id)
  ]);
  const history=[['Ревизия','Подразделение','Начало','Завершение','Перерывов','Перерывы, мин','Работа, мин'],[r.name,r.warehouse,timing?.started||'',timing?.finished||'',timing.breaks,timing.breakMs/60000,timing.workMs/60000]];
  const executorRows=[['Участок','Склад / группа','Этап','Бригада','Фактический исполнитель','Сдано'],...actors.map(x=>[x.number,x.group_name||r.warehouse,{first:'Первый круг',second:'Второй круг',check:'Проверка',arb:'Арбитраж'}[x.slot],x.crew||'',x.executor,x.created])];
  return {revision:r,sheets:[['Результаты',output],['Вне списка',extras],...stockReport(await stockState(db,r)),['Ход ревизии',history],['Исполнители',executorRows]]};
}
async function report(db,user,id){const data=await revisionReportData(db,user,id);return downloadWorkbook(data.sheets,'CACTUS-revision.xlsx');
}

async function archiveRevisions(db,user,query){
  if(user.role==='employee'){const rows=await all(db,`SELECT r.id,r.name,r.warehouse,r.state,r.ruleset,r.created,coalesce(a.visibility,'active') visibility,(SELECT count(*) FROM sections s WHERE s.revision_id=r.id) sections,(SELECT count(*) FROM sections s WHERE s.revision_id=r.id AND s.stage='done') done FROM revisions r JOIN revision_preparation p ON p.revision_id=r.id LEFT JOIN revision_registry a ON a.revision_id=r.id WHERE r.state='closed' AND coalesce(a.visibility,'active')<>'trashed' AND EXISTS(SELECT 1 FROM json_each(p.roster) m WHERE m.value=?) AND (r.created<? OR (r.created=? AND r.id<?)) ORDER BY r.created DESC,r.id DESC LIMIT 81`,user.id,query.get('before')||'9999-12-31T23:59:59Z',query.get('before')||'9999-12-31T23:59:59Z',query.get('id')||'~');const page=rows.slice(0,80),last=page.at(-1);return {current:page,legacy:[],next:rows.length>80?{before:last.created,id:last.id}:null};}
  const visibility=query.get('visibility')??'all';
  if(!['all','archived','trashed','closed'].includes(visibility))fail(422,'Некорректный фильтр архива.');
  const cutoff=query.get('before')||'9999-12-31T23:59:59Z', key=query.get('id')||'~';
  if(!/^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/.test(cutoff)||!/^[a-zA-Z0-9_~-]{1,128}$/.test(key))fail(422,'Некорректная страница архива.');
  const current=await all(db,`SELECT r.id,r.name,r.warehouse,r.state,r.ruleset,r.created,
    coalesce(a.visibility,'active') AS visibility, a.changed_at,
    (SELECT count(*) FROM sections s WHERE s.revision_id=r.id) AS sections,
    (SELECT count(*) FROM sections s WHERE s.revision_id=r.id AND s.stage='done') AS done
    FROM revisions r LEFT JOIN revision_registry a ON a.revision_id=r.id
    WHERE (?=1 OR r.warehouse IN (SELECT value FROM json_each(?))) AND (r.created<? OR (r.created=? AND r.id<?)) AND
      ((?='all' AND (r.state='closed' OR a.visibility IN ('archived','trashed')))
       OR (?='closed' AND r.state='closed') OR a.visibility=?)
    ORDER BY r.created DESC,r.id DESC LIMIT 81`,scopePredicate(user),managementScope(user),cutoff,cutoff,key,visibility,visibility,visibility);
  const legacy=visibility==='all'&&cutoff.startsWith('9999')?await all(db,`SELECT id,title AS name,warehouse,
    old_status AS state,created,closed,source_available,note FROM legacy_revision_catalog
    WHERE ?=1 OR warehouse=? ORDER BY created DESC,id DESC LIMIT 100`,scopePredicate(user),managementScope(user)):[];
  const more=current.length>80;
  if(more)current.pop();
  return {current,legacy,next:more?{before:current.at(-1).created,id:current.at(-1).id}:null};
}
async function changeArchive(db,user,id,request){
  const state=await revision(db,user,id,true);
  if(!manager(user,state.warehouse))fail(403,'Нет прав на изменение архива.');
  const data=await body(request), operation=data.operation;
  if(!['archive','trash','restore'].includes(operation))fail(422,'Некорректное действие.');
  const next={archive:'archived',trash:'trashed',restore:'active'}[operation];
  if((next==='trashed'||state.visibility==='trashed')&&user.role!=='admin')fail(403,'Корзиной управляет владелец.');
  if(next===state.visibility)return {visibility:next};
  if(next!=='active'&&state.state==='active')fail(409,'Сначала заверши активную ревизию.');
  const when=now();
  const [updated]=await db.batch([
    stmt(db,`INSERT INTO revision_registry
      SELECT r.id,?,?,? FROM revisions r WHERE r.id=? AND (?='active' OR r.state<>'active')
        AND coalesce((SELECT visibility FROM revision_registry x WHERE x.revision_id=r.id),'active')=?
      ON CONFLICT(revision_id) DO UPDATE SET visibility=excluded.visibility,changed_at=excluded.changed_at,changed_by=excluded.changed_by
      RETURNING visibility`,next,when,user.id,id,next,state.visibility),
    stmt(db,`INSERT INTO revision_events(revision_id,user_id,action,detail,at)
      SELECT ?,?,?,?,? WHERE changes()=1`,id,user.id,'registry:'+operation,JSON.stringify({from:state.visibility,to:next}),when)
  ]);
  if(!updated.results.length)fail(409,'Положение ревизии уже изменилось.');
  return updated.results[0];
}

async function route(req, env, user) {
  const db = env.DB;
  const url = new URL(req.url), path = url.pathname;
  const analytics=await revisionAnalyticsRoute(req,db,user,url);if(analytics)return analytics;
  const native=await nativeRoute(req,db,user,url);if(native)return native;
  if (req.method==='POST' && path==='/api/preferences') {
    const {theme}=await body(req);
    if(!services.THEMES.includes(theme))fail(422,'Выбери доступную тему.');
    await stmt(db,'INSERT INTO preferences VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET theme=excluded.theme',user.id,theme).run();
    return json({theme});
  }
  if ((path==='/api/chat'||path.startsWith('/api/chat/'))&&!user.canChat) fail(403,'Чат недоступен.');
  if ((path==='/api/quizzes'||path.startsWith('/api/quizzes/'))&&!user.canQuiz) fail(403,'Тесты недоступны.');
  if (path==='/api/chat') {
    if(req.method==='GET')return json(await services.chatList(db,user));
  }
  const chatPath=path.match(/^\/api\/chat\/(thread)$/)?.[1];
  if(chatPath==='thread'&&req.method==='GET')return json(await services.chatThread(db,user,url.searchParams.get('peer'),url.searchParams));
  if(path==='/api/quizzes'){
    if(req.method==='GET')return json(await quizzes.list(db,user));
    if(req.method==='POST')return json(await quizzes.create(db,user,req),201);
  }
  const quizPath=path.match(/^\/api\/quizzes\/([a-f0-9-]{36})\/(assign|play|answer|manage|revoke|review)$/);
  if(quizPath){
    const [,id,operation]=quizPath;
    if(req.method==='GET'&&operation==='review')return json(await quizzes.review(db,user,id,req));
    if(req.method==='GET'&&operation==='manage')return json(await quizzes.detail(db,user,id));
    if(req.method==='POST'&&operation==='manage')return json(await quizzes.change(db,user,id,req));
    if(req.method==='POST'&&operation==='revoke')return json(await quizzes.revoke(db,user,id,req));
    if(req.method==='GET'&&operation==='play')return json(quizzes.jobState(await quizzes.own(db,user,id)));
    if(req.method==='POST'&&operation==='assign')return json(await quizzes.assign(db,user,id,req));
    if(req.method==='POST'&&operation==='answer')return json(await quizzes.answer(db,user,id,req));
  }
  if(path==='/api/revisions/control-cabinet'&&req.method==='GET')return json(await revisionControlCabinet(db,user,url.searchParams));
  if(path==='/api/revisions/cabinet'&&req.method==='GET')return json(await revisionCabinet(db,user,url.searchParams));
  if(path==='/api/revisions/archive'&&req.method==='GET')return json(await archiveRevisions(db,user,url.searchParams));
  if (path==='/api/revisions') {
    if (req.method==='GET') return json(await listRevisions(db,user));
    if (req.method==='POST') return json(await createRevision(db,user,req),201);
  }
  const match=path.match(/^\/api\/(revisions|sections)\/([a-f0-9-]{36})(?:\/(start|close|pause|resume|report|assign|draft|submit|stock|stock-control|assignment-history|unreceived-report|unreceived-excel|registry|arbitration|assign-crews|assign-checker|progress|worksheets|native-stats|native-results|native-integrity|found))?$/);
  if (!match) fail(404,'Страница не найдена.');
  const [,area,id,action]=match;
  if (area==='revisions') {
    if (req.method==='GET' && !action) return json(await detail(db,user,id,url.searchParams));
    if(req.method==='GET'&&action==='pause'){const r=await revision(db,user,id);return json(await revisionTiming(db,r.id));}
    if(req.method==='GET'&&action==='progress')return json(await revisionProgress(db,user,id));
    if(req.method==='GET'&&action==='worksheets')return json(await revisionWorksheets(db,user,id,url.searchParams));
    if(req.method==='GET'&&action==='native-stats'){const r=await revision(db,user,id,true);if(r.ruleset<3||r.visibility==='trashed')fail(404,'Ревизия не найдена.');return json(await nativeStats(db,user,r,url.searchParams));}
    if(req.method==='GET'&&action==='native-integrity'){const r=await revision(db,user,id,true);if(r.ruleset<3||r.visibility==='trashed')fail(404,'Ревизия не найдена.');if(!manageInstance(user,r)&&r.state!=='closed')fail(403,'Контроль итогов доступен руководителю.');return json(await revisionIntegrity(db,id));}
    if(req.method==='GET'&&action==='found'){const r=await revision(db,user,id,true);if(r.visibility==='trashed')fail(404,'Ревизия не найдена.');return json(await revisionFound(db,user,r,url.searchParams));}
    if(req.method==='GET'&&action==='native-results'){const r=await revision(db,user,id,true);if(r.visibility==='trashed')fail(404,'Ревизия не найдена.');return json(await nativeResults(db,user,r,url.searchParams));}
    if (req.method==='GET'&&action==='arbitration')return json(await arbitrationPreview(db,user,id,url.searchParams.get('section')));
    if(req.method==='GET'&&action==='assignment-history')return json(await assignmentHistory(db,user,id,url.searchParams));
    if(req.method==='POST'&&action==='assign-crews')return json(await assignCrews(db,user,id,req));
    if(req.method==='POST'&&action==='registry')return json(await changeArchive(db,user,id,req));
    if(req.method==='GET'&&['unreceived-report','unreceived-excel'].includes(action))return unreceivedReport(db,user,id,action==='unreceived-excel');
    if (req.method==='GET' && action==='report') return report(db,user,id);
    if (req.method==='POST' && ['stock','stock-control'].includes(action)) return json(await stockSubmit(db,user,await revision(db,user,id),req,action==='stock-control'));
    if(req.method==='POST'&&['pause','resume'].includes(action))return json(await changeBreak(db,user,id,action));
    if (req.method==='POST' && ['start','close'].includes(action)) return json(await updateState(db,user,id,action==='start'?'active':'closed'));
  } else {
    if (req.method==='GET' && !action) return json(await form(db,user,id,url.searchParams.get('round')));
    if(req.method==='POST'&&action==='assign-checker')return json(await assignReviewer(db,user,id,req));
    if (req.method==='POST' && action==='assign') return json(await assign(db,user,id,req));
    if (req.method==='POST' && ['draft','submit'].includes(action)) return json(await changeForm(db,user,id,req,action==='submit'));
  }
  fail(404,'Страница не найдена.');
}
export {RequestError, body, json, person, route, listRevisions, quizzes, services, quantity, expectedStock, revisionReportData};
