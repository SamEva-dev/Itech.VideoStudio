import {validObservation,focusAction} from '../core/functional-focus.mjs';
import {verifyTour} from '../core/verify-tour.mjs';
import {validateAutomation,acceptsAutomationProof} from './functional-automation.mjs';
import {readFile,lstat,realpath} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export async function uploadVerifiedCapture({reportPath,bundle,base,runId,leaseId,key,signal,send=fetch,verify=verifyTour,uploaded}){
 const report=await verify(reportPath),s=bundle?.scenario,source=report.source;
 if(!s||!source||source.workspaceId!==s.workspaceId||source.projectId!==s.projectId||source.scenarioId!==s.id||source.revision!==s.revision||!guid.test(runId)||!guid.test(leaseId))throw Error('CAPTURE_UPLOAD_SCOPE');
 const functional=bundle.version===2,automation=validateAutomation(bundle.automation);
 if(!functional&&(automation||report.steps.some(s=>s.focus!=null)))throw Error('CAPTURE_UPLOAD_SCOPE');
 if(functional?report.version!==2:report.version===2)throw Error('CAPTURE_UPLOAD_SCOPE');
 const input=functional?bundle.scenes:bundle.steps;
 if(!Array.isArray(input))throw Error('CAPTURE_UPLOAD_STEPS');
 const steps=new Set(input.map(x=>x.id));
 if(functional&&report.steps.some(step=>{const plan=input.find(x=>x.id===step.stepId)?.plan;return !plan||step.actionCount!==plan.actions.length||step.verificationCount!==plan.actions.filter(x=>x.kind==='verify').length||step.durationSeconds!==2*plan.actions.length||!acceptsAutomationProof(automation,plan,step)||step.focus!=null&&(!bundle.focus||!validObservation(step.focus,step.actionCount)||!focusAction(plan.actions[step.focus.actionIndex]));}))throw Error('CAPTURE_UPLOAD_PROOF');
 if(report.steps.length!==steps.size||report.steps.some(x=>!steps.delete(x.stepId))||steps.size)throw Error('CAPTURE_UPLOAD_STEPS');
 const root=await realpath(dirname(resolve(reportPath)));
 for(const step of report.steps){
  signal.throwIfAborted();
  // Only entries acknowledged by this worker during this lease may be skipped.
  // verifyTour has already checked the complete report including hashes and media.
  const proof=JSON.stringify(step);
  if(uploaded?.has(step.stepId)){
   if(uploaded.get(step.stepId)!==proof)throw Error('CAPTURE_UPLOAD_PROOF_CHANGED');
   continue;
  }
  const path=resolve(root,step.clip);
  if(!/^[a-zA-Z0-9-]{1,80}\/segment-[a-f0-9-]{36}\.mp4$/i.test(step.clip)||!guid.test(step.stepId)||!(await lstat(path)).isFile()||await realpath(path)!==path||step.bytes<16||step.bytes>52428800)throw Error('CAPTURE_UPLOAD_PATH');
  const bytes=await readFile(path);if(bytes.length!==step.bytes||createHash('sha256').update(bytes).digest('hex')!==step.sha256)throw Error('CAPTURE_UPLOAD_HASH');
  const url=new URL(`${base.pathname}/${runId}/segments/${step.stepId}`,base);url.searchParams.set('leaseId',leaseId);url.searchParams.set('sha256',step.sha256);if(functional){for(const name of ['durationSeconds','actionCount','verificationCount',...(automation?['automaticCount','automaticVerificationCount',...(automation.formRoutes?.length?['automaticInputCount','automaticFieldCheckCount']:[])]:[])])url.searchParams.set(name,String(step[name]));}
  if(step.focus){const f=step.focus,r=f.region;url.searchParams.set('focus',[f.actionIndex,r.x,r.y,r.width,r.height].join(','));}
  let done=false;
  for(let i=0;i<3;i++){
   signal.throwIfAborted();let response;
   try{response=await send(url,{method:'POST',headers:{'X-Agent-Key':key,'Content-Type':'video/mp4','Content-Length':String(bytes.length)},body:bytes,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(55000)])});}catch{signal.throwIfAborted();}
   let wait=1000*(i+1);
   if(response){if(response.status===200||response.status===201){let result;try{result=await response.json();}catch{signal.throwIfAborted();if(i<2)await delay(wait,undefined,{signal});continue;}if(!guid.test(result?.mediaId??''))throw Error('CAPTURE_UPLOAD_RESPONSE');done=true;break;}if(response.status===429){const seconds=Number(response.headers.get('Retry-After'));wait=Number.isFinite(seconds)&&seconds>0?Math.min(60000,seconds*1000):10000;}await response.body?.cancel();if(![408,429,500,502,503,504].includes(response.status))throw Error('CAPTURE_UPLOAD_REJECTED');}
   if(i<2)await delay(wait,undefined,{signal});
  }
  if(!done)throw Error('CAPTURE_UPLOAD_UNAVAILABLE');
  uploaded?.set(step.stepId,proof);
 }
}
