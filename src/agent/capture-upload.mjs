import {verifyTour} from '../core/verify-tour.mjs';
import {readFile,lstat,realpath} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export async function uploadVerifiedCapture({reportPath,bundle,base,runId,leaseId,key,signal,send=fetch,verify=verifyTour}){
 const report=await verify(reportPath),s=bundle?.scenario,source=report.source;
 if(!s||!source||source.workspaceId!==s.workspaceId||source.projectId!==s.projectId||source.scenarioId!==s.id||source.revision!==s.revision||!guid.test(runId)||!guid.test(leaseId))throw Error('CAPTURE_UPLOAD_SCOPE');
 const steps=new Set(bundle.steps.map(x=>x.id));
 if(report.steps.length!==steps.size||report.steps.some(x=>!steps.delete(x.stepId))||steps.size)throw Error('CAPTURE_UPLOAD_STEPS');
 const root=await realpath(dirname(resolve(reportPath)));
 for(const step of report.steps){
  signal.throwIfAborted();
  const path=resolve(root,step.clip);
  if(!/^[a-zA-Z0-9-]{1,80}\/segment-[a-f0-9-]{36}\.mp4$/i.test(step.clip)||!guid.test(step.stepId)||!(await lstat(path)).isFile()||await realpath(path)!==path||step.bytes<16||step.bytes>52428800)throw Error('CAPTURE_UPLOAD_PATH');
  const bytes=await readFile(path);if(bytes.length!==step.bytes||createHash('sha256').update(bytes).digest('hex')!==step.sha256)throw Error('CAPTURE_UPLOAD_HASH');
  const url=new URL(`${base.pathname}/${runId}/segments/${step.stepId}`,base);url.searchParams.set('leaseId',leaseId);url.searchParams.set('sha256',step.sha256);
  let done=false;
  for(let i=0;i<3;i++){
   signal.throwIfAborted();let response;
   try{response=await send(url,{method:'POST',headers:{'X-Agent-Key':key,'Content-Type':'video/mp4','Content-Length':String(bytes.length)},body:bytes,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(55000)])});}catch{signal.throwIfAborted();}
   let wait=1000*(i+1);
   if(response){if(response.status===200||response.status===201){const result=await response.json();if(!guid.test(result?.mediaId??''))throw Error('CAPTURE_UPLOAD_RESPONSE');done=true;break;}if(response.status===429){const seconds=Number(response.headers.get('Retry-After'));wait=Number.isFinite(seconds)&&seconds>0?Math.min(60000,seconds*1000):10000;}await response.body?.cancel();if(![408,429,500,502,503,504].includes(response.status))throw Error('CAPTURE_UPLOAD_REJECTED');}
   if(i<2)await delay(wait,undefined,{signal});
  }
  if(!done)throw Error('CAPTURE_UPLOAD_UNAVAILABLE');
 }
}
