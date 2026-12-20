import {validObservation} from './functional-focus.mjs';
import {open,lstat,realpath} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
const require=(ok,code)=>{if(!ok)throw Error(code);};
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const clipPattern=/^[a-zA-Z0-9-]{1,80}\/segment-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.mp4$/i;
export async function verifyTour(reportPath){
 const file=resolve(reportPath);const stat=await lstat(file);require(stat.isFile()&&stat.size>0&&stat.size<=256*1024,'TOUR_VERIFY_REPORT');
 const root=await realpath(dirname(file));const handle=await open(file,'r');let report;
 try{require((await handle.stat()).size<=256*1024,'TOUR_VERIFY_REPORT');const data=Buffer.alloc(256*1024+1);const {bytesRead}=await handle.read(data,0,data.length,0);require(bytesRead<=256*1024,'TOUR_VERIFY_REPORT');report=JSON.parse(data.subarray(0,bytesRead).toString('utf8'));}finally{await handle.close();}
 const s=report?.source,functional=report?.version===2;require((functional?report.status==='functional-tour-captured':report?.version===1&&report.status==='public-tour-captured')&&report.publicationApproved===false&&report.humanFinalReviewRequired===true&&s&&[s.workspaceId,s.projectId,s.scenarioId].every(v=>typeof v==='string'&&guid.test(v))&&Number.isSafeInteger(s.revision)&&s.revision>0,'TOUR_VERIFY_REPORT');
 require(Array.isArray(report.steps)&&report.steps.length>=1&&report.steps.length<=20,'TOUR_VERIFY_REPORT');
 const ids=new Set(),names=new Set(),verified=[];
 for(const step of report.steps){
  require(step&&typeof step.stepId==='string'&&guid.test(step.stepId)&&!ids.has(step.stepId)&&(functional?step.action==='functional-scene'&&Number.isInteger(step.actionCount)&&step.actionCount>=3&&step.actionCount<=24&&Number.isInteger(step.verificationCount)&&step.verificationCount>=1&&step.verificationCount<=step.actionCount&&step.durationSeconds===2*step.actionCount:['navigate','click','wait-visible','fill-demo','submit-demo'].includes(step.action))&&typeof step.clip==='string'&&clipPattern.test(step.clip)&&!names.has(step.clip.split('/')[1].toLowerCase())&&typeof step.sha256==='string'&&/^[a-f0-9]{64}$/.test(step.sha256)&&Number.isSafeInteger(step.frames)&&step.frames>=(functional?180:30)&&step.frames<=(functional?1440:450)&&Number.isFinite(step.durationSeconds)&&Math.abs(step.durationSeconds-step.frames/30)<1e-6,'TOUR_VERIFY_STEP');
  require(step.focus==null||functional&&validObservation(step.focus,step.actionCount),'TOUR_VERIFY_FOCUS');
  const auto=step.automaticCount!=null||step.automaticVerificationCount!=null;
  require(!auto||(functional&&Number.isInteger(step.automaticCount)&&Number.isInteger(step.automaticVerificationCount)&&step.automaticVerificationCount>=0&&step.automaticCount>=step.automaticVerificationCount&&step.automaticCount<=step.actionCount&&step.automaticVerificationCount<=step.verificationCount),'TOUR_VERIFY_AUTOMATION');
  const forms=step.automaticInputCount!=null||step.automaticFieldCheckCount!=null;
  require(!forms||(auto&&functional&&Number.isInteger(step.automaticInputCount)&&Number.isInteger(step.automaticFieldCheckCount)&&step.automaticInputCount>=0&&step.automaticFieldCheckCount>=0&&step.automaticInputCount<=step.automaticCount-step.automaticVerificationCount&&step.automaticFieldCheckCount<=step.automaticVerificationCount),'TOUR_VERIFY_FORM_PROOF');
  ids.add(step.stepId);names.add(step.clip.split('/')[1].toLowerCase());
  const [folder,name]=step.clip.split('/');const parent=join(root,folder),path=join(parent,name);
  require((await lstat(parent)).isDirectory()&&(await lstat(path)).isFile()&&await realpath(path)===path,'TOUR_VERIFY_PATH');
  const h=await open(path,'r');let hash,size;
  try{const before=await h.stat();size=before.size;require(size>0&&size<=50*1024*1024,'TOUR_VERIFY_SIZE');const digest=createHash('sha256');let total=0;for await(const chunk of h.createReadStream({autoClose:false})){total+=chunk.length;require(total<=50*1024*1024,'TOUR_VERIFY_SIZE');digest.update(chunk);}hash=digest.digest('hex');require(total===size&&hash===step.sha256,'TOUR_VERIFY_HASH');}finally{await h.close();}
  const {stdout}=await exec('ffprobe',['-v','error','-show_streams','-of','json',path],{timeout:15000,maxBuffer:1024*1024,windowsHide:true});
  const streams=JSON.parse(stdout).streams,v=streams?.[0];require(streams?.length===1&&v?.codec_type==='video'&&v.codec_name==='h264'&&v.width===1920&&v.height===1080&&v.avg_frame_rate==='30/1'&&Number(v.nb_frames)===step.frames&&Math.abs(Number(v.duration)-step.durationSeconds)<0.04,'TOUR_VERIFY_MEDIA');
  verified.push({stepId:step.stepId,action:step.action,clip:step.clip,sha256:hash,bytes:size,frames:step.frames,durationSeconds:step.durationSeconds,...(step.focus?{focus:step.focus}:{}),...(functional?{actionCount:step.actionCount,verificationCount:step.verificationCount,...(auto?{automaticCount:step.automaticCount,automaticVerificationCount:step.automaticVerificationCount,...(forms?{automaticInputCount:step.automaticInputCount,automaticFieldCheckCount:step.automaticFieldCheckCount}:{})}:{})}:{})});
 }
 return {version:functional?2:1,status:'verified-for-manual-import',source:s,publicationApproved:false,humanFinalReviewRequired:true,steps:verified};
}
