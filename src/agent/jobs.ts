import {planningFailure} from './planning-diagnostics.mjs';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export type Diagnostic = {ffmpeg:boolean;ffprobe:boolean;playwrightPackage:boolean;kokoroPackage:boolean;ollamaModelCount:number|null;browserLaunch?:boolean;ttsRuntime?:boolean;mediaEncode?:boolean;availableMemoryMiB?:number|null};
export async function pollJob(target:URL,key:string,signal:AbortSignal,diagnostic:()=>Promise<Diagnostic>,send:typeof fetch=fetch,log:(message:string)=>void=console.log,connection?: (target:string,signal:AbortSignal,authorizedOrigin?:string)=>Promise<{outcome:string;httpStatus:number|null}>,voice?: (request:unknown,signal:AbortSignal)=>Promise<{bytes:Uint8Array;sha256:string}>,planning?: (request:unknown,signal:AbortSignal)=>Promise<unknown>):Promise<number>{
 const base=new URL(target);base.pathname=base.pathname.replace('/agent-heartbeat/','/agent-jobs/');
 const post=(path:string,body?:object)=>send(new URL(base.pathname+path,base),{method:'POST',headers:{'X-Agent-Key':key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
 const capabilities=[...(connection?['supportsConnection=true']:[]),...(voice?['supportsVoice=true']:[]),...(planning?['supportsPlanning=true']:[])];
 const response=await post('/claim'+(capabilities.length?'?'+capabilities.join('&'):''));
 if(response.status!==200){await response.body?.cancel();return response.status;}
 const data=await response.json();const job=data?.job;
 if(!job||typeof job.id!=='string'||typeof job.leaseId!=='string'||!uuid.test(job.id)||!uuid.test(job.leaseId)||!(job.kind==='diagnostic'||(connection&&job.kind==='application_connection')||(voice&&job.kind==='voice_preview')||(planning&&job.kind==='functional_planning'))||job.state!=='running')throw Error('Invalid job');
 if(signal.aborted)return 0;
 if(job.kind==='functional_planning'&&planning){
  let content:unknown=null;let failure:string|null=null;
  try{content=await planning(job.planning,signal);}catch(e){const code=(e as {code?:unknown})?.code;const reason=(e as {reason?:unknown})?.reason;failure=code==='invalid_plan'?planningFailure(reason):typeof code==='string'&&['model_unavailable','planning_failed'].includes(code)?code:'planning_failed';}
  if(signal.aborted)return 0;
  if(content===null&&!failure)failure='invalid_plan';
  const result=await post(`/${job.id}/planning-complete`,{leaseId:job.leaseId,success:!failure,content:failure?null:content,failure});
  await result.body?.cancel();log(result.status===204?(failure?'Plan IA échoué':'Rapport plan IA transmis'):`Rapport plan IA HTTP ${result.status}`);return result.status;
 }
 if(job.kind==='voice_preview'&&voice){
  let audio:{bytes:Uint8Array;sha256:string}|null=null;try{audio=await voice(job.voicePreview,signal);}catch{/* sanitized failure */}
  if(signal.aborted)return 0;
  if(audio){const result=await send(new URL(`${base.pathname}/${job.id}/voice-audio?leaseId=${job.leaseId}&sha256=${audio.sha256}`,base),{method:'POST',headers:{'X-Agent-Key':key,'Content-Type':'audio/wav'},body:Buffer.from(audio.bytes),redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(45000)])});await result.body?.cancel();if(result.status===204){log('Aperçu vocal terminé');return 204;}if([401,403].includes(result.status))return result.status;}
  const result=await post(`/${job.id}/voice-failed?leaseId=${job.leaseId}`);await result.body?.cancel();log('Aperçu vocal échoué');return result.status;
 }
 if(job.kind==='application_connection'&&connection){
  const report=await connection(job.targetUrl,signal,job.authorizedConnectionOrigin);if(signal.aborted)return 0;
  const result=await post(`/${job.id}/complete`,{leaseId:job.leaseId,success:report.outcome==='http',connection:report});await result.body?.cancel();
  log(result.status===204?'Test de connexion terminé':`Rapport connexion HTTP ${result.status}`);return result.status;
 }
 let success=false;let report:Diagnostic|null=null;
 try{report=await diagnostic();success=true;}catch{/* no untrusted error or secrets in logs */}
 if(signal.aborted)return 0;
 const result=await post(`/${job.id}/complete`,{leaseId:job.leaseId,success,diagnostic:report});await result.body?.cancel();
 log(result.status===204?(success?'Diagnostic terminé':'Diagnostic échoué'):`Rapport diagnostic HTTP ${result.status}`);
 return result.status;
}
