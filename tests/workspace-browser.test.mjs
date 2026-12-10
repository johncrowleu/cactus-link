import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkspaceBrowser} from '../public/workspace-browser.mjs';
function storage(){const data=new Map();return{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};}
test('workspace tabs keep independent task, chat and revision routes and restore active work',()=>{
 const local=storage(),opened=[];let browser=createWorkspaceBrowser({storage:local,navigate:r=>opened.push(r),label:r=>r});browser.start('employee');browser.restore('#tasks');browser.sync('#tasks/task_1');browser.open('#messages/person_1');browser.sync('#messages/person_1');browser.open('#r/revision_1');
 assert.deepEqual(browser.state.tabs.map(x=>x.route),['#tasks/task_1','#messages/person_1','#r/revision_1']);assert.equal(opened.at(-1),'#r/revision_1');
 browser=createWorkspaceBrowser({storage:local});browser.start('employee');assert.equal(browser.restore(''),'#r/revision_1');browser.activate(browser.state.tabs[0].id);assert.equal(browser.state.tabs[0].route,'#tasks/task_1');
});
test('closing active tab selects a neighbour and closing last tab leaves a usable home tab',()=>{
 const routes=[],browser=createWorkspaceBrowser({storage:storage(),navigate:r=>routes.push(r)});browser.start('e');browser.restore('#tasks');browser.open('#messages/a');const first=browser.state.tabs[0].id,second=browser.state.tabs[1].id;browser.close(second);assert.equal(routes.at(-1),'#tasks');browser.close(first);assert.equal(browser.state.tabs.length,1);assert.equal(routes.at(-1),'#home');
});
test('unsafe routes never become workspace deep links',()=>{const browser=createWorkspaceBrowser({storage:storage()});browser.start('e');assert.equal(browser.restore('#\"><script>'),'#home');});
test('split tabs restore independent routes and ratio; normal navigation never rewrites the split route',()=>{
 const local=storage(),routes=[],browser=createWorkspaceBrowser({storage:local,navigate:r=>routes.push(r)});browser.start('e');browser.restore('#messages/a');const chat=browser.state.active;browser.open('#r/revision');const revision=browser.state.active;
 assert.equal(browser.split(chat,'left'),true);assert.equal(browser.state.active,revision);assert.equal(browser.state.split.id,chat);
 browser.updateSplitRoute(chat,'#messages/b');browser.resizeSplit(57);browser.sync('#s/sheet');assert.equal(browser.state.tabs.find(t=>t.id===chat).route,'#messages/b');assert.equal(browser.state.tabs.find(t=>t.id===revision).route,'#s/sheet');
 const restored=createWorkspaceBrowser({storage:local});restored.start('e');assert.equal(restored.restore(''),'#s/sheet');assert.deepEqual(restored.state.split,{id:chat,side:'left',ratio:57});restored.unsplit();assert.equal(restored.state.split,null);assert.equal(restored.state.tabs.length,2);
});
test('moving the active tab creates or selects a separate primary tab; closing one never removes the other',()=>{
 const b=createWorkspaceBrowser({storage:storage()});b.start('e');b.restore('#messages');const id=b.state.active;b.split(id);assert.notEqual(b.state.active,id);assert.equal(b.state.tabs.length,2);b.close(b.state.active);assert.equal(b.state.split.id,id);assert.notEqual(b.state.active,id);b.close(id);assert.equal(b.state.split,null);assert.equal(b.state.tabs.length,1);
});
