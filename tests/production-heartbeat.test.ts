import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {withProductionHeartbeat} from '../src/agent/production-heartbeat.ts';
test('heartbeat continues during long task and stops when the task completes',async()=>{let beats=0;let finish!:()=>void;const done=new Promise<void>(r=>finish=r);const result=await withProductionHeartbeat(async()=>{await done;return 204;},async()=>{if(++beats===2)finish();return 204;},new AbortController().signal,5);assert.equal(result,204);assert.equal(beats,2);await delay(20);assert.equal(beats,2);});
test('revoked key aborts active work and is propagated',async()=>{const result=await withProductionHeartbeat(async s=>{await delay(1000,undefined,{signal:s});return 204;},async()=>401,new AbortController().signal,5);assert.equal(result,401);});
test('temporary heartbeat failure does not invalidate a valid production lease',async()=>{let calls=0;let finish!:()=>void;const done=new Promise<void>(r=>finish=r);const result=await withProductionHeartbeat(async()=>{await done;return 204;},async()=>{if(++calls===1)throw Error('network');finish();return 204;},new AbortController().signal,5);assert.equal(result,204);assert.equal(calls,2);});
