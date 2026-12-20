import {createPrivacyCapture} from '../core/privacy.mjs';
// Best-effort observation of the exact production browser. No video, no disk,
// no DOM/session data, no recording during manual input or foreign origins.
export function createRecorderPreview({post,runId,leaseId,signal,log=console.warn}){
 let lastFailure='';
 const failed=code=>{if(code!==lastFailure){lastFailure=code;log('Aperçu masqué · '+code);}};
 return async ({state,sceneId,actionIndex,frame})=>{
  if(signal.aborted)return;
  if(frame!=null&&(!Buffer.isBuffer(frame)||frame.length<33||frame.length>4194304||frame.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||frame.readUInt32BE(16)!==1920||frame.readUInt32BE(20)!==1080)){failed('FRAME_INVALID_OR_TOO_LARGE');return;}
  try{
   const response=await post('/'+runId+'/recorder-preview',{leaseId,state,sceneId:sceneId??null,actionIndex:actionIndex??null,frame:frame?.toString('base64')??null},AbortSignal.any([signal,AbortSignal.timeout(4000)]));
   if(!response.ok)failed('HTTP '+response.status);else lastFailure='';
   await response.body?.cancel();
  }catch{if(!signal.aborted)failed('TRANSPORT_UNAVAILABLE');/* A preview outage never authorizes or fails production. */}
 };
}
export async function publishRecorderFrame({session,tab,origin,publish,state,sceneId,actionIndex,signal,allowTabs,log=console.warn}){
 if(!publish||signal.aborted)return;
 const valid=()=>{try{const u=new URL(session.page(tab).url());return !signal.aborted&&session.activeId()===tab&&(allowTabs?allowTabs():session.list().length===1)&&u.origin===origin&&!u.search&&!u.hash&&!u.username&&!u.password;}catch{return false;}};
 if(!valid())return;
 let reason='CAPTURE_BLOCKED';
 const guard=createPrivacyCapture({session,approve:valid,onBlocked:r=>{reason=r;},sink:async frame=>{try{if(valid())await publish({state,sceneId,actionIndex,frame});}finally{frame.fill(0);}}});
 try{guard.setStage('demo-content');await guard.capture();}catch{if(!signal.aborted)log('Aperçu masqué · '+reason);/* Privacy guard refused: no image. */}finally{guard.close();}
}
