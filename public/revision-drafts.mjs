// Each editor owns its own durable record. No last-write-wins local buffer.
// A recovered record is removed only if nobody changed it since we read it.
export function revisionDraftStore(prefix, stores, id) {
  const key=prefix+':'+id;
  const available=stores.filter(Boolean);
  const remove=(store,k,raw)=>{try{if(store.getItem(k)===raw)store.removeItem(k);}catch{}};
  function list(){
    const records=[];
    for(const store of available){
      try{
        for(let i=0;i<store.length;i++){
          const k=store.key(i);
          if(k!==prefix&&!k?.startsWith(prefix+':'))continue;
          const raw=store.getItem(k);
          try{
            const value=JSON.parse(raw);
            if(!value?.data||!value.data.counts||typeof value.data.counts!=='object'||Array.isArray(value.data.counts)||!Array.isArray(value.data.extras))continue;
            records.push({store,key:k,raw,value});
          }catch{}
        }
      }catch{}
    }
    return records.sort((a,b)=>(b.value.at||0)-(a.value.at||0));
  }
  let recovered=null;
  return {
    list,
    adopt:record=>{recovered=record;},
    write(value){
      const raw=JSON.stringify({...value,at:Date.now()});
      for(let i=0;i<available.length;i++){
        try{
          available[i].setItem(key,raw);
          // A previous fallback record is now redundant.
          for(let j=0;j<available.length;j++)if(j!==i){try{available[j].removeItem(key);}catch{}}
          return available[i]===stores[0]?'durable':'session';
        }catch{}
      }
      return 'unavailable';
    },
    clear(){
      for(const store of available){try{store.removeItem(key);}catch{}}
      if(recovered)remove(recovered.store,recovered.key,recovered.raw);
      recovered=null;
    },
    discard:record=>remove(record.store,record.key,record.raw)
  };
}
export function draftAsPayload(data,addressEnabled){
  return {counts:Object.fromEntries(Object.entries(data.counts).filter(([,raw])=>String(raw).trim()).map(([key,raw])=>[key,{raw:String(raw).trim(),total:null}])),extras:data.extras.map(x=>({name:String(x.name??'').trim(),variant:String(x.variant??'').trim(),...(addressEnabled?{address:String(x.address??'').trim()}:{}),total:null,raw:String(x.qty??'').trim()}))};
}
export function sameDraft(a,b){
  if(!a||!b)return false;
  const keys=Object.keys(a.counts||{}),other=Object.keys(b.counts||{});
  return keys.length===other.length&&keys.every(k=>a.counts[k]?.raw===b.counts[k]?.raw)&&JSON.stringify(a.extras)===JSON.stringify(b.extras);
}
export function recoverAutomatically(buffer,form){
  if(!buffer||buffer.data.version!==form.version)return false;
  const current=form.draft||{counts:{},extras:[]};
  return (Object.hasOwn(buffer,'token')?buffer.token===(form.draftToken??null):buffer.serverKey===JSON.stringify(current))||sameDraft(draftAsPayload(buffer.data,form.addressEnabled),current)||Boolean(buffer.sent&&sameDraft(draftAsPayload(buffer.sent,form.addressEnabled),current));
}
