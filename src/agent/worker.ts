import {cpus,totalmem,platform,arch} from 'node:os';
import {execFile} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {heartbeatTarget,collectInventory} from '../ollama/agent-inventory.ts';
import {discoverNvidia,type Gpu} from './gpu.ts';
import {pollJob} from './jobs.ts';
import {makeVoicePreview} from './voice-preview.mjs';
import {checkApplicationConnection} from './application-connection.mjs';
import {pollProduction} from './production.ts';
import {withProductionHeartbeat} from './production-heartbeat.ts';
import {reviewedNarration} from './reviewed-narration.mjs';
import {reviewedCapture} from './reviewed-capture.mjs';
import {OllamaClient} from '../ollama/client.ts';
const require=createRequire(import.meta.url);
export function configuration(env:NodeJS.ProcessEnv){
 const target=heartbeatTarget(env.IVS_API_ORIGIN??'',env.IVS_WORKSPACE_ID??'',env.IVS_AGENT_ID??'');
 const key=env.IVS_AGENT_KEY??'';
 if(!/^[a-f0-9]{64}$/i.test(key))throw Error('Clé agent invalide');
 const ollama=new OllamaClient(env.IVS_OLLAMA_URL??'http://127.0.0.1:11434',5000);
 return {target,key,ollama};
}
function probe(command:string,args:string[]):Promise<boolean>{return new Promise(resolve=>execFile(command,args,{timeout:5000,windowsHide:true,maxBuffer:65536},error=>resolve(!error)));}
export async function capabilities(client:Pick<OllamaClient,'models'>):Promise<{version:string;tools:string[];ollamaModels:string[]|null;hardware:{platform:string;architecture:string;logicalCpus:number;memoryMiB:number;gpus?:Gpu[]|null}}>{
 const [models,ffmpeg,ffprobe,gpus]=await Promise.all([collectInventory(client),probe('ffmpeg',['-version']),probe('ffprobe',['-version']),discoverNvidia()]);
 const tools:string[]=[];
 if(models!==null)tools.push('ollama');
 if(ffmpeg)tools.push('ffmpeg');if(ffprobe)tools.push('ffprobe');
 // Package presence is not a successful browser launch or voice inference.
 for(const name of ['playwright','kokoro-js']){try{require.resolve(name);tools.push(`${name}:package`);}catch{}}
 return {version:'0.2.0',tools,ollamaModels:models,hardware:{platform:platform(),architecture:arch(),logicalCpus:cpus().length,memoryMiB:Math.floor(totalmem()/1048576),gpus}};
}
export function decision(status:number,failures:number):{stop:boolean;delayMs:number;failures:number}{
 if(status===204)return {stop:false,delayMs:30000,failures:0};
 if([400,401,403,404,410,413,422].includes(status))return {stop:true,delayMs:0,failures};
 if(status===429)return {stop:false,delayMs:30000,failures};
 return {stop:false,delayMs:Math.min(300000,30000*2**Math.min(failures,4)),failures:Math.min(failures+1,4)};
}
export async function runAgent(env:NodeJS.ProcessEnv,signal:AbortSignal, deps:{send?:typeof fetch;collect?:typeof capabilities;sleep?:(ms:number,signal:AbortSignal)=>Promise<unknown>;log?:(message:string)=>void;enableJobs?:boolean}={}){
 const allowedOrigins=(env.IVS_APPLICATION_CONNECTION_ORIGINS??'').split(',').map(x=>x.trim()).filter(Boolean);
 const voiceEnabled=env.IVS_VOICE_PREVIEW_ENABLED==='1';
 const connections=env.IVS_APPLICATION_CONNECTION_ENABLED==='1'&&allowedOrigins.length>0;
 const {target,key,ollama}=configuration(env);const send=deps.send??fetch;const collect=deps.collect??capabilities;
 const sleep=deps.sleep??((ms,s)=>delay(ms,undefined,{signal:s}));const log=deps.log??console.log;let failures=0;
 while(!signal.aborted){
  let status=0;let body:Awaited<ReturnType<typeof capabilities>>|undefined;
  try{body=await collect(ollama);if(connections&&!body.tools.includes('application-connection:v1'))body={...body,tools:[...body.tools,'application-connection:v1']};if(voiceEnabled&&!body.tools.includes('voice-preview:v1'))body={...body,tools:[...body.tools,'voice-preview:v1']};if(deps.enableJobs&&env.IVS_PRODUCTION_ENABLED==='1'&&env.IVS_RENDER_ENABLED==='1'&&['ffmpeg','ffprobe'].every(t=>body!.tools.includes(t))&&!body.tools.includes('studio-render:v1'))body={...body,tools:[...body.tools,'studio-render:v1']};if(signal.aborted)break;
   const r=await send(target,{method:'POST',headers:{'Content-Type':'application/json','X-Agent-Key':key},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});status=r.status;await r.body?.cancel();
  }catch{if(signal.aborted)break;}
  if(signal.aborted)break;
  const next=decision(status,failures);failures=next.failures;
  log(status===204?'Heartbeat accepté':status===0?'Heartbeat indisponible':`Heartbeat HTTP ${status}`);
  if(next.stop)return 1;
  const duringProduction=(task:(s:AbortSignal)=>Promise<number>)=>withProductionHeartbeat(task,async(s)=>{if(!body)return 0;const r=await send(target,{method:'POST',headers:{'Content-Type':'application/json','X-Agent-Key':key},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.any([s,AbortSignal.timeout(15000)])});const status=r.status;await r.body?.cancel();return status;},signal);
  if(status===204&&deps.enableJobs&&!signal.aborted){
   try{const jobStatus=await duringProduction(s=>pollJob(target,key,s,async()=>{const result=await collect(ollama);return {ffmpeg:result.tools.includes('ffmpeg'),ffprobe:result.tools.includes('ffprobe'),playwrightPackage:result.tools.includes('playwright:package'),kokoroPackage:result.tools.includes('kokoro-js:package'),ollamaModelCount:result.ollamaModels?.length??null};},send,log,connections?(url,s)=>checkApplicationConnection(url,s,{allowedOrigins}):undefined,voiceEnabled?makeVoicePreview:undefined));if([401,403].includes(jobStatus))return 1;}catch{if(!signal.aborted)log('Diagnostic indisponible');}
  }
  if(status===204&&deps.enableJobs&&env.IVS_PRODUCTION_ENABLED==='1'&&!signal.aborted){
   try{const result=await duringProduction(s=>pollProduction(target,key,s,async()=>{const caps=await collect(ollama);return ['ollama','ffmpeg','ffprobe','playwright:package','kokoro-js:package'].every(t=>caps.tools.includes(t))&&(caps.ollamaModels?.length??0)>0;},send,30000,env.IVS_REVIEWED_CAPTURE_ENABLED==='1'&&process.stdin.isTTY&&process.stdout.isTTY?(bundle,s,runId)=>reviewedCapture(bundle,s,runId,env):undefined));if([401,403].includes(result))return 1;}catch{if(!signal.aborted)log('Production indisponible');}
  }
  if(status===204&&deps.enableJobs&&env.IVS_PRODUCTION_ENABLED==='1'&&env.IVS_REVIEWED_NARRATION_ENABLED==='1'&&env.IVS_NARRATION_INPUT_ROOT&&process.stdin.isTTY&&process.stdout.isTTY&&!signal.aborted){
   try{const result=await duringProduction(s=>pollProduction(target,key,s,()=>true,send,30000,undefined,(bundle,s,runId)=>reviewedNarration(bundle,s,runId,env)));if([401,403].includes(result))return 1;}catch{if(!signal.aborted)log('Narration indisponible');}
  }
  if(status===204&&deps.enableJobs&&env.IVS_PRODUCTION_ENABLED==='1'&&env.IVS_RENDER_ENABLED==='1'&&!signal.aborted){
   try{const result=await duringProduction(s=>pollProduction(target,key,s,()=>true,send,30000,undefined,undefined,true));if([401,403].includes(result))return 1;}catch{if(!signal.aborted)log('Rendu indisponible');}
  }
  try{await sleep(next.delayMs,signal);}catch(e){if(!signal.aborted)throw e;}
 }
 return 0;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const controller=new AbortController();const stop=()=>controller.abort();process.once('SIGINT',stop);process.once('SIGTERM',stop);
 try{process.exitCode=await runAgent(process.env,controller.signal,{enableJobs:true});}catch{console.error('Agent arrêté : configuration ou exécution invalide.');process.exitCode=1;}
 finally{process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);}
}
