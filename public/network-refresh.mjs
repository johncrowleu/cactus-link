// Refresh only on relevant events or a slow foreground safety sweep.
export const refreshIntervals=Object.freeze({alerts:120000,discussion:120000,revision:5000,revisionFallback:30000,chatFallback:30000,chatLive:300000});
export function watchRefresh(refresh,{interval=120000,alive=()=>true,acceptPush=()=>false,initial=false,doc=globalThis.document,win=globalThis.window,nav=globalThis.navigator,clock=globalThis}={}){
 let disposed=false,timer=null,busy=false,pending=false,last=0;
 const usable=()=>!disposed&&alive()&&!doc.hidden&&nav.onLine!==false;
 const clear=()=>{if(timer!==null)clock.clearTimeout(timer);timer=null;};
 function arm(delay=interval){clear();if(usable())timer=clock.setTimeout(run,delay);else if(!alive())dispose();}
 async function run(){timer=null;if(!alive()){dispose();return;}if(!usable())return;if(busy){pending=true;return;}busy=true;pending=false;try{await refresh();}catch{}finally{busy=false;last=Date.now();if(!alive())dispose();else if(pending&&usable())arm(150);else arm();}}
 function request(){if(!alive()){dispose();return;}if(!usable())return;if(busy){pending=true;return;}arm(150);}
 function resume(){if(!usable()){clear();if(!alive())dispose();return;}if(busy){pending=true;return;}const elapsed=Date.now()-last;if(elapsed>=1000)request();else arm(Math.max(150,1000-elapsed));}
 function push(e){if(e.data?.type==='cactus-push'&&!e.data.test&&acceptPush(e.data.kind))request();}
 function dispose(){if(disposed)return;disposed=true;clear();doc.removeEventListener('visibilitychange',resume);win.removeEventListener('online',resume);win.removeEventListener('offline',resume);nav.serviceWorker?.removeEventListener('message',push);}
 doc.addEventListener('visibilitychange',resume);win.addEventListener('online',resume);win.addEventListener('offline',resume);nav.serviceWorker?.addEventListener('message',push);
 if(initial)request();else {last=Date.now();arm();}return {request,dispose};
}
