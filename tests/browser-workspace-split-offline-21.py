"""Offline Chromium test of the actual split controller, tabs and CSS. Uses a
local srcdoc fixture rather than network navigation. Live view integration is
covered separately by browser-workspace-split-21.py on a connected computer."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import base64, json, os
root=Path(__file__).resolve().parents[1]/'public'
css=(root/'cactus-bundle.css').read_text()
model=(root/'workspace-browser.mjs').read_text().replace('export function','function')
controller=(root/'workspace-split.mjs').read_text().replace('export const','const').replace('export function','function')
html='''<!doctype html><html data-theme="night"><head><meta charset="utf-8"><style>'''+css+'''</style></head><body class="signed-in"><header><div id="workspaceTabsHost" class="workspace-tabs-host"></div><div class="container top">CACTUS LINK</div></header><main class="container"><div id="root"><div class="page"><h1>Ревизия</h1><label>Количество<input id="amount" value="3"></label><section class="panel" style="min-height:320px">Рабочая область</section></div></div></main></body></html>'''
code=model+'\n'+controller+'''
const store=memoryStorage();let c;const label=r=>r==='#messages'?'Чаты':r==='#profile'?'Профиль':'Ревизия';
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
const host=document.getElementById('workspaceTabsHost');
function draw(){host.innerHTML=b.markup(esc);b.bind(host);c?.render();}
const b=createWorkspaceBrowser({storage:store,label,onChange:draw,focusSplit:()=>c.focus(),requestClose:id=>c.requestClose(id),requestSplit:(id,side)=>c.request(id,side)});
c=createSplitController({model:b,renderTabs:draw,label,frameURL:()=> 'about:blank'});
b.start('test');b.restore('#messages');const chat=b.state.active;b.open('#revision');draw();window.fixture={b,c,chat,draw};
'''
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1500,'height':900},reduced_motion='reduce');page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.add_script_tag(content=code)
 # HTML5 drag events are delivered to the real controller; no remote navigation.
 page.evaluate('''()=>{const t=document.querySelector('[data-workspace-drag="'+fixture.chat+'"]'),target=document.querySelector('#root'),r=target.getBoundingClientRect(),dataTransfer=new DataTransfer();t.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer}));target.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer,clientX:r.right-40,clientY:r.top+100}));target.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer,clientX:r.right-40,clientY:r.top+100}));}''')
 pane=page.locator('.workspace-split-pane');pane.wait_for();page.evaluate('''()=>{const f=document.querySelector('.workspace-split-pane iframe');f.srcdoc='<input id="message" value="Черновик">';}''');frame=page.frame_locator('.workspace-split-pane iframe');frame.locator('#message').wait_for();frame.locator('#message').fill('Чат');page.locator('#amount').fill('8');assert frame.locator('#message').input_value()=='Чат'
 a=page.locator('#root').bounding_box();b=pane.bounding_box();assert a['x']+a['width']<=b['x']+2,(a,b);assert b['x']+b['width']<=1501,b
 page.locator('.workspace-split-size input').fill('57');assert page.evaluate('fixture.b.state.split.ratio')==57;assert frame.locator('#message').input_value()=='Чат'
 page.evaluate('''()=>document.querySelector('.workspace-split-pane iframe').contentWindow.cactusPaneCanClose=async()=>true''');page.locator('.workspace-split-head button').click();pane.wait_for(state='detached');assert page.locator('#amount').input_value()=='8';assert page.evaluate('fixture.b.state.tabs.length')==2
 assert not errors,errors;print('PASS: split controller drag/drop, separate DOM inputs, side-by-side geometry, resize, close',flush=True)
 page.close();browser.close()
