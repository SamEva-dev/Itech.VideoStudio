// Local, explicitly authorized demo authentication. Never accept credentials or
// executable selectors from a server plan or model. No browser pixels during this flow.
import {open,mkdir,lstat,realpath} from 'node:fs/promises';
import {dirname,join,isAbsolute} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
const fail=code=>{throw Error('FUNCTIONAL_AUTH_'+code);};
const codes=new Set(['PROFILE_INVALID','SECRETS_MISSING','STATE_UNEXPECTED','TARGET_AMBIGUOUS','REJECTED','CHALLENGE_REQUIRED','RESULT_UNVERIFIED','REGISTRATION_RECONCILE','SECRET_VISIBLE']);
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const label=v=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=120&&!/[\x00-\x1f\x7f]/.test(v);
const route=v=>typeof v==='string'&&v.length<=180&&/^\/(?:[A-Za-z0-9._~-]+\/)*[A-Za-z0-9._~-]*$/.test(v)&&!v.split('/').some(s=>s==='.'||s==='..');
const ref=v=>typeof v==='string'&&/^IVS_DEMO_SECRET_[A-Z0-9_]{1,48}$/.test(v);
const shape=(x,required,optional=[])=>!!x&&typeof x==='object'&&!Array.isArray(x)&&required.every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>required.includes(k)||optional.includes(k));
function check(value){if(!value)fail('PROFILE_INVALID');}
export function validateLocalAuthProfile(raw,bundle){
 const s=bundle.scenario,a=bundle.application;
 check(shape(raw,['version','workspaceId','projectId','scenarioId','revision','environment','origin','flows'])&&raw.version===1&&raw.workspaceId===s.workspaceId&&raw.projectId===s.projectId&&raw.scenarioId===s.id&&raw.revision===s.revision&&raw.environment===a.environment&&['Local','Staging'].includes(raw.environment)&&raw.origin===s.appOrigin&&Array.isArray(raw.flows)&&raw.flows.length>0&&raw.flows.length<=12);
 const origins=new Set([s.appOrigin,...(a.identityOrigin?[a.identityOrigin]:[])]);
 const safeQuery=q=>shape(q,[],Object.keys(q??{}))&&Object.keys(q).length>=1&&Object.keys(q).length<=3&&Object.entries(q).every(([k,v])=>/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(k)&&!/token|state|code|secret|session|auth|password|email|credential/i.test(k)&&route(v));
 const location=x=>origins.has(x.origin)&&a.allowedOrigins.includes(x.origin)&&route(x.path)&&(!x.allowQuery||x.origin===a.identityOrigin&&x.origin!==s.appOrigin)&&(!Object.hasOwn(x,'allowQuery')||typeof x.allowQuery==='boolean')&&(!Object.hasOwn(x,'query')||!x.allowQuery&&safeQuery(x.query));
 const unique=new Set(),attempts=new Set();
 for(const f of raw.flows){
  check(shape(f,['sceneId','actionIndex','target','operation','steps','success'],['attemptId','errors','challenges'])&&guid.test(f.sceneId??'')&&Number.isInteger(f.actionIndex)&&f.actionIndex>=0&&f.actionIndex<24&&label(f.target)&&['login','register'].includes(f.operation)&&Array.isArray(f.steps)&&f.steps.length>=1&&f.steps.length<=8);
  const action=bundle.scenes.find(x=>x.id===f.sceneId)?.plan.actions[f.actionIndex];check(action?.kind==='authenticate'&&action.target===f.target);
  const key=f.sceneId+':'+f.actionIndex;check(!unique.has(key));unique.add(key);
  if(f.operation==='register'){check(guid.test(f.attemptId??'')&&!attempts.has(f.attemptId));attempts.add(f.attemptId);}else check(f.attemptId===undefined);
  check(shape(f.success,['origin','path','marker'])&&location(f.success)&&f.success.origin===s.appOrigin&&label(f.success.marker));
  for(const name of ['errors','challenges'])if(f[name]!==undefined)check(Array.isArray(f[name])&&f[name].length<=12&&f[name].every(label));
  let optional=false;const signatures=new Set();
  for(const step of f.steps){
   check(shape(step,['origin','path'],['fields','submit','choices','allowQuery','query','optional'])&&location(step)&&(!Object.hasOwn(step,'optional')||step.optional===true));
   if(step.choices!==undefined){
    check(step.fields===undefined&&step.submit===undefined&&Array.isArray(step.choices)&&step.choices.length>=1&&step.choices.length<=12&&step.choices.every(c=>shape(c,['role','label'])&&['button','link'].includes(c.role)&&label(c.label))&&new Set(step.choices.map(c=>c.role+':'+c.label)).size===step.choices.length);
   }else{
    check(Array.isArray(step.fields)&&step.fields.length<=12&&step.fields.every(x=>shape(x,['label','type','env'])&&label(x.label)&&['text','email','password','tel'].includes(x.type)&&ref(x.env))&&new Set(step.fields.map(x=>x.label)).size===step.fields.length&&shape(step.submit,['role','label'])&&['button','link'].includes(step.submit.role)&&label(step.submit.label)&&(!step.fields.length||step.submit.role==='button'));
   }
   const signature=JSON.stringify([step.origin,step.path,step.query,step.fields?.map(f=>f.label),step.submit,step.choices]);check(!signatures.has(signature));signatures.add(signature);
   if(step.optional){check(step.choices!==undefined&&!optional&&step===f.steps.at(-1));optional=true;}
  }
  check(!f.steps[0].optional&&f.steps.some(x=>x.fields?.length)&&f.steps.some(x=>x.fields?.some(y=>y.type==='password')));
 }
 return structuredClone(raw);
}
export async function loadLocalAuthProfile(env,bundle){
 if(env.IVS_FUNCTIONAL_LOCAL_AUTH_ENABLED!=='1'||!bundle.scenes.some(s=>s.plan.actions.some(a=>a.kind==='authenticate')))return null;
 // Require the managed local automation and demonstration-input grants too.
 if(env.IVS_FUNCTIONAL_AUTOMATION_ENABLED!=='1'||env.IVS_FUNCTIONAL_DEMO_INPUT_ENABLED!=='1'||process.env.DEBUG||process.env.PWDEBUG||process.env.NODE_DEBUG)fail('PROFILE_INVALID');
 try{
  const path=env.IVS_FUNCTIONAL_LOCAL_AUTH_PROFILE;
  check(typeof path==='string'&&isAbsolute(path));
  const canonical=await realpath(path),stat=await lstat(path);check(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=65536);
  // On POSIX, refuse a profile readable/writable by group or other users.
  if(process.platform!=='win32')check((stat.mode&0o077)===0);
  const handle=await open(canonical,'r');let data;
  try{const b=Buffer.alloc(65537);try{const {bytesRead}=await handle.read(b,0,b.length,0);check(bytesRead<=65536);data=JSON.parse(b.subarray(0,bytesRead).toString('utf8'));}finally{b.fill(0);}}finally{await handle.close();}
  const profile=validateLocalAuthProfile(data,bundle);
  // Validate all references before opening any browser. Values remain in the agent.
  for(const f of profile.flows){
   const values=valuesForFlow(f,env),texts=JSON.stringify({profile,bundle});
   if([...values.values()].some(v=>texts.includes(v)))fail('PROFILE_INVALID');
  }
  return {profile,ledger:join(dirname(canonical),'.ivs-auth-attempts')};
 }catch(e){if(codes.has(e?.message?.replace(/^FUNCTIONAL_AUTH_/,'')))throw e;fail('PROFILE_INVALID');}
}
export function valuesForFlow(flow,env){
 const values=new Map();
 for(const step of flow.steps)for(const field of step.fields??[]){
  const value=env[field.env];
  if(typeof value!=='string'||value.length<4||value.length>512||/[\x00-\x1f\x7f]/.test(value))fail('SECRETS_MISSING');
  values.set(field.env,value);
 }
 return values;
}
// Stable local attempt ID, not a credential hash. Atomically claim before any
// registration input/event. Never clear automatically, even on timeout or crash.
export async function reserveRegistration(ledger,attemptId){
 if(!guid.test(attemptId??'')||!isAbsolute(ledger))fail('PROFILE_INVALID');
 try{
  await mkdir(ledger,{recursive:true,mode:0o700});
  const dir=await lstat(ledger);if(!dir.isDirectory()||dir.isSymbolicLink()||process.platform!=='win32'&&(dir.mode&0o077)!==0)fail('REGISTRATION_RECONCILE');
  const fd=await open(join(ledger,attemptId+'.attempt'),'wx',0o600);
  try{await fd.writeFile('attempted\n');await fd.sync();}finally{await fd.close();}
 }catch{fail('REGISTRATION_RECONCILE');}
}
function at(page,where){
 const u=new URL(page.url());
 if(u.origin!==where.origin||u.pathname!==where.path||u.username||u.password||u.hash)return false;
 if(where.allowQuery===true)return true; // explicitly authorized identity-origin state only
 if(!where.query)return !u.search;
 const entries=Object.entries(where.query);return [...u.searchParams].length===entries.length&&entries.every(([k,v])=>u.searchParams.getAll(k).length===1&&u.searchParams.get(k)===v);
}
async function visible(locator){
 const n=await locator.count();if(n>1)fail('TARGET_AMBIGUOUS');
 return n===1&&await locator.isVisible();
}
async function sameHandle(locator,handle){
 if(await locator.count()!==1)fail('TARGET_AMBIGUOUS');
 const fresh=await locator.elementHandle({timeout:2000});if(!fresh)fail('STATE_UNEXPECTED');
 try{if(!await handle.evaluate((el,other)=>el.isConnected&&el===other,fresh))fail('STATE_UNEXPECTED');}
 finally{await fresh.dispose();}
}
async function fixed(locator,expectedType){
 if(!await visible(locator))fail('STATE_UNEXPECTED');
 const h=await locator.elementHandle({timeout:2000});if(!h)fail('STATE_UNEXPECTED');
 try{
  // Exactly one native editable input, or a semantic, enabled control.
  if(!await h.evaluate((el,type)=>{
   if(!el.isConnected||!el.getClientRects().length||el.closest('[hidden],[inert],[aria-hidden="true"]')||el.matches(':disabled,[aria-disabled="true"]'))return false;
   if(type==='button')return el.matches('button,input[type="submit"],input[type="button"],[role="button"]');
   if(type==='link')return el.matches('a[href]')&&!el.hasAttribute('download')&&['','_self'].includes(el.target);
   return el.matches('input')&&el.type===type&&!el.readOnly;
  },expectedType))fail('STATE_UNEXPECTED');
  return h;
 }catch(e){await h.dispose();throw e;}
}
// Only returns a boolean. No secret-bearing DOM or error objects leave the adapter.
// Best-effort detection of exact visible echoes, not a general DLP guarantee.
export async function assertNoAuthEcho(page,values){
 try{
  if(!await page.evaluate(secrets=>{
   const text=document.body?.innerText??'';
   const attrs=[...document.querySelectorAll('[aria-label],[title],[placeholder],[alt]')].flatMap(el=>['aria-label','title','placeholder','alt'].map(a=>el.getAttribute(a)??''));
   return !secrets.some(s=>s.length>=4&&(text.includes(s)||attrs.some(x=>x.includes(s))));
  },[...new Set(values)]))fail('SECRET_VISIBLE');
 }catch(e){if(e?.message==='FUNCTIONAL_AUTH_SECRET_VISIBLE')throw e;fail('STATE_UNEXPECTED');}
}
export async function runLocalAuthentication({session,tab,flow,env,ledger,signal,timeoutMs=15000,pollMs=100}){
 const values=valuesForFlow(flow,env),page=session.page(tab);
 const scope=()=>{signal.throwIfAborted();if(session.activeId()!==tab||session.list().length!==1||session.page(tab)!==page)fail('STATE_UNEXPECTED');};
 const marker=x=>page.getByText(x,{exact:true});
 const choice=c=>page.getByRole(c.role,{name:c.label,exact:true});
 const state=async(step)=>{
  scope();if(!at(page,step))return false;
  if(step.choices){for(const c of step.choices)if(await visible(choice(c)))return true;return false;}
  for(const f of step.fields)if(!await visible(page.getByLabel(f.label,{exact:true})))return false;
  return visible(choice(step.submit));
 };
 const success=async()=>{scope();return at(page,flow.success)&&await visible(marker(flow.success.marker));};
 const wait=async(test,code)=>{
  const deadline=Date.now()+timeoutMs;
  do{
   scope();
   for(const x of flow.challenges??[])if(await visible(marker(x)))fail('CHALLENGE_REQUIRED');
   for(const x of flow.errors??[])if(await visible(marker(x)))fail('REJECTED');
   if(await test())return;
   if(Date.now()>=deadline)break;
   await delay(pollMs,undefined,{signal});
  }while(true);
  fail(code);
 };
 try{
  let started=false;
  if(await success())fail('STATE_UNEXPECTED');
  for(const step of flow.steps){
   await wait(async()=>await state(step)||step.optional&&await success(),'STATE_UNEXPECTED');
   if(step.optional&&await success())continue;
   if(!started&&flow.operation==='register')await reserveRegistration(ledger,flow.attemptId);
   started=true;
   const checkRoute=()=>{scope();if(!at(page,step))fail('STATE_UNEXPECTED');};
   for(const field of step.fields??[]){
    checkRoute();const locator=page.getByLabel(field.label,{exact:true}),h=await fixed(locator,field.type);
    try{
     checkRoute();await sameHandle(locator,h);checkRoute();
     const value=values.get(field.env);
     // Refuse to overwrite unrelated values; on rerender stop rather than repeat.
     if(!await h.evaluate((el,v)=>el.isConnected&&(el.value===''||el.value===v),value))fail('STATE_UNEXPECTED');
     await h.fill(value,{timeout:3000});checkRoute();
     if(!await h.evaluate((el,v)=>el.isConnected&&el.value===v,value))fail('STATE_UNEXPECTED');
    }finally{await h.dispose();}
   }
   let control=step.submit;
   if(step.choices){for(const c of step.choices)if(await visible(choice(c))){control=c;break;}}
   if(!control)fail('STATE_UNEXPECTED');
   checkRoute();const locator=choice(control),h=await fixed(locator,control.role);
   try{
    checkRoute();await sameHandle(locator,h);checkRoute();
    // Bind links to configured origin(s); native forms must submit to a configured
    // origin as well. SPA handlers remain subject to the navigation session policy.
    if(!await h.evaluate((el,{allowed,hasFields})=>{
     if(!el.isConnected)return false;
     const target=el.getAttribute('formtarget')||el.form?.target||el.getAttribute('target')||'';
     if(!['','_self'].includes(target))return false;
     const nativeSubmit=el.form&&el.matches('button[type="submit"],button:not([type]),input[type="submit"]');
     if(hasFields&&nativeSubmit&&(el.getAttribute('formmethod')||el.form.method).toLowerCase()!=='post')return false;
     const raw=el.matches('a[href]')?el.href:el.getAttribute('formaction')||el.form?.action;
     if(!raw)return true;const u=new URL(raw,location.href);return allowed.includes(u.origin)&&!u.username&&!u.password;
    },{allowed:[...new Set([...flow.steps.map(x=>x.origin),flow.success.origin])],hasFields:!!step.fields?.length}))fail('STATE_UNEXPECTED');
    await h.click({timeout:3000});scope();
   }finally{await h.dispose();}
  }
  await wait(success,'RESULT_UNVERIFIED');
  await assertNoAuthEcho(page,values.values());
  scope();if(!await success())fail('RESULT_UNVERIFIED');
  return 'automatic-authentication';
 }catch(e){if(signal.aborted)signal.throwIfAborted();if(codes.has(e?.message?.replace(/^FUNCTIONAL_AUTH_/,'')))throw e;fail('RESULT_UNVERIFIED');}
}
