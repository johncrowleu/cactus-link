from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=b.new_page(viewport={'width':1366,'height':768});errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 import base64
 def uri(s):return 'data:text/javascript;base64,'+base64.b64encode(s.encode()).decode()
 views=root/'public/views';code=(views/'cactus-play.mjs').read_text()
 for name in ['play-arcade.mjs','mini-games.mjs']:code=code.replace('./'+name,uri((views/name).read_text()))
 module=uri(code)
 page.set_content('<html data-theme="night"><body><div id="root"></div></body></html>');page.add_style_tag(content=(root/'public/cactus-bundle.css').read_text())
 page.evaluate('''async(module)=>{if(!crypto.randomUUID)crypto.randomUUID=()=> '10000000-0000-4000-8000-000000000001';const {cactusPlayView}=await import(module);let matches=[],current=null;const staff=Array.from({length:5},(_,i)=>({id:String(i),name:'Сотрудник '+i,department:'Склад'}));window.api=async(path,input)=>{if(path==='/mini-games')return{staff,games:[],canCreate:true};if(input?.action==='create'){current={id:input.id,kind:input.kind,status:'waiting',version:1,who:0,members:[staff[0],...input.participants.map(id=>staff.find(p=>p.id===id))],accepted:['0'],view:null,messages:[]};matches=[{...current,members:current.members.map(p=>p.id)}];return{ok:true}}if(input?.action==='move'){current.view.board[input.move.cell]='X';current.view.turn=1;current.version++;return{ok:true}}if(path.includes('?id='))return current;return{staff,matches,leaders:[]}};window.start=()=>{current.status='playing';current.version++;current.view={board:Array(9).fill(''),turn:0,done:false,winner:null}};await cactusPlayView({api:window.api,layout:html=>document.getElementById('root').innerHTML=html,esc:s=>String(s??'').replace(/[&<>"']/g,'_'),alive:()=>true,error:e=>{throw e},user:{id:'0'}})}''',module)
 assert page.locator('[data-play-kind]').count()==14
 page.locator('[data-play-kind=tic]').click();page.locator('input[name=playperson]').first.check();page.locator('#playInvite').click();page.get_by_text('Ожидание остальных участников.').wait_for();page.evaluate('start()');page.locator('[data-reload]').click();page.locator('.play-board.tic').wait_for();page.locator('[data-cell="0"]').click();page.wait_for_function("document.querySelector('[data-cell=\"0\"]').textContent==='X'")
 page.locator('[data-play-kind=mines]').click();assert page.locator('.mines button').count()==81;page.locator('.mines button').nth(40).click();assert page.locator('.mines .open').count()>0
 page.locator('[data-play-kind=typing]').click();phrase=page.locator('.play-phrase').inner_text();page.locator('#playTyped').fill(phrase);assert page.locator('#playTyped').is_disabled()
 page.locator('[data-play-kind=wheel]').click();page.locator('#playArea textarea').fill('Анна\nИван');page.locator('[data-spin]').click();assert page.locator('.play-result').inner_text() in ['Анна','Иван']
 page.locator('[data-play-kind=casino]').click();page.locator('[data-pick=red]').click();assert '·' in page.locator('#casinoResult').inner_text();page.locator('[data-casino=slots]').click();page.locator('[data-spin]').click();assert '·' in page.locator('#casinoResult').inner_text();page.locator('[data-casino=blackjack]').click();page.locator('[data-stand]').click();assert page.locator('[data-hit]').is_disabled()
 page.locator('[data-play-kind=tetris]').click();assert page.locator('.tetris i').count()==200;page.locator('[data-t=rotate]').click();page.locator('[data-restart]').click();page.locator('[data-play-kind=santa]').click();page.locator('#santaNew').wait_for();page.wait_for_timeout(800)
 page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1');assert not errors,errors
 b.close()
print('CACTUS PLAY browser: catalog, invite, tic move, five local games, casino three modes, Santa, mobile width and restart cleanup OK')
