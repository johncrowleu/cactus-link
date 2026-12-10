"""Chromium planning screens with synthetic API responses. Server behavior is tested separately."""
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
mock=r'''({user,people,cat,tid})=>{
const other='task_33333333-3333-4333-8333-333333333333',child='task_44444444-4444-4444-8444-444444444444';
const make=(id,title)=>({id,title,description:'',creatorId:'owner',assigneeId:'a',version:1,status:'Новая',priority:'Обычный',projectId:null,flowId:null,due:'2026-12-01',stageId:'new',canStage:true,members:[]});
window.tasks=[{...make(tid,'Проверить склад'),requireApproval:1},make(other,'Подготовить склад')];window.posted=[];window.related=[];window.schedules=[];cat.templates=[{id:'template_1',title:'Ежедневная работа',description:'',checklist:[],assignee_id:'a',canEdit:true,canArchive:true}];
const stage={'Новая':'new','В работе':'work','На проверке':'review','Готово':'done','Отменена':'cancel'};
window.fetch=async(path,opts)=>{path=String(path).replace(/^\/api/,'').split('?')[0];let d={};const post=opts?.method==='POST';const v=post?JSON.parse(opts.body):null;if(post)posted.push({path,v});
if(path==='/me')d={user};else if(path==='/bootstrap')d={user,notifications:{items:[],unread:0},quizzes:{assigned:[]},profile:{},onboarding:{status:'completed',version:1}};
else if(path==='/tasks/catalogue')d={...cat,schedules};else if(path==='/tasks/workload')d={rows:[{id:'a',name:'Анна Иванова',open:2,today:0,overdue:1,review:0}]};
else if(path==='/tasks/schedules'&&post){if(v.id&&v.active===false){const r=schedules.find(x=>x.id===v.id);r.active=0;r.version++}else schedules.push({id:'repeat_1',template_id:v.templateId,interval_days:v.intervalDays,due_days:v.dueDays,next_date:v.nextDate,version:1,active:1,can_edit:1});d={id:'repeat_1'}}
else if(path==='/tasks/bulk-status'){d={results:v.tasks.map(x=>{const t=tasks.find(t=>t.id===x.id);t.status=v.status;t.stageId=stage[v.status];t.version++;return {id:x.id,ok:true}})}}
else if(path==='/tasks'){d={tasks,staff:people,canCreate:true};}
else if(path==='/tasks/'+tid+'/planning'&&post){const t=tasks[0];if(v.action==='createSubtask'){tasks.push(make(child,v.title));related.push({id:child,title:v.title,outgoing:1,kind:'subtask',status:'Новая'});}else if(v.action==='link')related.push({id:v.otherId,title:tasks.find(x=>x.id===v.otherId).title,kind:v.kind,outgoing:1,status:'Новая'});else if(v.action==='unlink')related=related.filter(x=>x.id!==v.otherId);else if(v.action==='approval')t.requireApproval=+v.enabled;t.version++;d={id:child};}
else if(path==='/tasks/'+tid&&post){const t=tasks[0];t.status=v.status;t.stageId=stage[v.status];t.version++;t.result=v.result??t.result;d={version:t.version}}
else if(path==='/tasks/'+tid){const t=tasks[0];d={task:t,comments:[],checklist:[],files:[],fields:Object.fromEntries(['title','description','assigneeId','members','priority','due','projectId','flowId'].map(x=>[x,true])),canEdit:true,canStage:true,canResult:true,canCancel:true,planning:{related,hiddenBlockers:0,requiresApproval:!!t.requireApproval,canConfigure:true,canCreateSubtask:true,canApprove:true,history:[{kind:'created',version:1,actor:'Владелец',at:'2026-11-01T09:00:00Z',changes:{status:'Новая'}}]}}}
else if(path==='/tasks/'+tid+'/discussion')d={people,comments:[],canReadFile:true};else if(path==='/push/feed')d={events:[],cursor:0};return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}})};window.confirm=()=>true;window.alert=()=>{};const RealURL=window.URL;window.URL=class extends RealURL{constructor(value,base){super(value,String(base).startsWith('about:blank')?'https://cactus.example/':base)}};location.hash='tasks';}'''

def select(page,selector,text):
 trigger=page.locator(selector).locator('..').locator('[role=combobox]')
 trigger.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
 trigger.click()
 page.get_by_role('option',name=text,exact=True).click()

app=code('app.mjs')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM'),args=['--no-sandbox'])
 for width in map(int,os.environ.get('CACTUS_WIDTHS','360,375,430,1440').split(',')):
  page=browser.new_page(viewport={'width':width,'height':850},device_scale_factor=1);page.set_default_timeout(9000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content(html);page.evaluate(mock,dict(user=user,people=people,cat=cat,tid=tid));page.add_script_tag(content=app,type='module')
  page.locator('#workloadToggle').click();page.get_by_text('2 открыто',exact=True).wait_for();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  page.locator('#bulkToggle').click();page.get_by_role('checkbox',name='Выбрать Подготовить склад').check();assert page.locator('#bulkCount').inner_text()=='Выбрано: 1';page.locator('#bulkApply').click();page.wait_for_function("window.posted.some(x=>x.path==='/tasks/bulk-status'&&x.v.status==='В работе')")
  page.get_by_text('Проверить склад',exact=True).click();page.locator('.task-detail-planning > summary').click();page.locator('#createSubtaskForm').locator('..').locator('summary').click();sub=page.locator('#createSubtaskForm');sub.locator('[name=title]').fill('Проверить полки');sub.locator('button[type=submit]').click();page.get_by_text('Проверить полки',exact=True).wait_for();assert page.evaluate('window.posted.some(x=>x.v.action==="createSubtask"&&x.v.assigneeId==="a")')
  page.locator('#taskRelationForm').locator('..').locator('summary').click();select(page,'#taskRelationForm [name=kind]','Предшествующая задача');select(page,'#taskRelationForm [name=otherId]','Подготовить склад');page.locator('#taskRelationForm button[type=submit]').click();page.locator('.task-relation a').get_by_text('Подготовить склад',exact=True).wait_for();assert page.evaluate('window.posted.some(x=>x.v.action==="link"&&x.v.kind==="dependency")')
  page.locator('[name=result]').fill('Проверено');page.get_by_role('button',name='Отправить на проверку',exact=True).click();page.get_by_role('button',name='Принять результат',exact=True).wait_for();page.get_by_role('button',name='Принять результат',exact=True).click();page.wait_for_function("window.tasks[0].status==='Готово'");assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');
  page.evaluate("location.hash='tasks'");page.locator('[data-task-tab=template]').click();page.locator('#scheduleDetails summary').click();select(page,'#scheduleForm [name=templateId]','Ежедневная работа');select(page,'#scheduleForm [name=intervalDays]','Каждый день');page.locator('#scheduleForm [name=dueDays]').fill('2');page.locator('#scheduleForm button[type=submit]').click();page.get_by_text('Следующий запуск',exact=False).wait_for();assert page.evaluate('window.posted.some(x=>x.path==="/tasks/schedules"&&x.v.intervalDays===1&&x.v.dueDays===2)');assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');
  page.locator('[data-schedule-stop]').click();page.get_by_text('Остановлено',exact=False).wait_for();assert not errors,errors
  print('PASS',width,'workload, bulk, subtask, dependency, approval, recurrence and geometry',flush=True);page.close()
 browser.close()
