import test from 'node:test';import assert from 'node:assert/strict';import {parseStockPatch,stockBatches} from '../public/stock-paste.mjs';
test('one cell, one column, two columns, blank cells and zero quantities preserve patch shape',()=>{assert.deepEqual(parseStockPatch('Товар'),[{name:'Товар'}]);assert.deepEqual(parseStockPatch('XL\nM\n\nS','',null,false,1),[{variant:'XL'},{variant:'M'},{variant:''},{variant:'S'}]);assert.deepEqual(parseStockPatch('0\n1 234,0000','',null,false,2),[{expected:'0'},{expected:'1234'}]);assert.deepEqual(parseStockPatch('XL\t2\nM\t3','',null,false,1),[{variant:'XL',expected:'2'},{variant:'M',expected:'3'}]);assert.throws(()=>parseStockPatch('A\tB','',null,false,2));});
test('separate columns accept 2000 rows independently; address order header detected',()=>{for(let col=0;col<4;col++){const data=Array.from({length:2000},(_,i)=>col===2?String(i):'Значение '+i).join('\n');const parsed=parseStockPatch(data,'',null,true,col);assert.equal(parsed.length,2000);assert.equal([...stockBatches(parsed)].flat().length,2000);}assert.deepEqual(parseStockPatch('Номенклатура\tХарактеристика\tАдрес\tКоличество\nТовар\t\tА-01\t0','',null,true),[{name:'Товар',variant:'',address:'А-01',expected:'0'}]);});

import {createRevisionsViews} from '../public/views/revisions.mjs';

test('Worksheet view links each round and posts the selected assignee and sheet version',async t=>{
 const original=globalThis.confirm;t.after(()=>{if(original)globalThis.confirm=original;else delete globalThis.confirm;});globalThis.confirm=()=>true;
 const revision='00000000-0000-0000-0000-000000000001',id='00000000-0000-0000-0000-000000000002';
 const row={id,number:7,version:9,slot:'first',employee:'a',other:'b',checker_id:null,canAssign:true,has_draft:true};
 const data={name:'Ревизия',warehouse:'Склад',state:'active',clearsDraft:true,total:1,rows:[row],
   crews:[{id:'a',name:'А',number:1,first:{submitted:5,assigned:18},second:{submitted:0,assigned:18}}],
   eligible:[{id:'a',name:'А',number:1},{id:'b',name:'Б',number:2},{id:'c',name:'В',number:3}]};
 const element={scrollIntoView(){},textContent:''},writes=[];
 const form={dataset:{reassign:id,slot:'first',version:'9'},elements:{employee:{value:'c'}},reportValidity:()=>true,querySelector:()=>({})};
 let html='';
 const api=async(path,value)=>{if(value){writes.push([path,value]);return {ok:true};}return data;};
 const esc=value=>String(value??'').replaceAll('&','&amp;');
 const {worksheetsView}=createRevisionsViews({viewNo:1,api,esc,slots:{first:'Первый круг',second:'Второй круг'},
   layout(value){html=value;},options:rows=>rows.map(([id,label])=>`<option value="${id}">${label}</option>`).join(''),
   $:()=>element,run:(_,action)=>action,root:{querySelector:()=>({querySelector:()=>({})}),querySelectorAll:()=>[form]}});
 await worksheetsView(1,revision,new URLSearchParams({crew:'a',round:'first'}));
 assert.match(html,/Первый круг<\/span><strong>5\/18/);
 assert.match(html,/Второй круг<\/span><strong>0\/18/);
 assert.ok(html.includes('#s/'+id+'?round=first&amp;crew=a'));
 assert.match(html,/<option value="c">Бригада №3 · В<\/option>/);
 const reassignment=html.match(/<form data-reassign=[\s\S]*?<\/form>/)?.[0]||'';
 assert.doesNotMatch(reassignment,/<option value="[ab]">/);
 await form.onsubmit();
 assert.deepEqual(writes,[['/sections/'+id+'/assign',{slot:'first',user:'c',version:9}]]);
 assert.match(element.textContent,/Ведомость передана/);
});

import {createAccountingViews} from '../public/views/accounting.mjs';

test('Payroll keeps unsaved input when the user cancels switching employee, month or section',async t=>{
 const field={name:'base',value:'1000'};
 const employee={value:'a',innerHTML:''},month={value:'2026-11'},department={value:''};
 const editor={isConnected:true,innerHTML:'',children:[],prepend(){},querySelectorAll(selector){return selector.startsWith('#motivationForm')?[field]:[];}};
 const norm={value:0,closest:()=>({})},mode={value:'fixed',addEventListener(){}};
 const form={elements:{norm,mode},querySelector:()=>({}),addEventListener(){}};
 const nodes={payMonth:month,payDept:department,payPerson:employee,payEditor:editor,motivationPaste:{value:''},
   motivationFile:{},motivationImport:{},downloadMotivation:{},motivationForm:form,payShowMotivation:{},payShowCalculation:{},
   metricRows:{children:[]},emptyRules:{},payRuleMenu:{hidden:true,querySelectorAll:()=>[],addEventListener(){}},payRuleOpen:{setAttribute(){}},payWizardBack:{},payWizardCancel:{},payWizardStep:{},payWizardTitle:{},payPreset:{},payPresetNote:{},payNormNote:{},addMetric:{},addTierKpi:{},addBonus:{},addBand:{},addCondition:{},addRatio:{},addOperations:{},addErrors:{},payApplyPreset:{},payNewPreset:{},paySavePreset:{}};
 const stub={querySelector:()=>({}),querySelectorAll:()=>[],children:[]};
 Object.assign(nodes,{payMetricsPanel:{...stub},payMetricReport:{...stub},payPeoplePanel:{...stub},payPeople:{...stub},payPersonPicker:{},payImportPanel:{},payDetailHead:{},payBack:{},payOpenFacts:{},payMotivation:{}});
 const oldDoc=globalThis.document;globalThis.document={querySelectorAll:()=>[],createElement:()=>({append(){}})};t.after(()=>{if(oldDoc)globalThis.document=oldDoc;else delete globalThis.document;});
 globalThis.location={hash:'#payroll'};
 let allowed=false;
 const orig=globalThis.confirm;
 globalThis.confirm=()=>allowed;
 t.after(()=>{delete globalThis.location;if(orig)globalThis.confirm=orig;else delete globalThis.confirm;});
 let requests=0;
 const state={month:'2026-11',locked:false,motivations:[],calculations:[],advances:[],salary:[],time:[],
   employees:[{id:'a',name:'А',department:'Склад',active:true},{id:'b',name:'Б',department:'Другой',active:true}]};
 const ctx={user:{id:'owner',owner:true},viewNo:1,accountingMonth:'2026-11',paymentAccess:()=>false,
   api:async()=>{requests++;return state;},layout(){},pageTitle:()=>'',resultTable:()=>'',field:()=>'',esc:x=>x??'',
   options:()=>'',$:id=>nodes[id],run:(_,fn)=>fn};
 const flow=createAccountingViews(ctx);
 await flow.payrollView(1,'2026-11','a');
 assert.equal(flow.hasPayrollDraft(),false);
 field.value='13500';
 assert.equal(flow.hasPayrollDraft(),true);
 employee.value='b';employee.onchange();
 assert.equal(employee.value,'a');
 month.value='2026-12';month.onchange();
 assert.equal(month.value,'2026-11');
 department.value='Другой';department.onchange();
 assert.equal(department.value,'');
 assert.equal(flow.confirmPayrollNavigation('#timesheet'),false);
 assert.equal(field.value,'13500');
 assert.equal(requests,1);
 allowed=true;
 assert.equal(flow.confirmPayrollNavigation('#timesheet'),true);
 employee.value='b';employee.onchange();
 assert.equal(employee.value,'b');
 assert.equal(flow.hasPayrollDraft(),false);
});

import {preparationStep} from '../public/revision-native.mjs';

test('Revision preparation guides the operator to the next action',()=>{
 const blank={status:'open',revisionState:'draft',warehouses:[]};
 assert.equal(preparationStep(blank,0).target,'rvAddWarehouse');
 assert.equal(preparationStep({...blank,warehouses:[{count:0}]},2).target,'rvPaste');
 assert.equal(preparationStep({...blank,warehouses:[{count:5}]},1).target,'rvCrewList');
 assert.equal(preparationStep({...blank,warehouses:[{count:5}]},2).target,'rvBegin');
 assert.equal(preparationStep({...blank,status:'building'},2).target,undefined);
 assert.equal(preparationStep({...blank,status:'ready'},2).target,'rvStart');
 assert.equal(preparationStep({...blank,status:'ready',revisionState:'active'},2).target,'revision');
});

test('Timesheet Enter saves each cell and immediately moves right, preserving locked leave',async()=>{
 const month='2026-11',dates=[1,2,3,4].map(day=>month+'-0'+day);
 const employee={id:'person',name:'Сотрудник',department:'Склад',active:true};
 const focused=[];
 function cell(index,locked=false){
   const tr={querySelector:selector=>selector==='[data-time-total]'?hours:null};
   const td={dataset:{},nextElementSibling:null,querySelector:()=>input&&!input.readOnly?input:null};
   const input=locked?null:{dataset:{id:employee.id,date:dates[index]},value:'',readOnly:false,
     setAttribute(){},removeAttribute(){},closest:selector=>selector==='tr'?tr:td,focus:()=>focused.push(index),select(){}};
   return {td,input};
 }
 const [first,second,locked,fourth]=[cell(0),cell(1),cell(2,true),cell(3)];
 first.td.nextElementSibling=second.td;second.td.nextElementSibling=locked.td;locked.td.nextElementSibling=fourth.td;
 const hours={dataset:{timeTotal:employee.id},textContent:''};
 const grid={innerHTML:'',addEventListener(type,fn){this['on'+type]=fn;},querySelectorAll:selector=>selector==='[data-time-total]'?[hours]:[first.input,second.input,fourth.input]};
 const mark={dataset:{timeChoice:'Б'}};
 const nodes={gridRows:grid,gridInfo:{},gridSearch:{value:''},gridDepartment:{value:''},gridMonth:{value:month},gridPager:{querySelectorAll:()=>[{},{}]},
   gridMarks:{querySelectorAll:()=>[mark]},gridSelected:{}};
 const state={month,employees:[employee],time:[{employee_id:employee.id,day:dates[2],mark:'ОТ',minutes:0}],vacations:[],
   canWriteTime:true,canLockTime:false};
 const writes=[];
 let resolveFirst;
 const firstRequest=new Promise(resolve=>{resolveFirst=resolve;});
 const ctx={accountingMonth:month,viewNo:1,root:{querySelectorAll:()=>[]},
   async api(path,value){
     if(!value)return state;
     assert.equal(path,'/plus/time');
     writes.push(value);
     if(writes.length===1)await firstRequest;
     if(writes.length===4)throw Error('Табель закрыт.');
     return {ok:true};
   },
   layout(){},pageTitle:()=>'',esc:x=>x??'',options:()=>'',selectAccess:data=>data.employees,run:(_,fn)=>fn,$:id=>nodes[id]};
 const view=createAccountingViews(ctx);
 await view.timeGridView(1,month);
 const enter=input=>grid.onkeydown({target:input,key:'Enter',preventDefault(){}});
 assert.match(grid.innerHTML,/data-time-tone="vacation" title="Отпуск">ОТ/);
 assert.doesNotMatch(grid.innerHTML,/data-date="2026-11-03"/);
 first.input.value='8';
 const writing=enter(first.input);
 assert.deepEqual(focused,[1]);
 grid.onfocusout({target:first.input}); // Moving focus must not write twice.
 assert.equal(writes.length,1);
 assert.equal(view.hasTimesheetWrites(),true);
 second.input.value='8';
 await enter(second.input);
 assert.deepEqual(focused,[1,3]);
 assert.equal(hours.textContent,'8:00');
 resolveFirst();
 await writing;
 assert.equal(hours.textContent,'16:00');
 assert.equal(first.td.dataset.timeTone,'hours');
 grid.onfocusin({target:fourth.input});mark.onclick();
 await view.waitForTimesheetWrites();
 assert.equal(fourth.input.value,'Б');
 assert.equal(fourth.td.dataset.timeTone,'sick');
 fourth.input.value='8:30';
 await enter(fourth.input);
 assert.deepEqual(focused,[1,3]); // End of row keeps focus on that day.
 assert.equal(fourth.input.value,'8:30');
 assert.equal(fourth.input.readOnly,true);
 assert.match(nodes.gridInfo.textContent,/Табель закрыт.*Не подтверждено: 1/);
 assert.equal(view.hasTimeRecovery(),true);
 let blocked=false;
 grid.onpaste({target:first.input,clipboardData:{getData:()=> '8\t8'},preventDefault(){blocked=true;}});
 assert.equal(blocked,true);
 assert.equal(writes.length,4);
});

test('Month closing shows the actionable rows and keeps the employee and month in shortcuts',async()=>{
 const month='2026-02';
 const nodes={closingSearch:{value:''},closingPending:{setAttribute(){}},closingPaid:{setAttribute(){}},closingAll:{setAttribute(){}},closingCount:{},closingRows:{},closingMonth:{value:month}};
 const row={department:'Склад',access:{time:true,payroll:true,payments:true}};
 const view=createAccountingViews({viewNo:1,canScope:()=>true,$:id=>nodes[id],
   api:async path=>{
     assert.equal(path,'/plus/month-closing?month='+month);
     return {month,locked:true,rows:[
       {...row,id:'first',name:'Имя А',status:'recalculate',reason:'motivation',needsAction:true},
       {...row,id:'second',name:'Имя Б',status:'paid',needsAction:false},
       {...row,id:'third',name:'Имя В',status:'time',needsAction:true},
     ]};
   },
   esc:value=>String(value??'').replaceAll('&','&amp;'),pageTitle:()=>'',layout(){}});
 await view.monthClosingView(1,month);
 assert.match(nodes.closingRows.innerHTML,/#payroll\?month=2026-02&amp;employee=first/);
 assert.match(nodes.closingRows.innerHTML,/#payments\?month=2026-02&amp;employee=second/);
 assert.match(nodes.closingRows.innerHTML,/#timecalendar\?month=2026-02&amp;employee=third/);
 assert.match(nodes.closingRows.innerHTML,/Изменилась мотивация/);
 nodes.closingPending.onclick();
 assert.doesNotMatch(nodes.closingRows.innerHTML,/Имя Б/);
 nodes.closingSearch.value='Имя В';nodes.closingSearch.oninput();
 assert.doesNotMatch(nodes.closingRows.innerHTML,/Имя А/);
 assert.match(nodes.closingRows.innerHTML,/Имя В/);
 nodes.closingSearch.value='';nodes.closingPaid.onclick();
 assert.match(nodes.closingRows.innerHTML,/Имя Б/);
 assert.doesNotMatch(nodes.closingRows.innerHTML,/Имя А|Имя В/);
 assert.equal(nodes.closingCount.textContent,'Показано 1 из 3');
 nodes.closingAll.onclick();
 assert.match(nodes.closingRows.innerHTML,/Имя А/);
 assert.match(nodes.closingRows.innerHTML,/Имя В/);
});
