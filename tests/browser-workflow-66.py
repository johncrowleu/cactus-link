from pathlib import Path
import base64,re
from playwright.sync_api import sync_playwright
from openpyxl import Workbook
from tempfile import TemporaryDirectory
root=Path(__file__).resolve().parents[1]/'public'
with TemporaryDirectory() as temp, sync_playwright() as pw:
    book=Workbook(); ws=book.active;ws.append(['Вопрос','Тип','Баллы','Ответ 1','Ответ 2','Правильные ответы']);ws.append(['Импорт Excel','single',1,'Да','Нет',2]);xlsx=Path(temp)/'test.xlsx';book.save(xlsx)
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=browser.new_page(viewport={'width':1500,'height':920});errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_content('<html data-theme="deep-blue" data-graphics="hd" data-motion="on"><body class="signed-in"><main><div id="root"><div class="page"></div></div></main></body></html>');page.add_style_tag(content=(root/'cactus-bundle.css').read_text())
    uri=lambda code:'data:text/javascript;base64,'+base64.b64encode(code.encode()).decode()
    workbook=uri((root/'inventory-import.mjs').read_text());page.evaluate("async url=>{window.__inventory=await import(url)}",workbook)
    qmod=uri((root/'quiz-import.mjs').read_text().replace("import('/inventory-import.mjs')","Promise.resolve(window.__inventory)"));education=uri(re.sub(r'\.\./quiz-import\.mjs\?v=[0-9.]+',qmod,(root/'views/education.mjs').read_text()))
    page.evaluate('''()=>{document.querySelector('.page').innerHTML=`<section class="panel"><h2>Список сотрудников</h2><div class="directory-toolbar"><label class="lab">Поиск<input type="search" id="s"></label><label class="lab">Подразделение<div class="cl-select-wrap"><button class="cl-select-trigger" id="d">Все подразделения</button></div></label><label class="lab">Состояние<div class="cl-select-wrap"><button class="cl-select-trigger" id="t">Все сотрудники</button></div></label><output>Показано 7 из 7</output></div></section>`}''')
    for theme in ['deep-blue','glass','night','light']:
        page.evaluate('(theme)=>document.documentElement.dataset.theme=theme',theme)
        page.wait_for_timeout(600);boxes=[page.locator('#'+k).bounding_box() for k in ['s','d','t']];assert max(x['y'] for x in boxes)-min(x['y'] for x in boxes)<=1, (theme,boxes);assert max(x['height'] for x in boxes)-min(x['height'] for x in boxes)<=1, (theme,boxes)
    page.evaluate("document.documentElement.dataset.theme='deep-blue'")
    page.screenshot(path='/tmp/workflow66-directory.png');page.evaluate('''async module=>{const {createEducationViews}=await import(module);const root=document.querySelector('.page');const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const test={title:'Водитель',description:'',questions:[{title:'Старый вопрос',type:'single',points:1,options:['Да','Нет'],correct:[1]}]};const ctx={viewNo:1,root,esc,layout:html=>root.innerHTML=html,$:id=>document.getElementById(id),field:(l,s)=>`<label class="lab">${l}<input ${s}></label>`,view:async()=>{},run:(b,f)=>async e=>{e.preventDefault();await f(e);},api:async(path,d)=>{if(path==='/quizzes')return {assigned:[],tests:[{id:'q',title:'Водитель',questions:1,assigned:0,done:0}],staff:[{id:'e',name:'Сотрудник',department:'Склад',department_id:'a'}],manages:true};if(path==='/quizzes/q/manage'&&!d)return {id:'q',revision:'rev',test,results:[]};if(d){window.saved=d;return {ok:true};}throw Error(path);}};window.views=createEducationViews(ctx);await views.quizList(1);}''',education)
    page.get_by_role('button',name='Редактировать',exact=True).click();assert page.locator('[name=question]').input_value()=='Старый вопрос';assert page.locator('[data-answer-correct]').nth(1).is_checked()
    page.locator('#quizImport').set_input_files(str(xlsx));page.locator('#quizImportAdd').click();page.wait_for_function("document.querySelectorAll('.question-editor').length===2");assert page.locator('[name=question]').nth(1).input_value()=='Импорт Excel';assert page.locator('[data-answer-correct]').nth(3).is_checked()
    page.get_by_role('button',name='Сохранить тест',exact=True).click();page.wait_for_function('window.saved?.questions?.length===2');assert page.evaluate('saved.revision')=='rev';assert page.evaluate('saved.questions[1].correct[0]')==1
    page.set_viewport_size({'width':390,'height':844});page.evaluate('views.quizList(1)');assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1');page.screenshot(path='/tmp/workflow66-tests-mobile.png');assert not errors,errors;browser.close()
print('Chromium: aligned directory filters in 4 themes, quiz edit, real XLSX import, submit, mobile list OK (fixture/mock API).')
