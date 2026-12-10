export const coreStages=[['new','Новая','#7797b6'],['work','В работе','#419bd2'],['review','На проверке','#d6a14d'],['done','Готово','#4eb38e'],['cancel','Отменена','#a77c87']].map(([id,status,color])=>({id,title:status,status,color}));
export const stagesFor=p=>Array.isArray(p?.stages)&&p.stages.length?p.stages:coreStages;
export const stageOf=(t,stages)=>stages.find(x=>x.id===t.stageId&&x.status===t.status)||stages.find(x=>x.status===t.status)||stages[0];
export const priorityRank={'Срочно':4,'Высокий':3,'Обычный':2,'Низкий':1};
export function sortTasks(tasks,mode='due'){const due=(a,b)=>(a.due||'9999-99-99').localeCompare(b.due||'9999-99-99');return [...tasks].sort((a,b)=>(mode==='priority'?(priorityRank[b.priority]||0)-(priorityRank[a.priority]||0)||due(a,b):mode==='updated'?String(b.updated).localeCompare(String(a.updated)):mode==='title'?a.title.localeCompare(b.title,'ru'):due(a,b)||(priorityRank[b.priority]||0)-(priorityRank[a.priority]||0))||a.id.localeCompare(b.id));}
