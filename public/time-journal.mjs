// Per-tab recovery only. Never replay a write without a user's explicit action.
const prefix='cactus-time-pending:';
const key=(employee,month)=>prefix+employee+':'+month;
export function timeJournal(storage,employee,month){
 const name=key(employee,month),rows=new Map();
 try{const raw=JSON.parse(storage?.getItem(name)||'[]');if(Array.isArray(raw))for(const r of raw){if(r&&typeof r.id==='string'&&typeof r.day==='string'&&r.day.startsWith(month+'-')&&Number.isSafeInteger(r.version)&&r.version>=0&&Number.isInteger(r.minutes)&&r.minutes>=0&&r.minutes<=1440&&['','Б','К','О'].includes(r.mark))rows.set(r.id+'|'+r.day,r);}}catch{}
 let durable=true,closed=false;
 function flush(){if(closed)return false;try{if(!storage)throw Error();if(rows.size)storage.setItem(name,JSON.stringify([...rows.values()]));else storage.removeItem(name);durable=true;}catch{durable=false;}return durable;}
 return {rows,put(r){if(closed)return false;rows.set(r.id+'|'+r.day,r);return flush();},remove(k){if(closed)return false;rows.delete(k);return flush();},close(){closed=true;rows.clear();},get durable(){return durable;}};
}
export function clearTimeJournals(storage){try{for(let i=storage.length-1;i>=0;i--){const k=storage.key(i);if(k?.startsWith(prefix))storage.removeItem(k);}}catch{}}
