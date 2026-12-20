import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {performAction} from '../src/agent/functional-capture.mjs';
import {createCaptureApproval} from '../src/agent/capture-approval.mjs';
const signal=new AbortController().signal;
test('approved command is returned only for the correlated compatible approval',async()=>{
 const req={kind:'manual',sceneId:randomUUID(),actionIndex:0};
 const approve=(control:string,decision='approved')=>createCaptureApproval({post:async(_path:any,body:any)=>Response.json({approval:{id:body.requestId,kind:body.kind,decision,control}}),runId:randomUUID(),leaseId:randomUUID(),signal,log:()=>{}});
 assert.deepEqual(await approve('scroll-down')(req),{approved:true,command:'scroll-down'});
 await assert.rejects(approve('javascript')(req),/APPROVAL_FAILED/);
 await assert.rejects(approve('scroll-down','denied')(req),/APPROVAL_FAILED/);
 assert.equal(await approve('execute-action')({...req,kind:'action',observedLabel:'/connexion'}),true);
 await assert.rejects(approve('scroll-down')({...req,kind:'action',observedLabel:'/connexion'}),/APPROVAL_FAILED/);
});
test('scroll command applies one bounded top-level scroll, refusal or wrong command never moves page',async()=>{
 const deltas:number[]=[];const origin='https://demo.test';
 const page={url:()=>origin+'/connexion',evaluate:async(_fn:any,delta:number)=>deltas.push(delta)};
 const session={page:()=>page,activeId:()=> 't',list:()=>[{}]};
 const opts={session,tab:'t',origin,action:{kind:'scroll',target:'Page',instruction:'Défiler',phase:'when'},client:{},model:'test',approve:async()=>true,signal};
 assert.equal(await performAction({...opts,approveManual:async()=>({approved:true,command:'scroll-down'})}),'manual');
 assert.deepEqual(deltas,[480]);await performAction({...opts,approveManual:async()=>({approved:true,command:'scroll-up'})});assert.deepEqual(deltas,[480,-480]);
 for(const decision of [false,{approved:true,command:'apply-demo-value'},{approved:false,command:'scroll-down'}])await assert.rejects(performAction({...opts,approveManual:async()=>decision}),/DECLINED/);
 assert.deepEqual(deltas,[480,-480]);
 // SSO and arbitrary input cannot be completed by using a scroll command.
 await assert.rejects(performAction({...opts,action:{...opts.action,kind:'authenticate'},approveManual:async()=>({approved:true,command:'scroll-down'})}),/DECLINED/);
});
