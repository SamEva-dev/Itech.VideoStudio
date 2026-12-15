// CORE-007B: reviewed still frames only; no continuous browser recording.
import {runAuthWorkflow,validateAuthProfile} from './authentication.mjs';
import {createPrivacyCapture} from './privacy.mjs';
import {mkdir,mkdtemp,writeFile,rename,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
const points=[['register-empty','register','public'],['login-empty','login','public'],['authenticated-home','protected','demo-content']];
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
// Trusted operator and browser required. No account data, URLs or arbitrary logs in the manifest.
export async function runCapturedAuthWorkflow(browser,profile,{approve,assist,emailAdapter,reviewFrame,extraMasks=[],outputRoot='output/core/auth-captures'}={}){
 const p=validateAuthProfile(profile);
 if(typeof approve!=='function'||typeof assist!=='function'||typeof reviewFrame!=='function')throw Error('CAPTURE_OPERATOR_REQUIRED');
 if(!Array.isArray(extraMasks)||extraMasks.some(s=>typeof s!=='string'||!s.trim()))throw Error('CAPTURE_MASKS_INVALID');
 if(Object.values(p.urls).some(x=>{const u=new URL(x);return u.search||u.hash;}))throw Error('CAPTURE_ROUTE_UNSAFE');
 const frames=[];let report, temp;
 try{
  report=await runAuthWorkflow(browser,p,{approve,assist,emailAdapter,captureCheckpoint:async(id,{session,tab})=>{
   const point=points[frames.length];if(!point||id!==point[0]||session.activeId()!==tab||session.page(tab).url()!==p.urls[point[1]])throw Error('CAPTURE_ROUTE_MISMATCH');
   let reason='CAPTURE_BLOCKED'; const page=session.page(tab);const capture=createPrivacyCapture({session,extraMasks,onBlocked:code=>{reason=code;},approve:async()=>{
    // Check route and active tab both before and after the operator review.
    if(page.url()!==p.urls[point[1]]||session.activeId()!==tab)return false;
    return await reviewFrame(id,{session,tab})===true&&page.url()===p.urls[point[1]]&&session.activeId()===tab;
   },sink:async(buffer)=>{
    try{if(buffer.length<24||buffer.length>20*1024*1024||!buffer.subarray(0,8).equals(signature))throw Error('CAPTURE_PNG_INVALID');frames.push({id,buffer:Buffer.from(buffer)});}finally{buffer.fill(0);}
   }});
   try{capture.setStage(point[2]);await capture.capture();return true;}catch{throw Error(reason);}finally{capture.close();}
  }});
  if(report.status!=='auth-workflow-passed-assisted'||frames.length!==points.length)return {...report,capturePerformed:false,frames:[],privacyReviewed:false};
  // Only release the local stills after the complete workflow has succeeded.
  const root=resolve(outputRoot);await mkdir(root,{recursive:true});temp=await mkdtemp(join(root,'.pending-'));
  const manifest={...report,status:'auth-stills-complete',capturePerformed:true,recordingPerformed:false,privacyReviewed:false,publicationApproved:false,frames:frames.map(f=>({id:f.id,file:`${f.id}.png`,kind:'still',reviewRequired:true}))};
  for(const f of frames)await writeFile(join(temp,`${f.id}.png`),f.buffer,{flag:'wx',mode:0o600});
  await writeFile(join(temp,'report.json'),JSON.stringify(manifest,null,2),{flag:'wx',mode:0o600});
  const dir=join(root,randomUUID());await rename(temp,dir);temp=undefined;return {...manifest,dir};
 }catch{return {version:1,status:'auth-capture-blocked',accountMayExist:report?.accountMayExist??true,capturePerformed:false,recordingPerformed:false,privacyReviewed:false,executionApproved:false,publicationApproved:false,frames:[]};}
 finally{for(const f of frames)f.buffer.fill(0);if(temp)await rm(temp,{recursive:true,force:true});}
}
