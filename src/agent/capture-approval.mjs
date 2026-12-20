import {validVisualCandidates} from './functional-visual.mjs';
import {validAutoRoute} from './functional-automation.mjs';
import {validRegion} from '../core/functional-focus.mjs';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const kinds=new Set(['session','automation','form_policy','prerequisites','open','scene','action','capture','manual','review','context-open','context-return','target-retry','target-alternative','visual-target']);
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
// No credentials, raw screenshots or field values are sent. Review accepts only masked capture callback frames.
// The API derives the request context from the persisted scenario.
export function validApprovalRequest(request){
 if(!request||!kinds.has(request.kind))return false;
 const scene=['scene','action','capture','manual','review','context-open','context-return','target-retry','target-alternative'].includes(request.kind),action=['action','capture','manual','review','context-open','context-return','target-retry','target-alternative'].includes(request.kind);
 if(request.kind==='visual-target')return Object.keys(request).every(k=>['kind','sceneId','actionIndex','candidates','frame'].includes(k))&&guid.test(request.sceneId??'')&&Number.isInteger(request.actionIndex)&&request.actionIndex>=0&&request.actionIndex<24&&validVisualCandidates(request.candidates)&&Buffer.isBuffer(request.frame)&&request.frame.length>=33&&request.frame.length<=4194304&&request.frame.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&request.frame.readUInt32BE(16)===1920&&request.frame.readUInt32BE(20)===1080;
 if(request.kind==='target-retry'||request.kind==='target-alternative')return Object.keys(request).every(k=>['kind','sceneId','actionIndex','observedLabel'].includes(k))&&guid.test(request.sceneId??'')&&Number.isInteger(request.actionIndex)&&request.actionIndex>=0&&request.actionIndex<24&&(request.kind==='target-retry'?['no_target','unresolved','dom_limit'].includes(request.observedLabel):validAutoRoute(request.observedLabel));
 if(request.kind==='review')return Object.keys(request).every(k=>['kind','sceneId','actionIndex','frames','focusRegion'].includes(k))&&guid.test(request.sceneId??'')&&Number.isInteger(request.actionIndex)&&request.actionIndex>=0&&request.actionIndex<24&&Array.isArray(request.frames)&&request.frames.length===4&&request.frames.every(f=>Buffer.isBuffer(f)&&f.length>=33&&f.length<=4194304&&f.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&f.readUInt32BE(16)===1920&&f.readUInt32BE(20)===1080)&&(request.focusRegion==null||validRegion(request.focusRegion));
 return Object.keys(request).every(k=>['kind','sceneId','actionIndex','observedLabel'].includes(k))
  &&(scene?guid.test(request.sceneId??''):request.sceneId==null)
  &&(action?Number.isInteger(request.actionIndex)&&request.actionIndex>=0&&request.actionIndex<24:request.actionIndex==null)
  &&(request.kind==='action'||request.kind==='manual'&&request.observedLabel!=null?typeof request.observedLabel==='string'&&request.observedLabel.length>=1&&request.observedLabel.length<=180&&!/[\x00-\x1f\x7f-\x9f]/.test(request.observedLabel):request.observedLabel==null);
}
export function createCaptureApproval({post,runId,leaseId,signal,pollMs=2000,waitMs=300000,log=console.log}){
 return async request=>{
  if(!validApprovalRequest(request)){log('Confirmation VideoStudio refusée · demande locale invalide');throw Error('FUNCTIONAL_APPROVAL_FAILED');}
  const requestId=randomUUID(),deadline=AbortSignal.any([signal,AbortSignal.timeout(waitMs)]);
  const body={leaseId,requestId};
  const read=async(path,payload)=>{
   deadline.throwIfAborted();
   let response;
   while(true){
    try{response=await post('/'+runId+'/'+path,payload,deadline);}catch(error){if(!deadline.aborted)log('Confirmation VideoStudio · '+request.kind+' · '+path+' · transport indisponible');throw error;}
    if(response.status!==429)break;
    const seconds=Number(response.headers.get('Retry-After')??'5');await response.body?.cancel();
    await delay((Number.isFinite(seconds)?Math.max(1,Math.min(60,seconds)):5)*1000,undefined,{signal:deadline});
   }
   if(response.status!==200){log('Confirmation VideoStudio · '+request.kind+' · '+path+' · HTTP '+response.status);await response.body?.cancel();throw Error('FUNCTIONAL_APPROVAL_FAILED');}
   let value;try{value=(await response.json())?.approval;}catch(error){log('Confirmation VideoStudio · '+request.kind+' · '+path+' · réponse illisible');throw error;}
   if(value?.id!==requestId||value.kind!==request.kind||!['pending','approved','denied'].includes(value.decision)){log('Confirmation VideoStudio · '+request.kind+' · '+path+' · réponse non corrélée');throw Error('FUNCTIONAL_APPROVAL_FAILED');}
   if(['target-retry','target-alternative'].includes(request.kind)&&(value.sceneId!==request.sceneId||value.actionIndex!==request.actionIndex||value.observedLabel!==request.observedLabel))throw Error('FUNCTIONAL_APPROVAL_FAILED');
   if(request.kind==='visual-target'&&(value.sceneId!==request.sceneId||value.actionIndex!==request.actionIndex))throw Error('FUNCTIONAL_APPROVAL_FAILED');
   deadline.throwIfAborted();return value;
  };
  try{
   let value=await (request.kind==='visual-target'?read('visual-open',{...body,sceneId:request.sceneId,actionIndex:request.actionIndex,candidates:request.candidates,frame:request.frame.toString('base64')}):request.kind==='review'?read('review-open',{...body,sceneId:request.sceneId,actionIndex:request.actionIndex,frames:request.frames.map(f=>f.toString('base64')),focusRegion:request.focusRegion??null}):read('approval-open',{...body,...request}));
   log('Confirmation demandée dans VideoStudio · '+request.kind);
   while(value.decision==='pending'){
    await delay(pollMs,undefined,{signal:deadline});
    value=await read('approval-status',body);
   }
   log('Confirmation VideoStudio · '+request.kind+' · '+(value.decision==='approved'?'acceptée':'refusée'));
   if(request.kind==='visual-target'){if(value.control!=null||value.decision==='approved'&&!request.candidates.some(c=>c.route===value.selectedVisualRoute))throw Error('FUNCTIONAL_APPROVAL_FAILED');return {approved:value.decision==='approved',route:value.decision==='approved'?value.selectedVisualRoute:null};}
   if(value.control!=null){
    if(value.decision!=='approved')throw Error('FUNCTIONAL_APPROVAL_FAILED');
    if(request.kind==='action'&&value.control==='execute-action')return true;
    if(request.kind==='manual'&&['scroll-up','scroll-down','apply-demo-value'].includes(value.control))return {approved:true,command:value.control};
    throw Error('FUNCTIONAL_APPROVAL_FAILED');
   }
   return request.kind==='review'?{approved:value.decision==='approved',focusApproved:value.decision==='approved'&&request.focusRegion!=null&&value.focusApproved===true}:value.decision==='approved';
  }catch(error){
   if(signal.aborted)signal.throwIfAborted();
   if(deadline.aborted)throw Error('FUNCTIONAL_APPROVAL_TIMEOUT');
   throw Error('FUNCTIONAL_APPROVAL_FAILED');
  }
 };
}
