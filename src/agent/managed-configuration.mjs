import {createInterface} from 'node:readline/promises';
const keys=['production','capture','automation','demoInput','script','translation','voice','render','voicePreview','applicationConnection'];
const envKeys={production:'IVS_PRODUCTION_ENABLED',capture:'IVS_FUNCTIONAL_CAPTURE_ENABLED',automation:'IVS_FUNCTIONAL_AUTOMATION_ENABLED',demoInput:'IVS_FUNCTIONAL_DEMO_INPUT_ENABLED',script:'IVS_FUNCTIONAL_SCRIPT_ENABLED',translation:'IVS_FUNCTIONAL_TRANSLATION_ENABLED',voice:'IVS_FUNCTIONAL_VOICE_ENABLED',render:'IVS_RENDER_ENABLED',voicePreview:'IVS_VOICE_PREVIEW_ENABLED',applicationConnection:'IVS_APPLICATION_CONNECTION_ENABLED'};
export function validateManagedConfiguration(value){
 if(!value||!Number.isInteger(value.revision)||value.revision<1||value.revision>2147483647||!value.settings||typeof value.settings!=='object'||Array.isArray(value.settings))throw Error('AGENT_CONFIGURATION_INVALID');
 const s=value.settings;
 if(Object.keys(s).length!==keys.length+1||keys.some(k=>typeof s[k]!=='boolean')||!Array.isArray(s.connectionOrigins)||s.connectionOrigins.length>12||
  (!s.production&&(s.capture||s.automation||s.demoInput||s.script||s.translation||s.voice||s.render))||(s.automation&&!s.capture)||(s.demoInput&&!s.automation)||
  (!s.applicationConnection&&s.connectionOrigins.length>0))throw Error('AGENT_CONFIGURATION_INVALID');
 const origins=s.connectionOrigins.map(origin=>{
  if(typeof origin!=='string'||origin.length>253)throw Error('AGENT_CONFIGURATION_INVALID');
  const u=new URL(origin);
  if(u.protocol!=='https:'||u.origin!==origin||u.username||u.password||u.port||!/^([a-z0-9][a-z0-9.-]*)\.[a-z]{2,63}$/.test(u.hostname)||/\.(local|localhost|internal|test|invalid|onion)$/i.test(u.hostname))throw Error('AGENT_CONFIGURATION_INVALID');
  return origin;
 });
 if(new Set(origins).size!==origins.length)throw Error('AGENT_CONFIGURATION_INVALID');
 return {revision:value.revision,settings:{...Object.fromEntries(keys.map(k=>[k,s[k]])),connectionOrigins:origins}};
}
export async function fetchManagedConfiguration(target,key,signal,send=fetch){
 const url=new URL(target.pathname+'/configuration',target);
 const r=await send(url,{method:'GET',headers:{'X-Agent-Key':key},redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
 if(r.status!==200){await r.body?.cancel();return {status:r.status,configuration:null};}
 const raw=await r.text();
 if(raw.length>16000)throw Error('AGENT_CONFIGURATION_INVALID');
 const decoded=JSON.parse(raw);
 if(!decoded||!Object.hasOwn(decoded,'configuration'))throw Error('AGENT_CONFIGURATION_INVALID');
 return {status:200,configuration:decoded.configuration===null?null:validateManagedConfiguration(decoded.configuration)};
}
// Keep one bounded question session; only explicit yes is accepted.
export async function readManagedConsent(question,signal,log=()=>{}){
 for(let attempt=0;attempt<3;attempt++){
  if(signal.aborted){log('Consentement local : interrompu ou délai dépassé.');return false;}
  let answer;
  try{answer=(await question()).trim().toLowerCase();}
  catch{log('Consentement local : terminal fermé, interruption ou délai dépassé.');return false;}
  if(signal.aborted){log('Consentement local : interrompu ou délai dépassé.');return false;}
  if(answer==='oui'){log('Consentement local : accordé.');return true;}
  if(answer==='non'){log('Consentement local : refusé.');return false;}
  log('Consentement local : réponse non reconnue. Saisir oui ou non.');
 }
 log('Consentement local : aucune réponse valide.');return false;
}
export async function confirmManagedLocally(settings,signal,log=console.log){
 if(!process.stdin.isTTY||!process.stdout.isTTY||signal.aborted){log('Consentement local : terminal interactif indisponible ou arrêt.');return false;}
 const changes=[...(settings.automation?['navigation GET automatique sur routes relues']:[]),...(settings.demoInput?['saisie de données fictives sur formulaires relus']:[])];
 const rl=createInterface({input:process.stdin,output:process.stdout});
 const questionSignal=AbortSignal.any([signal,AbortSignal.timeout(120000)]);
 try{return await readManagedConsent(()=>rl.question('Configuration VideoStudio : autoriser localement '+changes.join(' ; ')+' ? [oui/non] ',{signal:questionSignal}),questionSignal,log);}
 finally{rl.close();}
}
export async function resolveManagedEnvironment(base,configuration,approval,signal,confirm=confirmManagedLocally){
 const env={...base};
 for(const value of Object.values(envKeys))env[value]='0';
 env.IVS_APPLICATION_CONNECTION_ORIGINS='';
 // Managed mode only supports the functional GWT workflow and direct render.
 for(const k of ['IVS_REVIEWED_CAPTURE_ENABLED','IVS_REVIEWED_NARRATION_ENABLED','IVS_NARRATION_UPLOAD_ENABLED'])env[k]='0';
 if(!configuration)return {env,report:null};
 const {revision,settings:s}=validateManagedConfiguration(configuration);
 let granted=true;
 const sensitive=s.automation||s.demoInput;
 if(sensitive){
  // Consent is scoped to automatic navigation and demo inputs within this process.
  // Public HEAD test permission is separate and granted by the authorized UI action.
  const key=JSON.stringify({automation:s.automation,demoInput:s.demoInput});
  if(approval.key!==key){
   approval.key=key;
   const grantedByLocalLaunch=base.IVS_FUNCTIONAL_REMOTE_REVIEW_ENABLED==='1'&&(!s.automation||base.IVS_LOCAL_ALLOW_AUTOMATION==='1')&&(!s.demoInput||base.IVS_LOCAL_ALLOW_DEMO_INPUT==='1');
   approval.allowed=(grantedByLocalLaunch||await confirm(s,signal)===true)&&!signal.aborted;
  }
  granted=approval.allowed===true;
 }else{approval.key=null;approval.allowed=false;}
 for(const k of keys)env[envKeys[k]]=s[k]&&(!['automation','demoInput'].includes(k)||granted)?'1':'0';
 // Legacy origins are not used in managed mode; each claimed job carries the registered origin.
 return {env,report:{revision,state:granted?'applied':'limited'}};
}
export function reportedConfiguration(report,settings,tools){
 if(!report||!settings)return report;
 const required={production:'functional-production:v2',capture:'functional-capture:v1',automation:'functional-automation:v1',demoInput:'functional-demo-input:v1',script:'functional-script:v1',translation:'functional-translation:v1',voice:'functional-voice:v1',render:'studio-render:v1',voicePreview:'voice-preview:v1',applicationConnection:'application-connection:v1'};
 return {...report,state:report.state==='limited'||Object.entries(required).some(([k,tool])=>settings[k]&&!tools.includes(tool))?'limited':'applied'};
}
