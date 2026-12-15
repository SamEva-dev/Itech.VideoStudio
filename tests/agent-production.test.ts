import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pollProduction} from '../src/agent/production.ts';
const target=new URL('https://localhost/api/v1/agent-heartbeat/a/b');
const id='11111111-1111-1111-1111-111111111111';
test('preflight submits only readiness',async()=>{const calls:string[]=[];const send:typeof fetch=async(url,init)=>{calls.push(String(url));if(calls.length===1)return Response.json({run:{id,leaseId:id,stage:'preflight',state:'running'}});assert.deepEqual(JSON.parse(String(init?.body)),{leaseId:id,ready:true});return new Response(null,{status:204});};assert.equal(await pollProduction(target,'key',new AbortController().signal,()=>true,send),204);assert.match(calls[1],/production-worker.*complete$/);});
test('unknown production stage rejected',async()=>{let calls=0;const send:typeof fetch=async()=>{calls++;return Response.json({run:{id,leaseId:id,stage:'shell',state:'running'}});};await assert.rejects(pollProduction(target,'key',new AbortController().signal,()=>true,send));assert.equal(calls,1);});
