import test from 'node:test';
import assert from 'node:assert/strict';
import {keyboardVisible,tablePosition} from '../public/mobile-ui.mjs';
const base={mobile:true,editing:true,scale:1,height:430,layoutHeight:800,restHeight:800};
test('Mobile keyboard requires focused editable field and significant viewport loss',()=>{
 assert.equal(keyboardVisible(base),true);
 for(const change of [{mobile:false},{editing:false},{scale:1.5},{height:720}])assert.equal(keyboardVisible({...base,...change}),false);
 assert.equal(keyboardVisible({...base,layoutHeight:430}),true);
 assert.equal(keyboardVisible({...base,restHeight:430,layoutHeight:430}),false);
});
test('Wide table progress is clamped and boundaries are stable',()=>{
 assert.deepEqual(tablePosition(0,300,1000),{overflow:true,first:true,last:false,percent:0});
 assert.deepEqual(tablePosition(350,300,1000),{overflow:true,first:false,last:false,percent:50});
 assert.deepEqual(tablePosition(900,300,1000),{overflow:true,first:false,last:true,percent:100});
 assert.deepEqual(tablePosition(-10,300,300),{overflow:false,first:true,last:true,percent:0});
});
