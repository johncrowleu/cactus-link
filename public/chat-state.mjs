// Conversation state has stable message identities. Only the changed bubbles are redrawn.
export function mergeMessages(previous,incoming){
  return [...new Map([...previous,...incoming].map(m=>[m.seq,m])).values()].sort((a,b)=>a.seq-b.seq);
}
export function nearBottom(log,threshold=85){
  return log.scrollHeight-log.clientHeight-log.scrollTop<=threshold;
}
export function reconcileMessages(log,rows,render){
  const old=new Map([...log.children].filter(node=>node.dataset.msg).map(node=>[node.dataset.msg,node]));
  const keep=new Set(rows.map(row=>row.id));
  for(const [id,node] of old)if(!keep.has(id))node.remove();
  let cursor=log.firstElementChild;
  for(const row of rows){
    const html=render(row);let node=old.get(row.id);
    if(!node||node.chatMarkup!==html){
      const template=document.createElement('template');template.innerHTML=html.trim();
      const next=template.content.firstElementChild;next.chatMarkup=html;
      if(node){
        const media=node.querySelector('.chat-media'),replacement=next.querySelector('.chat-media');
        if(media&&replacement&&media.outerHTML===replacement.outerHTML){
          // Keep the actual media element connected, even when a read receipt changes.
          const children=[...next.children];
          for(const child of [...node.children])if(child!==media)child.remove();
          for(const child of children){if(child===replacement)continue;
            if(children.indexOf(child)<children.indexOf(replacement))node.insertBefore(child,media);else node.append(child);}
          node.className=next.className;node.chatMarkup=html;
        }else{if(cursor===node)cursor=next;node.replaceWith(next);node=next;}
      }else node=next;
    }
    if(node!==cursor)log.insertBefore(node,cursor);
    cursor=node.nextElementSibling;
  }
}
// Local storage is an offline fallback; the server copy restores drafts on another device.
export function makeChatDrafts({getEmployeeId=()=>null,api=null,storage=null}={}){
  const entries=new Map(),timers=new Map(),pending=new Set();let generation=0,hydrated='';
  const store=()=>{if(storage)return storage;try{return globalThis.localStorage;}catch{return null;}};
  const split=key=>{const at=key.indexOf(':');return {employee:key.slice(0,at),destination:key.slice(at+1)};};
  const storageKey=key=>{const {employee,destination}=split(key);return 'cactus-chat-draft:'+employee+':'+destination;};
  function read(key){
    if(entries.has(key))return entries.get(key);
    try{const raw=store()?.getItem(storageKey(key));if(!raw)return undefined;const saved=JSON.parse(raw),value=Object.hasOwn(saved,'payload')?saved.payload:saved;entries.set(key,value);return value;}catch{return null;}
  }
  function localStamp(key){try{const raw=store()?.getItem(storageKey(key));const saved=raw?JSON.parse(raw):null;return Number(saved?.localUpdatedAt)||0;}catch{return 0;}}
  function writeLocal(key,value,updatedAt=Date.now()){
    try{const target=store();if(!target)return;if(value)target.setItem(storageKey(key),JSON.stringify({payload:value,localUpdatedAt:updatedAt}));else target.removeItem(storageKey(key));}catch{}
  }
  async function hydrate(employeeId=getEmployeeId()){
    if(!api||!employeeId||hydrated===employeeId)return;hydrated=employeeId;const g=generation;
    try{
      const data=await api('/chat/drafts');if(g!==generation)return;
      for(const row of data.drafts||[]){
        const key=employeeId+':'+row.destinationKey;if(pending.has(key)||localStamp(key)>Number(row.updatedAt))continue;
        try{const value=JSON.parse(row.content);entries.set(key,value);writeLocal(key,value,Number(row.updatedAt));}catch{}
      }
    }catch{/* Offline and restricted chat keep the local fallback. */}
  }
  function sync(key){
    if(!api)return;const {employee,destination}=split(key);if(!employee||employee!==getEmployeeId())return;
    clearTimeout(timers.get(key));pending.add(key);
    timers.set(key,setTimeout(async()=>{
      const g=generation,value=entries.get(key)??null;
      try{
        const result=await api('/chat/drafts',{destinationKey:destination,content:value?JSON.stringify(value):''});
        if(g!==generation)return;writeLocal(key,value,Number(result.updatedAt)||Date.now());
      }catch{/* The timestamped local copy will win over an older server copy after reconnect. */}
      finally{pending.delete(key);timers.delete(key);}
    },450));
  }
  return {
    get:read,hydrate,
    set:(key,value)=>{if(value)entries.set(key,value);else entries.delete(key);writeLocal(key,value);sync(key);},
    clear:()=>{generation++;hydrated='';entries.clear();for(const timer of timers.values())clearTimeout(timer);timers.clear();pending.clear();}
  };
}
// Preserve upload reference/nonce across a lost response without resending the attachment.
export function makeSendAttempt(snapshot=null){
  let state=snapshot&&typeof snapshot==='object'&&typeof snapshot.nonce==='string'&&snapshot.nonce?{key:snapshot.key,file:snapshot.file??null,nonce:snapshot.nonce,attachment:snapshot.attachment}:null;
  const sameFile=(a,b)=>a===b||!!(a&&b&&a.name===b.name&&a.size===b.size&&a.lastModified===b.lastModified&&a.type===b.type);
  return {
    async prepare(payload,file,upload){
      const key=JSON.stringify(payload);
      if(!state||state.key!==key||!sameFile(state.file,file))state={key,file,nonce:crypto.randomUUID(),attachment:undefined};
      const attempt=state;
      if(file?.size&&!attempt.attachment)attempt.attachment=await upload(file);
      return {...payload,nonce:attempt.nonce,file:attempt.attachment};
    },reset(){state=null;},toJSON(){return state;}
  };
}
