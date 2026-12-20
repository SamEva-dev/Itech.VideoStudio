import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createCaptureApproval,validApprovalRequest} from '../src/agent/capture-approval.mjs';
import {performAction} from '../src/agent/functional-capture.mjs';
const request={kind:'action',sceneId:randomUUID(),actionIndex:1,observedLabel:'/connexion'};
const res=(approval:any)=>Response.json({approval});
function transport(decision='approved'){
 const runId=randomUUID(),leaseId=randomUUID(),calls:any[]=[];
 const post=async(path:string,body:any)=>{calls.push({path,body});return res({id:body.requestId,kind:request.kind,decision:calls.length===1?'pending':decision});};
 return {calls,runId,leaseId,approve:createCaptureApproval({post,runId,leaseId,signal:new AbortController().signal,pollMs:1,log:()=>{}})};
}
test('real request and polling correlation; successful decision only for exact request',async()=>{
 const t=transport();assert.equal(await t.approve(request),true);
 assert.equal(t.calls.length,2);const [first,second]=t.calls;
 assert.equal(first.path,'/'+t.runId+'/approval-open');assert.equal(second.path,'/'+t.runId+'/approval-status');
 assert.equal(first.body.leaseId,t.leaseId);assert.deepEqual(second.body,{leaseId:t.leaseId,requestId:first.body.requestId});
});
test('refusal is not authorization',async()=>{const t=transport('denied');assert.equal(await t.approve(request),false);});
test('rejects unknown context and raw values',()=>{
 assert.ok(validApprovalRequest(request));assert.ok(validApprovalRequest({kind:'session'}));
 for(const item of [{...request,demoValue:'x'},{...request,actionIndex:-1},{...request,observedLabel:'bad\nlabel'},{kind:'session',sceneId:request.sceneId},{kind:'action'},{kind:'password'}])assert.equal(validApprovalRequest(item),false);
});
test('wrong ID, mismatched type and HTTP errors never approve',async()=>{
 for(const bad of [(body:any)=>res({id:randomUUID(),kind:request.kind,decision:'approved'}),(body:any)=>res({id:body.requestId,kind:'session',decision:'approved'}),()=>new Response(null,{status:409})]){
  const approve=createCaptureApproval({post:async(_p:any,b:any)=>bad(b),runId:randomUUID(),leaseId:randomUUID(),signal:new AbortController().signal,log:()=>{}});
  await assert.rejects(approve(request),/FUNCTIONAL_APPROVAL_FAILED/);
 }
});
test('timeout stops polling; cancellation stops without fallback',async()=>{
 const post=async(_p:any,b:any)=>res({id:b.requestId,kind:request.kind,decision:'pending'});
 const controller=new AbortController();
 const make=(signal:AbortSignal,waitMs:number)=>createCaptureApproval({post,runId:randomUUID(),leaseId:randomUUID(),signal,pollMs:5,waitMs,log:()=>{}});
 await assert.rejects(make(controller.signal,20)(request),/FUNCTIONAL_APPROVAL_TIMEOUT/);
 const waiting=make(controller.signal,500)(request);controller.abort();await assert.rejects(waiting,/abort/i);
});
test('explicit route must be approved remotely before GET; refusal performs no navigation',async()=>{
 const origin='http://localhost:4200';let url=origin+'/',nav=0,local=0;
 const page={url:()=>url,goto:async(dest:string)=>{nav++;url=dest;return {ok:()=>true};}};
 const session={page:()=>page,activeId:()=> 'tab',list:()=>[{}]};
 const opts={session,tab:'tab',origin,action:{kind:'navigate',phase:'when',target:origin+'/connexion',instruction:'open'},client:{},model:'test',approve:async()=>{local++;return true;},signal:new AbortController().signal};
 await assert.rejects(performAction({...opts,approveAction:async(label:string)=>{assert.equal(label,'/connexion');return false;}}),/FUNCTIONAL_DECLINED/);
 assert.equal(nav,0);assert.equal(await performAction({...opts,approveAction:async()=>true}),'manual');assert.equal(nav,1);assert.equal(local,0);
});

test('HTTP diagnostics identify scene polling vs next action open without logging any payload',async()=>{
 const log:string[]=[];const secret='private-response-never-log';
 for(const kind of ['scene','action']){
  const req=kind==='scene'?{kind,sceneId:randomUUID()}:request;
  const approve=createCaptureApproval({post:async(path:string,b:any)=>kind==='scene'&&path.endsWith('/approval-open')?res({id:b.requestId,kind,decision:'pending'}):new Response(secret,{status:400}),runId:randomUUID(),leaseId:randomUUID(),signal:new AbortController().signal,pollMs:1,log:(s:string)=>log.push(s)});
  await assert.rejects(approve(req),/FUNCTIONAL_APPROVAL_FAILED/);
 }
 assert.ok(log.some(s=>s.includes('scene · approval-status · HTTP 400')));
 assert.ok(log.some(s=>s.includes('action · approval-open · HTTP 400')));
 assert.ok(!log.join(' ').includes(secret));
});
