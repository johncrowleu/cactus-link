import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wheelStop,cardTotal} from '../public/views/play-casino.mjs';
test('wheel lands on all ten sectors after multiple full rotations',()=>{for(let angle=0;angle<360;angle+=36){for(let i=0;i<10;i++){let to=wheelStop(angle,i);assert.ok(to-angle>=1440);assert.ok(to-angle<1800);assert.equal((to+i*36)%360,0)}}});
test('blackjack handles soft aces and face cards',()=>{assert.equal(cardTotal([0,12]),21);assert.equal(cardTotal([0,13,9]),12);assert.equal(cardTotal([0,5]),17);assert.equal(cardTotal([12,25,9]),30)});
