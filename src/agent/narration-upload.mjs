import {readFile,lstat,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {verifyNarrationPackage} from '../core/verify-narration-package.mjs';
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const fail=()=>{throw Error('NARRATION_UPLOAD_INVALID');};
const hash=b=>createHash('sha256').update(b).digest('hex');
async function readBound(root,path,max){const full=join(root,path),st=await lstat(full);if(!st.isFile()||st.size<16||st.size>max||await realpath(full)!==full)fail();const bytes=await readFile(full);if(bytes.length!==st.size)fail();return bytes;}
export async function uploadVerifiedNarration({dir,bundle,base,runId,leaseId,key,signal,send=fetch,verify=verifyNarrationPackage,sleep=delay}){
 const checked=await verify(dir),root=await realpath(dir);
 if(!guid.test(runId)||!guid.test(leaseId)||!['workspaceId','projectId','scenarioId','revision'].every(k=>checked.source?.[k]===bundle?.[k])||!Array.isArray(bundle.segments))fail();
 const inventory=JSON.parse(await readBound(root,'inventory.json',1048576));
 const metadata=async name=>{const entry=inventory.files.find(x=>x.kind==='metadata'&&x.path===name);const bytes=await readBound(root,name,1048576);if(!entry||entry.bytes!==bytes.length||entry.sha256!==hash(bytes))fail();return JSON.parse(bytes.toString('utf8'));};
 const manifest=await metadata('manifest.json'),timing=await metadata('timing.json');
 if(!['workspaceId','projectId','scenarioId','revision'].every(k=>inventory.source?.[k]===bundle[k]&&timing.source?.[k]===bundle[k])||timing.model!==bundle.model||!Array.isArray(manifest.scenes)||manifest.scenes.length!==bundle.segments.length||!Array.isArray(timing.captureSegments)||timing.captureSegments.length!==manifest.scenes.length)fail();
 const expected=new Map(bundle.segments.map(x=>[x.stepId,x]));
 const texts=[];const entries=[];
 for(const [i,s] of manifest.scenes.entries()){
  const capture=timing.captureSegments[i],ref=expected.get(s.id);
  if(!guid.test(s.id)||!ref||capture.stepId!==s.id||capture.sha256!==ref.sha256.toLowerCase()||!['fr','en'].every(l=>typeof s.narration?.[l]==='string'&&s.narration[l].trim()&&s.narration[l].length<=350))fail();
  expected.delete(s.id);texts.push({stepId:s.id,fr:s.narration.fr,en:s.narration.en});
  for(const lang of ['fr','en'])entries.push({stepId:s.id,lang,kind:'audio',path:`${lang}/${s.id}.wav`});
 }
 if(expected.size)fail();
 for(const lang of ['fr','en'])entries.push({lang,kind:'subtitle',path:`${lang}.srt`});
 for(const file of entries){
  signal.throwIfAborted();
  const expected=inventory.files.filter(x=>x.path===file.path&&x.kind===file.kind&&x.lang===file.lang&&x.stepId===file.stepId);
  if(expected.length!==1)fail();
  const bytes=await readBound(root,file.path,file.kind==='audio'?52428800:1048576),sha=hash(bytes);
  if(bytes.length!==expected[0].bytes||sha!==expected[0].sha256)fail();
  const url=new URL(`${base.pathname}/${runId}/narration-assets`,base);url.searchParams.set('leaseId',leaseId);url.searchParams.set('sha256',sha);url.searchParams.set('language',file.lang);if(file.stepId)url.searchParams.set('stepId',file.stepId);
  let done=false;
  for(let i=0;i<4;i++){
   signal.throwIfAborted();let response;try{response=await send(url,{method:'POST',headers:{'X-Agent-Key':key,'Content-Type':file.kind==='audio'?'audio/wav':'application/x-subrip','Content-Length':String(bytes.length)},body:bytes,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(55000)])});}catch{signal.throwIfAborted();}
   let wait=1000*(i+1);
   if(response){if(response.status===200||response.status===201){let result;try{result=await response.json();}catch{signal.throwIfAborted();if(i<3)await sleep(wait,undefined,{signal});continue;}if(!guid.test(result?.mediaId??''))fail();done=true;break;}if(response.status===429){const seconds=Number(response.headers.get('Retry-After'));wait=Number.isFinite(seconds)&&seconds>0?Math.min(60000,seconds*1000):60000;}await response.body?.cancel();if(![408,429,500,502,503,504].includes(response.status))throw Error('NARRATION_UPLOAD_REJECTED');}
   if(i<3)await sleep(wait,undefined,{signal});
  }
  if(!done)throw Error('NARRATION_UPLOAD_UNAVAILABLE');
 }
 return texts;
}
