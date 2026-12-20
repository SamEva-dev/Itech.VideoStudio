import test from 'node:test';
import assert from 'node:assert/strict';
import {createCapturePauseGate} from '../src/agent/capture-pause.mjs';
test('pause gate polls exact lease until resumed, without repeating an action',async()=>{
 const signal=new AbortController().signal,states=['paused','paused','running'],calls:any[]=[],waits:number[]=[];
 const gate=createCapturePauseGate({post:async(path:string,body:any)=>{calls.push([path,body]);return Response.json({captureBundle:{state:states.shift()}});},runId:'run',leaseId:'lease',signal,wait:async(ms:number)=>{waits.push(ms);}});
 await gate();assert.deepEqual(waits,[3000,3000]);assert.deepEqual(calls,Array.from({length:3},()=>['/run/capture-pause-gate',{leaseId:'lease'}]));
});
test('pause gate times out, fails closed on unauthorized or invalid response, and respects cancellation',async()=>{
 let time=0;const signal=new AbortController().signal;
 const base={runId:'run',leaseId:'lease',signal,now:()=>time,wait:async()=>{time+=3000;}};
 await assert.rejects(createCapturePauseGate({...base,maxPauseMs:5000,post:async()=>Response.json({captureBundle:{state:'paused'}})})(),/FUNCTIONAL_PAUSE_TIMEOUT/);
 for(const post of [async()=>new Response(null,{status:409}),async()=>Response.json({captureBundle:{state:'unknown'}})])await assert.rejects(createCapturePauseGate({...base,post})(),/FUNCTIONAL_PAUSE_FAILED/);
 const abort=new AbortController();abort.abort();
 await assert.rejects(createCapturePauseGate({...base,signal:abort.signal,post:async()=>{throw Error('must not call');}})(),/abort/i);
});
test('rate limited gate waits and rechecks, never assumes resume',async()=>{
 let count=0;const waits:number[]=[];
 const gate=createCapturePauseGate({post:async()=>++count===1?new Response(null,{status:429,headers:{'Retry-After':'4'}}):Response.json({captureBundle:{state:'running'}}),runId:'run',leaseId:'lease',signal:new AbortController().signal,wait:async(ms:number)=>{waits.push(ms);}});
 await gate();assert.deepEqual(waits,[4000]);assert.equal(count,2);
});
