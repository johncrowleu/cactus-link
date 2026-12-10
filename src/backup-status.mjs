import {RequestError} from './core/http.mjs';
const pattern=/^\d{8}T\d{9}Z-[a-f0-9-]{36}$/;
export async function backupStatus(db,user,now=Date.now()){
 if(!user.rootOwner)throw new RequestError(403,'Резервное копирование доступно только владельцу.');
 const row=await db.prepare("SELECT value FROM app_meta WHERE key='backup_status_v2'").first();let data={};try{data=JSON.parse(row?.value||'{}')||{};}catch{}
 const recent=(Array.isArray(data.recent)?data.recent:[]).filter(x=>x&&pattern.test(x.id)&&['manual','daily','pre-update'].includes(x.kind)&&Number.isFinite(Date.parse(x.createdAt))&&Number.isSafeInteger(x.schema)&&x.schema>0&&Number.isSafeInteger(x.files)&&x.files>=0&&Number.isSafeInteger(x.bytes)&&x.bytes>0).slice(0,12).map(({id,createdAt,kind,schema,files,bytes,remote})=>({id,createdAt,kind,schema,files,bytes,remote:remote===true}));
 const lastAttempt=Number.isSafeInteger(data.lastAttempt)&&data.lastAttempt>0?data.lastAttempt:null;
 return {recent,lastAttempt,lastResult:lastAttempt?data.ok===true?'success':'failed':'unknown',stale:!recent.length||now-Date.parse(recent[0].createdAt)>36*3600000};
}
