import assert from 'node:assert/strict';
import {pbkdf2Sync,randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright-core';
import {WebSocket} from 'ws';

const origin=process.env.CACTUS_E2E_ORIGIN || 'http://127.0.0.1:8791';
assert.match(origin,/^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const state=await fetch(origin+'/api/health');
assert.equal(state.status,200,await state.text());
const p=randomBytes(24).toString('base64url'), key='e2e-'+randomUUID().slice(0,8);
const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Vladivostok',year:'numeric',month:'2-digit'}).format(new Date());
const labels=['Владелец QA','Сборщик QA','Оператор QA'];
const ids=labels.map((_,i)=>key+'-'+i);
const roles=['owner','picker','operator'];
const sql=ids.map((id,i)=>{
  const salt=randomBytes(18).toString('hex'), digest=pbkdf2Sync(p,salt,16000,32,'sha256').toString('hex');
  const permissions=i===0?'':
    `INSERT INTO permission_overrides VALUES ('acct-${id}','chat.use',1),('acct-${id}','quiz.use',1),('acct-${id}','tasks.write',1),('acct-${id}','events.read',1),('acct-${id}','documents.use',1);`;
  return `
INSERT INTO employees(id,display_name,warehouse,department,active,position_genitive) VALUES ('${id}','${labels[i]}','${key}','Учебный склад',1,'кладовщика');
INSERT INTO accounts(id,employee_id,email,username,role_key,active) VALUES ('acct-${id}','${id}','${id}@example.invalid','${id}','${roles[i]}',1);
INSERT INTO password_records VALUES ('acct-${id}','cl21-pbkdf2','${salt}',16000,'${digest}');
INSERT INTO salary_history(employee_id,month,cents) VALUES ('${id}','${month}',${120000+i*15000});
${permissions}`;
}).join('\n');
const scratch=mkdtempSync(join(tmpdir(),'v24-e2e-'));
try{
  const file=join(scratch,'seed.sql');writeFileSync(file,sql,{mode:0o600});
  const seed=spawnSync('./node_modules/.bin/wrangler',['d1','execute','DB','--local','--file',file],{encoding:'utf8'});
  assert.equal(seed.status,0,'Синтетические записи не загрузились в локальную D1.');
}finally{rmSync(scratch,{recursive:true,force:true});}

const httpOnly=process.argv.includes('--http');
const chatOnly=process.argv.includes('--chat-only');
const browserArgs=['--no-sandbox'];
const isolatedBrowsers=process.env.CACTUS_CHROMIUM_SINGLE_PROCESS==='on';
if(isolatedBrowsers)browserArgs.push('--disable-gpu','--disable-gpu-compositing',
  '--disable-software-rasterizer','--disable-dev-shm-usage','--ozone-platform=headless','--use-gl=disabled','--single-process','--no-zygote');
const browsers=[];
async function browserForSession(){
 if(!isolatedBrowsers&&browsers.length)return browsers[0];
 const browser=await chromium.launch({executablePath:process.env.CACTUS_CHROMIUM||'/usr/bin/chromium',args:browserArgs});
 browsers.push(browser);
 return browser;
}
const failures=[];
const outbound=new Set(), sockets=new Set();
try{
  async function session(i,width){
    if(httpOnly){
      const login=await fetch(origin+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({email:ids[i],password:p})});
      assert.equal(login.status,200,await login.text());
      const cookie=login.headers.get('set-cookie').split(';')[0];
      return {cookie,req:{
        get:url=>fetch(url,{headers:{cookie}}),
        post:(url,{data,headers={}})=>fetch(url,{method:'POST',headers:{origin,cookie,'content-type':data instanceof Uint8Array?'application/octet-stream':'application/json',...headers},body:data instanceof Uint8Array?data:JSON.stringify(data)})
      }};
    }

    const browser=await browserForSession();
    const ctx=await browser.newContext({viewport:{width,height:850},acceptDownloads:true,hasTouch:i===1});
    const tab=await ctx.newPage();
    tab.setDefaultTimeout(30000);
    tab.on('pageerror',err=>failures.push(err.message));
    tab.on('request',req=>{if(new URL(req.url()).origin!==origin)outbound.add(new URL(req.url()).origin);});
    await tab.goto(origin+'/preview');
    await tab.getByRole('heading',{name:'Вход в Линк'}).waitFor();
    await tab.getByLabel('Логин или почта').fill(ids[i]);
    await tab.getByLabel('Пароль',{exact:true}).fill(p);
    const [bootstrap]=await Promise.all([tab.waitForResponse(res=>new URL(res.url()).pathname==='/api/bootstrap'),tab.getByRole('button',{name:'Войти',exact:true}).click()]);
    assert.equal(bootstrap.status(),200);
    await tab.getByRole('heading',{name:'Главная',exact:true}).waitFor();
    await tab.evaluate(()=>{location.hash='revisions';});
    await tab.getByRole('heading',{name:'Ревизии',exact:true}).waitFor();
    return {tab,req:ctx.request};
  }
  const owner=await session(0,1440), a=await session(1,375), b=await session(2,320);

  function live(data,cookie,source=origin){
    const socket=new WebSocket(origin.replace(/^http/,'ws')+'/api/chat/live?'+new URLSearchParams(data),
      {headers:{cookie,origin:source}});
    sockets.add(socket);socket.once('close',()=>sockets.delete(socket));
    return socket;
  }
  function socketEvent(socket,name){
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Timed out waiting for '+name)),4000);
      socket.once(name,(...args)=>{clearTimeout(timer);resolve(args);});
      socket.once('error',error=>{clearTimeout(timer);reject(error);});
    });
  }
  function denied(socket){
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Expected WebSocket rejection')),4000);
      socket.once('error',error=>{clearTimeout(timer);resolve(error.message);});
    });
  }

  function verify(response,code=200){assert.equal(typeof response.status==='function'?response.status():response.status,code);return response.json();}
  async function post(w,path,data,code){return verify(await w.req.post(origin+'/api'+path,{data,headers:{origin}}),code);}
  async function get(w,path,code){return verify(await w.req.get(origin+'/api'+path),code);}
  async function upload(w,purpose,name,bytes){return verify(await w.req.post(origin+'/api/storage/upload?'+new URLSearchParams({purpose,name}),{data:Buffer.from(bytes),headers:{origin,'content-type':'application/octet-stream'}}),201);}
  async function responseBytes(response){return Buffer.from(httpOnly?await response.arrayBuffer():await response.body());}
  // These compound queries must also run under D1's five-term limit.
  const counters=await get(owner,'/notifications/badges');assert.ok(Number.isInteger(counters.unread));
  const inbox=await get(owner,'/notifications');assert.ok(Array.isArray(inbox.items));
  const diagnostics=await get(owner,'/admin/diagnostics');assert.equal(diagnostics.schema,'58');
  const self=await get(a,'/bootstrap');assert.deepEqual(self.hr.employees.map(row=>row.id),[ids[1]]);
  assert.equal(self.hr.salary[0].cents,135000);
  assert.equal((await get(owner,'/hr')).salary.filter(row=>ids.includes(row.employee_id)).length,3);
  if(!httpOnly){
  await a.tab.evaluate(()=>{location.hash='timesheet';});
  await a.tab.getByRole('heading',{name:'Табель',exact:true}).waitFor();
  assert.equal(await a.tab.getByText(labels[2],{exact:true}).count(),0);
  let body=Math.max(320,await b.tab.evaluate(()=>document.documentElement.scrollWidth));
  assert.equal(body,320);
  await a.tab.evaluate(()=>{location.hash='settings';});
  await a.tab.locator('#theme').selectOption('glass');
  await a.tab.locator('#accountToggle').click();
  await a.tab.locator('#menuLogout').click();
  await a.tab.getByRole('heading',{name:'Вход в Линк'}).waitFor();
  await a.tab.reload();
  await a.tab.getByRole('heading',{name:'Вход в Линк'}).waitFor();
  assert.equal(await a.tab.locator('html').getAttribute('data-theme'),'glass');
  if(process.env.CACTUS_E2E_SCREENSHOT)await a.tab.screenshot({path:process.env.CACTUS_E2E_SCREENSHOT,type:'jpeg'});
  if(!chatOnly){
    const later=owner.tab.getByRole('button',{name:'Позже',exact:true});
    if(await later.isVisible())await later.click();
    await owner.tab.getByRole('button',{name:'Создать ревизию'}).click();
    await owner.tab.locator('#newForm [name=title]').fill('Подготовка QA '+key);
    await owner.tab.locator('#newForm [type=submit]').click();
    await owner.tab.locator('#rvAddWarehouse').click();
    const warehouse=owner.tab.locator('dialog[open] form');
    await warehouse.locator('[name=name]').fill('Основной');
    await warehouse.locator('.primary').click();
    await owner.tab.locator('#rvPaste').click();
    const paste=owner.tab.locator('dialog.rv-paste-dialog');
    await paste.locator('textarea').fill('Входящий товар\tшт.\t-1');
    await paste.locator('.primary').click();
    await owner.tab.locator('#rvSaveStatus').filter({hasText:'Вставлено 1 строк'}).waitFor();
    assert.equal(await owner.tab.getByLabel('Номенклатура, строка 1',{exact:true}).inputValue(),'Входящий товар');
  }
  }
  if(!httpOnly&&chatOnly){
    await a.tab.getByLabel('Логин или почта').fill(ids[1]);await a.tab.getByLabel('Пароль',{exact:true}).fill(p);
    const [bootstrap]=await Promise.all([a.tab.waitForResponse(response=>new URL(response.url()).pathname==='/api/bootstrap'),a.tab.getByRole('button',{name:'Войти',exact:true}).click()]);
    assert.equal(bootstrap.status(),200);await a.tab.getByRole('heading',{name:'Главная',exact:true}).waitFor();
    const later=a.tab.getByRole('button',{name:'Позже',exact:true});if(await later.count())await later.click();
  }
  const {id}=await post(owner,'/revisions',{title:'QA '+key,warehouse:key,rows:[{section:1,sku:'QA',name:'Учебная позиция',expected:'100'}]},201);
  const base='/revisions/'+id;
  const content=await get(owner,base), section='/sections/'+content.sections[0].id;
  await post(owner,section+'/assign',{slot:'first',user:ids[1]});
  await post(owner,section+'/assign',{slot:'second',user:ids[2]});
  await post(owner,base+'/start',{});
  if(!httpOnly&&!chatOnly){
  await a.tab.getByLabel('Логин или почта').fill(ids[1]);await a.tab.getByLabel('Пароль',{exact:true}).fill(p);
  await a.tab.getByRole('button',{name:'Войти',exact:true}).click();
  await a.tab.getByRole('heading',{name:'Главная',exact:true}).waitFor();
  const begin=a.tab.getByRole('dialog').getByRole('button',{name:'Начать',exact:true});
  if(await begin.count())await begin.click();
  else{
    const later=a.tab.getByRole('button',{name:'Позже',exact:true});if(await later.count())await later.click();
    await a.tab.evaluate(sectionId=>{location.hash='s/'+sectionId;},content.sections[0].id);
  }
  await a.tab.getByRole('heading',{name:'Участок №1'}).waitFor();
  await a.tab.getByLabel('Количество: Учебная позиция').fill('43+76');
  await a.tab.locator('#status').filter({hasText:'Черновик сохранён'}).waitFor();
  await a.tab.getByRole('button',{name:'Калькулятор',exact:true}).click();
  await a.tab.keyboard.type('12+8');await a.tab.keyboard.press('Enter');
  assert.equal(await a.tab.locator('#calcResult').textContent(),'20');
  await a.tab.getByRole('button',{name:'Закрыть калькулятор'}).click();
  await a.tab.getByRole('button',{name:'Калькулятор',exact:true}).click();
  assert.equal(await a.tab.locator('#calcResult').textContent(),'20');
  await a.tab.getByRole('button',{name:'Закрыть калькулятор'}).click();
  await a.tab.reload();
  assert.equal(await a.tab.getByLabel('Количество: Учебная позиция').inputValue(),'119');
  a.tab.once('dialog',dialog=>dialog.accept());
  await a.tab.getByRole('button',{name:'Сдать ведомость',exact:true}).click();
  await a.tab.waitForURL(new RegExp('#revisionCabinet$'));
  }
  const submit=async (who,slot,amount)=>{
    const form=await get(who,section);
    return post(who,section+'/submit',{slot,version:form.version,counts:{[form.items[0].id]:amount},extras:[]});
  };
  if(httpOnly||chatOnly)await submit(a,'first','43+76');
  assert.equal((await submit(b,'second','100')).stage,'check');
  assert.equal((await submit(owner,'check','118')).stage,'arb');
  assert.equal((await submit(owner,'arb','117')).stage,'done');
  const report=await owner.req.get(origin+'/api'+base+'/report');
  assert.equal(typeof report.status==='function'?report.status():report.status,200);
  const bytes=Buffer.from(httpOnly?await report.arrayBuffer():await report.body());
  assert.equal(bytes.subarray(0,4).toString('hex'),'504b0304');
  const direct=httpOnly?live({peer:ids[1]},b.cookie):null;
  if(direct)await socketEvent(direct,'open');
  const ping=direct?socketEvent(direct,'message'):null;
  await post(a,'/chat',{peer:ids[2],message:'Сообщение QA',nonce:randomUUID()},201);
  if(ping){assert.equal(String((await ping)[0]),'refresh');direct.close();}
  assert.equal((await get(b,'/chat/thread?peer='+ids[1])).messages[0].body,'Сообщение QA');
  const group=(await post(owner,'/chat/groups',{title:'Группа QA',members:[ids[1],ids[2]]},201)).id;
  const groupPath='/chat/groups/'+group;
  const groupSocket=httpOnly?live({group},b.cookie):null;
  if(groupSocket)await socketEvent(groupSocket,'open');
  const groupSignal=groupSocket?socketEvent(groupSocket,'message'):null;
  if(httpOnly)assert.match(await denied(live({group},b.cookie,'https://example.invalid')),/403/);
  const pdfBytes=Buffer.from('%PDF-1.7\n%%EOF\n');
  const directFile=await post(a,'/chat',{peer:ids[2],nonce:randomUUID(),file:{name:'Личное.pdf',base64:pdfBytes.toString('base64')}},201);
  const personalDownload=await b.req.get(origin+'/api/chat/files/'+directFile.id);
  const personalBytes=Buffer.from(httpOnly?await personalDownload.arrayBuffer():await personalDownload.body());
  assert.deepEqual(personalBytes,pdfBytes);
  const attachment=(await post(a,groupPath+'/messages',{content:'Вложение QA',nonce:randomUUID(),
    file:{name:'Тест.pdf',base64:pdfBytes.toString('base64')}},201)).id;
  if(groupSignal)assert.equal(String((await groupSignal)[0]),'refresh');
  const downloaded=await b.req.get(origin+'/api'+groupPath+'/files/'+attachment);
  const binary=Buffer.from(httpOnly?await downloaded.arrayBuffer():await downloaded.body());
  assert.deepEqual(binary,pdfBytes);

  // Real static/R2 images, private custom packs, forwarding, archived history and avatars.
  const imageBytes=new Uint8Array(readFileSync('public/stickers/cactus-love.webp'));
  const builtInImage=await owner.req.get(origin+'/stickers/cactus-hello.webp');
  assert.equal(typeof builtInImage.status==='function'?builtInImage.status():builtInImage.status,200);
  assert.ok((await responseBytes(builtInImage)).length>1000);
  const initialCatalog=await get(a,'/chat/stickers');
  assert.equal(initialCatalog.packs[0].stickers.length,9);
  await post(a,'/chat',{peer:ids[2],message:'',sticker:'cactus:hello',nonce:randomUUID()},201);
  const pack=await post(a,'/chat/stickers/packs',{title:'Команда QA'},201);
  const stickerObject=await upload(a,'chat','team.webp',imageBytes);
  const custom=await post(a,'/chat/stickers/packs/'+pack.id+'/items',{objectId:stickerObject.id,label:'Вместе'},201);
  const privateBefore=await b.req.get(origin+'/api/chat/stickers/image/'+custom.id);
  assert.equal(typeof privateBefore.status==='function'?privateBefore.status():privateBefore.status,404);
  assert.deepEqual(await responseBytes(await a.req.get(origin+'/api/chat/stickers/image/'+custom.id)),Buffer.from(imageBytes));
  const stickerNonce=randomUUID(),stickerInput={peer:ids[2],message:'',sticker:custom.id,nonce:stickerNonce};
  const stickerMessage=await post(a,'/chat',stickerInput,201);
  assert.equal((await post(a,'/chat',stickerInput,201)).id,stickerMessage.id);
  assert.deepEqual(await responseBytes(await b.req.get(origin+'/api/chat/stickers/image/'+custom.id)),Buffer.from(imageBytes));
  const forwardedSticker=await post(a,'/chat/action',{peer:ids[2],id:stickerMessage.id,action:'forward',destination:{group},nonce:randomUUID()});
  assert.ok(forwardedSticker.id);
  const avatarObject=await upload(a,'avatar','colleague.webp',imageBytes);
  await post(a,'/profile/avatar',{objectId:avatarObject.id});
  assert.deepEqual(await responseBytes(await b.req.get(origin+'/api/chat/people/'+ids[1]+'/avatar')),Buffer.from(imageBytes));
  await post(a,'/chat/stickers/packs/'+pack.id+'/archive',{archived:true});
  await post(a,'/chat',{peer:ids[2],message:'',sticker:custom.id,nonce:randomUUID()},404);
  assert.deepEqual(await responseBytes(await b.req.get(origin+'/api/chat/stickers/image/'+custom.id)),Buffer.from(imageBytes));
  assert.ok(!(await get(a,'/chat/stickers')).packs.some(item=>item.id===pack.id));
  assert.ok((await get(b,'/chat/groups/'+group)).messages.some(message=>message.id===forwardedSticker.id&&message.sticker_id===custom.id));
  await post(b,'/chat',{peer:ids[1],message:'Ответ коллеге',nonce:randomUUID()},201);
  if(!httpOnly){
    await owner.tab.evaluate(peer=>{location.hash='messages/'+peer;},ids[1]);
    await owner.tab.locator('#chatStickers').click();
    const desktopChoice=owner.tab.locator('[data-send-sticker="cactus:like"] img');
    await desktopChoice.waitFor();
    await owner.tab.waitForFunction(()=>{const image=document.querySelector('[data-send-sticker="cactus:like"] img');return image?.complete&&image.naturalWidth===320;});
    await owner.tab.locator('#compose textarea').fill('Черновик рядом со стикером');
    await owner.tab.locator('[data-send-sticker="cactus:like"]').click();
    await owner.tab.locator('.chat-sticker-message img[src="/stickers/cactus-like.webp"]').waitFor();
    assert.equal(await owner.tab.locator('#compose textarea').inputValue(),'Черновик рядом со стикером');

    await a.tab.evaluate(peer=>{location.hash='messages/'+peer;},ids[2]);
    await a.tab.locator('.chat-sticker-message img[src="/stickers/cactus-hello.webp"]').waitFor();
    await a.tab.locator('.chat-sticker-message img[src="/api/chat/stickers/image/'+custom.id+'"]').waitFor();
    await a.tab.waitForFunction(id=>[...document.querySelectorAll('.chat-sticker-message img')].filter(image=>image.src.includes('/stickers/cactus-hello.webp')||image.src.includes(id)).every(image=>image.complete&&image.naturalWidth===320),custom.id);
    const incoming=a.tab.locator('[data-msg]').filter({hasText:'Ответ коллеге'}).last();
    await incoming.scrollIntoViewIfNeeded();
    const box=await incoming.boundingBox();assert.ok(box);
    const cdp=await a.tab.context().newCDPSession(a.tab),x=box.x+24,y=box.y+Math.min(28,box.height/2);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    for(const dx of [24,48,76,96])await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx,y:y+2}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await a.tab.locator('#quote').waitFor();assert.match(await a.tab.locator('#quote').textContent(),/Ответ коллеге/);
    await a.tab.locator('#chatEmoji').click();await a.tab.locator('#chatEmojiSearch').fill('Обнимаю');await a.tab.locator('[data-emoji="🤗"]').click();
    const mobileInput=a.tab.locator('#compose textarea');await mobileInput.press('End');await mobileInput.type(' Принято с телефона');
    const [mobileSent]=await Promise.all([a.tab.waitForResponse(response=>response.url().endsWith('/api/chat')&&response.request().method()==='POST'),mobileInput.press('Enter')]);
    assert.equal(mobileSent.status(),201);await a.tab.getByText('Отправлено',{exact:true}).waitFor();

    await b.tab.evaluate(peer=>{location.hash='messages/'+peer;},ids[1]);
    const recipientSticker=b.tab.locator('.chat-sticker-message img[src="/api/chat/stickers/image/'+custom.id+'"]');
    await recipientSticker.waitFor();await b.tab.waitForFunction(id=>{const image=document.querySelector('.chat-sticker-message img[src="/api/chat/stickers/image/'+id+'"]');return image?.complete&&image.naturalWidth===320;},custom.id);
    const recipientAvatar=b.tab.locator('.chat-head-avatar img[data-chat-avatar]');
    await recipientAvatar.waitFor();await b.tab.waitForFunction(()=>{const image=document.querySelector('.chat-head-avatar img[data-chat-avatar]');return image?.complete&&image.naturalWidth===320;});
    if(process.env.CACTUS_E2E_CHAT_SCREENSHOT){
      await owner.tab.screenshot({path:process.env.CACTUS_E2E_CHAT_SCREENSHOT+'-desktop.png'});
      await a.tab.screenshot({path:process.env.CACTUS_E2E_CHAT_SCREENSHOT+'-phone.png'});
      await b.tab.screenshot({path:process.env.CACTUS_E2E_CHAT_SCREENSHOT+'-recipient.png'});
    }
  }
  if(groupSocket){
    const removed=socketEvent(groupSocket,'message');
    await post(owner,groupPath+'/members',{operation:'remove',employeeId:ids[2]});
    assert.equal(String((await removed)[0]),'closed');
    groupSocket.close();
    assert.match(await denied(live({group},b.cookie)),/404/);
  }
  const task=await post(owner,'/tasks',{title:'Сверить отчёт',assigneeId:ids[1]},201);
  await post(a,'/tasks/'+task.id,{status:'Готово',result:'Сверено',version:1});
  assert.equal((await get(owner,'/tasks/'+task.id)).task.status,'Готово');
  const event=await post(owner,'/events',{title:'День ревизии',start:month+'-21',end:month+'-21',active:true});
  assert.ok((await get(a,'/events')).events.some(row=>row.id===event.id));
  if(process.env.CACTUS_E2E_DOCUMENTS==='on'){
    const forms=(await get(a,'/documents')).templates;
    assert.equal(forms.length,6);
    const testValues={'ДНЕЙ':'5','ОСНОВАНИЕ':'По согласованию','ПРИЧИНА':'По согласованию','МЕСЯЦ_АВАНСА':'ноябрь','СУММА':'14000','НОВАЯ_ДОЛЖНОСТЬ':'начальника смены'};
    for(const form of forms){
      const fields=Object.fromEntries(form.fields.map(field=>[field,testValues[field]??month+'-21']));
      const sent=await a.req.post(origin+'/api/documents/'+form.id+'/generate',{data:{format:'pdf',fields},headers:{origin}});
      assert.equal(typeof sent.status==='function'?sent.status():sent.status,200);
      const bytes=Buffer.from(httpOnly?await sent.arrayBuffer():await sent.body());
      assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
    }
  }

  assert.deepEqual(failures,[]);
  assert.deepEqual([...outbound],[]);
  console.log('Локальный Cloudflare Worker: вход в трёх сессиях, права на зарплату, ревизия → проверка → арбитраж → XLSX, личные и групповые сообщения, вложения, задачи и события.'+(httpOnly?' Проверены HTTP API и WebSocket, включая отзыв доступа к группе.':' Проверен Chromium на 320/375/1440 px, тема после выхода, внешних запросов нет.'));
}finally{for(const socket of sockets)socket.terminate();await Promise.allSettled(browsers.map(browser=>browser.close()));}
