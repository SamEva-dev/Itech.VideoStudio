import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pointerOptions,animatedClick} from '../src/video/pointer.mjs';
test('pointer defaults',()=>assert.deepEqual(pointerOptions(),{moveMs:650,holdMs:450}));
test('pointer options reject invalid timings',()=>{for(const moveMs of [-1,5001,NaN,1.2,'1'])assert.throws(()=>pointerOptions({moveMs}));});
test('animated click stops on missing target',async()=>{let clicks=0;const locator={waitFor:async()=>{throw Error('missing')},click:async()=>{clicks++}};await assert.rejects(animatedClick({},locator));assert.equal(clicks,0);});
