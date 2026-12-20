import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {performAction,resolveCandidate} from '../src/agent/functional-capture.mjs';
import {validApprovalRequest,createCaptureApproval} from '../src/agent/capture-approval.mjs';
import {inspectAutomationElement} from '../src/agent/functional-automation.mjs';
import {alternativeRoute} from '../src/agent/functional-resilience.mjs';
const signal=new AbortController().signal;
const origin='https://demo.test',policy={routes:['/properties'],verifyVisible:true};
const a={phase:'when',kind:'navigate',target:'Ouvrir la liste des biens',instruction:'Ouvrir la page'};
function fixture(kind='link',label='Biens',href=origin+'/properties'){
 let url=origin+'/home',clicks=0,gets=0,scans=0,disposed=0,visible=true;
 const handle={evaluate:async(fn:any)=>fn===inspectAutomationElement?{kind,text:label,href}:{kind,label},dispose:async()=>{disposed++;},click:async()=>{clicks++;}};
 const page={url:()=>url,locator:()=>({elementHandles:async()=>{scans++;return visible?[handle]:[];}}),goto:async(dest:string)=>{gets++;url=dest;return {ok:()=>true};},waitForLoadState:async()=>{}};
 return {page,handle,session:{page:()=>page,activeId:()=> 'tab',list:()=>[{}]},counts:()=>({clicks,gets,scans,disposed}),hide:()=>{visible=false;},show:()=>{visible=true;},changeUrl:(u:string)=>{url=u;},changeHref:(u:string)=>{href=u;}};
}
const opts=(f:any,action=a)=>({session:f.session,tab:'tab',origin,action,client:{chat:async()=>({id:null})},model:'test',approve:async()=>assert.fail('unexpected approval'),signal,automation:policy});
test('exact target is deterministic and model is not used',async()=>{
 const f=fixture('link','Biens');
 const result=await resolveCandidate(f.page,{...a,target:'Biens'},{chat:async()=>assert.fail()},'fixture',signal);
 assert.equal(result.chosen.handle,f.handle);await result.release();assert.equal(f.counts().disposed,1);
});
test('recovery retries only resolution before any action, retaining the current session',async()=>{
 const f=fixture('link','Biens');f.hide();let approvals=0;
 const result=await performAction({...opts(f,{...a,target:'Biens'}),approveRetry:async reason=>{
  assert.equal(reason,'no_target');assert.equal(f.counts().gets,0);assert.equal(f.counts().clicks,0);approvals++;f.show();return true;
 }});
 assert.equal(result,'automatic-navigation');assert.equal(approvals,1);assert.equal(f.counts().gets,1);assert.equal(f.counts().clicks,0);
});
test('bounded recovery, refusal, changed URL and no retry after execution starts',async()=>{
 const f=fixture();f.hide();let n=0;
 await assert.rejects(performAction({...opts(f),approveRetry:async()=>{n++;return true;}}),/NO_TARGET/);
 assert.equal(n,2);assert.equal(f.counts().gets,0);
 await assert.rejects(performAction({...opts(f),approveRetry:async()=>false}),/DECLINED/);
 await assert.rejects(performAction({...opts(f),approveRetry:async()=>{f.changeUrl(origin+'/changed');return true;}}),/TARGET_CHANGED/);
 const g=fixture('link','Biens');g.page.goto=async()=>{throw Error('navigation_error');};
 await assert.rejects(performAction({...opts(g,{...a,target:'Biens'}),approveRetry:async()=>assert.fail('must not replay GET')}),/navigation_error/);
});
test('single observed allowed alternative is manually approved and uses GET rather than click',async()=>{
 const f=fixture();let seen='';
 const result=await performAction({...opts(f),approveAlternative:async route=>{seen=route;assert.equal(f.counts().gets,0);return true;}});
 assert.equal(seen,'/properties');assert.equal(result,'manual');assert.equal(f.counts().gets,1);assert.equal(f.counts().clicks,0);
 const g=fixture();
 await assert.rejects(performAction({...opts(g),approveAlternative:async()=>{g.changeHref(origin+'/other');return true;}}),/TARGET_CHANGED/);
 assert.equal(g.counts().gets,0);
 const h=fixture();await assert.rejects(performAction({...opts(h),approveAlternative:async()=>false}),/DECLINED/);assert.equal(h.counts().gets,0);
});
test('alternatives never change assertions, fields, clicks, routes or unknown/unrelated labels',()=>{
 const c={kind:'link',label:'Biens'},m={kind:'link',text:'Biens',href:origin+'/properties'};
 assert.equal(alternativeRoute(a,c,m,origin,policy),'/properties');
 for(const bad of [{...a,kind:'verify'},{...a,kind:'fill'},{...a,kind:'click'},{...a,target:'Autre'},{...a,target:'/properties'},{...a,instruction:'Supprimer'}])
  assert.equal(alternativeRoute(bad,c,m,origin,policy),null);
 for(const href of [origin+'/properties?secret=x',origin+'/checkout','https://foreign.test/properties',origin+'/other'])
  assert.equal(alternativeRoute(a,c,{...m,href},origin,{...policy,routes:['/properties','/checkout']}),null);
 assert.equal(alternativeRoute(a,{...c,label:'Biens Jean Dupont'},{...m,text:'Biens Jean Dupont'},origin,policy),null);
});
test('recovery transport accepts only fixed reason or bounded relative route, correlated to the action',async()=>{
 const sceneId=randomUUID(),runId=randomUUID(),leaseId=randomUUID();
 const request={kind:'target-retry',sceneId,actionIndex:1,observedLabel:'no_target'};
 assert.equal(validApprovalRequest(request),true);
 assert.equal(validApprovalRequest({...request,observedLabel:'private text'}),false);
 assert.equal(validApprovalRequest({...request,actionIndex:24}),false);
 assert.equal(validApprovalRequest({...request,kind:'target-alternative',observedLabel:'/properties'}),true);
 assert.equal(validApprovalRequest({...request,kind:'target-alternative',observedLabel:'https://demo.test/properties'}),false);
 let calls=0;
 const approve=createCaptureApproval({runId,leaseId,signal,post:async(path:string,body:any)=>{
  calls++;assert.equal(path,'/'+runId+'/approval-open');assert.equal(body.leaseId,leaseId);assert.equal(body.sceneId,sceneId);
  return Response.json({approval:{id:body.requestId,kind:request.kind,sceneId:request.sceneId,actionIndex:request.actionIndex,observedLabel:request.observedLabel,decision:'approved'}});
 },log:()=>{}});
 assert.equal(await approve(request),true);assert.equal(calls,1);
 const mismatched=createCaptureApproval({runId,leaseId,signal,post:async(_path:string,body:any)=>Response.json({approval:{id:body.requestId,kind:request.kind,sceneId:request.sceneId,actionIndex:2,observedLabel:request.observedLabel,decision:'approved'}}),log:()=>{}});
 await assert.rejects(mismatched(request),/APPROVAL_FAILED/);
});
test('automatic resolution tolerates a late target without requesting approval or replaying navigation',async()=>{
 const f=fixture('link','Biens');f.hide();
 const timer=setTimeout(()=>f.show(),100);
 try{
 const observed=[];
 const result=await performAction({...opts(f,{...a,target:'Biens'}),approveRetry:async()=>assert.fail('late target should resolve without manual retry'),onObservation:entry=>observed.push(entry)});
 assert.equal(result,'automatic-navigation');assert.equal(f.counts().gets,1);assert.equal(f.counts().clicks,0);
 assert.deepEqual(observed,[{label:'Biens',from:'/home',to:'/properties'}]);
 }finally{clearTimeout(timer);}
});

test('dynamic click is actually executed once inside approved recorder callback, never replayed on capture error',async()=>{
 const {dynamicClickBox}=await import('../src/agent/functional-capture.mjs');
 const f=fixture('button','Afficher');const evaluate=f.handle.evaluate;
 f.handle.evaluate=async fn=>fn===dynamicClickBox?{x:10,y:20,width:60,height:30}:evaluate(fn);
 const action={phase:'when',kind:'click',target:'Afficher',instruction:'click'};
 let calls=0;
 await assert.rejects(performAction({...opts(f,action),automation:null,approveAction:async()=>true,aroundClick:async execute=>{
  calls++;assert.equal(f.counts().clicks,0);await execute();throw Error('capture aborted');
 }}),/capture aborted/);
 assert.equal(calls,1);assert.equal(f.counts().clicks,1);
});
test('dynamic click rechecks geometry immediately before execution',async()=>{
 const {dynamicClickBox}=await import('../src/agent/functional-capture.mjs');
 const f=fixture('button','Afficher');const evaluate=f.handle.evaluate;let x=10;
 f.handle.evaluate=async fn=>fn===dynamicClickBox?{x,y:20,width:60,height:30}:evaluate(fn);
 const action={phase:'when',kind:'click',target:'Afficher',instruction:'click'};
 await assert.rejects(performAction({...opts(f,action),automation:null,approveAction:async()=>true,aroundClick:async execute=>{x=50;await execute();}}),/FUNCTIONAL_TARGET_CHANGED/);
 assert.equal(f.counts().clicks,0);
});

test('dynamic geometry excludes inputs, form descendants, private/disabled and covered buttons',async()=>{
 const {dynamicClickBox}=await import('../src/agent/functional-capture.mjs');
 const original=new Map(['document','innerWidth','innerHeight'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
 const element={tagName:'BUTTON',type:'button',disabled:false,closest:()=>null,getBoundingClientRect:()=>({x:10,y:20,width:60,height:30,left:10,top:20,right:70,bottom:50}),contains:(v:any)=>v===element};
 let covered=false;
 try{
  Object.defineProperties(globalThis,{innerWidth:{value:100,configurable:true},innerHeight:{value:100,configurable:true},document:{value:{elementFromPoint:()=>covered?null:element},configurable:true}});
  assert.deepEqual(dynamicClickBox(element),{x:10,y:20,width:60,height:30});
  for(const invalid of [{tagName:'INPUT'},{type:'submit'},{disabled:true},{closest:()=>({})}])assert.equal(dynamicClickBox({...element,...invalid}),null);
  covered=true;assert.equal(dynamicClickBox(element),null);
 }finally{for(const [name,descriptor] of original){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete (globalThis as any)[name];}}
});
