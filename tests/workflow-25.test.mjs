import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';

test('Grouped attendance is all-or-nothing on stale versions, existing marks, locks and out-of-scope staff',async t=>{
  const child=spawn(process.execPath,['tests/launch-http-fixture.mjs'],{stdio:['ignore','pipe','inherit']});
  t.after(()=>child.kill());
  const rl=createInterface({input:child.stdout});
  const {origin,password}=JSON.parse((await once(rl,'line'))[0]);rl.close();
  async function call(path,{cookie,data,status=200}={}){
    const r=await fetch(origin+'/api'+path,{method:data?'POST':'GET',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},...(data?{body:JSON.stringify(data)}:{})});
    const body=await r.json();assert.equal(r.status,status,path+' '+JSON.stringify(body));
    return path==='/login'?r.headers.get('set-cookie').split(';')[0]:body;
  }
  const owner=await call('/login',{data:{email:'owner',password}}),picker=await call('/login',{data:{email:'picker',password}});
  const month='2026-09',id='demo-v24-picker';
  const row=(date,version=0)=>({id,day:month+'-'+date,mark:'',minutes:480,version});
  const fill=(rows,status=200,cookie=owner)=>call('/plus/time',{cookie,status,data:{month,rows,fillEmpty:true}});
  const day1=row('01'),day2=row('02');
  await fill([day1],403,picker);
  assert.equal((await fill([day1,day2])).count,2);
  await fill([row('03'),day2],409);
  const entries=async()=>(await call('/hr?month='+month,{cookie:owner})).time;
  assert.equal((await entries()).some(r=>r.day===month+'-03'),false);
  await call('/plus/time',{cookie:owner,data:{month,rows:[{...row('02',1),remove:true}]}});
  await fill([day2,row('03')],409);
  await fill([row('02',2),row('03')]);
  await call('/hr/lock',{cookie:owner,data:{month,locked:true}});
  await fill([row('04')],409);
  assert.deepEqual((await entries()).map(r=>r.day).sort(),['01','02','03'].map(d=>month+'-'+d));
  const config={mode:'fixed',base:30000,metrics:[{name:'Сборка',mode:'unit',bonus:5}]};
  const example={month,config,minutes:0,actual:[20]};
  const trial=await call('/plus/motivation-example',{cookie:owner,data:example});
  assert.equal(trial.gross,3010000);
  await call('/plus/motivation-example',{cookie:picker,data:example,status:403});
  const payroll=await call('/plus/payroll?month='+month,{cookie:owner});
  assert.equal(payroll.calculations.length,0);assert.equal(payroll.motivations.length,0);
});
