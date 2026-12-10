"""Actual SVG planner, independent gaps, placement, magnets, undo and persistence."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, os
root=Path(__file__).resolve().parents[1]
source=(root/'public/warehouse-space.html').read_text()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1500,'height':900}); errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_content('<iframe id="frame" style="width:98vw;height:95vh" sandbox="allow-scripts allow-same-origin allow-modals allow-downloads"></iframe>')
    page.evaluate('''()=>{window.saved=null;window.mock=async(url,opt)=>{const u=new URL(url),id=u.searchParams.get('id');let res;if(opt.method==='GET'){res=id?saved:{projects:saved?[saved]:[]}}else{const x=JSON.parse(opt.body);saved={...x,version:(saved?.version||0)+1,canEdit:true,canManage:true,updated_at:Date.now()};res=saved}return {ok:true,json:async()=>structuredClone(res)}}}''')
    html=source.replace('<!-- LINK_CONFIG -->','<script>window.CACTUS_SPACE_LINK='+json.dumps({'employee':'creator','origin':'https://example.test','theme':'night'})+';window.fetch=(...a)=>parent.mock(...a);if(!crypto.randomUUID)crypto.randomUUID=()=>Math.random().toString(36).slice(2);</script>')
    page.evaluate('s=>document.querySelector("#frame").srcdoc=s',html)
    page.on('dialog',lambda d:d.accept('Склад тест' if d.type=='prompt' else None))
    f=page.frame_locator('#frame');f.locator('#newWarehouse').click();f.locator('#roomSettings summary').click();f.locator('#rowGap').fill('90');f.locator('#rowGap').press('Tab')
    frame=page.locator('#frame').element_handle().content_frame()
    assert frame.evaluate('state.rowGap')==90 and frame.evaluate('state.gap')==0
    for i in range(10):f.locator('#tools button[data-kind=rack]').click()
    rows=frame.evaluate('state.objects.map(o=>[o.x,o.y,o.w,o.h])');assert len(rows)==10,rows
    assert all(abs(rows[i][0]-rows[i-1][0]-2.7)<1e-6 and rows[i][1]==0 for i in range(1,8)),rows
    assert abs(rows[8][1]-1.9)<1e-6 and abs(rows[9][0]-rows[8][0]-2.7)<1e-6,rows
    assert frame.evaluate('''()=>{const a={type:'rack',x:0,y:0,w:2.7,h:1};const v={type:'rack',x:0,y:0,w:1,h:2.7};return spacing(a,{...a,x:2.7})&&!spacing(a,{...a,y:1.89})&&spacing(a,{...a,y:1.9})&&spacing(v,{...v,y:2.7})&&!spacing(v,{...v,x:1.89})&&spacing(v,{...v,x:1.9})&&!spacing(a,{...a,x:2.69})}''')
    # Magnet test with an off-grid gap. One moving rack is snapped to the exact row clearance.
    result=frame.evaluate('''()=>{const a=state.objects[0];state.objects=[a,{...a,id:'moving',x:0,y:4}];state.rowGap=93;state.snap=.1;const o=state.objects[1];drag={group:[{...o}],start:{x:0,y:0},last:[0,0],alt:false};groupMove({x:0,y:-2.06},true);drag=null;return o.y}''')
    assert abs(result-1.93)<1e-6,result
    frame.evaluate('''()=>{state.rowGap=90;state.objects=[];history=[];redoStack=[];render();save()}''')
    f.locator('#tools button[data-kind=rack]').click(); f.locator('#tools button[data-kind=rack]').click(); f.locator('#cloudSave').click();page.wait_for_timeout(200)
    assert page.evaluate('saved.state.rowGap')==90
    f.locator('#rowGap').fill('120');f.locator('#rowGap').press('Tab');assert frame.evaluate('state.rowGap')==120
    f.locator('#undo').click();assert frame.evaluate('state.rowGap')==90
    f.locator('#redo').click();assert frame.evaluate('state.rowGap')==120
    f.locator('#cloudSave').click();page.wait_for_timeout(200);assert page.evaluate('saved.state.rowGap')==120
    # Explicit orientation on a square rack survives resizing and rotation.
    frame.evaluate("""()=>{state.objects=[{id:'square',type:'rack',name:'Квадратный',x:0,y:0,w:1,h:1,z:2,levels:4,slots:0,used:0,status:'free',rowAxis:'x'}];state.rowGap=90;state.gap=0;selected='square';multi=new Set(['square']);render()}""")
    assert frame.evaluate("rackAxis(state.objects[0])")=='x'
    frame.evaluate('rotate()');assert frame.evaluate("rackAxis(state.objects[0])")=='y'
    assert frame.evaluate('()=>{let a=state.objects[0];return spacing(a,{...a,y:1})&&!spacing(a,{...a,x:1.89})&&spacing(a,{...a,x:1.9})}')
    f.locator('#tools button[data-kind=rack]').click()
    assert frame.evaluate('state.objects[1].rowAxis')=='y'
    assert frame.evaluate('state.objects[1].h>state.objects[1].w')
    frame.evaluate("""()=>{state.objects=[{...state.objects[0],x:0,y:0,rowAxis:'y'},{...state.objects[0],id:'next',x:1.9,y:0,rowAxis:'y'}];selected='square';multi=new Set(['square']);render();save()}""")
    assert f.locator('.row-clearance-guide').text_content()=='90 см'
    f.locator('#cloudSave').click();page.wait_for_timeout(200);assert page.evaluate('saved.state.objects[0].rowAxis')=='y'
    assert not errors,errors
    browser.close();print('PASS: tight row placement, exact 90/93 cm, rotated racks, overlap protection, undo/redo, persistence')
