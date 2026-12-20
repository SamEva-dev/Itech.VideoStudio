import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pollProduction} from '../src/agent/production.ts';
const target=new URL('https://localhost/api/v1/agent-heartbeat/a/b');
const id='11111111-1111-1111-1111-111111111111';
test('preflight submits only readiness',async()=>{const calls:string[]=[];const send:typeof fetch=async(url,init)=>{calls.push(String(url));if(calls.length===1)return Response.json({run:{id,leaseId:id,stage:'preflight',state:'running'}});assert.deepEqual(JSON.parse(String(init?.body)),{leaseId:id,ready:true});return new Response(null,{status:204});};assert.equal(await pollProduction(target,'key',new AbortController().signal,()=>true,send),204);assert.match(calls[1],/production-worker.*complete$/);});
test('unknown production stage rejected',async()=>{let calls=0;const send:typeof fetch=async()=>{calls++;return Response.json({run:{id,leaseId:id,stage:'shell',state:'running'}});};await assert.rejects(pollProduction(target,'key',new AbortController().signal,()=>true,send));assert.equal(calls,1);});

test('long preflight renews reservation before completing',async()=>{const calls:string[]=[];const send:typeof fetch=async(url)=>{calls.push(String(url));return calls.length===1?Response.json({run:{id,leaseId:id,stage:'preflight',state:'running'}}):new Response(null,{status:204});};assert.equal(await pollProduction(target,'key',new AbortController().signal,async()=>{await new Promise(r=>setTimeout(r,45));return true;},send,10),204);assert.ok(calls.some(x=>x.endsWith('/renew')));assert.ok(calls.at(-1)?.endsWith('/complete'));});
test('lost lease prevents completion',async()=>{const calls:string[]=[];const send:typeof fetch=async(url)=>{calls.push(String(url));return calls.length===1?Response.json({run:{id,leaseId:id,stage:'preflight',state:'running'}}):new Response(null,{status:409});};assert.equal(await pollProduction(target,'key',new AbortController().signal,async()=>{await new Promise(r=>setTimeout(r,45));return true;},send,10),409);assert.ok(!calls.some(x=>x.endsWith('/complete')));});

test('opt-in capture receives server bundle then completes distinct stage',async()=>{const calls:string[]=[];const bundle={version:1};const send:typeof fetch=async(url,init)=>{calls.push(String(url));if(calls.length===1)return Response.json({run:{id,leaseId:id,stage:'preflight',state:'running'}});if(String(url).endsWith('/begin-capture'))return Response.json({captureBundle:bundle});assert.deepEqual(JSON.parse(String(init?.body)),{leaseId:id,ready:true});return new Response(null,{status:204});};assert.equal(await pollProduction(target,'key',new AbortController().signal,()=>true,send,30000,async(b)=>{assert.deepEqual(b,bundle);return true;}),204);assert.ok(calls.at(-1)?.endsWith('/complete-capture'));});
test('unsupported bundle fails preflight without running capture',async()=>{let called=false;const send:typeof fetch=async(url,init)=>String(url).endsWith('/claim')?Response.json({run:{id,leaseId:id,stage:'preflight',state:'running'}}):String(url).endsWith('/begin-capture')?new Response(null,{status:422}):(assert.equal(JSON.parse(String(init?.body)).ready,false),new Response(null,{status:204}));await pollProduction(target,'key',new AbortController().signal,()=>true,send,30000,async()=>{called=true;return true;});assert.equal(called,false);});
test('functional run uses dedicated claim and reports a sanitized unsuccessful capture',async()=>{
 const calls:string[]=[];const send:typeof fetch=async(url,init)=>{calls.push(String(url));if(String(url).endsWith('/claim-functional'))return Response.json({run:{id,leaseId:id,stage:'preflight',state:'running',functionalCapture:true}});if(String(url).endsWith('/begin-capture'))return Response.json({captureBundle:{version:2}});assert.deepEqual(JSON.parse(String(init?.body)),{leaseId:id,ready:false,failureReason:'functional_target_unresolved'});return new Response(null,{status:204});};
 const result=await pollProduction(target,'key',new AbortController().signal,()=>true,send,30000,async()=>{throw Error('FUNCTIONAL_TARGET_UNRESOLVED');},undefined,false,true);
 assert.equal(result,204);assert.ok(calls[0].endsWith('/claim-functional'));assert.ok(calls.at(-1)?.endsWith('/complete-capture'));
});

test('temporary reservation renewal failure retries the same lease without restarting work',async()=>{
 let renews=0,claims=0,completions=0,workCalls=0;let release!:()=>void;
 const ready=new Promise<void>(r=>release=r);
 const send:typeof fetch=async(url,init)=>{
  const path=String(url);if(path.endsWith('/claim')){claims++;return Response.json({run:{id,leaseId:id,stage:'preflight',state:'running'}});}
  if(path.endsWith('/renew')){assert.deepEqual(JSON.parse(String(init?.body)),{leaseId:id});if(++renews===1)throw Error('temporary network');release();return new Response(null,{status:204});}
  completions++;return new Response(null,{status:204});
 };
 assert.equal(await pollProduction(target,'key',new AbortController().signal,async()=>{workCalls++;await ready;return true;},send,5),204);
 assert.equal(renews,2);assert.equal(claims,1);assert.equal(workCalls,1);assert.equal(completions,1);
});
test('persistent transient renewal failures stop after three attempts without completion',async()=>{
 let renews=0,completions=0;const send:typeof fetch=async(url)=>{
  if(String(url).endsWith('/claim'))return Response.json({run:{id,leaseId:id,stage:'preflight',state:'running'}});
  if(String(url).endsWith('/renew')){renews++;return new Response(null,{status:503});}
  completions++;return new Response(null,{status:204});
 };
 assert.equal(await pollProduction(target,'key',new AbortController().signal,async()=>{await new Promise(r=>setTimeout(r,80));return true;},send,5),503);
 assert.equal(renews,3);assert.equal(completions,0);
});
test('renewal authorization failure is never retried',async()=>{
 let renews=0;const send:typeof fetch=async(url)=>{
  if(String(url).endsWith('/claim'))return Response.json({run:{id,leaseId:id,stage:'preflight',state:'running'}});
  if(String(url).endsWith('/renew')){renews++;return new Response(null,{status:403});}
  assert.fail('completion after denial');
 };
 assert.equal(await pollProduction(target,'key',new AbortController().signal,async()=>{await new Promise(r=>setTimeout(r,35));return true;},send,5),403);assert.equal(renews,1);
});
