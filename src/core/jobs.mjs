// CORE-006 / CORE-GEN-001: durable isolated execution. Trusted adapters, explicit artifact contract.
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,open,readFile,rename,unlink,lstat,realpath} from 'node:fs/promises';
import {resolve,join,dirname,relative,isAbsolute} from 'node:path';
import {hostname} from 'node:os';
import {planProduction,stages,executionApprovalId,stageOutcome} from './orchestrator.mjs';
const assert=(ok,code)=>{if(!ok)throw Error(code);};
const hash=b=>createHash('sha256').update(b).digest('hex');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const terminal=['completed','incomplete','cancelled'];
const unsafe=['authorize','capture'];
const stateFile=d=>join(d,'checkpoint.json');
async function acquireLock(lock){const h=await open(lock,'wx',0o600);try{await h.writeFile(JSON.stringify({version:1,pid:process.pid,host:hostname()}));await h.sync();return h;}catch(e){await h.close();throw e;}}

async function save(d,s){const tmp=join(d,`.checkpoint-${randomUUID()}.tmp`);const f=await open(tmp,'wx',0o600);try{await f.writeFile(JSON.stringify(s,null,2)+'\n');await f.sync();}finally{await f.close();}await rename(tmp,stateFile(d));}
async function artifact(d,p){assert(typeof p==='string'&&/^artifacts\/[a-zA-Z0-9_.\/-]+$/.test(p)&&p.split('/').every(x=>x&&x!=='.'&&x!=='..'),'ARTIFACT_PATH_INVALID');const file=resolve(d,p);const rel=relative(d,file);assert(!isAbsolute(rel)&&!rel.startsWith('..'),'ARTIFACT_PATH_INVALID');assert((await lstat(file)).isFile(),'ARTIFACT_INVALID');assert(await realpath(file)===join(await realpath(d),rel),'ARTIFACT_SYMLINK');return {path:p,sha256:hash(await readFile(file))};}
function proof(stage,r){const e={ok:true,status:stageOutcome(stage,r)};if(stage==='authorize'){assert(r.isolationVerified===true,'ISOLATION_UNVERIFIED');e.isolationVerified=true;}if(stage==='capture'){assert(r.privacyProtected===true&&r.authVerified===true,'CAPTURE_UNVERIFIED');e.privacyProtected=true;e.authVerified=true;}if(stage==='media-validation'){assert(['fr','en'].every(l=>r.languages?.[l]?.verified===true),'MEDIA_UNVERIFIED');e.languages={fr:{verified:true},en:{verified:true}};}return e;}
export async function createJob(request,{root='output/core/jobs'}={}){const plan=planProduction(request);assert(plan.mode==='execute','EXECUTION_REQUIRED');const id=randomUUID(),dir=resolve(root,id);await mkdir(resolve(root),{recursive:true});await mkdir(dir,{mode:0o700});await mkdir(join(dir,'artifacts'),{mode:0o700});const state={version:2,id,request:{scenarioId:plan.scenarioId,environment:plan.environment,mode:plan.mode,publicationApproved:false},status:'queued',active:null,completed:[],attempts:0,publicationApproved:false};await save(dir,state);return {id,dir,state};}
async function load(dir,id){const s=JSON.parse(await readFile(stateFile(dir),'utf8'));assert(s.version===2,'CHECKPOINT_VERSION_UNSUPPORTED');assert(s.id===id&&s.publicationApproved===false&&['queued','running','failed','blocked','paused','cancelled','completed','incomplete'].includes(s.status)&&Array.isArray(s.completed)&&s.completed.length<=stages.length&&Number.isSafeInteger(s.attempts)&&s.attempts>=0,'CHECKPOINT_INVALID');planProduction(s.request);assert(s.request.mode==='execute','CHECKPOINT_INVALID');for(let i=0;i<s.completed.length;i++){const c=s.completed[i];assert(c.stage===stages[i]&&Array.isArray(c.artifacts),'CHECKPOINT_INVALID');assert(typeof c.evidence?.status==='string','CHECKPOINT_OUTCOME_REQUIRED');proof(c.stage,c.evidence);for(const a of c.artifacts){const actual=await artifact(dir,a.path);assert(actual.sha256===a.sha256,'ARTIFACT_CHANGED');}}assert(s.active===null||s.active===stages[s.completed.length],'CHECKPOINT_INVALID');if(['completed','incomplete'].includes(s.status)){assert(s.active===null&&s.completed.length===stages.length&&((s.status==='incomplete')===s.completed.some(c=>c.evidence.status==='not-implemented')),'CHECKPOINT_INVALID');}return s;}
export async function executeJob(id,{root='output/core/jobs',adapters={},approve,signal,onProgress=()=>{},resume=false}={}){assert(typeof id==='string'&&uuid.test(id),'JOB_ID_INVALID');const dir=resolve(root,id);const lock=join(dir,'execution.lock');const handle=await acquireLock(lock);try{let s=await load(dir,id);assert(!terminal.includes(s.status),'JOB_TERMINAL');assert(s.status==='queued'||resume===true,'RESUME_REQUIRED');assert(s.status!=='blocked'&&!(s.active&&unsafe.includes(s.active)),'MANUAL_RECONCILIATION_REQUIRED');assert(typeof approve==='function'&&stages.every(x=>typeof adapters[x]==='function'),'PRODUCTION_ADAPTERS_REQUIRED');const plan=planProduction(s.request);const emit=async()=>{await save(dir,s);try{onProgress({id,status:s.status,active:s.active,completed:s.completed.length,passed:s.completed.filter(c=>c.evidence.status==='passed').length,notImplemented:s.completed.filter(c=>c.evidence.status==='not-implemented').length,total:stages.length});}catch{/* observer cannot change execution */}};s.attempts++;s.status='running';await emit();
 for(let i=s.completed.length;i<stages.length;i++){const stage=stages[i];if(signal?.aborted){s.status='paused';s.active=null;await emit();return s;}s.active=stage;await emit();try{if(stage==='authorize')assert(await approve(executionApprovalId(plan))===true,'APPROVAL_DENIED');if(stage==='review')assert(await approve('review-local-exports')===true,'REVIEW_PENDING');if(signal?.aborted){s.status='paused';s.active=null;await emit();return s;}const previous=Object.fromEntries(s.completed.map(c=>[c.stage,{...c.evidence,artifacts:c.artifacts.map(a=>a.path)}]));const r=await adapters[stage]({plan,dir,previous,signal,jobId:id});const evidence=proof(stage,r);assert(r.artifacts===undefined||Array.isArray(r.artifacts),'ARTIFACT_LIST_INVALID');const artifacts=[];for(const p of r.artifacts??[])artifacts.push(await artifact(dir,p));if(stage==='capture')assert(artifacts.length>0,'CAPTURE_ARTIFACT_REQUIRED');s.completed.push({stage,evidence,artifacts});s.active=null;}catch{s.status=unsafe.includes(stage)?'blocked':'failed';await emit();return s;}await emit();}
 s.status=s.completed.some(c=>c.evidence.status==='not-implemented')?'incomplete':'completed';await emit();return s;
 }finally{await handle.close();await unlink(lock);}}
// Cancellation is only definitive when no adapter is executing. AbortSignal pauses at a safe boundary.
export async function cancelJob(id,{root='output/core/jobs'}={}){assert(typeof id==='string'&&uuid.test(id),'JOB_ID_INVALID');const dir=resolve(root,id),lock=join(dir,'execution.lock'),h=await acquireLock(lock);try{const s=await load(dir,id);assert(!terminal.includes(s.status)&&s.status!=='running'&&s.status!=='blocked'&&(s.active===null||(s.status==='failed'&&!unsafe.includes(s.active))),'CANCEL_REQUIRES_SAFE_BOUNDARY');s.status='cancelled';await save(dir,s);return s;}finally{await h.close();await unlink(lock);}}
export async function inspectJob(id,{root='output/core/jobs'}={}){assert(typeof id==='string'&&uuid.test(id),'JOB_ID_INVALID');return load(resolve(root,id),id);}

// Offline operator recovery only. No age-based lock stealing or automatic retry.
// Local trusted filesystem, same host, no other operator may manipulate locks.
export async function recoverJob(id,{root='output/core/jobs',confirmStopped=false}={}){
 assert(typeof id==='string'&&uuid.test(id),'JOB_ID_INVALID');
 assert(confirmStopped===true,'RECOVERY_CONFIRMATION_REQUIRED');
 const dir=resolve(root,id),lock=join(dir,'execution.lock'),recovery=join(dir,'recovery.lock');
 const h=await open(recovery,'wx',0o600);
 try{
  const s=await load(dir,id);let owner;
  try{owner=JSON.parse(await readFile(lock,'utf8'));}catch{throw Error('LOCK_OWNER_UNKNOWN');}
  assert(owner?.version===1&&owner.host===hostname()&&Number.isSafeInteger(owner.pid)&&owner.pid>0&&owner.pid<=2147483647,'LOCK_OWNER_UNKNOWN');
  let dead=false;try{process.kill(owner.pid,0);}catch(e){dead=e.code==='ESRCH';}
  assert(dead,'WORKER_NOT_CONFIRMED_DEAD');
  if(s.active&&unsafe.includes(s.active))s.status='blocked';
  else if(s.status==='running')s.status=s.active?'failed':'paused';
  await save(dir,s);await unlink(lock);return s;
 }finally{await h.close();await unlink(recovery);}
}
