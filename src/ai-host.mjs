// Outbound-only local inference transport. One bounded, temporary slot in existing D1.
// Host authentication is separate from employee sessions; only the configured PC can claim a job.
import {first,all,stmt,json,body,fail} from './core/http.mjs';
export const HOST_MODEL='qwen3.5:4b';
const STATE='ai_host_v2:state', JOB='ai_host_v2:job', MAX_WAIT=165000, FRESH=35000;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
export function pullConfigured(env){
 if(typeof env.AI_LOCAL_TOKEN!=='string'||env.AI_LOCAL_TOKEN.length<32)return false;
 if(env.AI_LOCAL_TRANSPORT==='pull')return true;
 if(env.AI_LOCAL_TRANSPORT==='tunnel')return false;
 if(!env.AI_LOCAL_URL)return true;
 try{return new URL(env.AI_LOCAL_URL).hostname.endsWith('.trycloudflare.com');}catch{return false;}
}
async function authorized(req,env){
 if(!pullConfigured(env)||req.headers.has('origin'))return false;
 const header=req.headers.get('authorization')||'';
 if(header.length>512||!header.startsWith('Bearer '))return false;
 const enc=new TextEncoder();const [a,b]=await Promise.all([header.slice(7),env.AI_LOCAL_TOKEN].map(s=>crypto.subtle.digest('SHA-256',enc.encode(s))));
 let diff=0;const x=new Uint8Array(a),y=new Uint8Array(b);for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;
}
const parse=row=>{try{return JSON.parse(row?.value??'null');}catch{return null;}};
async function cleanup(db,now=Date.now()){
 await stmt(db,"DELETE FROM app_meta WHERE key=? AND CAST(json_extract(value,'$.expires') AS INTEGER)<=?",JOB,now).run();
}
export async function pullHealth(env,now=Date.now()){
 const s=parse(await first(env.DB,'SELECT value FROM app_meta WHERE key=?',STATE));
 const online=!!s?.ready&&s.model===HOST_MODEL&&s.at>now-FRESH&&s.at<=now+1000;
 return {cloud:!!env.AI?.run,configured:true,online,reason:online?null:!s||s.at<=now-FRESH?'host_offline':'host_model',transport:'pull'};
}
export async function hostRoute(req,env){
 if(!await authorized(req,env))return json({error:'Unauthorized'},401);
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 const path=new URL(req.url).pathname,db=env.DB,now=Date.now();
 const d=await body(req,120000);
 if(path==='/api/ai/host/poll'||path==='/api/ai/host/heartbeat'){
  if(d.model!==HOST_MODEL||typeof d.ready!=='boolean'||(d.instance!=null&&!/^[a-f0-9-]{36}$/i.test(d.instance)))fail(422,'Invalid host state');
  // Avoid a write on every idle poll. A heartbeat changes only every 15 seconds or on a state change.
  await stmt(db,`INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(json_extract(app_meta.value,'$.at') AS INTEGER)<=? OR json_extract(app_meta.value,'$.ready')!=?`,STATE,JSON.stringify({model:HOST_MODEL,ready:d.ready,at:now}),now-15000,+d.ready).run();
  if(path.endsWith('/heartbeat'))return json({ok:true});
  if(!d.ready){await cleanup(db,now);return json({job:null});}
  // Atomic claim. A second polling process can never claim the same job.
  const claim=crypto.randomUUID(),instance=d.instance||'';
  // Re-deliver a claim to the same process if its first HTTP response was lost.
  // An unrelated instance must never receive a running job.
  const row=await stmt(db,`UPDATE app_meta SET value=json_set(value,'$.state','running','$.claim',coalesce(json_extract(value,'$.claim'),?),'$.host',?) WHERE key=? AND (json_extract(value,'$.state')='pending' OR (?<>'' AND json_extract(value,'$.state')='running' AND json_extract(value,'$.host')=?)) AND CAST(json_extract(value,'$.expires') AS INTEGER)>? RETURNING value`,claim,instance,JOB,instance,instance,now).first();
  const j=parse(row);if(!j){await cleanup(db,now);return json({job:null});}
  return json({job:{id:j.id,claim:j.claim,payload:j.payload,expires:j.expires,remaining_ms:Math.max(0,j.expires-now)}});
 }
 if(path==='/api/ai/host/complete'){
  if(!/^[a-f0-9-]{36}$/i.test(d.id||'')||!/^[a-f0-9-]{36}$/i.test(d.claim||''))fail(422,'Invalid job');
  let content=null,reason='host_generation';
  if(typeof d.content==='string'&&d.content.trim()&&d.content.length<=24000){content=d.content;reason=d.done_reason==='length'?'length':'stop';}
  // Replace the entire record so the system prompt and input disappear immediately on completion.
  const done=JSON.stringify({id:d.id,claim:d.claim,state:content?'done':'error',content,reason,expires:now+60000});
  const row=await stmt(db,`UPDATE app_meta SET value=? WHERE key=? AND json_extract(value,'$.id')=? AND json_extract(value,'$.claim')=? AND json_extract(value,'$.state')='running' AND CAST(json_extract(value,'$.expires') AS INTEGER)>? RETURNING key`,done,JOB,d.id,d.claim,now).first();
  if(row)return json({ok:true});
  const previous=parse(await first(db,'SELECT value FROM app_meta WHERE key=?',JOB));
  const duplicate=previous?.id===d.id&&previous.claim===d.claim&&['done','error'].includes(previous.state);
  return json({ok:duplicate},duplicate?200:409);
 }
 return json({error:'Not found'},404);
}
// Caller is the authenticated chat route. Never accept arbitrary URLs or model names from employees.
export async function pullGenerate(env,payload,{wait=MAX_WAIT,sleep=delay}={}){
 const db=env.DB,now=Date.now();
 await cleanup(db,now);
 if(!(await pullHealth(env,now)).online)return {reason:'host_offline'};
 if(!Array.isArray(payload.messages)||payload.messages.length>40||payload.messages.some(m=>!m||!['user','assistant','system'].includes(m.role)||typeof m.content!=='string')||payload.messages.reduce((n,m)=>n+m.content.length,0)>65000)return {reason:'host_context'};
 const id=crypto.randomUUID(),expires=now+wait;
 const job={id,state:'pending',expires,payload:{...payload,model:HOST_MODEL}};
 const slot=await stmt(db,`INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING RETURNING key`,JOB,JSON.stringify(job)).first();
 if(!slot)fail(429,'Локальная Qwen занята. Повтори запрос после завершения предыдущего.');
 try{
  // 8s polling: <=21 indexed reads on a full 165s wait, rather than a tight D1 polling loop.
  while(Date.now()<expires){
   await sleep(Math.min(8000,Math.max(1,expires-Date.now())));
   const rows=await all(db,'SELECT key,value FROM app_meta WHERE key IN (?,?)',JOB,STATE);
   const j=parse(rows.find(r=>r.key===JOB)),s=parse(rows.find(r=>r.key===STATE));
   if(!j||j.id!==id)return {reason:'host_disconnected'};
   if(j.state==='done')return {content:j.content,done_reason:j.reason};
   if(j.state==='error')return {reason:j.reason};
   if(!s?.ready||s.model!==HOST_MODEL||s.at<=Date.now()-FRESH)return {reason:'host_disconnected'};
  }
  return {reason:'host_timeout'};
 }finally{await stmt(db,"DELETE FROM app_meta WHERE key=? AND json_extract(value,'$.id')=?",JOB,id).run();}
}
