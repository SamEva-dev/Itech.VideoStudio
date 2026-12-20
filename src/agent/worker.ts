import {takeAgentEnvironment} from '../core/child-environment.mjs';
import {diagnosticSmoke} from './diagnostic-smoke.mjs';
import {knownUiLabels} from './ui-knowledge.mjs';
import {pollManualRecorder} from './manual-recorder.mjs';
import {cpus,totalmem,platform,arch} from 'node:os';
import {execFile} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {fetchManagedConfiguration,resolveManagedEnvironment,reportedConfiguration,confirmManagedLocally} from './managed-configuration.mjs';
import {createAgentLogger} from './agent-local-log.mjs';
import {heartbeatTarget,collectInventory} from '../ollama/agent-inventory.ts';
import {discoverNvidia,type Gpu} from './gpu.ts';
import {pollJob} from './jobs.ts';
import {makeVoicePreview} from './voice-preview.mjs';
import {checkApplicationConnection,checkRegisteredApplicationConnection} from './application-connection.mjs';
import {pollProduction} from './production.ts';
import {withProductionHeartbeat} from './production-heartbeat.ts';
import {reviewedNarration} from './reviewed-narration.mjs';
import {reviewedCapture} from './reviewed-capture.mjs';
import {functionalCapture} from './functional-capture.mjs';
import {produceFunctionalNarration,configuredFunctionalVoice} from './functional-narration.mjs';
import {OllamaClient} from '../ollama/client.ts';
import {generateFunctionalPlan} from '../ollama/functional-plan.mjs';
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
export async function runAgent(baseEnv:NodeJS.ProcessEnv,signal:AbortSignal, deps:{send?:typeof fetch;collect?:typeof capabilities;sleep?:(ms:number,signal:AbortSignal)=>Promise<unknown>;log?:(message:string)=>void;enableJobs?:boolean;confirmManaged?:(settings:unknown,signal:AbortSignal)=>Promise<boolean>}={}){
 const {target,key,ollama}=configuration(baseEnv);const planner=new OllamaClient(ollama.base.href,210000);const send=deps.send??fetch;const collect=deps.collect??capabilities;
 const sleep=deps.sleep??((ms,s)=>delay(ms,undefined,{signal:s}));const log=deps.log??console.log;let failures=0;
 const managed=baseEnv.IVS_AGENT_MANAGED_CONFIGURATION==='1';const approval:{key?:string|null;allowed?:boolean}={};
 while(!signal.aborted){
  let env=baseEnv;let requested:any=null;let report:{revision:number;state:string}|null=null;
  if(managed){
   try{const response=await fetchManagedConfiguration(target,key,signal,send);if([401,403].includes(response.status)){
      log(`Configuration agent HTTP ${response.status} : appairage refusé (clé invalide, agent révoqué/supprimé ou espace incorrect). Créer ou sélectionner un agent valide puis relancer Configure-Agent.ps1 avec ses identifiants.`);
      return 1;
    }requested=response.configuration;
    if(response.status!==200)log('Configuration agent indisponible : fonctions de production désactivées.');else if(!requested)log('Configurer cet agent dans Agents > Configuration.');
   }catch{if(signal.aborted)break;log('Configuration agent invalide ou indisponible : fonctions de production désactivées.');}
   const resolved=await resolveManagedEnvironment(baseEnv,requested,approval,signal,deps.confirmManaged??((settings,s)=>confirmManagedLocally(settings,s,log)));env=resolved.env;report=resolved.report;
   if(signal.aborted)break;
  }
 const allowedOrigins=(env.IVS_APPLICATION_CONNECTION_ORIGINS??'').split(',').map(x=>x.trim()).filter(Boolean);
 const functionalScriptEnabled=env.IVS_PRODUCTION_ENABLED==='1'&&env.IVS_FUNCTIONAL_SCRIPT_ENABLED==='1';
 const interactive=!!process.stdin.isTTY&&!!process.stdout.isTTY&&env.IVS_FUNCTIONAL_REMOTE_REVIEW_ONLY!=='1';
 const remoteReviewEnabled=env.IVS_FUNCTIONAL_REMOTE_REVIEW_ENABLED==='1';
 const functionalEnabled=env.IVS_PRODUCTION_ENABLED==='1'&&env.IVS_FUNCTIONAL_CAPTURE_ENABLED==='1'&&(interactive||remoteReviewEnabled);
 const voicePython=fileURLToPath(new URL(process.platform==='win32'?'../../.venv-tts/Scripts/python.exe':'../../.venv-tts/bin/python',import.meta.url));
 const voiceEnabled=env.IVS_VOICE_PREVIEW_ENABLED==='1'&&(!managed||existsSync(voicePython));
 const connections=env.IVS_APPLICATION_CONNECTION_ENABLED==='1'&&(managed||allowedOrigins.length>0);
  let status=0;let body:(Awaited<ReturnType<typeof capabilities>>&{configurationReport?:{revision:number;state:string}})|undefined;const functionalVoice=env.IVS_PRODUCTION_ENABLED==='1'?await configuredFunctionalVoice(env):null;
  try{body=await collect(ollama);if(deps.enableJobs&&body.ollamaModels?.length&&!body.tools.includes('functional-planning:v1'))body={...body,tools:[...body.tools,'functional-planning:v1']};if(connections&&!body.tools.includes('application-connection:v1'))body={...body,tools:[...body.tools,'application-connection:v1']};if(voiceEnabled&&(!managed||body.tools.includes('ffprobe'))&&!body.tools.includes('voice-preview:v1'))body={...body,tools:[...body.tools,'voice-preview:v1']};if(deps.enableJobs&&env.IVS_PRODUCTION_ENABLED==='1'&&env.IVS_RENDER_ENABLED==='1'&&['ffmpeg','ffprobe'].every(t=>body!.tools.includes(t))&&!body.tools.includes('studio-render:v1'))body={...body,tools:[...body.tools,'studio-render:v1']};if(deps.enableJobs&&functionalEnabled&&body.ollamaModels?.length&&['ollama','ffmpeg','ffprobe','playwright:package'].every(t=>body!.tools.includes(t))&&!body.tools.includes('functional-capture:v1'))body={...body,tools:[...body.tools,'functional-capture:v1']};if(deps.enableJobs&&functionalScriptEnabled&&body.ollamaModels?.length&&body.tools.includes('ollama')&&!body.tools.includes('functional-script:v1'))body={...body,tools:[...body.tools,'functional-script:v1']};
   if(deps.enableJobs&&env.IVS_PRODUCTION_ENABLED==='1'&&!body.tools.includes('functional-production:v2'))body={...body,tools:[...body.tools,'functional-production:v2']};
   if(deps.enableJobs&&env.IVS_PRODUCTION_ENABLED==='1'&&env.IVS_FUNCTIONAL_TRANSLATION_ENABLED==='1'&&body.ollamaModels?.length&&body.tools.includes('ollama')&&!body.tools.includes('functional-translation:v1'))body={...body,tools:[...body.tools,'functional-translation:v1']};
   if(deps.enableJobs&&env.IVS_FUNCTIONAL_AUTOMATION_ENABLED==='1'&&body.tools.includes('functional-capture:v1')&&!body.tools.includes('functional-automation:v1'))body={...body,tools:[...body.tools,'functional-automation:v1']};
   if(deps.enableJobs&&body.tools.includes('functional-capture:v1')&&!body.tools.includes('functional-ui-approval:v1'))body={...body,tools:[...body.tools,'functional-ui-approval:v1']};
   if(deps.enableJobs&&remoteReviewEnabled&&body.tools.includes('functional-ui-approval:v1')){const cap=interactive?'functional-remote-review:v1':'functional-remote-review-only:v1';if(!body.tools.includes(cap))body={...body,tools:[...body.tools,cap]};}
   if(deps.enableJobs&&remoteReviewEnabled&&body.tools.includes('functional-ui-approval:v1')&&!body.tools.includes('functional-recorder-preview:v1'))body={...body,tools:[...body.tools,'functional-recorder-preview:v1']};
   if(deps.enableJobs&&interactive&&remoteReviewEnabled&&baseEnv.IVS_MANUAL_RECORDER_ENABLED==='1'&&functionalEnabled&&body.tools.includes('playwright:package'))body={...body,tools:[...body.tools,'manual-recorder:v1']};
   if(body.tools.includes('manual-recorder:v1')&&baseEnv.IVS_MANUAL_RECORDER_CONTROL_ENABLED==='1')body={...body,tools:[...body.tools,'manual-recorder-control:v1']};
   if(body.tools.includes('manual-recorder-control:v1')&&baseEnv.IVS_MANUAL_RECORDER_CONTEXTS_ENABLED==='1')body={...body,tools:[...body.tools,'manual-recorder-contexts:v1']};
   if(body.tools.includes('manual-recorder-control:v1')&&baseEnv.IVS_MANUAL_RECORDER_ADVANCED_ENABLED==='1'&&env.IVS_FUNCTIONAL_DEMO_INPUT_ENABLED==='1')body={...body,tools:[...body.tools,'manual-recorder-advanced:v1']};
   if(deps.enableJobs&&interactive&&remoteReviewEnabled&&baseEnv.IVS_FUNCTIONAL_CONTEXTS_ENABLED==='1'&&body.tools.includes('functional-recorder-preview:v1'))body={...body,tools:[...body.tools,'functional-contexts:v1']};
   if(deps.enableJobs&&interactive&&remoteReviewEnabled&&baseEnv.IVS_FUNCTIONAL_VISUAL_TARGETS_ENABLED==='1'&&body.tools.includes('functional-recorder-preview:v1'))body={...body,tools:[...body.tools,'functional-visual-targets:v1']};
   if(deps.enableJobs&&interactive&&remoteReviewEnabled&&body.tools.includes('functional-recorder-preview:v1')&&!body.tools.includes('functional-resilience:v1'))body={...body,tools:[...body.tools,'functional-resilience:v1']};
   if(deps.enableJobs&&remoteReviewEnabled&&body.tools.includes('functional-recorder-preview:v1')&&!body.tools.includes('functional-pause:v1'))body={...body,tools:[...body.tools,'functional-pause:v1']};
   if(deps.enableJobs&&interactive&&remoteReviewEnabled&&baseEnv.IVS_FUNCTIONAL_TAKEOVER_ENABLED==='1'&&env.IVS_FUNCTIONAL_AUTOMATION_ENABLED==='1'&&body.tools.includes('functional-pause:v1'))body={...body,tools:[...body.tools,'functional-takeover:v1']};
   if(baseEnv.IVS_FUNCTIONAL_TAKEOVER_ADVANCED_ENABLED==='1'&&body.tools.includes('functional-takeover:v1'))body={...body,tools:[...body.tools,'functional-takeover-advanced:v1']};
   if(deps.enableJobs&&remoteReviewEnabled&&body.tools.includes('functional-recorder-preview:v1')&&!body.tools.includes('functional-recorder-control:v1'))body={...body,tools:[...body.tools,'functional-recorder-control:v1']};
   if(deps.enableJobs&&env.IVS_FUNCTIONAL_DEMO_INPUT_ENABLED==='1'&&body.tools.includes('functional-recorder-control:v1')&&!body.tools.includes('functional-recorder-input:v1'))body={...body,tools:[...body.tools,'functional-recorder-input:v1']};
   if(deps.enableJobs&&body.tools.includes('functional-ui-approval:v1')&&!body.tools.includes('functional-consent-policy:v1'))body={...body,tools:[...body.tools,'functional-consent-policy:v1']};
   if(deps.enableJobs&&body.tools.includes('functional-capture:v1')&&!body.tools.includes('functional-reviewed-values:v1'))body={...body,tools:[...body.tools,'functional-reviewed-values:v1']};
   if(deps.enableJobs&&env.IVS_FUNCTIONAL_DEMO_INPUT_ENABLED==='1'&&body.tools.includes('functional-automation:v1')&&body.tools.includes('functional-reviewed-values:v1')&&!body.tools.includes('functional-demo-input:v1'))body={...body,tools:[...body.tools,'functional-demo-input:v1']};
   if(deps.enableJobs&&functionalVoice&&body.tools.includes('ffprobe')&&!body.tools.includes('functional-voice:v1'))body={...body,tools:[...body.tools,'functional-voice:v1']};
   if(body.tools.includes('studio-render:v1')&&!body.tools.includes('studio-render:v2'))body={...body,tools:[...body.tools,'studio-render:v2']};
   if(body.tools.includes('studio-render:v1')&&!body.tools.includes('functional-render:v1'))body={...body,tools:[...body.tools,'functional-render:v1']};
   if(managed){
    if(!body.tools.includes('agent-configuration:v1'))body={...body,tools:[...body.tools,'agent-configuration:v1']};
    const acknowledged=reportedConfiguration(report,requested?.settings,body.tools);
    if(acknowledged){
     body={...body,configurationReport:acknowledged};
     log(`Configuration révision ${acknowledged.revision} : consentement=${report?.state==='applied'?'accordé/non requis':'non accordé'} ; navigation=${env.IVS_FUNCTIONAL_AUTOMATION_ENABLED==='1'?'active':'inactive'} ; saisie=${env.IVS_FUNCTIONAL_DEMO_INPUT_ENABLED==='1'?'active':'inactive'} ; état=${acknowledged.state}`);
    }
    log('Capacités déclarées : '+body.tools.join(', '));
   }
   if(signal.aborted)break;
   const r=await send(target,{method:'POST',headers:{'Content-Type':'application/json','X-Agent-Key':key},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});status=r.status;await r.body?.cancel();
  }catch{if(signal.aborted)break;}
  if(signal.aborted)break;
  const next=decision(status,failures);failures=next.failures;
  log(status===204?'Heartbeat accepté':status===0?'Heartbeat indisponible':`Heartbeat HTTP ${status}`);
  if(next.stop)return 1;
  const duringProduction=(task:(s:AbortSignal)=>Promise<number>)=>withProductionHeartbeat(task,async(s)=>{if(!body)return 0;const r=await send(target,{method:'POST',headers:{'Content-Type':'application/json','X-Agent-Key':key},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.any([s,AbortSignal.timeout(15000)])});const status=r.status;await r.body?.cancel();return status;},signal);
  if(status===204&&deps.enableJobs&&!signal.aborted){
   try{const jobStatus=await duringProduction(s=>pollJob(target,key,s,async()=>diagnosticSmoke(await collect(ollama),s),send,log,connections?(url,s,origin)=>managed?checkRegisteredApplicationConnection(url,origin,s):checkApplicationConnection(url,s,{allowedOrigins}):undefined,voiceEnabled&&(!managed||body?.tools.includes('voice-preview:v1'))?makeVoicePreview:undefined,async(request,s)=>generateFunctionalPlan(planner,request,s,log,await knownUiLabels(env,target.pathname.split('/').at(-2)??'',request))));if([401,403].includes(jobStatus))return 1;}catch{if(!signal.aborted)log('Diagnostic indisponible');}
  }
  if(status===204&&deps.enableJobs&&body?.tools.includes('manual-recorder:v1')&&!signal.aborted){
   try{const result=await duringProduction(s=>pollManualRecorder(target,key,s,{send,log,controlOptIn:baseEnv.IVS_MANUAL_RECORDER_CONTROL_ENABLED==='1',advancedOptIn:body?.tools.includes('manual-recorder-advanced:v1')===true,contextsOptIn:body?.tools.includes('manual-recorder-contexts:v1')===true}));if([401,403].includes(result))return 1;}catch{if(!signal.aborted)log('Enregistrement manuel indisponible');}
  }
  if(status===204&&deps.enableJobs&&functionalEnabled&&body?.tools.includes('functional-capture:v1')&&!signal.aborted){
   try{const result=await duringProduction(s=>pollProduction(target,key,s,()=>true,send,30000,(bundle,s,runId,checkpoint,remoteApprove,preview,pauseGate)=>functionalCapture(bundle,s,runId,planner,env,checkpoint,remoteApprove,preview,pauseGate),undefined,false,true));if([401,403].includes(result))return 1;}catch{if(!signal.aborted)log('Capture fonctionnelle indisponible');}
  }
  if(status===204&&deps.enableJobs&&!managed&&env.IVS_PRODUCTION_ENABLED==='1'&&!signal.aborted){
   try{const result=await duringProduction(s=>pollProduction(target,key,s,async()=>{const caps=await collect(ollama);return ['ollama','ffmpeg','ffprobe','playwright:package','kokoro-js:package'].every(t=>caps.tools.includes(t))&&(caps.ollamaModels?.length??0)>0;},send,30000,env.IVS_REVIEWED_CAPTURE_ENABLED==='1'&&process.stdin.isTTY&&process.stdout.isTTY?(bundle,s,runId)=>reviewedCapture(bundle,s,runId,env):undefined));if([401,403].includes(result))return 1;}catch{if(!signal.aborted)log('Production indisponible');}
  }
  if(status===204&&deps.enableJobs&&(body?.tools.includes('functional-script:v1')||body?.tools.includes('functional-translation:v1')||body?.tools.includes('functional-voice:v1'))&&!signal.aborted){
   try{const result=await duringProduction(s=>pollProduction(target,key,s,()=>true,send,30000,undefined,undefined,false,false,args=>produceFunctionalNarration({...args,client:planner,profile:functionalVoice})));if([401,403].includes(result))return 1;}catch{if(!signal.aborted)log('Narration fonctionnelle indisponible');}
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
 const log=createAgentLogger(process.env.LOCALAPPDATA);
 log(`Démarrage QA-V1-02B ; Node ${process.versions.node} ; stdin interactif=${!!process.stdin.isTTY} ; stdout interactif=${!!process.stdout.isTTY}`);
 try{process.exitCode=await runAgent(takeAgentEnvironment(),controller.signal,{enableJobs:true,log});}catch{log('Agent arrêté : configuration ou exécution invalide.');process.exitCode=1;}
 finally{log('Agent terminé.');process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);}
}
