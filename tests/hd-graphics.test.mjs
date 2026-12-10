import {test} from 'node:test';
import assert from 'node:assert/strict';
import {waveGeometry} from '../public/hd-graphics.mjs';
import {readFileSync} from 'node:fs';
test('HD wave reaches each corner from the real switch, including narrow/mobile screens',()=>{
 for(const [w,h] of [[375,844],[768,1024],[1440,900]])for(const rect of [{left:10,top:15,width:22,height:22},{left:w-32,top:h-42,width:22,height:22},{left:w/2,top:h/2,width:22,height:22}]){
  const {x,y,radius}=waveGeometry(rect,w,h);assert.equal(x,rect.left+11);assert.equal(y,rect.top+11);for(const [a,b] of [[0,0],[w,0],[0,h],[w,h]])assert.ok(radius>Math.hypot(x-a,y-b));
 }
});
test('HD is opt-in before paint in both HTML entry points, no extra theme ID',()=>{
 for(const file of ['index.html','preview.html']){const html=readFileSync(new URL('../public/'+file,import.meta.url),'utf8');assert.match(html,/dataset\.graphics=localStorage\.getItem\('cactus-graphics'\)==='hd'\?'hd':'standard'/);assert.match(html,/known=\['night','mint','ocean','dusk','glass'\]/);}
});
