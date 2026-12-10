import {watchRefresh,refreshIntervals} from './network-refresh.mjs?v=26.12.20';

// Receive-only revision events. API responses remain the sole source of data and permissions.
export function watchRevisionLive(revision,refresh,{alive=()=>true,doc=globalThis.document,win=globalThis.window,nav=globalThis.navigator,clock=globalThis}={}){
 const watcher=watchRefresh(refresh,{interval:refreshIntervals.revisionFallback,alive,acceptPush:kind=>kind==='notification',doc,win,nav,clock});
 let disposed=false,socket=null,timer=null,delay=1000;
 const usable=()=>!disposed&&alive()&&!doc.hidden&&nav.onLine!==false;
 const clear=()=>{if(timer!==null)clock.clearTimeout(timer);timer=null;};
 function schedule(){if(!usable()||timer!==null)return;timer=clock.setTimeout(()=>{timer=null;connect();},delay);delay=Math.min(30000,delay*2);}
 function connect(){
  if(!usable()||socket||typeof win.WebSocket!=='function')return;
  clear();
  try{
   const address=new win.URL('/api/revisions/live?'+new win.URLSearchParams({revision:revision||'all'}),win.location.href);
   address.protocol=address.protocol==='https:'?'wss:':'ws:';
   socket=new win.WebSocket(address);
  }catch{socket=null;schedule();return;}
  const current=socket;
  current.onopen=()=>{delay=1000;};
  current.onmessage=event=>{if(event.data==='refresh')watcher.request();else if(event.data==='closed')current.close();};
  current.onerror=()=>{try{current.close();}catch{}};
  current.onclose=()=>{if(socket===current)socket=null;if(!disposed){watcher.request();schedule();}};
 }
 function resume(){if(usable()){delay=1000;connect();}else{clear();if(socket){try{socket.close();}catch{}socket=null;}}}
 connect();
 doc.addEventListener('visibilitychange',resume);win.addEventListener('online',resume);win.addEventListener('offline',resume);
 return {request:watcher.request,dispose(){
  if(disposed)return;disposed=true;clear();watcher.dispose();
  doc.removeEventListener('visibilitychange',resume);win.removeEventListener('online',resume);win.removeEventListener('offline',resume);
  if(socket){const current=socket;socket=null;current.onclose=null;try{current.close();}catch{}}
 }};
}
