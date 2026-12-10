from pathlib import Path
from playwright.sync_api import sync_playwright
import re, json, base64
from functools import lru_cache
root=Path(__file__).resolve().parents[1]/'public'
@lru_cache(None)
def uri(path):
 source=path.read_text();source=re.sub(r"(['\"])(\.\.?/[^'\"]+\.mjs)(?:\?[^'\"]+)?\1",lambda m:repr(uri((path.parent/m.group(2)).resolve())),source)
 return 'data:text/javascript;base64,'+base64.b64encode(source.encode()).decode()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage']);page=b.new_page(viewport={'width':1366,'height':1000});errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 page.set_content('<html data-theme="night" data-graphics="hd" data-motion="on"><body style="padding:16px"><section id="playArea" class="panel section"></section></body></html>');page.add_style_tag(content=(root/'cactus-bundle.css').read_text())
 page.evaluate('''async url=>{let store=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)}});localStorage.setItem('cactus-play-audio','{"enabled":false}');const {arcade}=await import(url);window.stop=arcade(document.querySelector('#playArea'),'casino',{esc:String,user:{id:'a'},alive:()=>true});}''',uri(root/'views/play-arcade.mjs'))

 def edit_wheel(rows):
  while page.locator('[data-wheel-row]').count()>len(rows):page.locator('[data-remove-sector]').last.click()
  while page.locator('[data-wheel-row]').count()<len(rows):page.locator('[data-add-sector]').click()
  for i,(label,weight) in enumerate(rows):
   page.locator('[data-sector-label]').nth(i).fill(label);page.locator('[data-sector-weight]').nth(i).fill(str(weight))
 edit_wheel([('A',1),('B',99)]);page.locator('[data-apply-wheel]').click();page.locator('[data-spin-wheel]').click();page.wait_for_timeout(350);assert page.locator('[data-spin-wheel]').is_disabled();first=page.locator('.casino-disc').evaluate('e=>e.style.transform');page.wait_for_timeout(300);assert first!=page.locator('.casino-disc').evaluate('e=>e.style.transform');page.locator('.landed').wait_for(timeout=6500);idx=int(page.locator('.landed').get_attribute('data-sector'));angle=float(re.search(r'rotate\(([-.\d]+)deg',page.locator('.casino-disc').evaluate('e=>e.style.transform')).group(1));assert abs((360-angle%360)%360-[1.8,181.8][idx])<.001
 edit_wheel([('Кофе',20),('Пицца',20),('Кактус',20),('Сюрприз',20),('Выходной час',20)]);page.locator('[data-apply-wheel]').click();page.screenshot(path='/mnt/data/casino51-wheel.png')
 page.locator('[data-casino=slots]').click();page.locator('[data-spin]').click();page.wait_for_timeout(400);assert page.locator('[data-spin]').is_disabled();before=page.locator('.casino-slot-strip').last.evaluate('e=>e.style.transform');page.wait_for_timeout(350);assert before!=page.locator('.casino-slot-strip').last.evaluate('e=>e.style.transform');page.wait_for_function("document.querySelector('.casino-slot-strip').style.transform==='translateY(0%)' && document.querySelectorAll('.casino-slot-strip')[4].style.transform!=='translateY(0%)'",timeout=5000);page.wait_for_function("!document.querySelector('[data-spin]').disabled",timeout=5000);assert page.locator('.casino-slot-cell').count()==15;page.screenshot(path='/mnt/data/casino51-slots.png')
 page.locator('[data-casino=blackjack]').click();page.wait_for_function("!document.querySelector('[data-new]').disabled",timeout=5000);assert page.locator('.casino-card').count()>=4;page.screenshot(path='/mnt/data/casino51-blackjack.png')
 if page.locator('[data-stand]').is_enabled():page.locator('[data-stand]').click();page.wait_for_function("!document.querySelector('[data-new]').disabled",timeout=8000)
 assert page.locator('[data-hit]').is_disabled();assert page.locator('#casinoResult').inner_text() in ['Победа','Поражение','Ничья','Перебор']
 page.set_viewport_size({'width':390,'height':844});page.locator('[data-casino=slots]').click();page.locator('[data-slot-cols-up]').click();page.locator('[data-slot-cols-up]').click();page.locator('[data-slot-rows-up]').click();page.locator('[data-slot-rows-up]').click();assert page.locator('.casino-slot-cell').count()==35;assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1');page.screenshot(path='/mnt/data/casino51-mobile.png');page.evaluate("document.documentElement.dataset.motion='off'");page.locator('[data-spin]').click();page.wait_for_function("!document.querySelector('[data-spin]').disabled");assert page.locator('.casino-slot-cell').count()==35
 page.evaluate('stop()');page.set_viewport_size({'width':1366,'height':1000});page.evaluate('''async url=>{const {pokerTable}=await import(url);document.querySelector('#playArea').innerHTML=pokerTable({count:1,hand:[0,14,24,39,51],ready:false,done:false},['Я','Александр','Мария','Иван','Сергей','Анна'],0)}''',uri(root/'views/casino-table.mjs'));assert page.locator('.casino-seat').evaluate_all('(seats)=>seats.every(s=>s.querySelector(".casino-mini-hand").scrollWidth<=s.querySelector(".casino-mini-hand").clientWidth+1)');page.screenshot(path='/mnt/data/casino51-poker.png');page.locator('[data-discard="1"]').check();assert page.locator('.casino-card-select:has(input:checked)').count()==1
 page.evaluate('''async url=>{const {diceTable}=await import(url);document.querySelector('#playArea').innerHTML=diceTable({count:2,roll:[6,5],rolls:[[6,5],[2,4]],winner:0,done:true},['Я','Александр'],0)}''',uri(root/'views/casino-table.mjs'));assert page.locator('.casino-die .pip').count()==11;page.screenshot(path='/mnt/data/casino51-dice.png');assert not errors,errors;b.close()
print('Casino UI: wheel lands on weighted sector, reels animate and stop independently, blackjack, mobile 7x5, reduced motion, poker cards, dice faces OK')
