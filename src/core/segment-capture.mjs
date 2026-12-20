// Approved sampled capture, not native recordVideo: no unmasked recording on disk.
import {createPrivacyCapture} from './privacy.mjs';
import {performance} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdir,writeFile,rm,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
const fail=code=>{throw Error(code)};
export const segmentFailureCodes=Object.freeze(['SEGMENT_CONFIG_INVALID','SEGMENT_INVALIDATED','SEGMENT_BINDING_MISMATCH','SEGMENT_TAB_COUNT_CHANGED','SEGMENT_STABILITY_TIMEOUT','SEGMENT_CANCELLED','SEGMENT_NOT_APPROVED','SEGMENT_REVIEW_REJECTED','SEGMENT_CAPTURE_TOO_SLOW','SEGMENT_FRAME_LIMIT','SEGMENT_REVIEW_SETUP_FAILED','SEGMENT_REVIEW_DISPLAY_FAILED','SEGMENT_REVIEW_CONFIRMATION_FAILED','SEGMENT_REVIEW_FAILED','SEGMENT_WRITE_FAILED','SEGMENT_STORAGE_DENIED','SEGMENT_STORAGE_FULL','SEGMENT_STORAGE_PATH_INVALID','SEGMENT_CAPTURE_FAILED','SEGMENT_ACTION_FAILED','SEGMENT_APPROVAL_FAILED','SEGMENT_ENCODE_DENIED','SEGMENT_ENCODE_FAILED','SEGMENT_ENCODE_INVALID','SEGMENT_FAILED','CAPTURE_BLOCKED','CAPTURE_NOT_APPROVED','CAPTURE_INVALIDATED','CAPTURE_MAIN_FRAME_NAVIGATED','CAPTURE_PAGE_CLOSED','CAPTURE_STATE_CHANGED','CAPTURE_SESSION_INVALID','CAPTURE_TAB_CHANGED','CAPTURE_URL_CHANGED','CAPTURE_URL_UNSAFE','CAPTURE_PNG_INVALID','CAPTURE_SCREENSHOT_FAILED','CAPTURE_EMPTY','NAVIGATION_BLOCKED','SESSION_CLOSED','TAB_NOT_FOUND','TOUR_UNEXPECTED_PAGE','TOUR_CANCELLED']);
const safeCodes=new Set(segmentFailureCodes);
function segmentError(e,phase){
 if(safeCodes.has(e?.message))return e.message;
 if(phase==='write'){if(['EACCES','EPERM','EROFS'].includes(e?.code))return 'SEGMENT_STORAGE_DENIED';if(['ENOSPC','EDQUOT'].includes(e?.code))return 'SEGMENT_STORAGE_FULL';if(['ENOENT','ENOTDIR','ENAMETOOLONG'].includes(e?.code))return 'SEGMENT_STORAGE_PATH_INVALID';return 'SEGMENT_WRITE_FAILED';}
 return {approval:'SEGMENT_APPROVAL_FAILED',capture:'SEGMENT_CAPTURE_FAILED',review:'SEGMENT_REVIEW_FAILED'}[phase]??'SEGMENT_FAILED';
}
const png=b=>Buffer.isBuffer(b)&&b.length>=24&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a';
// Read-only geometry probe: never returns DOM text, field values, or screenshots.
export function captureLayoutSignature(){
 if(document.readyState==='loading'||document.fonts?.status==='loading'||!document.documentElement)return null;
 const root=document.documentElement;
 const parts=[innerWidth,innerHeight,scrollX,scrollY,root.scrollWidth,root.scrollHeight];
 const elements=document.querySelectorAll('main,header,nav,aside,footer,h1,h2,h3,button,a,input,select,textarea,[role="dialog"],[role="button"],[role="menu"]');
 let visible=0;
 for(let i=0;i<Math.min(elements.length,250)&&visible<80;i++){
  const r=elements[i].getBoundingClientRect();
  if(r.width<=0||r.height<=0||r.bottom<=0||r.right<=0||r.top>=innerHeight||r.left>=innerWidth)continue;
  parts.push(...[r.x,r.y,r.width,r.height].map(v=>Math.round(v)));visible++;
 }
 return parts.join(',');
}
// Matching geometry samples over 300 ms, within a ten-second bound.
// Wait for known reloads in parallel, rather than adding a second fixed delay.
async function waitForLayout(page,check,signal,quiet=()=>true){
 const deadline=performance.now()+10000;let previous=null,stableSince=0;
 while(performance.now()<deadline){
  check();
  let timer;let sample;
  try{sample=await Promise.race([page.evaluate(captureLayoutSignature),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),Math.min(750,Math.max(1,deadline-performance.now())));})]);}
  catch{check();sample=null;}finally{clearTimeout(timer);}
  check();const now=performance.now();if(now>=deadline)break;
  if(typeof sample==='string'&&sample.length>0){
   if(sample!==previous){previous=sample;stableSince=now;}
   else if(now-stableSince>=300&&quiet())return;
  }else{previous=null;stableSince=0;}
  await delay(100,undefined,{signal});
 }
 fail('SEGMENT_STABILITY_TIMEOUT');
}
export async function captureSegment({session,stage,approve,review,beforeFrame,duringCapture,extraMasks=[],seconds=3,fps=5,signal,expectedUrl,expectedTab,settleLayout=false,sampleStableState=false,outputRoot='output/core/segments'}={}) {
 if(duringCapture!==undefined&&(typeof duringCapture!=='function'||stage!=='demo-content'||!settleLayout||sampleStableState||seconds!==2||![2,5].includes(fps)||!expectedUrl||!expectedTab)||beforeFrame!==undefined&&typeof beforeFrame!=='function'||typeof sampleStableState!=='boolean'||sampleStableState&&(!settleLayout||stage!=='demo-content'||seconds!==2||fps!==2)||typeof settleLayout!=='boolean'||(settleLayout&&expectedUrl===undefined)||!['public','demo-content'].includes(stage)||typeof approve!=='function'||typeof review!=='function'||!Number.isInteger(seconds)||seconds<1||seconds>15||![1,2,3,5,6,10].includes(fps))fail('SEGMENT_CONFIG_INVALID');
 const tab=session.activeId(),page=session.page(tab),url=page.url();
 let invalidation,reason='SEGMENT_INVALIDATED',bytes=0,dir,guard,phase='stabilize',lastNavigation=performance.now();const frames=[];
 const invalidate=()=>{invalidation??='CAPTURE_PAGE_CLOSED';};
 const nav=frame=>{
  if(frame&&typeof page.mainFrame==='function'&&frame!==page.mainFrame())return;
  // Before approval, a known main frame reload at the exact URL resets the quiet window.
  // After approval starts, even a same-URL reload invalidates all approved frames.
  if(phase==='stabilize'&&expectedUrl!==undefined&&frame&&typeof page.mainFrame==='function'&&page.url()===url){lastNavigation=performance.now();return;}
  invalidation??=page.url()===url?'CAPTURE_MAIN_FRAME_NAVIGATED':'CAPTURE_URL_CHANGED';
 };
 const check=()=>{
  if(signal?.aborted)fail('SEGMENT_CANCELLED');
  if(page.isClosed())fail('CAPTURE_PAGE_CLOSED');
  if(invalidation)fail(invalidation);
  if(session.activeId()!==tab)fail('CAPTURE_TAB_CHANGED');
  if(page.url()!==url)fail('CAPTURE_URL_CHANGED');
  const tabs=session.list();
  if(expectedUrl!==undefined){if(url!==expectedUrl||tab!==expectedTab)fail('SEGMENT_BINDING_MISMATCH');if(tabs.length!==1)fail('SEGMENT_TAB_COUNT_CHANGED');}
 };
 page.on('framenavigated',nav);page.on('close',invalidate);
 try{
 check();
 if(settleLayout){await waitForLayout(page,check,signal,()=>performance.now()-lastNavigation>=1500);}
 else if(expectedUrl!==undefined){
  const deadline=performance.now()+10000;
  while(performance.now()-lastNavigation<1500){
   if(performance.now()>=deadline)fail('SEGMENT_STABILITY_TIMEOUT');
   await delay(50,undefined,{signal});check();
  }
 }
 phase='approval';check();if(await approve('reviewed-public-segment')!==true)fail('SEGMENT_NOT_APPROVED');check();
 if(settleLayout)await waitForLayout(page,check,signal);
 phase='capture';guard=createPrivacyCapture({session,extraMasks,approve:()=>{check();return true;},onBlocked:r=>{reason=r;},sink:async b=>{try{check();if(!png(b)||bytes+b.length>96*1024*1024)fail('SEGMENT_FRAME_LIMIT');bytes+=b.length;frames.push(Buffer.from(b));}finally{b.fill(0);}}});guard.setStage(stage);
 const start=performance.now(),period=1000/fps,count=seconds*fps;
 const timestamps=[];let lastStart=start;
 // Functional state illustrations are four independent masked stills, not a
 // real-time screen recording. Permit bounded acquisition jitter for those only.
 const acquisitionLimit=sampleStableState?12000:seconds*1000+period;
 for(let i=0;i<count;i++){
  const wait=(sampleStableState&&i>0?lastStart+period:start+i*period)-performance.now();if(wait>0)await delay(wait,undefined,{signal});check();
  // Refuse to silently compress time when screenshot throughput cannot keep up.
  if(performance.now()-start>=acquisitionLimit||!sampleStableState&&performance.now()-start-i*period>period)fail('SEGMENT_CAPTURE_TOO_SLOW');
  if(beforeFrame)await beforeFrame();check();
  if(duringCapture&&i===Math.ceil(fps/2)){
   if(performance.now()-start-i*period>period)fail('SEGMENT_CAPTURE_TOO_SLOW');
   try{await duringCapture();}catch{check();fail('SEGMENT_ACTION_FAILED');}
   check();if(beforeFrame)await beforeFrame();check();
   if(performance.now()-start-i*period>period)fail('SEGMENT_CAPTURE_TOO_SLOW');
  }
  lastStart=performance.now();timestamps.push(Math.round(lastStart-start));
  try{await guard.capture();}catch{check();fail(reason);}check();
 }
 const acquisitionDurationMs=Math.round(performance.now()-start);
 if(acquisitionDurationMs>acquisitionLimit)fail('SEGMENT_CAPTURE_TOO_SLOW');
 // Review callback is trusted local code. Copies are wiped afterwards.
 phase='review';const copies=frames.map(b=>Buffer.from(b));let accepted;
 try{accepted=await review(copies);}finally{copies.forEach(b=>b.fill(0));}
 check();if(accepted!==true)fail('SEGMENT_REVIEW_REJECTED');
 phase='write';await mkdir(outputRoot,{recursive:true});dir=join(await realpath(outputRoot),randomUUID());await mkdir(dir);
 for(let i=0;i<frames.length;i++){check();await writeFile(join(dir,`frame-${String(i).padStart(4,'0')}.png`),frames[i],{flag:'wx',mode:0o600});}
 check();const report={version:1,status:'sampled-segment-reviewed',fps,frames:frames.length,durationSeconds:frames.length/fps,timestampsMs:timestamps,...(duringCapture?{acquisitionMode:'dynamic-action',acquisitionDurationMs}:sampleStableState?{acquisitionMode:'sampled-state',acquisitionDurationMs}:{}),privacyReviewed:true,publicationApproved:false};
 await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2),{flag:'wx'});check();return {dir,...report};
 }catch(e){if(dir)await rm(dir,{recursive:true,force:true});fail(signal?.aborted?'SEGMENT_CANCELLED':segmentError(e,phase));}
 finally{guard?.close();frames.forEach(b=>b.fill(0));page.off('framenavigated',nav);page.off('close',invalidate);}
}
// Only reviewed frames from the caller's trusted local segment. Output is silent.
export async function encodeSegment({segment,approve}={}){
 if(segment?.status!=='sampled-segment-reviewed'||segment.privacyReviewed!==true||segment.publicationApproved!==false||![1,2,3,5,6,10].includes(segment.fps)||!Number.isInteger(segment.frames)||segment.frames<1||segment.frames>150||typeof approve!=='function'||await approve('encode-reviewed-segment')!==true)fail('SEGMENT_ENCODE_DENIED');
 const dir=await realpath(segment.dir),file=join(dir,`segment-${randomUUID()}.mp4`);
 try{await exec('ffmpeg',['-nostdin','-n','-v','error','-framerate',String(segment.fps),'-start_number','0','-i',join(dir,'frame-%04d.png'),'-frames:v',String(segment.frames*30/segment.fps),'-vf','scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30','-an','-c:v','libx264','-threads','2','-preset','veryfast','-pix_fmt','yuv420p','-map_metadata','-1','-map_chapters','-1','-video_track_timescale','90000','-movflags','+faststart',file],{timeout:120000,windowsHide:true});
 const {stdout}=await exec('ffprobe',['-v','error','-show_streams','-of','json',file],{timeout:15000,windowsHide:true});const streams=JSON.parse(stdout).streams,v=streams[0];if(streams.length!==1||v.codec_name!=='h264'||v.width!==1920||v.height!==1080||v.avg_frame_rate!=='30/1'||Math.abs(Number(v.nb_frames)/30-segment.frames/segment.fps)>1/30+1e-6)fail('SEGMENT_ENCODE_INVALID');return {file,frames:Number(v.nb_frames),durationSeconds:Number(v.nb_frames)/30,publicationApproved:false};
 }catch{await rm(file,{force:true});fail('SEGMENT_ENCODE_FAILED');}
}
