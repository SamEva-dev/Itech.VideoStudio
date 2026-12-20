import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pollJob} from '../src/agent/jobs.ts';
const id='11111111-1111-1111-1111-111111111111';
const target=new URL(`https://example.com/api/v1/agent-heartbeat/${id}/${id}`);
const key='A'.repeat(64);const signal=new AbortController().signal;
const report={ffmpeg:true,ffprobe:true,playwrightPackage:false,kokoroPackage:false,ollamaModelCount:2};
const job={id,leaseId:id,kind:'diagnostic',state:'running'};
test('no task means no execution',async()=>{assert.equal(await pollJob(target,key,signal,async()=>assert.fail(),async()=>new Response(null,{status:204})),204);});
test('claims and reports only diagnostic jobs',async()=>{let calls=0,executed=0;assert.equal(await pollJob(target,key,signal,async()=>{executed++;return report;},async(url,init)=>{calls++;assert.equal(new Headers(init?.headers).get('X-Agent-Key'),key);assert.equal(init?.redirect,'error');assert.ok(String(url).includes('/agent-jobs/'));if(calls===1)return Response.json({job});assert.deepEqual(JSON.parse(String(init?.body)),{leaseId:id,success:true,diagnostic:report});return new Response(null,{status:204});},()=>{}),204);assert.equal(executed,1);assert.equal(calls,2);});
test('unknown task is rejected before execution',async()=>{await assert.rejects(pollJob(target,key,signal,async()=>assert.fail(),async()=>Response.json({job:{...job,kind:'shell'}})));});
test('failed diagnostic sends sanitized outcome',async()=>{let calls=0;await pollJob(target,key,signal,async()=>{throw Error(key);},async(_url,init)=>{if(++calls===1)return Response.json({job});assert.deepEqual(JSON.parse(String(init?.body)),{leaseId:id,success:false,diagnostic:null});return new Response(null,{status:204});},message=>assert.ok(!message.includes(key)));});
test('shutdown suppresses completion',async()=>{const c=new AbortController();let calls=0;await pollJob(target,key,c.signal,async()=>{c.abort();return report;},async()=>{calls++;return Response.json({job});});assert.equal(calls,1);});
test('planning failure reports fixed cause only, never raw model data',async()=>{
 for(const [reason,expected] of [['unauthored_route','plan_unauthored_route'],['unauthored_value','plan_unauthored_value'],['context_plan','plan_context_invalid'],['invalid_source','plan_source_invalid'],['arbitrary secret','plan_response_invalid']]){
 let calls=0;await pollJob(target,key,signal,async()=>assert.fail(),async(_url,init)=>{
 if(++calls===1)return Response.json({job:{...job,kind:'functional_planning',planning:{}}});
 assert.deepEqual(JSON.parse(String(init?.body)),{leaseId:id,success:false,content:null,failure:expected});return new Response(null,{status:204});
 },()=>{},undefined,undefined,async()=>{throw Object.assign(Error('private'),{code:'invalid_plan',reason});});assert.equal(calls,2);
 }
});
