import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nodeResult} from '../scripts/qa/final-recipe.mjs';
const result=(passes:number,skips:number)=>['tests '+(passes+skips),'pass '+passes,'fail 0','cancelled 0','skipped '+skips,'todo 0'].map(x=>'ℹ '+x).join('\n');
test('release evidence distinguishes passes from skipped and failed tests',()=>{
 assert.equal(nodeResult(0,result(5,0)).status,'passed');
 assert.equal(nodeResult(0,result(5,1)).status,'partial');
 assert.equal(nodeResult(1,result(5,0)).status,'failed');
 assert.equal(nodeResult(0,'').status,'failed');
 assert.equal(nodeResult(0,result(0,0)).status,'failed');
});
