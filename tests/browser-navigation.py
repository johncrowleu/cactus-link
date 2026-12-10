"""Offline browser smoke tests with synthetic API responses, not a live Cloudflare test.
Run: python -m pip install playwright; python -m playwright install chromium;
python tests/browser-smoke.py. CACTUS_CHROMIUM may point to an installed Chromium.
"""
from playwright.sync_api import sync_playwright
from pathlib import Path
import json,mimetypes,re,base64,posixpath,os
from urllib.parse import urlsplit
root=Path(__file__).resolve().parents[1]/'public'
people=[{'id':'a','name':'Анна Иванова'},{'id':'b','name':'Борис Петров'},{'id':'c','name':'Светлана Орлова'},{'id':'owner','name':'Владелец'}]
pid='project_11111111-1111-4111-8111-111111111111';tid='task_22222222-2222-4222-8222-222222222222'
cat={'projects':[{'id':pid,'title':'Склад','description':'','stages':[],'members':['a'],'canEdit':True,'canMembers':True,'canArchive':True}],'flows':[],'templates':[],'create':{'project':True,'flow':True,'template':True}}
user={'id':'owner','name':'Владелец','role':'admin','owner':True,'rootOwner':True,'canChat':True,'canTasks':True,'canQuiz':True,'canDirectory':True,'canDocs':True,'canEvents':True,'theme':'glass'}
def code(name):
 s=(root/name).read_text()
 return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
html=(root/'index.html').read_text().replace(' data-link-boot>','>');html=re.sub(r'<link[^>]*rel="stylesheet"[^>]*>',lambda m:'<style>'+ (root/urlsplit(re.search(r'href="([^"]+)"',m[0])[1]).path.lstrip('/')).read_text()+'</style>' if re.search(r'href="(/[^\"]+)"',m[0]) else '',html);html=re.sub(r'<script\b[^>]*\bid="link-main-app"[^>]*></script>','',html)
mock=r'''({user,people,cat,pid,tid})=>{window.tasks=[];window.posted=[];window.fetch=async (path,opts)=>{path=String(path).replace(/^\/api/,'').split('?')[0];let d={};if(path==='/me')d={user};else if(path==='/bootstrap')d={user,notifications:{items:[],unread:0},quizzes:{assigned:[]},profile:{}};else if(path==='/tasks/catalogue')d=cat;else if(path==='/tasks'){if(opts?.method==='POST'){const v=JSON.parse(opts.body);posted.push(v);tasks.push({...v,id:tid,status:'Новая',creatorId:'owner',canStage:true,version:1});d={id:tid}}else d={tasks,staff:people,canCreate:true}}else if(path==='/tasks/'+tid)d={task:tasks[0],comments:[],checklist:[],files:[],fields:Object.fromEntries(['title','description','assigneeId','members','priority','due','projectId','flowId'].map(x=>[x,true])),canEdit:true,canStage:true,canResult:true};else if(path==='/tasks/'+tid+'/discussion')d={people,comments:[],canReadFile:true};else if(path==='/chat')d=people.slice(0,3);else if(path==='/chat/groups')d=[];else if(path==='/chat/thread')d={messages:[],before:null};else if(path==='/revisions/control-cabinet')d={rows:[],check:0,arb:0,activeCount:0};else if(path==='/revisions/cabinet')d={rows:[],total:0,active:[]};else if(path==='/push/feed')d={events:[],cursor:0};return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}})};window.confirm=()=>true;const RealURL=window.URL;window.URL=class extends RealURL{constructor(value,base){super(value,String(base).startsWith('about:blank')?'https://cactus.example/':base)}};window.WebSocket=class{constructor(){this.readyState=1}close(){this.readyState=3}};location.hash='tasks';}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [375,1440]:
  page=browser.new_page(viewport={'width':width,'height':850});page.set_default_timeout(8000);errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
  page.set_content(html);page.evaluate(mock,dict(user=user,people=people,cat=cat,pid=pid,tid=tid));page.add_script_tag(content=code('app.mjs'),type='module');page.locator('[data-task-tab=project]').click();page.wait_for_function('location.hash==="#tasks?tab=project"');page.locator('[data-catalog-open]').click();page.wait_for_function('location.hash.startsWith("#project/")');page.locator('#taskBack').wait_for();page.locator('#pageBack').click();page.wait_for_function('location.hash==="#tasks?tab=project"');page.locator('[data-catalog-open]').wait_for();page.locator('#pageBack').click();page.wait_for_function('location.hash==="#tasks"');page.locator('#openNewTask').wait_for();page.locator('#openNewTask').click();page.locator('#newTaskBox').wait_for(state='visible');page.locator('#pageBack').click();page.locator('#newTaskBox').wait_for(state='hidden');assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');assert not errors,errors
  print('PASS navigation',width,flush=True);page.close()
 browser.close()
