"""Real revision view and styles, deterministic API double for browser geometry."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import base64,re,posixpath
root=Path(__file__).resolve().parents[1]/'public'
def code(name):
 s=(root/name).read_text()
 return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
source=code('views/revisions.mjs').replace('export function createRevisionsViews','function createRevisionsViews')+'\nwindow.createRevisionsViews=createRevisionsViews;'
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for w,theme in [(375,'night'),(768,'mint'),(1024,'ocean'),(1440,'dusk'),(1440,'glass')]:
  p=browser.new_page(viewport={'width':w,'height':900});p.set_content(f'<html data-theme="{theme}"><body><div class="page" id="root"></div></body></html>');p.add_style_tag(content=(root/'cactus-bundle.css').read_text());p.add_script_tag(content=source,type='module');p.wait_for_function('typeof window.createRevisionsViews === "function"')
  p.evaluate('''async()=>{const rid='22222222-2222-4222-8222-222222222222',esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),root=document.querySelector('#root');window.paused=false;window.calls=[];const timing=()=>({started:'2026-12-01T10:00:00Z',pausedAt:paused?'2026-12-01T10:30:00Z':null,breakMs:0,workMs:1800000,breaks:+paused});const crews=[{id:'a',name:'Длинное имя первого сотрудника',number:7,role:'counter',first:{assigned:1,submitted:0}},{id:'b',name:'Второй сотрудник',number:11,role:'counter',second:{assigned:1,submitted:0}},{id:'c',name:'Контролёр',number:2,role:'checker'}];const data=()=>({name:'Ревизия',warehouse:'Склад',state:'active',prep:true,timing:timing(),crews,total:1,rows:[{id:'sheet1',number:1,slot:'first',employee:'a',group_name:'Основной',canAssign:false}],eligible:[],reviewers:[]});const app={root,viewNo:1,esc,$:id=>document.getElementById(id),slots:{first:'Бригада 1',second:'Бригада 2',check:'Проверка',arb:'Арбитраж'},layout:html=>root.innerHTML=html,api:async(path,body)=>{calls.push(path);if(path.endsWith('/pause')&&body){paused=true;return timing()}if(path.endsWith('/resume')&&body){paused=false;return timing()}return data()},run:(b,fn)=>fn,view:async()=>views.worksheetsView(1,rid,new URLSearchParams()),dateLabel:x=>x||'',error:e=>{throw e}};const views=createRevisionsViews(app);await app.view();window.stockHtml=views.stockMarkup({received:0,total:3,isControl:true,missing:['А','Б','В'],groups:[],done:false},rid);}''')
  assert p.locator('.workspace-tabs-inline a').evaluate_all("els=>els.map(e=>[e.textContent.trim(),e.getAttribute('href')])")==[['Обзор','#r/22222222-2222-4222-8222-222222222222'],['Ведомости и мониторинг','#progress/22222222-2222-4222-8222-222222222222'],['Подготовка','#prep/22222222-2222-4222-8222-222222222222'],['Цены','#prices/22222222-2222-4222-8222-222222222222'],['Позиции','#stock-edit/22222222-2222-4222-8222-222222222222'],['Отчёты','#revision-reports/22222222-2222-4222-8222-222222222222']]
  assert p.locator('.rv-worksheet h3').inner_text()=='Ведомость №1 · Первый круг'
  assert '№7' in p.locator('.rv-crew-title').first.inner_text()
  assert 'Контрольный просчёт' in p.locator('.rv-crew-title').last.inner_text()
  assert 'Бланки: 0 из 3' in p.evaluate('stockHtml') and 'Ожидаются:' in p.evaluate('stockHtml')
  p.get_by_role('button',name='Объявить перерыв').click();p.get_by_role('button',name='Продолжить ревизию').wait_for();p.get_by_role('button',name='Продолжить ревизию').click();p.get_by_role('button',name='Объявить перерыв').wait_for()
  assert p.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
  p.close();print(f'PASS {w} {theme}',flush=True)
 browser.close()
