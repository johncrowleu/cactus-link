// API telemetry deliberately excludes URLs, entity IDs, user IDs, request bodies and exception messages.
export function routeFamily(path) {
  const family=path.split('/')[2];
  return ['warehouse-space','transport','health','login','logout','activate','me','bootstrap','hr','revisions','sections','chat','quizzes','preferences','tasks','events','documents','profile','notifications','directory','admin','plus','storage','push','search','sessions','home','analytics','integrations','integration-api','rpc','passkeys'].includes(family)?family:'other';
}
export function apiTrace(request, response, id, elapsed, logger=console) {
  if(response.status===101)return response; // preserve Cloudflare's WebSocket upgrade object
  const headers=new Headers(response.headers);
  headers.set('x-request-id',id);
  headers.set('cache-control','no-store');
  headers.set('x-content-type-options','nosniff');
  headers.set('referrer-policy','no-referrer');
  headers.set('x-frame-options','DENY');
  if(!headers.has('content-security-policy'))headers.set('content-security-policy',"frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
  if(response.status>=500||elapsed>=2500) logger.warn(JSON.stringify({event:'api_result',requestId:id,family:routeFamily(new URL(request.url).pathname),method:['GET','HEAD','POST'].includes(request.method)?request.method:'OTHER',status:response.status,durationMs:Math.max(0,Math.round(elapsed))}));
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}

// Static categories only: do not log SQL, credentials, raw exception messages or user data.
export function apiFailure(requestId,stage,error,logger=console){
 const message=[error?.message,error?.cause?.message].filter(x=>typeof x==='string').join(' ');
 const kind=['push-network','push-preparation','push-provider'].includes(error?.controlKind)?error.controlKind:/pbkdf2|iteration counts|защиты паролей/i.test(message)?'password-kdf':/no such (table|column)|has no column/i.test(message)?'schema':/too many|query (?:is )?too|statement too|SQLITE_TOOBIG/i.test(message)?'sql-limit':/not authorized|SQLITE_AUTH|prohibited/i.test(message)?'sql-auth':/D1_TYPE_ERROR|unsupported type|bind.*(?:type|parameter)|SQLITE_RANGE/i.test(message)?'sql-bind':/timeout|timed out|SQLITE_BUSY/i.test(message)?'timeout':/D1_|SQLITE|SQL error/i.test(message)?'database':error instanceof RangeError?'range':error instanceof TypeError?'type':'other';
 logger.warn(JSON.stringify({event:'api_failure',requestId,stage,kind}));return kind;
}
