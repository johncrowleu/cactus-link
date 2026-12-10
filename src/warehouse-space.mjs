import {body,json} from './core/http.mjs';
const MAX=1500000, idOk=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(id);
const types=new Set(['rack','pallet','aisle','zone','obstacle','wall','room']);
const finite=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
function polyArea(p){return Math.abs(p.reduce((a,q,i)=>{let r=p[(i+1)%p.length];return a+q[0]*r[1]-q[1]*r[0]},0))/2}
function validPolygon(p,W,H,limit=100){if(!Array.isArray(p)||p.length<3||p.length>limit||!p.every(q=>Array.isArray(q)&&q.length===2&&q.every(Number.isFinite)&&q[0]>=0&&q[1]>=0&&q[0]<=W&&q[1]<=H)||polyArea(p)<.001)return false;const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);const on=(a,b,c)=>Math.abs(cross(a,b,c))<1e-9&&c[0]>=Math.min(a[0],b[0])-1e-9&&c[0]<=Math.max(a[0],b[0])+1e-9&&c[1]>=Math.min(a[1],b[1])-1e-9&&c[1]<=Math.max(a[1],b[1])+1e-9;for(let i=0;i<p.length;i++){let a=p[i],b=p[(i+1)%p.length];if(a[0]===b[0]&&a[1]===b[1])return false;for(let j=i+1;j<p.length;j++){if(j===i+1||i===0&&j===p.length-1)continue;let c=p[j],d=p[(j+1)%p.length];if((cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0)||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b))return false}}return true}

function roomPolygon(r){return (r.roomPoints||[[0,0],[1,0],[1,1],[0,1]]).map(([x,y])=>[r.x+x*r.w,r.y+y*r.h]);}
function roomCross(a,b,c){return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);}
function roomSigned(p){return p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a[0]*b[1]-a[1]*b[0]},0)/2;}
function roomTriangles(poly){let p=poly.slice();if(roomSigned(p)<0)p.reverse();const out=[],eps=1e-10;let guard=p.length*p.length;while(p.length>3&&guard--){let found=false;for(let i=0;i<p.length;i++){const a=p[(i+p.length-1)%p.length],b=p[i],c=p[(i+1)%p.length],cross=roomCross(a,b,c);if(Math.abs(cross)<=eps){p.splice(i,1);found=true;break}if(cross<0)continue;if(p.some((q,j)=>j!==i&&j!==(i+p.length-1)%p.length&&j!==(i+1)%p.length&&roomCross(a,b,q)>=-eps&&roomCross(b,c,q)>=-eps&&roomCross(c,a,q)>=-eps))continue;out.push([a,b,c]);p.splice(i,1);found=true;break}if(!found)return [];}if(p.length===3&&roomSigned(p)>eps)out.push(p);return out;}
function roomIntersection(a,b){let sum=0;for(const t of roomTriangles(a))for(const u of roomTriangles(b)){let p=t;for(let i=0;i<3&&p.length;i++){const x=u[i],y=u[(i+1)%3],out=[];for(let j=0;j<p.length;j++){const c=p[j],d=p[(j+1)%p.length],v=roomCross(x,y,c),w=roomCross(x,y,d);if(v>=0)out.push(c);if((v>=0)!==(w>=0)){const f=v/(v-w);out.push([c[0]+(d[0]-c[0])*f,c[1]+(d[1]-c[1])*f]);}}p=out;}if(p.length>=3)sum+=Math.abs(roomSigned(p));}return sum;}
function roomsOverlap(a,b){if(Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)<=1e-7||Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)<=1e-7)return false;return roomIntersection(roomPolygon(a),roomPolygon(b))>1e-7;}
function roomContains(r,o){if(o.x<r.x-1e-7||o.y<r.y-1e-7||o.x+o.w>r.x+r.w+1e-7||o.y+o.h>r.y+r.h+1e-7)return false;if(!r.roomPoints)return true;const area=o.w*o.h;return roomIntersection(roomPolygon(r),roomPolygon({...o,roomPoints:null}))>=area-Math.min(1e-7,area*1e-5);}
function roomContourValid(r){return r.roomPoints===undefined||(r.type==='room'&&validPolygon(r.roomPoints,1,1)&&roomTriangles(r.roomPoints).length>0);}

export function validSpaceState(s){
 if(!s||typeof s!=='object'||!['rect','taper','custom'].includes(s.shape||'rect')||!['W','H','Z'].every(k=>finite(s[k],0.001,500))||!Array.isArray(s.objects)||s.objects.length>5000)return false;
 if(![s.gap,s.rowGap].every(n=>n===undefined||finite(n,0,50000)))return false;
 const ids=new Set();for(const o of s.objects){if(!o||!types.has(o.type)||(o.rowAxis!==undefined&&(o.type!=='rack'||!['x','y'].includes(o.rowAxis)))||!idOk(o.id)||ids.has(o.id)||typeof o.name!=='string'||o.name.length>240||!['x','y','w','h','z','levels','slots','used'].every(k=>finite(o[k],0,1e9))||o.w<=0||o.h<=0||!roomContourValid(o)||o.used>o.slots*o.levels||(!(o.type==='rack'?['free','partial','occupied',undefined]:['free','occupied',undefined]).includes(o.status)))return false;ids.add(o.id);}
 const overlaps=(a,b)=>Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>1e-7&&Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>1e-7;
 const rooms=s.objects.filter(o=>o.type==='room'),walls=s.objects.filter(o=>o.type==='wall');
 if(rooms.some((a,i)=>a.z!==0||a.x+a.w>s.W+1e-7||a.y+a.h>s.H+1e-7||rooms.slice(0,i).some(b=>roomsOverlap(a,b)))||walls.some(a=>a.z<=0||a.z>s.Z||a.x+a.w>s.W+1e-7||a.y+a.h>s.H+1e-7||s.objects.some(b=>b.type!=='wall'&&b.type!=='room'&&overlaps(a,b))))return false;
 if(s.bg!=null&&(typeof s.bg!=='string'||(s.bg&&!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s.bg))))return false;
 const points=a=>Array.isArray(a)&&a.length<=100&&a.every(q=>Array.isArray(q)&&q.length===2&&q.every(n=>finite(n,-500,500)));
 if(s.shape==='custom'&&(!points(s.points)||s.points.length<3))return false;
 if(s.curves!=null&&!points(s.curves))return false;
 return true;
}
const rackStatus=o=>['free','partial','occupied'].includes(o.status)?o.status:o.used<=0?'free':o.used>=o.levels*o.slots?'occupied':'partial';
function rackCounts(racks){return {racks:racks.length,shelves:racks.reduce((n,o)=>n+o.levels,0),freeRacks:racks.filter(o=>rackStatus(o)==='free').length,partialRacks:racks.filter(o=>rackStatus(o)==='partial').length,occupiedRacks:racks.filter(o=>rackStatus(o)==='occupied').length};}
export function spaceSummary(s){
 const racks=s.objects.filter(o=>o.type==='rack'),pallets=s.objects.filter(o=>o.type==='pallet');
 const freePallets=pallets.filter(o=>o.status==='free').length;
 const rooms=s.objects.filter(o=>o.type==='room');const contains=roomContains;
 const roomInfo=rooms.map(r=>{const rr=racks.filter(o=>contains(r,o)),pp=pallets.filter(o=>contains(r,o));return {id:r.id,name:r.name,area:polyArea(roomPolygon(r)),...rackCounts(rr),pallets:pp.length,freePallets:pp.filter(o=>o.status==='free').length}});
 return {...(rooms.length?{rooms:roomInfo}:{}),...rackCounts(racks),pallets:pallets.length,freePallets,objects:s.objects.length};
}
const editorsOf=r=>JSON.parse(r.editors_json);
export const mayEditSpace=(r,user)=>r.owner_id===user.id||editorsOf(r).includes(user.id);
const mayManage=(r,user)=>r.owner_id===user.id||user.rootOwner===true;
function metadata(r,user){return {id:r.id,title:r.title,kind:r.kind,owner_id:r.owner_id,version:r.version,updated_at:r.updated_at,updated_by:r.updated_by,summary:r.legacy_state?spaceSummary(JSON.parse(r.legacy_state)):JSON.parse(r.summary_json),canEdit:mayEditSpace(r,user),canManage:mayManage(r,user),editors:editorsOf(r)};}
export async function warehouseSpaceRoute(req,db,user){
 const u=new URL(req.url),id=u.searchParams.get('id');
 const select='SELECT id,owner_id,title,kind,editors_json,summary_json,version,updated_at,updated_by,CASE WHEN json_type(summary_json, \'$.racks\') IS NULL THEN state_json END AS legacy_state';
 const load=id=>db.prepare(select+' FROM warehouse_space_projects WHERE id=?').bind(id).first();
 if(req.method==='GET'){
  if(!id){const {results}=await db.prepare(select+' FROM warehouse_space_projects ORDER BY updated_at DESC LIMIT 200').all();return json({projects:results.map(r=>metadata(r,user))});}
  if(!idOk(id))return json({error:'Некорректный проект.'},422);
  const row=await db.prepare(select+',state_json FROM warehouse_space_projects WHERE id=?').bind(id).first();
  if(!row)return json({error:'Проект не найден.'},404);
  const meta=metadata(row,user);let employees=[];
  if(meta.canManage){employees=(await db.prepare('SELECT id,display_name AS name FROM employees WHERE active=1 ORDER BY display_name LIMIT 2000').all()).results;}
  return json({...meta,state:JSON.parse(row.state_json),employees});
 }
 if(req.method!=='POST')return json({error:'Метод недоступен.'},405);
 const input=await body(req,MAX+16000);
 if(!idOk(input?.id)||!Number.isSafeInteger(input.version)||input.version<0)return json({error:'Некорректный проект или версия.'},422);
 const existing=await load(input.id),conflict=()=>json({error:'Проект изменился. Экспортируйте свою копию и откройте актуальную версию.'},409);
 if(input.action==='delete'||input.action==='editors'){
  if(!existing)return json({error:'Проект не найден.'},404);
  if(!mayManage(existing,user))return json({error:'Только создатель или владелец Линка может управлять доступом.'},403);
  if(input.version!==existing.version)return conflict();
  if(input.action==='delete'){
   if(!mayEditSpace(existing,user))return json({error:'Удаление доступно только создателю с правом редактирования.'},403);
   const result=await db.prepare('DELETE FROM warehouse_space_projects WHERE id=? AND version=?').bind(input.id,input.version).run();return result.meta.changes?json({ok:true}):conflict();
  }
  if(!Array.isArray(input.editors)||input.editors.length>100||!input.editors.every(idOk))return json({error:'Некорректный список редакторов.'},422);
  const editors=[...new Set(input.editors)].filter(x=>x!==existing.owner_id);
  const check=await db.prepare('SELECT COUNT(*) AS n FROM employees WHERE active=1 AND id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(editors)).first();if(Number(check?.n)!==editors.length)return json({error:'Редактор не найден или неактивен.'},422);
  const result=await db.prepare('UPDATE warehouse_space_projects SET editors_json=?,version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=?').bind(JSON.stringify(editors),Date.now(),user.id,input.id,input.version).run();return result.meta.changes?json(metadata(await load(input.id),user)):conflict();
 }
 if(input.action&&input.action!=='save')return json({error:'Неизвестное действие.'},422);
 if(existing&&!mayEditSpace(existing,user))return json({error:'У вас нет права изменять этот склад.'},403);
 if(existing&&input.version!==existing.version||!existing&&input.version!==0)return conflict();
 const title=typeof input.title==='string'?input.title.trim():'';
 if(!title||title.length>120||!validSpaceState(input.state))return json({error:'Проверьте название и данные проекта.'},422);
 const raw=JSON.stringify(input.state);if(new TextEncoder().encode(raw).length>MAX)return json({error:'План слишком велик для облака. Уменьшите подложку или экспортируйте JSON.'},413);
 const stamp=Date.now(),summary=JSON.stringify(spaceSummary(input.state));let result;
 if(!existing){const kind=input.kind==='template'?'template':'warehouse';result=await db.prepare('INSERT OR IGNORE INTO warehouse_space_projects(id,owner_id,title,kind,state_json,summary_json,updated_at,updated_by) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM warehouse_space_projects)<200').bind(input.id,user.id,title,kind,raw,summary,stamp,user.id).run();}
 else{result=await db.prepare('UPDATE warehouse_space_projects SET title=?,state_json=?,summary_json=?,version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=?').bind(title,raw,summary,stamp,user.id,input.id,input.version).run();}
 if(!result.meta.changes)return conflict();
 return json(metadata(await load(input.id),user));
}
