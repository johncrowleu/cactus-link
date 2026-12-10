import test from 'node:test';
import assert from 'node:assert/strict';
import {TEXT_MODEL,OCR_MODEL,readStructuredAI,runStructuredAI} from '../src/ai-models.mjs';
import {analyzeMotivation,MODEL} from '../src/motivation-ai.mjs';
import {academyRoute} from '../src/academy.mjs';
const completion=(v,finish_reason='stop')=>({choices:[{finish_reason,message:{content:JSON.stringify(v),reasoning_content:'not output'}}]});
test('AI policy: only Qwen text generation, Gemma OCR unchanged, JSON contract',async()=>{
 assert.equal(TEXT_MODEL,'@cf/qwen/qwen3.8-27b');assert.equal(MODEL,TEXT_MODEL);assert.equal(OCR_MODEL,'@cf/google/gemma-4-26b-a4b-it');
 const result=await runStructuredAI({run:async(m,o)=>{assert.equal(m,TEXT_MODEL);assert.deepEqual(o.response_format,{type:'json_object'});assert.equal(o.chat_template_kwargs.enable_thinking,false);return completion({ok:true});}},{messages:[],max_tokens:100});
 assert.deepEqual(readStructuredAI(result),{ok:true});assert.deepEqual(readStructuredAI({response:'{"ok":true}'}),{ok:true});assert.deepEqual(readStructuredAI({response:{ok:true}}),{ok:true});
 for(const r of [completion({},'length'),completion([]),{response:'broken'},{response:null}])assert.throws(()=>readStructuredAI(r));
});
test('Motivation reads Qwen chat-completion and keeps evidence checking',async()=>{
 const text='Фиксированный оклад 40000 рублей независимо от отработанного времени. Сборка: 5 рублей за заказ.';
 const draft=await analyzeMotivation({kind:'text',text},{run:async(m,o)=>{assert.equal(m,TEXT_MODEL);assert.equal(o.response_format.type,'json_object');return completion({base:{mode:'fixed',base:40000,source:'Фиксированный оклад 40000 рублей независимо от отработанного времени.'},metrics:[{name:'Сборка',unit:'заказ',mode:'unit',bonus:5,source:'Сборка: 5 рублей за заказ.'}],warnings:[]});}});
 assert.equal(draft.config.baseCents,4000000);assert.equal(draft.config.metrics[0].bonusCents,500);assert.equal(draft.model,TEXT_MODEL);
});
test('Course AI accepts Qwen response, checks consent and fails closed on truncation',async()=>{
 const course={title:'Ревизия',description:'Порядок работы',lessons:[{title:'Подготовка',content:'Подготовить ведомость.'}],questions:[{title:'Что подготовить?',options:['Ведомость','Отчёт'],correct:0}]};
 let calls=0;let truncated=false;
 const env={AI:{run:async(m,o)=>{calls++;assert.equal(m,TEXT_MODEL);assert.equal(o.chat_template_kwargs.enable_thinking,false);return completion(course,truncated?'length':'stop');}}};
 const run=(consent=true,user={canQuizManage:true})=>academyRoute(new Request('https://x.test/api/academy/ai',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:'Подготовить ведомость.',consent})}),env,user);
 await assert.rejects(run(false),e=>e.status===422);await assert.rejects(run(true,{}),e=>e.status===403);assert.equal(calls,0);
 const res=await run();assert.equal(res.status,200);const out=await res.json();assert.equal(out.title,course.title);assert.equal(out.blocks[0].content,'Подготовить ведомость.');assert.equal(out.test.questions.length,1);
 truncated=true;await assert.rejects(run(),e=>e.status===502);assert.equal(calls,2);
});
