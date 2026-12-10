// Trusted entry through the explicitly configured CDN. Forwarded host headers
// are deliberately ignored: only the CDN-injected shared key authorizes this mode.
function exactPublicOrigin(raw){
  if(typeof raw!=='string'||!raw)return null;
  try{
    const url=new URL(raw);
    if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)return null;
    return url.origin;
  }catch{return null;}
}
function sameSecret(received,expected){
  if(typeof received!=='string'||typeof expected!=='string')return false;
  const a=new TextEncoder().encode(received),b=new TextEncoder().encode(expected);
  let difference=a.length^b.length;
  const length=Math.max(a.length,b.length);
  for(let i=0;i<length;i++)difference|=(a[i]??0)^(b[i]??0);
  return difference===0;
}
export function cdnOrigin(request,env){
  if(env.APP_ENV!=='test'||env.SYNTHETIC_TEST!=='on'||env.CDN_ACCESS!=='on')return null;
  if(!/^[A-Za-z0-9_-]{43}$/.test(env.CDN_ORIGIN_KEY??''))return null;
  const origin=exactPublicOrigin(env.CDN_PUBLIC_ORIGIN);
  if(!origin||!sameSecret(request.headers.get('x-cactus-cdn-key'),env.CDN_ORIGIN_KEY))return null;
  return origin;
}
export {exactPublicOrigin};
