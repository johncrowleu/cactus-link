import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {warehouseSpaceRoute,validSpaceState,spaceSummary} from '../src/warehouse-space.mjs';
const plan={W:24,H:16,Z:6,shape:'rect',objects:[{id:'rack1',type:'rack',name:'Стеллаж',x:0,y:0,w:2,h:1,z:4,levels:3,slots:2,used:2},{id:'pallet1',type:'pallet',name:'Палета',x:3,y:0,w:1,h:1,z:1,levels:1,slots:1,used:0,status:'free'}]};
test('Capacity and occupancy are derived, not client-reported; invalid plan rejected',()=>{assert.equal(validSpaceState(plan),true);assert.deepEqual(spaceSummary(plan),{racks:1,shelves:3,freeRacks:0,partialRacks:1,occupiedRacks:0,pallets:1,freePallets:1,objects:2});assert.equal(validSpaceState({...plan,objects:[{...plan.objects[0],used:7}]}),false);assert.equal(validSpaceState({...plan,objects:[plan.objects[0],plan.objects[0]]}),false);});
test('Shared plans: read access, editor grant/revoke, optimistic lock, templates, no unauthorized writes',async t=>{const c=new DatabaseSync(':memory:');t.after(()=>c.close());c.exec("PRAGMA foreign_keys=ON;CREATE TABLE employees(id TEXT PRIMARY KEY,display_name TEXT,active INT);INSERT INTO employees VALUES('creator','Создатель',1),('viewer','Закупки',1),('editor','Редактор',1),('inactive','Уволен',0);");c.exec(readFileSync('migrations/0063_warehouse_space.sql','utf8'));
const db={prepare(sql){function bind(...args){const stmt=c.prepare(sql);return {first:async()=>stmt.get(...args)??null,all:async()=>({results:stmt.all(...args)}),run:async()=>({meta:stmt.run(...args)}),bind}}return bind()}};
const call=async(user,input=null,id=null)=>{const r=await warehouseSpaceRoute(new Request('https://test.invalid/api/warehouse-space'+(id?'?id='+id:''),{method:input?'POST':'GET',headers:{'content-type':'application/json'},...(input?{body:JSON.stringify(input)}:{})}),db,{id:user,role:'employee'});return [r.status,await r.json()]};
const data={id:'wh',title:'Склад',version:0,state:plan};assert.equal((await call('creator',data))[0],200);const list=(await call('viewer'))[1].projects;assert.equal(list.length,1);assert.equal(list[0].canEdit,false);assert.equal(list[0].summary.partialRacks,1);c.prepare('UPDATE warehouse_space_projects SET summary_json=? WHERE id=?').run(JSON.stringify({capacity:6,used:2,free:4}),'wh');assert.equal((await call('viewer'))[1].projects[0].summary.partialRacks,1);assert.deepEqual((await call('viewer',null,'wh'))[1].state,plan);assert.equal((await call('viewer',{...data,version:1}))[0],403);assert.equal((await call('viewer',{id:'wh',version:1,action:'editors',editors:['viewer']}))[0],403);assert.equal((await call('creator',{id:'wh',version:1,action:'editors',editors:['inactive']}))[0],422);assert.equal((await call('creator',{id:'wh',version:1,action:'editors',editors:['editor']}))[0],200);assert.equal((await call('editor',{...data,version:1}))[0],409);assert.equal((await call('editor',{...data,version:2}))[0],200);assert.equal((await call('creator',{id:'wh',version:3,action:'editors',editors:[]}))[0],200);assert.equal((await call('editor',{...data,version:4}))[0],403);assert.equal((await call('viewer',{id:'wh',version:4,action:'delete'}))[0],403);assert.equal((await call('creator',{...data,id:'tpl',kind:'template'}))[0],200);assert.equal((await call('viewer'))[1].projects.filter(x=>x.kind==='template').length,1);assert.equal(c.prepare('SELECT count(*) n FROM warehouse_space_projects').get().n,2);});

test('Rooms are spatial labels, not additional storage; walls cannot overlap physical objects',()=>{
 const room=(id,x,y,w,h)=>({id,type:'room',name:id,x,y,w,h,z:0,levels:0,slots:0,used:0});
 const wall={id:'wall1',type:'wall',name:'Перегородка',x:0,y:2,w:5,h:.2,z:3,levels:0,slots:0,used:0};
 const rooms=Array.from({length:5},(_,i)=>room('room'+i,i*4.5,0,4.5,10));
 const s={...plan,objects:[...plan.objects,...rooms,wall]};assert.equal(validSpaceState(s),true);
 const sum=spaceSummary(s);assert.equal(sum.shelves,3);assert.equal(sum.partialRacks,1);assert.equal(sum.rooms.length,5);assert.equal(sum.rooms[0].shelves,3);assert.equal(sum.rooms[0].partialRacks,1);assert.equal(sum.rooms[0].freePallets,1);assert.equal(sum.rooms.slice(1).reduce((n,r)=>n+r.shelves,0),0);
 assert.equal(validSpaceState({...s,objects:[...s.objects,room('overlap',1,1,2,2)]}),false);
 assert.equal(validSpaceState({...s,objects:[...s.objects,{...wall,id:'blocked',x:0,y:.5}]}),false);
 assert.equal(validSpaceState({...s,objects:[...s.objects,{...wall,id:'tall',y:12,z:7}]}),false);
 assert.equal(validSpaceState({...s,objects:[...s.objects,room('outside',23,0,2,2)]}),false);
});

test('Shelves and explicit rack status are independent; pallet cannot be partial',()=>{
 const rack={...plan.objects[0],levels:5,slots:0,used:0,status:'partial'}; const s={...plan,objects:[rack,plan.objects[1]]};
 assert.equal(validSpaceState(s),true);assert.equal(spaceSummary(s).shelves,5);assert.equal(spaceSummary(s).partialRacks,1);assert.equal(spaceSummary({...s,objects:[{...rack,levels:1}]}).partialRacks,1);
 assert.equal(validSpaceState({...s,objects:[{...plan.objects[1],status:'partial'}]}),false);
 assert.equal(spaceSummary({...s,objects:[{...rack,status:'occupied'}]}).occupiedRacks,1);
});

test('Separate rack and row clearance settings are backward-compatible and validated',()=>{
 assert.equal(validSpaceState({...plan,gap:0,rowGap:90}),true);
 assert.equal(validSpaceState({...plan,gap:90}),true);
 for(const rowGap of [-1,Infinity,'90',50001,null])assert.equal(validSpaceState({...plan,rowGap}),false);
});

test('Explicit row orientation is optional for legacy plans and limited to racks',()=>{
 const rack={...plan.objects[0],rowAxis:'y'};assert.equal(validSpaceState({...plan,objects:[rack]}),true);
 assert.equal(validSpaceState({...plan,objects:[{...rack,rowAxis:'z'}]}),false);
 assert.equal(validSpaceState({...plan,objects:[{...plan.objects[1],rowAxis:'x'}]}),false);
});


test('Custom room contours: area, occupancy, adjacent shapes and invalid polygons',()=>{
 const room={id:'L',type:'room',name:'Г-образное',x:0,y:0,w:8,h:8,z:0,levels:0,slots:0,used:0,roomPoints:[[0,0],[1,0],[1,.5],[.5,.5],[.5,1],[0,1]]};
 const nested={...room,id:'R',name:'Соседнее',x:4,y:4,w:4,h:4,roomPoints:undefined};
 const inL={...plan.objects[0],x:0,y:5};const inR={...plan.objects[1],x:5,y:5};
 const s={...plan,objects:[room,nested,inL,inR]};assert.equal(validSpaceState(s),true);
 const summary=spaceSummary(s);assert.equal(summary.rooms[0].area,48);assert.equal(summary.rooms[1].area,16);assert.equal(summary.rooms[0].racks,1);assert.equal(summary.rooms[0].pallets,0);assert.equal(summary.rooms[1].pallets,1);
 assert.equal(validSpaceState({...s,objects:[room,{...nested,x:3},inL,inR]}),false);
 assert.equal(validSpaceState({...s,objects:[{...room,roomPoints:[[0,0],[1,1],[0,1],[1,0]]}]}),false);
 assert.equal(validSpaceState({...s,objects:[{...room,roomPoints:[[0,0],[2,0],[0,1]]}]}),false);
});
