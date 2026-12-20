import {test} from 'node:test';
import assert from 'node:assert/strict';
import {configuration,decision,runAgent} from '../src/agent/worker.ts';
const id='11111111-1111-1111-1111-111111111111';
const env={IVS_API_ORIGIN:'https://example.com',IVS_WORKSPACE_ID:id,IVS_AGENT_ID:id,IVS_AGENT_KEY:'A'.repeat(64)};
const collect=async()=>({version:'0.2.0',tools:['ollama'],ollamaModels:['qwen:4b'],hardware:{platform:'win32',architecture:'x64',logicalCpus:8,memoryMiB:16384}});
test('agent validates before sending',()=>{assert.throws(()=>configuration({...env,IVS_AGENT_KEY:'bad'}));assert.throws(()=>configuration({...env,IVS_OLLAMA_URL:'http://example.com'}));});
test('backoff bounded and revocation terminal',()=>{assert.equal(decision(401,0).stop,true);assert.equal(decision(429,0).delayMs,30000);assert.equal(decision(503,99).delayMs,300000);assert.equal(decision(204,3).failures,0);});
test('worker sends real inventory sequentially and stops on revoked key',async()=>{let calls=0;const waits:number[]=[];const logs:string[]=[];const result=await runAgent(env,new AbortController().signal,{collect,send:async(url,init)=>{calls++;assert.equal(new Headers(init?.headers).get('X-Agent-Key'),env.IVS_AGENT_KEY);assert.equal(init?.redirect,'error');assert.equal(JSON.parse(String(init?.body)).hardware.logicalCpus,8);return new Response(null,{status:calls===1?204:401});},sleep:async ms=>{waits.push(ms);},log:m=>logs.push(m)});assert.equal(result,1);assert.equal(calls,2);assert.deepEqual(waits,[30000]);assert.ok(logs.every(x=>!x.includes(env.IVS_AGENT_KEY)));});
test('network failures retry and shutdown prevents new heartbeat',async()=>{const c=new AbortController();let calls=0;const result=await runAgent(env,c.signal,{collect,send:async()=>{calls++;throw Error(env.IVS_AGENT_KEY);},sleep:async()=>{c.abort();},log:m=>assert.ok(!m.includes(env.IVS_AGENT_KEY))});assert.equal(result,0);assert.equal(calls,1);});
test('resident polls jobs after a successful heartbeat when enabled',async()=>{const c=new AbortController();const paths:string[]=[];const result=await runAgent(env,c.signal,{enableJobs:true,collect,send:async(url)=>{paths.push(String(url));return new Response(null,{status:204});},sleep:async()=>{c.abort();},log:()=>{}});assert.equal(result,0);assert.equal(paths.length,2);assert.ok(paths[0].includes('/agent-heartbeat/'));assert.ok(paths[1].endsWith('/claim?supportsPlanning=true'));});

test('managed startup logs refusal and re-pairing instructions without leaking credentials',async()=>{
 for(const status of [401,403]){
  const logs:string[]=[];let calls=0;
  const result=await runAgent({...env,IVS_AGENT_MANAGED_CONFIGURATION:'1'},new AbortController().signal,{
   send:async(url,init)=>{calls++;assert.ok(String(url).endsWith('/configuration'));assert.equal(init?.method,'GET');return new Response(env.IVS_AGENT_KEY,{status});},
   collect:async()=>{throw Error('must not collect after authentication refusal');},
   sleep:async()=>assert.fail('must not retry a refused pairing'),log:m=>logs.push(m)
  });
  assert.equal(result,1);assert.equal(calls,1);
  assert.ok(logs.some(m=>m.includes('HTTP '+status)&&m.includes('Configure-Agent.ps1')));
  assert.ok(logs.every(m=>!m.includes(env.IVS_AGENT_KEY)));
 }
});
