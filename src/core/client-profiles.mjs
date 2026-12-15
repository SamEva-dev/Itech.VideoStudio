// Versioned, offline client project contract. Never executes browser actions.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createOriginPolicy} from './navigation.mjs';
import {validateCliProfile} from './production-cli.mjs';
import {validateProfile} from '../audio/voices.mjs';
const require=(ok,code)=>{if(!ok)throw Error(code);};
const slug=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9-]{0,63}$/.test(x);
const text=(x,max=200)=>typeof x==='string'&&x.trim().length>0&&x.length<=max&&!/[\x00-\x1f]/.test(x);
const shape=(x,keys,code)=>require(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),code);
const unique=(items,keys)=>new Set(items.map(x=>x[keys])).size===items.length;
export function validateClientProject(raw){
 const p=structuredClone(raw);shape(p,['version','application','environment','authentication','capture','narration','scenarios','publicationApproved'],'PROJECT_SHAPE_INVALID');
 require(p.version===1&&p.publicationApproved===false,'PROJECT_VERSION_OR_APPROVAL_INVALID');
 const {application:a,environment:e,authentication:h,capture:c,narration:n,scenarios:s}=p;
 shape(a,['id','name'],'APPLICATION_INVALID');require(slug(a.id)&&text(a.name),'APPLICATION_INVALID');
 shape(e,['id','kind','baseUrl','origins','allowLoopbackHttp'],'ENVIRONMENT_INVALID');require(slug(e.id)&&e.kind==='isolated-test'&&(e.allowLoopbackHttp===undefined||typeof e.allowLoopbackHttp==='boolean'),'ENVIRONMENT_INVALID');
 const policy=createOriginPolicy(e.origins,{allowLoopbackHttp:e.allowLoopbackHttp===true});
 require(e.origins.every(x=>typeof x==='string'&&new URL(x).origin===x)&&new Set(e.origins).size===e.origins.length,'ORIGINS_NOT_CANONICAL');
 const url=x=>{require(typeof x==='string','TARGET_INVALID');const u=new URL(policy.assert(x));require(!u.search&&!u.hash,'TARGET_UNSAFE');return u.href;};
 require(new URL(url(e.baseUrl)).pathname==='/','BASE_URL_INVALID');
 shape(h,['mode','emailVerification','urls','markers','emailProfile'],'AUTHENTICATION_INVALID');require(['none','standard','sso'].includes(h.mode),'AUTHENTICATION_INVALID');
 if(h.mode==='none')require(Object.keys(h).length===1,'PUBLIC_AUTH_INVALID');else {
  require(['disabled','required'].includes(h.emailVerification),'AUTHENTICATION_INVALID');
  shape(h.urls,['register','login','protected'],'AUTH_URLS_INVALID');shape(h.markers,['registrationSuccess','loginForm','protectedMarker','ssoButton'],'AUTH_MARKERS_INVALID');
  for(const key of ['register','login','protected'])require(new URL(url(h.urls[key])).origin===new URL(e.baseUrl).origin,'AUTH_ORIGIN_MISMATCH');
 }
 shape(c,['width','height','fps','extraMasks'],'CAPTURE_INVALID');require(c.width===1920&&c.height===1080&&c.fps===30&&Array.isArray(c.extraMasks)&&c.extraMasks.length<=100&&c.extraMasks.every(x=>text(x,500)),'CAPTURE_INVALID');
 shape(n,['model','languages','voices'],'NARRATION_INVALID');require(n.model==='qwen3:8b'&&JSON.stringify(n.languages)==='["fr","en"]','NARRATION_UNSUPPORTED');shape(n.voices,['fr','en'],'VOICE_INVALID');for(const l of n.languages)shape(n.voices[l],['voice','speed'],'VOICE_INVALID');validateProfile(n.voices);
 require(Array.isArray(s)&&s.length>=1&&s.length<=100,'SCENARIOS_INVALID');
 for(const sc of s){shape(sc,['id','name','kind','steps'],'SCENARIO_INVALID');require(slug(sc.id)&&text(sc.name)&&['register-auth','public-tour','existing-login','business-workflow','multi-site'].includes(sc.kind),'SCENARIO_INVALID');
  require(Array.isArray(sc.steps)&&sc.steps.length<=200,'STEPS_INVALID');
  if(sc.kind==='register-auth'){require(h.mode!=='none'&&sc.steps.length===0,'REGISTRATION_SCENARIO_INVALID');validateCliProfile(toLegacy(p,sc));}
  else require(sc.steps.length>0,'STEPS_REQUIRED');
  if(sc.kind==='public-tour')require(h.mode==='none','PUBLIC_AUTH_INVALID');if(sc.kind==='existing-login')require(h.mode!=='none','AUTH_REQUIRED');
  for(const st of sc.steps){shape(st,['id','kind','target','tab','effect','expected','secretRef'],'STEP_INVALID');require(slug(st.id)&&slug(st.tab)&&['navigate','switch-tab','click','fill','verify','manual'].includes(st.kind)&&['read','write','unknown'].includes(st.effect)&&text(st.expected,350),'STEP_INVALID');
   if(st.kind==='navigate')url(st.target);else if(['click','fill','verify'].includes(st.kind))require(text(st.target,500),'STEP_TARGET_INVALID');else require(st.target===undefined,'STEP_TARGET_INVALID');
   if(st.kind==='fill')require(slug(st.secretRef),'SECRET_REFERENCE_REQUIRED');else require(st.secretRef===undefined,'SECRET_REFERENCE_INVALID');
   if(['click','fill','manual'].includes(st.kind))require(st.effect!=='read','ACTION_EFFECT_UNSAFE');
  }require(unique(sc.steps,'id'),'STEP_DUPLICATE');
 }require(unique(s,'id'),'SCENARIO_DUPLICATE');
 // Validate authentication even if all scenarios are draft-only.
 if(h.mode!=='none')validateCliProfile(toLegacy(p,{id:'validation-only'}));
 return p;
}
function toLegacy(p,sc){const {mode,emailVerification,urls,markers,emailProfile}=p.authentication;return {version:1,scenarioId:sc.id,publicationApproved:false,authProfile:{environment:p.environment.kind,mode,emailVerification,origins:p.environment.origins,allowLoopbackHttp:p.environment.allowLoopbackHttp===true,urls,markers},...(emailProfile?{emailProfile}:{}),voiceProfile:p.narration.voices,extraMasks:p.capture.extraMasks};}
export function describeClientProject(raw){const p=validateClientProject(raw);return {version:1,applicationId:p.application.id,environmentId:p.environment.id,status:'project-static-check-passed',liveChecksPerformed:false,executionApproved:false,publicationApproved:false,scenarios:p.scenarios.map(s=>({id:s.id,kind:s.kind,steps:s.steps.length,status:s.kind==='register-auth'?'profile-compilable':'draft-runner-unavailable'}))};}
export function compileClientScenario(raw,id){const p=validateClientProject(raw),s=p.scenarios.find(x=>x.id===id);require(s,'SCENARIO_NOT_FOUND');require(s.kind==='register-auth','SCENARIO_RUNNER_UNAVAILABLE');return validateCliProfile(toLegacy(p,s));}
export async function main(args){const [cmd,source,id,target]=args;require((cmd==='check'&&args.length===2)||(cmd==='compile'&&args.length===4),'USAGE_INVALID');const p=JSON.parse((await readFile(source,'utf8')).replace(/^\uFEFF/,''));if(cmd==='check')console.log(JSON.stringify(describeClientProject(p),null,2));else{const profile=compileClientScenario(p,id);await mkdir(dirname(resolve(target)),{recursive:true});await writeFile(target,JSON.stringify(profile,null,2)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({status:'profile-compiled',scenarioId:id,executionApproved:false,publicationApproved:false}));}}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{await main(process.argv.slice(2));}catch(e){const code=/^[A-Z_]{3,70}$/.test(e?.message??'')?e.message:'CLIENT_PROJECT_INVALID';console.error(code);process.exitCode=1;}}
