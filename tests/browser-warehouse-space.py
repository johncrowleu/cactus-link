"""Offline Chromium test of the actual constructor with simulated server storage."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, os
source=(Path(__file__).resolve().parents[1]/'public/warehouse-space.html').read_text()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1500,'height':900}); page.set_default_timeout(5000); errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_content('<iframe id="frame" style="width:98vw;height:95vh" sandbox="allow-scripts allow-same-origin allow-modals allow-downloads"></iframe>')
    page.evaluate('''()=>{window.projects={};window.actor='creator';window.mock=async(url,opt)=>{const u=new URL(url),id=u.searchParams.get('id');const meta=p=>({...p,canEdit:p.owner_id===actor||p.editors.includes(actor),canManage:p.owner_id===actor,summary:{capacity:6,free:6,pallets:0,freePallets:0}});let res;if(opt.method==='GET'){res=id?{...meta(projects[id]),employees:[{id:'creator',name:'Создатель'},{id:'viewer',name:'Закупки'}]}:{projects:Object.values(projects).map(meta)}}else{const x=JSON.parse(opt.body);let p=projects[x.id];if(x.action==='editors'){p.editors=x.editors;p.version++}else if(p){p.state=x.state;p.title=x.title;p.version++}else{p=projects[x.id]={...x,owner_id:actor,editors:[],version:1,updated_at:Date.now()}}res=meta(p)}return {ok:true,json:async()=>structuredClone(res)}}}''')
    def mount(actor):
        page.evaluate('a=>window.actor=a',actor)
        html=source.replace('<!-- LINK_CONFIG -->','<script>window.CACTUS_SPACE_LINK='+json.dumps({'employee':actor,'origin':'https://example.test','theme':'night'})+';window.fetch=(...a)=>parent.mock(...a);if(!crypto.randomUUID)crypto.randomUUID=()=>Math.random().toString(36).slice(2);</script>')
        page.evaluate('s=>document.querySelector("#frame").srcdoc=s',html)
        return page.frame_locator('#frame')
    page.on('dialog',lambda d:d.accept('Склад тест' if d.type=='prompt' else None))
    def more(f, id):
        f.locator('#spaceMore').click()
        f.locator('#'+id).click()
    def occupancy(f, value):
        trigger=f.locator('.selection-bar [role=combobox]')
        trigger.click()
        options=f.locator('.cl-select-options:popover-open [role=option]')
        assert options.count()==3,options.all_text_contents()
        assert options.all_text_contents()[::2]==['Свободно','Занято']
        assert options.all_text_contents()[1].startswith('Частично занято')
        options.filter(has_text=__import__('re').compile({'free':'^Свободно$','partial':'^Частично занято','occupied':'^Занято$'}[value])).click()
        f.locator('#bulkApply').click()
    page.evaluate("document.documentElement.dataset.graphics='hd';document.documentElement.dataset.motion='on'")
    f=mount('creator');f.locator('#newWarehouse').wait_for();assert f.locator('html').get_attribute('data-link-hd')=='true';assert f.locator('html').get_attribute('data-link-motion')=='true'
    page.evaluate("document.documentElement.dataset.motion='off'");page.wait_for_timeout(100);assert f.locator('html').get_attribute('data-link-motion')=='false'
    page.evaluate("document.documentElement.dataset.graphics='standard'");page.wait_for_timeout(100);assert f.locator('html').get_attribute('data-link-hd')=='false'
    f.locator('#newWarehouse').click();f.locator('#tools button').first.click();f.locator('#plan [data-id]').first.wait_for();f.locator('#cloudSave').click();page.wait_for_timeout(200)
    get=lambda:page.evaluate('Object.values(projects)[0].state.objects')
    assert len(get())==1
    f.locator('#plan').click(position={'x':300,'y':200});page.keyboard.press('Control+z');page.wait_for_timeout(900);assert len(get())==0
    page.keyboard.press('Control+y');page.wait_for_timeout(900);assert len(get())==1
    f.locator('#plan [data-id]').first.click();occupancy(f,'occupied');page.wait_for_timeout(900);assert get()[0]['status']=='occupied'
    assert 'Количество полок' in f.locator('#props').inner_text();assert 'палетомест' not in f.locator('#props').inner_text();
    shelf=f.locator('#props label',has_text='Количество полок').locator('input');shelf.fill('5');shelf.press('Enter');f.locator('#cloudSave').click();page.wait_for_timeout(200);assert get()[0]['levels']==5 and get()[0]['status']=='occupied';
    occupancy(f,'partial');page.wait_for_timeout(900);assert get()[0]['levels']==5 and get()[0]['status']=='partial';
    more(f,'saveTemplate');page.wait_for_timeout(200);assert page.evaluate('Object.values(projects).length')==2
    assert page.evaluate('Object.values(projects).find(p=>p.kind==="template").state.objects[0].status')=='free'
    more(f,'editors');f.locator('#editorList input[value=viewer]').check();f.locator('#applyEditors').click();page.wait_for_timeout(200);assert page.evaluate('Object.values(projects)[0].editors.includes("viewer")')
    f=mount('viewer');f.locator('#templateList button').first.click();f.locator('#plan [data-id]').first.wait_for();assert f.locator('#tools button').first.is_disabled();assert f.locator('#undo').is_disabled();f.locator('#plan [data-id]').first.click();assert f.locator('#bulkStatus').is_disabled();assert f.locator('#props select').count()==0;assert not errors,errors
    # Fixture of 100 non-overlapping racks, one pallet and a non-storage aisle.
    page.evaluate("""()=>{let p=Object.values(projects)[0];p.state.objects=Array.from({length:100},(_,i)=>({id:'r'+i,type:'rack',name:'Стеллаж '+i,x:(i%10)*2.2,y:Math.floor(i/10)*1.3,w:2,h:1,z:4,levels:3,slots:2,used:i%3}));p.state.objects.push({id:'p',type:'pallet',name:'Палета',x:22,y:0,w:1,h:1,z:1,levels:1,slots:1,used:0,status:'free'},{id:'a',type:'aisle',name:'Проход',x:0,y:14,w:20,h:1,z:0,levels:0,slots:0,used:0});p.version++}""")
    f=mount('creator');f.locator('#warehouseList button').first.click();f.locator('#plan [data-id]').first.wait_for();before=get();assert len(before)==102;before=[dict(o,status=('free' if o['used']==0 else 'partial'),slots=0,used=0,rowAxis=('x' if o['w']>=o['h'] else 'y')) if o['type']=='rack' else o for o in before]
    rack=f.locator('#plan [data-id=r0] rect').first;fill=rack.get_attribute('fill');assert rack.get_attribute('stroke')=='#23d18b'
    assert f.locator('#plan [data-id=r1] rect').first.get_attribute('stroke')=='#ffb52e'
    f.locator('#selectAll').click();assert '102' in f.locator('#bulkCount').inner_text();occupancy(f,'occupied');page.wait_for_timeout(900)
    assert all(o['status']=='occupied' for o in get() if o['type']=='rack');assert get()[-2]['status']=='occupied';assert get()[-1]==before[-1]
    assert rack.get_attribute('fill')==fill and rack.get_attribute('stroke')=='#ff536b'
    assert f.locator('#plan [data-id=r0] .selected-box').count()==1
    page.screenshot(path='/tmp/cactus30-editor.png')
    f.locator('#plan').focus();page.keyboard.press('Control+z');page.wait_for_timeout(900);assert get()==before
    page.keyboard.press('Control+y');page.wait_for_timeout(900);assert all(o['status']=='occupied' for o in get() if o['type']=='rack')
    f.locator('#selectAll').click();occupancy(f,'partial');page.wait_for_timeout(900);assert all(o['status']=='partial' for o in get() if o['type']=='rack');assert get()[-2]['status']=='occupied';
    f.locator('#selectAll').click();occupancy(f,'free');page.wait_for_timeout(900);assert all(o['status']=='free' for o in get() if o['type']=='rack');assert get()[-2]['status']=='free'
    f.locator('#clearSelection').click();f.locator('#iso').click();plan=f.locator('#plan');b=plan.bounding_box();x=b['x']+b['width']/2;y=b['y']+b['height']/2
    points=plan.locator('polygon[data-id]').first.get_attribute('points');saved=get();page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+180,y+40,steps=6);page.mouse.up();assert plan.locator('polygon[data-id]').first.get_attribute('points')!=points
    vb=plan.get_attribute('viewBox');page.mouse.move(x,y);page.mouse.wheel(0,-300);page.wait_for_timeout(150);assert plan.get_attribute('viewBox')!=vb
    vb=plan.get_attribute('viewBox');page.mouse.move(x,y);page.mouse.down(button='right');page.mouse.move(x+50,y+30,steps=4);page.mouse.up(button='right');assert plan.get_attribute('viewBox')!=vb
    # Hand is a camera tool, not a 2D switch. Keep pose/zoom, then translate only.
    vb=plan.get_attribute('viewBox');pose=plan.locator('polygon[data-id]').first.get_attribute('points');f.locator('#panMode').click()
    assert f.locator('body').get_attribute('data-mode')=='iso' and plan.get_attribute('viewBox')==vb
    assert plan.locator('polygon[data-id]').first.get_attribute('points')==pose
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+55,y+25,steps=4);page.mouse.up()
    assert plan.get_attribute('viewBox')!=vb and plan.locator('polygon[data-id]').first.get_attribute('points')==pose
    f.locator('#panMode').click();assert f.locator('body').get_attribute('data-mode')=='iso'
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+55,y+25,steps=4);page.mouse.up()
    assert plan.locator('polygon[data-id]').first.get_attribute('points')!=pose and get()==saved
    f.locator('#cameraReset').click();assert plan.locator('polygon[data-id]').first.get_attribute('points')==points;assert get()==saved
    f.locator('#view').click();assert not errors,errors
    f=mount('viewer');f.locator('#templateList button').first.click();f.locator('#selectAll').click();assert f.locator('#bulkStatus').is_disabled();assert f.locator('#bulkApply').is_disabled();assert not errors,errors
    # New warehouse: five independently named rooms, wall, room statistics, shape preset and undo.
    f=mount('creator');f.locator('#newWarehouse').click();f.locator('#tools button',has_text='Помещение').wait_for()
    for i in range(5): f.locator('#tools button',has_text='Помещение').click()
    f.locator('#cloudSave').click();page.wait_for_timeout(150)
    get_new=lambda:page.evaluate('Object.values(projects).at(-1).state')
    assert len([o for o in get_new()['objects'] if o['type']=='room'])==5
    assert f.locator('#roomList button').count()==5
    assert '384' in f.locator('#stats').inner_text() # rooms do not reduce floor area
    f.locator('#tools button',has_text='Стена / перегородка').click();f.locator('#cloudSave').click();page.wait_for_timeout(150)
    assert any(o['type']=='wall' for o in get_new()['objects'])
    assert '0,45' in f.locator('#stats').inner_text() # only wall footprint occupied
    f.locator('#roomList button').first.click();f.locator('#props input[type=text]').fill('Зона закупок');f.locator('#props input[type=text]').press('Enter');f.locator('#cloudSave').click();page.wait_for_timeout(150)
    assert get_new()['objects'][0]['name']=='Зона закупок'
    # Select a room by its list entry and edit its shape/name/dimensions in one transaction.
    old_room=get_new()['objects'][0]
    f.locator('#editRoomShape').click();d=f.locator('#roomShapeDialog');assert d.is_visible()
    d.locator('#roomShapeName').fill('Зал сложной формы');d.locator('#roomShapeW').fill('4');d.locator('#roomShapeH').fill('3');d.locator('#roomShapeH').press('Tab')
    d.locator('#roomShapePreset').select_option('l',force=True);assert d.locator('[data-room-vertex]').count()==6
    d.locator('#roomShapeApply').click();assert not d.is_visible();f.locator('#cloudSave').click();page.wait_for_timeout(200)
    room=get_new()['objects'][0];assert room['name']=='Зал сложной формы' and room['w']==4 and room['h']==3 and len(room['roomPoints'])==6,room
    assert '8,7' in f.locator('#roomList button').first.inner_text(),f.locator('#roomList button').first.inner_text()
    assert f.locator('#plan g.room-outline polygon').first.get_attribute('points').count(' ')==5
    f.locator('#plan').focus();page.keyboard.press('Control+z');page.wait_for_timeout(900);assert get_new()['objects'][0]==old_room
    page.keyboard.press('Control+y');page.wait_for_timeout(900);assert get_new()['objects'][0]==room
    f.locator('#roomList button').first.click();f.locator('#editRoomShape').click();d.locator('#roomShapePoints').fill('0; 0\n4; 3\n0; 3\n4; 0');d.locator('#roomShapeApply').click();assert d.is_visible() and d.locator('#roomShapeError').inner_text();d.locator('#roomShapeClose').click();assert get_new()['objects'][0]==room
    f.locator('#iso').click();assert f.locator('#plan polygon.room-outline').count()==5
    assert f.locator('#plan polygon[data-id]').count()>5
    f.locator('#view').click();more(f,'reset');more(f,'walls');f.locator('#steppedShape').click();f.locator('#walls').click();f.locator('#cloudSave').click();page.wait_for_timeout(150)
    assert get_new()['shape']=='custom' and len(get_new()['points'])==7
    f.locator('#plan').focus();page.keyboard.press('Control+z');page.wait_for_timeout(900);assert get_new()['shape']=='rect'
    page.keyboard.press('Control+y');page.wait_for_timeout(900);assert get_new()['shape']=='custom'
    assert not errors,errors
    browser.close();print('Chromium: base workflow, 100 racks + pallet + aisle, bulk occupancy undo/redo, 3D orbit/pan/zoom/reset, read-only OK')
