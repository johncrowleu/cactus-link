// Notifications + public versioned startup assets only; never cache private responses or pages.
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
const assetRelease='26.12.65',assetCache='cactus-public-'+assetRelease;
const assetTypes={'/cactus-bundle.css':'text/css','/app-fast.mjs':'javascript'};
function startupAsset(request){const url=new URL(request.url);return request.method==='GET'&&url.origin===self.location.origin&&url.search==='?v='+assetRelease&&Object.hasOwn(assetTypes,url.pathname)&&!request.headers.has('range');}
async function publicAsset(request){let cache;try{cache=await caches.open(assetCache);const cached=await cache.match(request);if(cached)return cached;}catch{}const response=await fetch(request);const type=response.headers.get('content-type')||'';if(response.status===200&&!response.redirected&&type.includes(assetTypes[new URL(request.url).pathname])&&!/private|no-store/i.test(response.headers.get('cache-control')||'')){try{await cache?.put(request,response.clone());}catch{}}return response;}
self.addEventListener('fetch',e=>{if(startupAsset(e.request))e.respondWith(publicAsset(e.request));});
self.addEventListener('activate',e=>e.waitUntil((async()=>{if(typeof caches!=='undefined')for(const name of await caches.keys())if(name.startsWith('cactus-public-')&&name!==assetCache)await caches.delete(name);await self.clients.claim();})()));
const labels={task:['Новая активность в задачах','/#tasks'],message:['Новое сообщение','/#messages'],notification:['Новое уведомление','/#notifications']};
const safePath=path=>typeof path==='string'&&(Object.values(labels).some(x=>x[1]===path)||/^\/#tasks\/task_[a-f0-9-]{36}$/.test(path)||/^\/#messages\/[-_a-zA-Z0-9]{1,128}$/.test(path)||/^\/#groups\/group_[a-f0-9-]{36}$/.test(path)||/^\/#announcements\?id=[a-f0-9-]{36}$/.test(path)||/^\/#paperwork\/hrdoc_[a-f0-9-]{36}$/.test(path)||/^\/#vacation-register\?year=20\d\d&vacation=[a-f0-9-]{36}$/.test(path));
self.addEventListener('push',e=>e.waitUntil((async()=>{
 let data={};try{data=e.data?.json()||{};}catch{}
 const kind=Object.hasOwn(labels,data.kind)?data.kind:'notification';const [body,fallback]=labels[kind];
 const path=typeof data.path==='string'&&safePath(data.path)&&((kind==='task'&&data.path.startsWith('/#tasks'))||(kind==='message'&&(data.path.startsWith('/#messages')||data.path.startsWith('/#groups')))||(kind==='notification'&&(data.path.startsWith('/#announcements?id=')||data.path.startsWith('/#paperwork/')||data.path.startsWith('/#vacation-register?'))))?data.path:fallback;
 const cursor=Number.isSafeInteger(data.cursor)&&data.cursor>0?data.cursor:null;
 const announcement=path.startsWith('/#announcements?id=');
 await self.registration.showNotification(announcement&&typeof data.title==='string'?data.title.slice(0,100):'CACTUS LINK',{body:announcement&&typeof data.text==='string'?data.text.slice(0,500):data.test?'Проверка системных уведомлений — всё работает.':body,icon:'/icons/cactus-192.png?v=26.12.65',badge:'/icons/cactus-192.png?v=26.12.65',tag:data.test?'cactus-test':'cactus-'+kind+'-'+(cursor??Date.now()),renotify:false,...(data.vibrate===false?{vibrate:[]}:{vibrate:[180,90,180]}),data:{path}});
 // Background notification is independent of open/closing tabs.
 try{const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const t of tabs){try{t.postMessage({type:'cactus-push',kind,cursor,test:!!data.test});}catch{}}}catch{}
})()));
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
   const path=safePath(event.notification.data?.path)?event.notification.data.path:'/#notifications';
   const tabs=(await self.clients.matchAll({type:'window',includeUncontrolled:true}))
     .filter(client=>new URL(client.url).origin===self.location.origin);
   const destination=new URL(path,self.location.origin).href;
   const alreadyOpen=tabs.find(client=>client.url===destination);
   if(alreadyOpen){await alreadyOpen.focus();return;}
   const current=tabs.find(client=>client.focused)||tabs.find(client=>client.visibilityState==='visible')||tabs[0];
   if(current){
     const target=await current.navigate(destination);
     if(target){await target.focus();return;}
   }
   await self.clients.openWindow(path);
 })());
});
