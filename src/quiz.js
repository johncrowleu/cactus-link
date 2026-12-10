function cactusQuizQuestionValidation_(q,index){
  q=q||{};var type=String(q.type||'');
  if(['single','multi','order','boolean','text','number'].indexOf(type)<0)throw new Error('Вопрос '+(index+1)+': неизвестный тип.');
  var title=String(q.title||'').trim();if(!title||title.length>1000)throw new Error('Вопрос '+(index+1)+': укажи формулировку (до 1000 символов).');
  var pts=Number(q.points);if(!Number.isInteger(pts)||pts<1||pts>1000)throw new Error('Вопрос '+(index+1)+': баллы от 1 до 1000.');
  var input=Array.isArray(q.options)?q.options:[];var free=type==='text'||type==='number';if(input.length<(free?1:2)||input.length>8||(type==='number'&&input.length!==1))throw new Error('Вопрос '+(index+1)+': требуется 2–8 вариантов.');
  var options=input.map(function(o){return String(o||'').trim();});
  if(options.some(function(o){return !o||o.length>250;}))throw new Error('Вопрос '+(index+1)+': пустой или слишком длинный вариант.');
  if(type==='number'&&parseQuizNumber(options[0])===null)throw new Error('Укажи допустимое число.');
  if(type==='boolean'&&(options.length!==2||options[0]!=='Верно'||options[1]!=='Неверно'))throw new Error('Требуются варианты Верно и Неверно.');
  var correct=Array.isArray(q.correct)?q.correct.map(Number):[];
  if(correct.some(function(n){return !Number.isInteger(n)||n<0||n>=options.length;}))throw new Error('Вопрос '+(index+1)+': неверный индекс ответа.');
  if(new Set(correct).size!==correct.length)throw new Error('Вопрос '+(index+1)+': повторяющиеся правильные ответы.');
  if((type==='single'||type==='boolean')&&correct.length!==1)throw new Error('Вопрос '+(index+1)+': выбери один правильный вариант.');
  if(type==='multi'&&correct.length<1)throw new Error('Вопрос '+(index+1)+': выбери правильные варианты.');
  if(type==='order'&&(correct.length!==options.length||correct.some(function(n,i){return n!==i;})))throw new Error('Вопрос '+(index+1)+': для последовательности укажи варианты в правильном порядке.');
  return {type:type,title:title,points:pts,options:options,correct:correct};
}

function cactusQuizValidateTest_(raw){
  raw=raw||{};var title=String(raw.title||'').trim(),description=String(raw.description||'').trim();
  if(!title||title.length>150)throw new Error('Название теста обязательно (до 150 символов).');
  if(description.length>2000)throw new Error('Описание слишком длинное.');
  var questions=Array.isArray(raw.questions)?raw.questions:[];
  if(questions.length<1||questions.length>100)throw new Error('В тесте должно быть 1–100 вопросов.');
  var checked=questions.map(cactusQuizQuestionValidation_);
  if(JSON.stringify(checked).length>40000)throw new Error('Тест слишком большой: раздели его на два теста.');
  return {title:title,description:description,questions:checked};
}

function cactusQuizMax_(test){return (test.questions||[]).reduce(function(sum,q){return sum+Number(q.points||0);},0);}

function cactusQuizShuffle_(n,seed){var x=0;for(var i=0;i<seed.length;i++)x=(Math.imul(x,31)+seed.charCodeAt(i))|0;var a=Array.from({length:n},function(_,i){return i;});for(var k=n-1;k>0;k--){x=(Math.imul(1664525,x)+1013904223)|0;var j=(x>>>0)%(k+1);var t=a[k];a[k]=a[j];a[j]=t;}if(a.every(function(v,i){return v===i;})){a.reverse();}return a;}

function cactusQuizCurrentIndex_(job){var qs=job.test.questions||[],a=job.answers||{};for(var i=0;i<qs.length;i++)if(!a.hasOwnProperty(String(i))||!cactusQuizAnswerComplete_(qs[i],a[String(i)]))return i;return qs.length;}

function parseQuizNumber(s){const t=String(s).trim().replace(',','.');if(!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(t))return null;const n=Number(t);return Number.isFinite(n)?n:null;}
function normalizeQuizText(s){return String(s).trim().replace(/\s+/g,' ').toLocaleLowerCase('ru-RU').replace(/ё/g,'е');}
function cactusQuizAnswerComplete_(q,ans){if(q.type==='text'||q.type==='number')return typeof ans==='string'&&ans.trim().length>0;if(q.type==='single'||q.type==='boolean')return Number.isInteger(ans);if(q.type==='multi')return !!(ans&&ans.done===true);if(q.type==='order')return Array.isArray(ans)&&ans.length===q.options.length;return false;}

function cactusQuizCalculate_(test,answers){var earned=0;test.questions.forEach(function(q,i){var a=answers[String(i)],win=false,correct=q.correct;if(q.type==='text')win=typeof a==='string'&&q.options.some(x=>normalizeQuizText(x)===normalizeQuizText(a));else if(q.type==='number'){const n=parseQuizNumber(a);win=n!==null&&n===parseQuizNumber(q.options[0]);}else if(q.type==='single'||q.type==='boolean')win=a===correct[0];else if(q.type==='multi'&&a&&a.done===true){var chosen=(a.picked||[]).slice().sort(function(x,y){return x-y;});win=JSON.stringify(chosen)===JSON.stringify(correct.slice().sort(function(x,y){return x-y;}));}else if(q.type==='order')win=JSON.stringify(a)===JSON.stringify(correct);if(win)earned+=Number(q.points||0);});return {score:earned,max:cactusQuizMax_(test)};}

function cactusQuizAnswerMove_(job,questionIndex,action,option){
  if(job.status==='Завершён')throw new Error('Этот тест уже пройден.');
  var idx=cactusQuizCurrentIndex_(job);if(idx!==Number(questionIndex))throw new Error('Вопрос уже изменился. Открой тест заново.');
  var q=job.test.questions[idx],key=String(idx),old=job.answers[key],k=Number(option);
  if(action==='pick'&&(!Number.isInteger(k)||k<0||k>=q.options.length))throw new Error('Вариант не найден.');
  if(q.type==='text'||q.type==='number'){if(action!=='write'||typeof option!=='string'||!option.trim()||option.length>250||(q.type==='number'&&parseQuizNumber(option)===null))throw new Error('Введи допустимый ответ.');job.answers[key]=option.trim();}
  else if((q.type==='single'||q.type==='boolean')&&action==='pick')job.answers[key]=k;
  else if(q.type==='multi'){
    var a=old&&typeof old==='object'&&!Array.isArray(old)?old:{picked:[],done:false};a.done=false;a.picked=Array.isArray(a.picked)?a.picked:[];
    if(action==='pick'){a.picked=a.picked.indexOf(k)>=0?a.picked.filter(function(n){return n!==k;}):a.picked.concat(k);}
    else if(action==='confirm'){if(!a.picked.length)throw new Error('Выбери хотя бы один ответ.');a.done=true;}
    else throw new Error('Неизвестное действие.');job.answers[key]=a;
  }else if(q.type==='order'){
    var seq=Array.isArray(old)?old:[];
    if(action==='reset')seq=[];else if(action==='pick'){if(seq.indexOf(k)<0)seq=seq.concat(k);}else throw new Error('Неизвестное действие.');job.answers[key]=seq;
  }else if(q.type!=='single'||action!=='pick')throw new Error('Неизвестное действие.');
  if(!job.started)job.started=new Date();
  var next=cactusQuizCurrentIndex_(job);
  job.status=next===job.test.questions.length?'Завершён':'В процессе';
  if(job.status==='Завершён'){var result=cactusQuizCalculate_(job.test,job.answers);job.score=result.score;job.max=result.max;job.completed=new Date();}
  return job;
}

import {employeeScope} from './access-policy.mjs';
function quizService({text,fail,first,all,stmt,now,body,manager}){
  const staffScope=(u,col)=>u.role==='admin'?{sql:'1',args:[]}:Array.isArray(u.managedDepartments)?employeeScope(u,u.policy?'quiz.manage':'directory.read',col):{sql:`${col} IN (SELECT id FROM employees WHERE warehouse=?)`,args:[u.warehouse]};
  const resourceScope=(u,col)=>{const s=staffScope(u,col);return {sql:`(${col}=? OR ${s.sql})`,args:[u.id,...s.args]};};
  function parsed(raw) {return JSON.parse(raw);}
  function jobState(row){
    const test=parsed(row.test);
    const current={test,answers:parsed(row.answers),status:row.status,started:row.started};
    const index=cactusQuizCurrentIndex_(current), question=test.questions[index];
    return {id:row.id,title:test.title,description:test.description,status:row.status,score:row.score,max:row.max_score,version:row.version,
      index,total:test.questions.length,question:question?{title:question.title,type:question.type,options:['text','number'].includes(question.type)?[]:question.options,points:question.points,answer:current.answers[index]??null,
        order:question.type==='order'?cactusQuizShuffle_(question.options.length,row.id+':'+index):null}:null};
  }
  async function list(db,user){
    const assigned=await all(db,'SELECT * FROM quiz_jobs WHERE employee=? ORDER BY assigned DESC LIMIT 150',user.id);
    const manages=user.canQuizManage,s=staffScope(user,'j.employee'),r=resourceScope(user,'q.owner'),staffRights=staffScope(user,'e.id');
    const tests=manages?await all(db,`SELECT q.id,q.warehouse,q.payload,count(j.id) AS assigned,
      sum(CASE WHEN j.status='Завершён' THEN 1 ELSE 0 END) AS done FROM quizzes q
      LEFT JOIN quiz_jobs j ON j.quiz_id=q.id AND ${s.sql} WHERE ${r.sql} GROUP BY q.id ORDER BY q.created DESC LIMIT 150`,...s.args,...r.args):[];
    if(manages)for(const t of tests){t.title=parsed(t.payload).title;delete t.payload;}
    const staff=manages?await all(db,`SELECT e.id,coalesce(nullif((SELECT trim(coalesce(t.surname,'')||' '||coalesce(t.first_name,'')||' '||coalesce(t.patronymic,'')) FROM employee_personnel t WHERE t.employee_id=e.id),''),e.display_name) AS name,e.warehouse,e.department,
      EXISTS(SELECT 1 FROM accounts a JOIN password_records p ON p.account_id=a.id WHERE a.employee_id=e.id AND a.active=1) AS has_access
      FROM employees e WHERE e.active=1 AND ${staffRights.sql} ORDER BY e.department,name,e.id`,...staffRights.args):[];
    return {assigned:assigned.map(jobState),tests,staff,manages};
  }
  async function create(db,user,req){
    if(!user.canQuizManage)fail(403,'Конструктор тестов доступен руководителю.');
    const d=await body(req), warehouse=user.role==='admin'&&d.warehouse?text(d.warehouse,'склад'):user.warehouse;
    let quiz;
    try{quiz=cactusQuizValidateTest_(d);}catch(e){fail(422,e.message);}
    const id=crypto.randomUUID();
    await stmt(db,'INSERT INTO quizzes VALUES (?,?,?,?,?)',id,warehouse,user.id,JSON.stringify(quiz),now()).run();
    return {id};
  }
  async function assign(db,user,id,req){
    const r=resourceScope(user,'q.owner');
    const q=await first(db,`SELECT q.* FROM quizzes q WHERE q.id=? AND ${r.sql}`,id,...r.args);
    if(!q||!user.canQuizManage)fail(404,'Тест недоступен.');
    const d=await body(req), employee=text(d.employee,'сотрудник',128);
    const s=staffScope(user,'id');
    const emp=await first(db,`SELECT id FROM employees WHERE id=? AND active=1 AND ${s.sql}`,employee,...s.args);
    if(!emp)fail(422,'Сотрудник недоступен для назначения.');
    const saved=await stmt(db,`INSERT INTO quiz_jobs (id,quiz_id,employee,test,answers,status,score,max_score,assigned)
      VALUES (?,?,?,?,?,'Назначен',0,?,?) ON CONFLICT(quiz_id,employee) DO NOTHING RETURNING id`,crypto.randomUUID(),id,emp.id,q.payload,'{}',cactusQuizMax_(parsed(q.payload)),now()).first();
    return {ok:true,duplicate:!saved};
  }
  async function own(db,user,id){
    const job=await first(db,'SELECT * FROM quiz_jobs WHERE id=? AND employee=?',id,user.id);
    if(!job)fail(404,'Тест не назначен этому сотруднику.');
    return job;
  }
  async function answer(db,user,id,req){
    const record=await own(db,user,id);
    const input=await body(req);
    if(input.version!==record.version)fail(409,'Ответ уже изменился. Обнови тест.');
    if(!Number.isInteger(input.index)||(input.action==='pick'&&!Number.isInteger(input.option)))fail(422,'Укажи номер вопроса и вариант ответа.');
    const job={test:parsed(record.test),answers:parsed(record.answers),status:record.status,started:record.started||null,completed:null,score:record.score,max:record.max_score};
    if(!job.test.questions[cactusQuizCurrentIndex_(job)])fail(409,'Тест уже завершён.');
    try{cactusQuizAnswerMove_(job,input.index,input.action,input.option);}catch(e){fail(422,e.message);}
    const changed=await stmt(db,`UPDATE quiz_jobs SET answers=?,status=?,score=?,max_score=?,started=?,completed=?,version=version+1
      WHERE id=? AND version=? AND employee=? RETURNING *`,JSON.stringify(job.answers),job.status,job.score,job.max,
      new Date(job.started).toISOString(),job.completed?new Date(job.completed).toISOString():null,id,record.version,user.id).first();
    if(!changed)fail(409,'Ответ уже изменился. Обнови тест.');
    return jobState(changed);
  }
  return {list,create,assign,own,answer,jobState};
}
export {quizService};
export {cactusQuizValidateTest_,cactusQuizCurrentIndex_,cactusQuizAnswerMove_,cactusQuizMax_,cactusQuizShuffle_};
