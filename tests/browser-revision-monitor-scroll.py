"""Exercise the actual nativeMonitor view in Chromium with fixture API/live events."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os, base64, re, posixpath
root=Path(__file__).resolve().parents[1]/'public'
def code(name):
    s=(root/name).read_text()
    return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
source=code('views/revisions.mjs').replace('export function createRevisionsViews','function createRevisionsViews')+'\nwindow.createRevisionsViews=createRevisionsViews;'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    p=browser.new_page(viewport={'width':1000,'height':800});errors=[];p.on('pageerror',lambda e: errors.append(str(e)))
    p.set_content('<html><head><style>body{margin:0}#root{width:900px}*{box-sizing:border-box}</style></head><body><main id="root"></main></body></html>')
    p.add_style_tag(content=(root/'cactus-revision-workspace.css').read_text());p.add_script_tag(content=source,type='module');p.wait_for_function('typeof window.createRevisionsViews === "function"')
    p.evaluate('''async()=>{
      const NativeURL=window.URL;window.URL=class extends NativeURL{constructor(path,base){super(path,base==='about:blank'?'https://cactus.example/':base);}};
      window.calls=0;window.change=0;window.delay=0;window.lastQuery='';
      window.WebSocket=class{constructor(){window.live=this;}close(){}};
      function make(query=''){
        const params=new URLSearchParams(query), page=params.has('gridAfter')?1:0, diffs=params.has('gridDifferences');
        const rows=Array.from({length:diffs?120:500},(_,i)=>({section_id:'s'+Math.floor(i/40),item_key:'item'+(i+page*500),number:Math.floor(i/40)+1,line_number:i+1,name:'Товар '+i,variant:window.change&&i<20?'Очень длинное описание '.repeat(15):'Вариант',expected:5000,first_saved:true,first:window.change?7000:5000,stage:'count',warehouse:'Склад'}));
        return {state:'active',manages:false,name:'Ревизия',warehouse:'Склад',metrics:{},stages:{},rounds:[],groups:[],staff:[],worksheets:{rows:[],page:0,total:0},positionGrid:{rows,next:page?'':'cursor-2',differences:diffs}};
      }
      const $=id=>document.getElementById(id),root=$('root');
      const ctx={root,$,viewNo:1,esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),format:v=>String(v/1000),layout:html=>{root.innerHTML=html;},resultTable:()=>'',dateLabel:()=>'',durationLabel:()=>'',slots:{check:'Проверка',arb:'Арбитраж'},run:(b,f)=>f,api:async path=>{calls++;lastQuery=path.split('?')[1]||'';const response=make(lastQuery);await new Promise(r=>setTimeout(r,delay));return response;}};
      window.ctx=ctx;await createRevisionsViews(ctx).nativeMonitor(1,'r',false,make());
      window.sc=()=>document.querySelector('.rv-position-scroll');window.anchor=()=>{const s=sc(),edge=s.getBoundingClientRect().top+s.clientTop+s.querySelector('thead').getBoundingClientRect().height;const row=[...s.querySelectorAll('tbody tr')].find(r=>r.getBoundingClientRect().bottom>edge);return [row.dataset.position,row.getBoundingClientRect().top-edge,s.scrollLeft,s.scrollTop];};
    }''')
    p.evaluate('sc().scrollTo(250,3200);sc().focus({preventScroll:true});window.before=anchor();window.original=sc();')
    p.evaluate("live.onmessage({data:'refresh'})")
    p.wait_for_function("calls>=1 && document.querySelector('#rvMonitorSync').textContent.startsWith('Обновлено')")
    assert p.evaluate('sc()===original && anchor()[3]===before[3]'), 'unchanged live refresh must keep DOM and scroll'
    p.evaluate("change=1;delay=300;live.onmessage({data:'refresh'})")
    p.wait_for_function('calls>=2');p.evaluate('sc().scrollTo(300,4500);window.before=anchor()')
    p.wait_for_function("!document.querySelector('#rvMonitorRefresh').disabled && sc()!==original")
    a,b=p.evaluate('[before,anchor()]');assert a[0]==b[0] and abs(a[1]-b[1])<=2 and a[2]==b[2],(a,b)
    assert p.evaluate('sc()===document.activeElement')
    assert p.locator('.rv-grid-number').nth(1).inner_text()=='7'
    p.evaluate("delay=0;document.querySelector('#rvGridNext').click()")
    p.wait_for_function("sc().querySelector('tbody tr').dataset.position==='item500'");assert p.evaluate('sc().scrollTop===0 && sc().scrollLeft===0')
    p.evaluate("sc().scrollTop=1600;delay=300;change=2;document.querySelector('#rvMonitorRefresh').click();document.querySelector('#rvGridDifferences').click()")
    p.wait_for_function("lastQuery.includes('gridDifferences=1') && sc().querySelectorAll('tbody tr').length===120")
    assert p.evaluate('sc().scrollTop===0');assert not errors,errors
    p.evaluate('ctx.disconnectChat()');browser.close()
    print('PASS: unchanged live refresh, changed data and row heights, scroll during request, both axes, focus, pagination, filter during refresh')

