import test from 'node:test';
import assert from 'node:assert/strict';
import {createTetris} from '../public/play-engine/tetris.mjs';
const random=n=>n-1;
test('seven bag, preview, landing ghost and hard drop',()=>{const g=createTetris(random),seen=[];for(let i=0;i<7;i++){const {s}=g;seen.push(s.color);const next=s.next;assert.ok(g.ghostY()>=s.y);g.action('hard');assert.equal(s.color,next);assert.ok(s.score>0);s.board.fill(0)}assert.equal(new Set(seen).size,7)});
test('pause, movement, bounds and rotation',()=>{const g=createTetris(random),s=g.s;g.action('pause');let y=s.y;g.action('tick');assert.equal(s.y,y);g.action('pause');g.action('down');assert.equal(s.y,y+1);for(let i=0;i<20;i++)g.action('left');assert.equal(s.x,0);g.action('rotate');assert.ok(s.piece.every(([x,y])=>s.x+x>=0&&s.x+x<10&&s.y+y>=0));});
test('clear line, level, faster gravity',()=>{const g=createTetris(random),s=g.s;s.piece=[[0,0],[1,0],[2,0],[3,0]];s.color=1;s.x=3;s.y=0;s.lines=9;s.board.fill(1,190,200);s.board.fill(0,193,197);g.action('hard');assert.equal(s.lines,10);assert.equal(s.level,2);assert.equal(g.delay(),595);assert.ok(s.board.every(x=>!x));assert.ok(s.score>=100)});
test('blocked spawn ends game and prevents further moves',()=>{const g=createTetris(random),s=g.s;s.board.fill(1,3,7);s.y=10;g.action('hard');assert.equal(s.done,true);const score=s.score;g.action('hard');assert.equal(s.score,score)});
