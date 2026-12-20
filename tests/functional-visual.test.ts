import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {performAction} from '../src/agent/functional-capture.mjs';
import {validVisualCandidates} from '../src/agent/functional-visual.mjs';
import {observeRegion} from '../src/core/functional-focus.mjs';
import {inspectAutomationElement} from '../src/agent/functional-automation.mjs';
import {validApprovalRequest,createCaptureApproval} from '../src/agent/capture-approval.mjs';
const signal=new AbortController().signal,origin='https://demo.test',route='/properties',region={x:10,y:20,width:30,height:5};
const candidate={route,region};
const action={phase:'when',kind:'navigate',target:'Ouvrir la liste des biens',instruction:'Ouvrir la page'};
function fixture(){
 let url=origin+'/home',href=origin+route,gets=0,clicks=0,box=region;
 const handle={evaluate:async(fn:any)=>fn===inspectAutomationElement?{kind:'link',text:'Biens',href}:fn===observeRegion?box:{kind:'link',label:'Biens'},dispose:async()=>{},click:async()=>{clicks++;}};
 const page={url:()=>url,locator:()=>({elementHandles:async()=>[handle]}),goto:async(dest:string)=>{gets++;url=dest;return {ok:()=>true};}};
 const opts={session:{page:()=>page,activeId:()=> 'tab',list:()=>[{}]},tab:'tab',origin,action,client:{chat:async()=>assert.fail('unexpected model')},model:'test',approve:async()=>assert.fail('unexpected approval'),signal,automation:{routes:[route],verifyVisible:true}};
 return {opts,counts:()=>({gets,clicks}),move:()=>{box={...region,x:11};},change:()=>{href=origin+'/other';}};
}
test('candidate set must be bounded, distinct and have valid geometry',()=>{
 assert.equal(validVisualCandidates([candidate]),true);
 for(const x of [[],[candidate,candidate],[{...candidate,route:'https://demo.test/properties'}],[{...candidate,region:{...region,width:100}}],Array.from({length:9},(_,i)=>({...candidate,route:'/p'+i}))])assert.equal(validVisualCandidates(x),false);
});
test('visual selection precedes navigation and uses an exact GET, never a click',async()=>{
 const f=fixture();assert.equal(await performAction({...f.opts,chooseVisual:async(c:any,check:any)=>{assert.deepEqual(c,[candidate]);await check();assert.deepEqual(f.counts(),{gets:0,clicks:0});return route;}}),'manual');assert.deepEqual(f.counts(),{gets:1,clicks:0});
});
test('refusal, unoffered route and changed geometry or URL prevent navigation',async()=>{
 for(const [choice,change,reason] of [[false,'','DECLINED'],['/unknown','','APPROVAL_FAILED'],[route,'move','TARGET_CHANGED'],[route,'change','TARGET_CHANGED']] as const){
  const f=fixture();await assert.rejects(performAction({...f.opts,chooseVisual:async()=>{if(change)f[change]();return choice;}}),new RegExp(reason));assert.deepEqual(f.counts(),{gets:0,clicks:0});
 }
});
test('visual transport binds a single masked frame to the request and rejects unoffered routes',async()=>{
 const sceneId=randomUUID(),runId=randomUUID(),leaseId=randomUUID(),frame=Buffer.alloc(33);
 Buffer.from('89504e470d0a1a0a','hex').copy(frame);frame.writeUInt32BE(1920,16);frame.writeUInt32BE(1080,20);
 const req={kind:'visual-target',sceneId,actionIndex:1,candidates:[candidate],frame};
 assert.equal(validApprovalRequest(req),true);assert.equal(validApprovalRequest({...req,candidates:[]}),false);
 const approve=(selectedVisualRoute:string)=>createCaptureApproval({runId,leaseId,signal,post:async(path:string,body:any)=>{assert.equal(path,'/'+runId+'/visual-open');assert.equal(body.leaseId,leaseId);assert.equal(body.frame,frame.toString('base64'));return Response.json({approval:{id:body.requestId,kind:req.kind,sceneId,actionIndex:1,decision:'approved',selectedVisualRoute}});},log:()=>{}});
 assert.deepEqual(await approve(route)(req),{approved:true,route});await assert.rejects(approve('/unknown')(req),/APPROVAL_FAILED/);
});
