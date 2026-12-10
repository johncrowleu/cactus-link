"""Exercise the real view with mock API responses. Requires Chromium and Python Playwright."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import base64, json
root=Path(__file__).resolve().parents[1]
code=(root/'public/views/mini-games.mjs').read_text()
module='data:text/javascript;base64,'+base64.b64encode(code.encode()).decode()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1366,'height':768})
    page.on('dialog',lambda dialog:dialog.accept())
    page.set_content('<html data-theme="night"><body><div id="root"></div></body></html>')
    page.add_style_tag(content=(root/'public/cactus-bundle.css').read_text())
    page.evaluate('''async (module)=>{
      const {miniGamesView}=await import(module);
      const staff=Array.from({length:5},(_,i)=>({id:String(i),name:'Сотрудник '+i,department:'Склад'}));
      let games=[];window.requests=[];
      const api=async(path,input)=>{window.requests.push({path,input});if(input?.action==='create'){games=[{id:input.id,title:input.title,count:5,created_at:Date.now(),participating:true,canClose:true,participants:input.participants}];return {ok:true};}if(path.includes('?id='))return {recipient:'Сотрудник 3'};return {staff,games,canCreate:true};};
      await miniGamesView({api,layout:html=>document.getElementById('root').innerHTML=html,esc:s=>String(s??'').replace(/[&<>"']/g,'_'),alive:()=>true,error:e=>{throw e},user:{id:'0'}});
    }''',module)
    assert page.locator('#santaBuilder').is_hidden()
    page.locator('#santaNew').click()
    assert page.locator('input[name=participant]').nth(0).is_checked()
    assert page.locator('#santaDraw').is_disabled()
    for i in range(1,5):page.locator('input[name=participant]').nth(i).check()
    assert page.locator('#santaCount').inner_text()=='5 выбрано'
    page.locator('#santaSearch').fill('Сотрудник 3')
    assert page.locator('.santa-person:visible').count()==1
    assert page.locator('#santaCount').inner_text()=='5 выбрано'
    page.locator('#santaDraw').click()
    page.locator('[data-santa-reveal]').wait_for()
    assert page.locator('.santa-private').is_hidden()
    assert page.evaluate('requests.filter(r=>r.input?.action==="create").length')==1
    assert page.evaluate('requests.find(r=>r.input?.action==="create").input.participants.length')==5
    page.locator('[data-santa-reveal]').click()
    assert page.locator('.santa-private').inner_text()=='Твой получатель: Сотрудник 3'
    page.locator('[data-santa-reveal]').click()
    assert page.locator('.santa-private').is_hidden()
    assert page.locator('.santa-private').text_content()==''
    page.set_viewport_size({'width':390,'height':844})
    page.locator('#santaNew').click()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    browser.close()
print('Secret Santa browser: selection, self-participation, search, one draw, reveal/hide, mobile width OK')
