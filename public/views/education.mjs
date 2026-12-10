// education: isolated view module. All dependencies are supplied by the application shell.
export function createEducationViews(appContext) {
async function quizList(ticket){
 const data=await appContext.api('/quizzes');if(ticket!==appContext.viewNo)return;
 appContext.layout(`<div class="row between"><h1>Тесты</h1>${data.manages?'<button class="primary" id="newQuiz">Создать тест</button>':''}</div>
 <section class="panel section"><h2>Мои тесты</h2>${data.assigned.map(q=>`<a class="item-card" href="#tests/${q.id}"><div class="row between"><strong>${appContext.esc(q.title)}</strong><span class="flag">${appContext.esc(q.status)}</span></div>${q.status==='Завершён'?`<p>${q.score} из ${q.max} баллов</p>`:''}</a>`).join('')||'<p>Назначенных тестов пока нет.</p>'}</section>
 ${data.manages?`<section class="panel section"><h2>Созданные тесты</h2>${data.tests.map(q=>`<article class="item-card"><strong>${appContext.esc(q.title)}</strong><p>Пройдено ${q.done||0} из ${q.assigned} назначенных</p>
 <form data-assign-quiz="${q.id}" class="crew"><select name="employee" aria-label="Кому назначить тест «${appContext.esc(q.title)}»" required><option value="">Выбери сотрудника</option>
 ${data.staff.map(e=>`<option value="${appContext.esc(e.id)}">${appContext.esc(e.name+(e.department?' · '+e.department:'')+(e.has_access===0?' · без доступа к Линку':''))}</option>`).join('')}</select><button type="submit">Назначить</button><small class="quiz-assignment-note" role="status"></small></form></article>`).join('')||'<p>Созданных тестов пока нет.</p>'}</section>`:''}`);
 const create=document.getElementById('newQuiz');if(create)create.onclick=quizBuilder;
 appContext.root.querySelectorAll('[data-assign-quiz]').forEach(f=>f.onsubmit=appContext.run(f.querySelector('button'),async()=>{
   const result=await appContext.api('/quizzes/'+f.dataset.assignQuiz+'/assign',{employee:f.elements.employee.value});if(result.duplicate){f.querySelector('.quiz-assignment-note').textContent='Этот тест уже назначен сотруднику.';return;}await appContext.view();
 }));
}

function quizBuilder(){
 appContext.layout(`<a class="btn" id="quizBack" href="#tests">К тестам</a><section class="panel"><h1>Конструктор тестов</h1><form id="builder">
 ${appContext.field('Название теста','name="title" maxlength="150" required')}
 <label class="lab">Описание<textarea name="description" maxlength="2000"></textarea></label>
 <div id="questions"></div><div class="row actions"><button type="button" id="addQuestion">＋ Вопрос</button><button class="primary" type="submit">Сохранить тест</button></div></form></section>`);
 document.getElementById('quizBack').onclick=e=>{e.preventDefault();appContext.view();};
 const f=document.getElementById('builder'), questions=document.getElementById('questions');
 let questionSeq=0;
 function add(){
  const q=document.createElement('div');q.className='item-card question-editor';const group='correct-'+(++questionSeq);
  q.innerHTML=`<label class="lab">Вопрос<input name="question" maxlength="1000" required></label>
  <div class="crew question-meta"><label class="lab">Тип вопроса<select name="type"><option value="single">Один ответ</option><option value="multi">Несколько ответов</option><option value="order">Последовательность</option><option value="boolean">Верно / неверно</option><option value="text">Свободный текст</option><option value="number">Числовой ответ</option></select></label>
  <label class="lab">Баллы<input type="number" name="points" min="1" max="1000" value="1" required></label></div>
  <div class="quiz-options"><div class="quiz-options-heading"><strong data-options-title>Варианты ответа</strong><small data-options-hint></small></div><div data-options-list></div><button type="button" data-option-add>＋ Вариант ответа</button></div>
  <div class="quiz-question-footer"><button type="button" class="danger" data-question-remove>Удалить вопрос</button></div>`;
  const type=q.querySelector('[name=type]'),list=q.querySelector('[data-options-list]'),addButton=q.querySelector('[data-option-add]');
  let previous='', drafts=new Map();
  const readRows=()=>[...list.children].map(r=>({value:r.querySelector('[data-answer-text]').value,correct:r.querySelector('[data-answer-correct]').checked}));
  function syncRows(){const t=type.value, min=['text','number'].includes(t)?1:2;[...list.children].forEach((r,i)=>{r.querySelector('[data-answer-number]').textContent=i+1;r.querySelector('[data-answer-text]').setAttribute('aria-label',(t==='text'||t==='number'?'Допустимый ответ ':'Вариант ответа ')+(i+1));const remove=r.querySelector('[data-option-remove]');remove.disabled=list.children.length<=min;remove.hidden=t==='boolean'||t==='number';});addButton.hidden=t==='boolean'||t==='number';addButton.disabled=list.children.length>=8;}
  function addRow(value='',checked=false){const t=type.value,r=document.createElement('div');r.className='quiz-option-row';r.innerHTML=`<span data-answer-number></span><input data-answer-correct aria-label="Правильный вариант" type="${t==='multi'?'checkbox':'radio'}" name="${group}"><input data-answer-text type="text" maxlength="250" required placeholder="Введите ответ"><button type="button" data-option-remove aria-label="Удалить вариант" title="Удалить вариант">×</button>`;
   const input=r.querySelector('[data-answer-text]'),mark=r.querySelector('[data-answer-correct]');input.value=value;input.readOnly=t==='boolean';if(t==='number')input.inputMode='decimal';mark.hidden=!['single','multi','boolean'].includes(t);mark.disabled=mark.hidden;mark.checked=checked&&!mark.hidden;r.querySelector('[data-option-remove]').onclick=()=>{r.remove();syncRows()};list.append(r);syncRows();return input;
  }
  type.onchange=()=>{if(previous)drafts.set(previous,readRows());const t=type.value;const defaults=t==='boolean'?[{value:'Верно'},{value:'Неверно'}]:Array.from({length:['text','number'].includes(t)?1:2},()=>({value:''}));const rows=drafts.get(t)||defaults;list.replaceChildren();q.dataset.answerType=t;q.querySelector('[data-options-title]').textContent=t==='number'?'Правильное число':t==='text'?'Допустимые ответы':'Варианты ответа';q.querySelector('[data-options-hint]').textContent=t==='order'?'Добавляй варианты в правильном порядке. В тесте они перемешаются.':t==='single'||t==='boolean'?'Отметь один правильный ответ.':t==='multi'?'Отметь все правильные ответы.':t==='text'?'Можно добавить несколько допустимых формулировок.':'';addButton.textContent=t==='text'?'＋ Допустимый ответ':'＋ Вариант ответа';for(const r of rows)addRow(r.value,r.correct);previous=t;syncRows();};
  addButton.onclick=()=>{if(list.children.length<8)addRow().focus()};q.querySelector('[data-question-remove]').onclick=()=>{if(questions.children.length>1){q.remove();renumber();}};
  questions.append(q);type.onchange();renumber();
 }
 function renumber(){[...questions.children].forEach((el,i)=>{el.dataset.questionNumber='Вопрос '+(i+1);el.querySelector('[data-question-remove]').disabled=questions.children.length===1;});document.getElementById('addQuestion').disabled=questions.children.length>=100;}

 add();document.getElementById('addQuestion').onclick=add;
 f.onsubmit=appContext.run(f.querySelector('[type=submit]'),async()=>{
   const list=[...questions.children].map(r=>{
    const forName=name=>r.querySelector('[name='+name+']').value;
    const rows=[...r.querySelectorAll('.quiz-option-row')],options=rows.map(x=>x.querySelector('[data-answer-text]').value.trim()),type=forName('type');
    const correct=['text','number'].includes(type)?[]:type==='order'?options.map((_,i)=>i):rows.flatMap((x,i)=>x.querySelector('[data-answer-correct]').checked?[i]:[]);
    if(options.some(x=>!x))throw Error(r.dataset.questionNumber+': заполни все варианты.');
    if(['single','multi','boolean'].includes(type)&&!correct.length)throw Error(r.dataset.questionNumber+': отметь правильный ответ.');
    return {title:forName('question'),points:Number(forName('points')),type,options,correct};
   });
   await appContext.api('/quizzes',{title:f.elements.title.value,description:f.elements.description.value,questions:list});await appContext.view();
 });
}

async function quizPlay(ticket,id){
 let job=await appContext.api('/quizzes/'+id+'/play');if(ticket!==appContext.viewNo)return;
 function draw(){
  if(ticket!==appContext.viewNo)return;
  const q=job.question;
  appContext.layout(`<a class="btn" href="#tests">К тестам</a><section class="panel narrow"><h1>${appContext.esc(job.title)}</h1>
  ${!q?`<h2>Тест завершён</h2><p>Результат: ${job.score} из ${job.max} баллов</p>`:`<p>Вопрос ${job.index+1} из ${job.total}</p><progress class="revprogress" aria-label="Прогресс теста" value="${job.index}" max="${job.total}"></progress>
 <h2 class="actions">${appContext.esc(q.title)}</h2><div class="section">
 ${['text','number'].includes(q.type)?`<form id="freeAnswer"><label class="lab">${q.type==='number'?'Числовой ответ':'Твой ответ'}<input name="answer" maxlength="250" required ${q.type==='number'?'inputmode="decimal"':''}></label><button type="submit" class="primary">Подтвердить</button></form>`:(q.order??q.options.map((_,i)=>i)).map(i=>`<button type="button" class="${q.answer?.picked?.includes(i)||q.answer?.includes?.(i)?'primary':''}" data-pick="${i}" ${q.type==='order'&&q.answer?.includes?.(i)?'disabled':''}>${appContext.esc(q.options[i])}</button>`).join('')}</div>
 ${q.type==='multi'?'<button class="primary actions" data-move="confirm">Подтвердить ответы</button>':''}
 ${q.type==='order'&&q.answer?.length?`<p>Порядок: ${q.answer.map(i=>appContext.esc(q.options[i])).join(' · ')}</p><button class="actions" data-move="reset">Начать порядок заново</button>`:''}`}</section>`);
 const free=appContext.$('freeAnswer');if(free)free.onsubmit=appContext.run(free.querySelector('button'),async()=>{job=await appContext.api('/quizzes/'+id+'/answer',{index:job.index,version:job.version,action:'write',option:free.elements.answer.value});draw();});
 for(const b of appContext.root.querySelectorAll('[data-pick],[data-move]'))b.onclick=appContext.run(b,async()=>{
   job=await appContext.api('/quizzes/'+id+'/answer',{index:job.index,version:job.version,action:b.dataset.move||'pick',option:b.dataset.pick==null?null:Number(b.dataset.pick)});
   draw();
 });
 }
 draw();
}
return {quizList, quizBuilder, quizPlay};
}
