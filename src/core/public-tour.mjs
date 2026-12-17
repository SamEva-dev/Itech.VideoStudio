// BACK-011: locally approved, read-only public tour; reuses reviewed segment capture.
import {createNavigationSession,createOriginPolicy} from './navigation.mjs';
import {executeTourInteraction,validateInteraction} from './tour-interactions.mjs';
import {captureSegment,encodeSegment,segmentFailureCodes} from './segment-capture.mjs';
import {mkdir,writeFile,rm,realpath} from 'node:fs/promises';
import {join,basename,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
const require=(ok,code)=>{if(!ok)throw Error(code);};
const shape=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k));
export function validatePublicTour(p){
 require(shape(p,['version','environment','origins','allowLoopbackHttp','steps','extraMasks','publicationApproved'])&&p.version===1&&p.environment==='isolated-test'&&p.publicationApproved===false,'TOUR_PROFILE_INVALID');
 require(Array.isArray(p.origins)&&p.origins.length<=8&&(p.allowLoopbackHttp===undefined||typeof p.allowLoopbackHttp==='boolean'),'TOUR_PROFILE_INVALID');
 const policy=createOriginPolicy(p.origins,{allowLoopbackHttp:p.allowLoopbackHttp===true});
 require(Array.isArray(p.steps)&&p.steps.length>0&&p.steps.length<=20,'TOUR_STEPS_INVALID');
 require(Array.isArray(p.extraMasks??[])&&(p.extraMasks??[]).length<=100&&(p.extraMasks??[]).every(x=>typeof x==='string'&&x.trim()&&x.length<=500),'TOUR_MASKS_INVALID');
 const ids=new Set();
 for(const [index,s] of p.steps.entries()){
  require(shape(s,['id','url','seconds','fps','action','target','timeoutSeconds','expectedUrl'])&&typeof s.id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9-]{0,63}$/.test(s.id)&&!ids.has(s.id),'TOUR_STEP_INVALID');ids.add(s.id);
  require(Number.isInteger(s.seconds)&&s.seconds>=1&&s.seconds<=15&&[1,2,3,5,6,10].includes(s.fps),'TOUR_STEP_INVALID');
  if(s.action===undefined||s.action==='navigate'){
   require(s.target===undefined&&s.timeoutSeconds===undefined&&typeof s.url==='string','TOUR_STEP_INVALID');const u=new URL(policy.assert(s.url));require(!u.search&&!u.hash,'TOUR_STEP_INVALID');
   if(s.expectedUrl!==undefined){require(typeof s.expectedUrl==='string'&&!/[?*#\\\s]/.test(s.expectedUrl),'TOUR_STEP_INVALID');const destination=new URL(policy.assert(s.expectedUrl));require(destination.origin===u.origin&&!destination.search&&!destination.hash,'TOUR_STEP_INVALID');}
  }else{require(index>0&&s.url===undefined,'TOUR_STEP_INVALID');validateInteraction(s,policy);}
 }
 return structuredClone(p);
}
// Diagnostics expose only an allow-listed code, a step ordinal and a phase, never URLs, selectors or raw errors.
const safeCodes=new Set([...segmentFailureCodes,'TOUR_NOT_APPROVED','TOUR_CANCELLED','TOUR_UNEXPECTED_PAGE','TOUR_TARGET_AMBIGUOUS','TOUR_TARGET_UNSUPPORTED','TOUR_INTERACTION_FAILED','TOUR_INTERACTION_INVALID','NAVIGATION_FAILED','NAVIGATION_BLOCKED','ORIGIN_DENIED','TAB_NOT_FOUND','SESSION_CLOSED','SEGMENT_INVALIDATED','CAPTURE_MAIN_FRAME_NAVIGATED','CAPTURE_URL_CHANGED','TOUR_EXPECTED_DESTINATION_TIMEOUT']);
export function captureDiagnostic(error,step,phase){return {code:safeCodes.has(error?.message)?error.message:'CAPTURE_STEP_FAILED',step,phase};}
const digest=async file=>{const h=createHash('sha256');for await(const chunk of createReadStream(file))h.update(chunk);return h.digest('hex');};
export async function runPublicTour({profile,browser,approve,review,signal,source,outputRoot='output/core/public-tours',services={},onFailure}){
 const p=validatePublicTour(profile);require(typeof approve==='function'&&typeof review==='function','TOUR_REVIEW_REQUIRED');
 const check=()=>require(!signal?.aborted,'TOUR_CANCELLED');
 const ask=async (kind,step)=>{check();require(await approve(kind,step)===true,'TOUR_NOT_APPROVED');check();};
 await ask('isolated-test',null);let dir,session,ordinal=0,phase='setup';const entries=[];
 try{
 await mkdir(outputRoot,{recursive:true});dir=join(await realpath(outputRoot),randomUUID());await mkdir(dir,{mode:0o700});
 session=await (services.navigation??createNavigationSession)(browser,{origins:p.origins,allowLoopbackHttp:p.allowLoopbackHttp===true});
 const tab=await session.open();
 const policy=createOriginPolicy(p.origins,{allowLoopbackHttp:p.allowLoopbackHttp===true});
 let expectedPage;
 const assertPage=()=>{check();require(session.page(tab).url()===expectedPage&&session.activeId()===tab&&session.list().length===1,'TOUR_UNEXPECTED_PAGE');};
 for(const step of p.steps){
 ordinal++;phase=step.action===undefined||step.action==='navigate'?'navigate':'interaction';
 if(step.action===undefined||step.action==='navigate'){
 await ask('navigate',step);await session.navigate(tab,step.url);check();
 expectedPage=new URL(step.expectedUrl??step.url).href;
 // A declared redirect is not permission to capture any intermediate page.
 // Wait for the exact URL before starting the capture guard or asking for review.
 if(step.expectedUrl!==undefined&&session.page(tab).url()!==expectedPage){
  try{await session.page(tab).waitForURL(u=>u.href===expectedPage,{timeout:15000,waitUntil:'domcontentloaded'});}
  catch{check();session.list();require(false,'TOUR_EXPECTED_DESTINATION_TIMEOUT');}
 }
 assertPage();
 }else{assertPage();await ask('interaction',step);assertPage();await executeTourInteraction({session,tab,step,policy,signal});expectedPage=step.expectedUrl?new URL(step.expectedUrl).href:expectedPage;assertPage();}
 phase='capture';
 let segment;
 // A reload at the same approved destination may happen during startup. Retry only
 // capture, never the action, with fresh approval; do not retry once review starts.
 for(let attempt=1;attempt<=2;attempt++){
  let reviewStarted=false,approvalRefused=false;
  try{
   segment=await (services.capture??captureSegment)({session,stage:'public',seconds:step.seconds,fps:step.fps,extraMasks:p.extraMasks??[],signal,outputRoot:dir,expectedUrl:expectedPage,expectedTab:tab,approve:async()=>{assertPage();const ok=await approve('capture',step,{attempt});approvalRefused=ok!==true;assertPage();return ok;},review:async frames=>{reviewStarted=true;assertPage();const ok=await review(step,frames);assertPage();return ok;}});break;
  }catch(e){
   if(attempt!==1||reviewStarted||approvalRefused||e?.message!=='CAPTURE_MAIN_FRAME_NAVIGATED')throw e;
   assertPage(); // no retry on changed destination, tab, or blocked session
  }
 }
 check();phase='encode';const clip=await (services.encode??encodeSegment)({segment,approve:()=>approve('encode',step)});check();
 entries.push({stepId:step.id,action:step.action??'navigate',clip:join(basename(segment.dir),basename(clip.file)).replaceAll('\\','/'),sha256:await digest(clip.file),frames:clip.frames,durationSeconds:clip.durationSeconds,timestampsMs:segment.timestampsMs});
 }
 phase='report';
 const report={version:1,...(source?{source}:{}),status:'public-tour-captured',publicationApproved:false,humanFinalReviewRequired:true,steps:entries};
 await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2),{flag:'wx',mode:0o600});check();return {dir,...report};
 }catch(e){if(typeof onFailure==='function'){try{onFailure(captureDiagnostic(e,ordinal,phase));}catch{/* diagnostics must not interfere with cleanup */}}if(dir)await rm(dir,{recursive:true,force:true});throw e;}finally{await session?.close();}
}
