import {json, RequestError} from './core/http.mjs';
import {canManageInstance} from './revision-native.mjs';

const groupPattern=/^group_[a-f0-9-]{36}$/;
const peerPattern=/^[-_a-zA-Z0-9]{1,128}$/;
const origin='https://chat.internal';
const month=new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',timeZone:'Asia/Vladivostok'});

function connector(env,room){
  return env.CHAT_ROOMS?.getByName(room);
}
export function directRoom(first,second){
  return JSON.stringify(['direct',...[first,second].sort()]);
}
export function groupRoom(id){
  return JSON.stringify(['group',id]);
}
const revisionChannel=JSON.stringify(['revision','global']);
export function signalRevision(context,env){
  const target=connector(env,revisionChannel);
  if(!target||!context)return;
  context.waitUntil(target.fetch(origin+'/signal',{method:'POST',body:revisionChannel}).then(r=>{
    if(!r.ok)console.error('Revision refresh unavailable',r.status);
  }).catch(()=>console.error('Revision refresh unavailable')));
}
export function signalChat(context,env,room){
  const target=connector(env,room);
  if(!target||!context)return;
  context.waitUntil(target.fetch(origin+'/signal',{method:'POST',body:room}).then(r=>{
    if(!r.ok)console.error('Chat refresh unavailable',r.status);
  }).catch(()=>console.error('Chat refresh unavailable')));
}
export async function openLiveChat(request,env,user,url){
  if(!user.canChat)throw new RequestError(403,'Чат недоступен.');
  if(request.headers.get('origin')!==url.origin)throw new RequestError(403,'Запрос отклонён.');
  if(request.headers.get('upgrade')?.toLowerCase()!=='websocket')throw new RequestError(426,'Требуется WebSocket.');
  const group=url.searchParams.get('group'),peer=url.searchParams.get('peer');
  let room;
  if(groupPattern.test(group??'')&&!peer){
    const member=await env.DB.prepare('SELECT 1 FROM chat_group_members WHERE group_id=? AND employee_id=?').bind(group,user.id).first();
    if(!member)throw new RequestError(404,'Группа недоступна.');
    room=groupRoom(group);
  }else if(peerPattern.test(peer??'')&&!group&&peer!==user.id){
    const member=await env.DB.prepare('SELECT 1 FROM users WHERE id=? AND active=1 AND can_chat=1').bind(peer).first();
    if(!member)throw new RequestError(404,'Собеседник недоступен.');
    room=directRoom(user.id,peer);
  }else throw new RequestError(422,'Проверь чат.');
  const target=connector(env,room);
  if(!target)return json({error:'Обновление чата недоступно.'},503);
  return target.fetch(origin+'/subscribe',{headers:{upgrade:'websocket','x-session-hash':user.sessionHash,
    'x-employee-id':user.id}});
}

export async function openLiveRevision(request,env,user,url){
  if(request.headers.get('origin')!==url.origin)throw new RequestError(403,'Запрос отклонён.');
  if(request.headers.get('upgrade')?.toLowerCase()!=='websocket')throw new RequestError(426,'Требуется WebSocket.');
  const id=url.searchParams.get('revision')||'all';
  if(id!=='all'&&!/^[a-f0-9-]{36}$/.test(id))throw new RequestError(422,'Проверь ревизию.');
  const rows=await env.DB.prepare(`SELECT r.id,r.warehouse,
    (SELECT value FROM json_each(p.participant_roles_json) WHERE key=?) local_role,
    coalesce(z.visibility,'active') visibility
    FROM revisions r LEFT JOIN revision_preparation p ON p.revision_id=r.id
    LEFT JOIN revision_registry z ON z.revision_id=r.id
    WHERE r.state IN('active','closed') AND coalesce(z.visibility,'active')='active'
      AND (?='all' OR r.id=?) LIMIT 201`).bind(user.id,id,id).all();
  if(!rows.results.some(r=>canManageInstance(user,r)))throw new RequestError(404,'Ревизия недоступна.');
  const target=connector(env,revisionChannel);
  if(!target)return json({error:'Обновление ревизий недоступно.'},503);
  return target.fetch(origin+'/subscribe',{headers:{upgrade:'websocket','x-session-hash':user.sessionHash,
    'x-employee-id':user.id}});
}

export class ChatChannel {
  constructor(state,env){this.state=state;this.db=env.DB;}

  async fetch(request){
    const url=new URL(request.url);
    if(url.pathname==='/subscribe'&&request.headers.get('upgrade')==='websocket'){
      const employee=request.headers.get('x-employee-id'),session=request.headers.get('x-session-hash');
      if(!peerPattern.test(employee??'')||!/^[a-f0-9]{64}$/.test(session??''))return new Response(null,{status:403});
      const sockets=this.state.getWebSockets();
      if(sockets.length>=150)return new Response(null,{status:429});
      const [client,server]=Object.values(new WebSocketPair());
      this.state.acceptWebSocket(server);
      server.serializeAttachment({employee,session});
      return new Response(null,{status:101,webSocket:client});
    }
    if(url.pathname!=='/signal'||request.method!=='POST')return new Response(null,{status:404});
    const sockets=this.state.getWebSockets();
    if(!sockets.length)return new Response(null,{status:204});
    const [type,id,other]=await request.json();
    const sessions=sockets.map(socket=>socket.deserializeAttachment()?.session).filter(Boolean);
    const now=Date.now();
    const result=await this.db.prepare(`SELECT s.token_hash,s.issued_at FROM sessions s JOIN accounts a ON a.id=s.account_id
      JOIN users u ON u.id=a.employee_id WHERE s.token_hash IN (SELECT value FROM json_each(?))
      AND s.revoked=0 AND s.expires_at>? AND s.auth_version=a.auth_version AND u.active=1 AND (u.can_chat=1 OR ?='revision')
      AND CASE WHEN ?='revision' THEN 1 WHEN ?='group' THEN EXISTS(SELECT 1 FROM chat_group_members m WHERE m.group_id=? AND m.employee_id=u.id)
        ELSE u.id IN (?,?) AND (SELECT count(*) FROM users p WHERE p.id IN (?,?) AND p.active=1 AND p.can_chat=1)=2 END`)
      .bind(JSON.stringify(sessions),now,type,type,type,id,id,other??id,id,other??id).all();
    const valid=new Set(result.results.filter(row=>month.format(row.issued_at)===month.format(now)).map(row=>row.token_hash));
    for(const socket of sockets){
      try{
        if(valid.has(socket.deserializeAttachment()?.session))socket.send('refresh');
        else{socket.send('closed');socket.close(4003,'Chat access changed');}
      }catch{}
    }
    return new Response(null,{status:204});
  }

  webSocketMessage(socket){socket.close(4003,'Receive only');}
}
