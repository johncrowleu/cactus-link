import test from 'node:test';
import assert from 'node:assert/strict';
import {pokerDiscard} from '../public/views/casino-bots.mjs';
import {initialGame,applyMove} from '../public/play-engine/play-engine.mjs';
test('Poker bots make legal moves with no more than three unique discarded cards',()=>{for(const level of ['easy','normal','hard'])for(let i=0;i<5;i++){const state=initialGame('poker',6);const cards=state.hands[0];const move=pokerDiscard(cards,level,32);assert(move.length<=3);assert.equal(new Set(move).size,move.length);assert(move.every(x=>Number.isInteger(x)&&x>=0&&x<5));const n=applyMove('poker',state,0,{discard:move});assert.equal(n.hands[0].length,5);}});
test('Six-player dice game completes with valid rolls',()=>{let s=initialGame('dice',6);for(let i=0;i<6;i++)s=applyMove('dice',s,i,{roll:true});assert(s.done);assert(s.rolls.every(r=>r.length===2&&r.every(x=>x>=1&&x<=6)));});
