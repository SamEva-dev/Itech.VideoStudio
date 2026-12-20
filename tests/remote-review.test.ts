import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createCaptureApproval,validApprovalRequest} from '../src/agent/capture-approval.mjs';
function frame(){const b=Buffer.alloc(33);Buffer.from('89504e470d0a1a0a','hex').copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12);b.writeUInt32BE(1920,16);b.writeUInt32BE(1080,20);return b;}
const review={kind:'review',sceneId:randomUUID(),actionIndex:0,frames:Array.from({length:4},frame)};
test('review accepts bounded masked frame payload and rejects malformed context',()=>{
 assert.ok(validApprovalRequest(review));
 assert.ok(validApprovalRequest({kind:'manual',sceneId:review.sceneId,actionIndex:0}));
 for(const bad of [{...review,frames:[frame()]},{...review,frames:[Buffer.alloc(4194305),...review.frames.slice(1)]},{...review,frames:[Buffer.alloc(33),...review.frames.slice(1)]},{...review,secret:'x'}])assert.equal(validApprovalRequest(bad),false);
});
test('review sends frames once and polls only correlated identifiers; denial never approves focus',async()=>{
 for(const decision of ['approved','denied']){
  const calls:any[]=[];const leaseId=randomUUID();const runId=randomUUID();
  const post=async(path:string,body:any)=>{calls.push({path,body});return Response.json({approval:{id:body.requestId,kind:'review',decision:calls.length===1?'pending':decision,focusApproved:true}});};
  const approve=createCaptureApproval({post,runId,leaseId,signal:new AbortController().signal,pollMs:1,log:()=>{}});
  assert.deepEqual(await approve(review),{approved:decision==='approved',focusApproved:false});
  assert.equal(calls[0].path,'/'+runId+'/review-open');assert.deepEqual(calls[0].body.frames,review.frames.map(f=>f.toString('base64')));
  assert.deepEqual(calls[1].body,{leaseId,requestId:calls[0].body.requestId});
 }
});
test('rate limited frame upload retries the exact same request within deadline',async()=>{
 const calls:any[]=[];const post=async(path:string,body:any)=>{calls.push({path,body});return calls.length===1?new Response(null,{status:429,headers:{'Retry-After':'1'}}):Response.json({approval:{id:body.requestId,kind:'review',decision:'approved'}});};
 const approve=createCaptureApproval({post,runId:randomUUID(),leaseId:randomUUID(),signal:new AbortController().signal,waitMs:4000,log:()=>{}});
 assert.deepEqual(await approve(review),{approved:true,focusApproved:false});assert.deepEqual(calls[0],calls[1]);
});
