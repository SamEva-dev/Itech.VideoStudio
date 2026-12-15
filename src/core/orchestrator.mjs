// CORE-005: ordered production pipeline. Trusted adapters only; no automatic browser launch.
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
export const stages=Object.freeze(['validate','authorize','capture','narration','voice','cut','montage','finalize','polish','intro','outro','chapters','media-validation','review']);
const fail=code=>{throw new Error(code);};
export function planProduction(request){
 if(!request||typeof request.scenarioId!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,63}$/.test(request.scenarioId)||request.environment!=='isolated-test'||!['plan','execute'].includes(request.mode)||request.publicationApproved!==false)fail('PRODUCTION_REQUEST_INVALID');
 return Object.freeze({scenarioId:request.scenarioId,environment:'isolated-test',mode:request.mode,publicationApproved:false,languages:Object.freeze(['fr','en']),stages});
}
const optional=new Set(['polish','intro','outro','chapters']);
const alreadyHandled=new Set(['cut','finalize']);
// Omission is an explicit outcome, not a successful implementation.
export function stageOutcome(stage,result){
 if(!result||result.ok!==true||result.publicationApproved===true)fail('STAGE_FAILED');
 const status=result.status??'passed';
 if(status==='passed')return status;
 if(status==='not-implemented'&&optional.has(stage))return status;
 if(status==='not-applicable'&&alreadyHandled.has(stage))return status;
 fail('STAGE_OUTCOME_INVALID');
}
// Adapters are trusted engine code, never loaded from imported QA documents.
// A stage returning false, missing evidence or throwing blocks all subsequent stages.
export function executionApprovalId(plan){return plan.scenarioId==='vid-auth-001'?'isolated-pilot-execution':'isolated-client-execution';}
export async function runProduction(request,{adapters={},approve,root='output/core/productions'}={}){
 const plan=planProduction(request);
 if(plan.mode==='plan')return {version:1,status:'production-plan-only',...plan,executionApproved:false};
 if(typeof approve!=='function'||stages.some(s=>typeof adapters[s]!=='function'))fail('PRODUCTION_ADAPTERS_REQUIRED');
 const id=randomUUID(),dir=resolve(root,id);await mkdir(resolve(root),{recursive:true});await mkdir(dir);
 const events=[],results=Object.create(null);let approved=false,active='validate';
 const report=(status)=>({version:1,id,scenarioId:plan.scenarioId,status,executionApproved:approved,publicationApproved:false,events:[...events]});
 const persist=async(status)=>writeFile(join(dir,'report.json'),JSON.stringify(report(status),null,2)+'\n');
 try{
  await persist('running');
  for(const stage of stages){
   active=stage;
   if(stage==='authorize'){if(await approve(executionApprovalId(plan))!==true)fail('APPROVAL_DENIED');}
   if(stage==='review'&&await approve('review-local-exports')!==true)fail('REVIEW_PENDING');
   const result=await adapters[stage]({plan,dir,previous:Object.freeze({...results})});
   const outcome=stageOutcome(stage,result);
   if(stage==='authorize'){if(result.isolationVerified!==true)fail('ISOLATION_UNVERIFIED');approved=true;}
   if(stage==='capture'&&(result.privacyProtected!==true||result.authVerified!==true))fail('CAPTURE_UNVERIFIED');
   if(stage==='media-validation'&&(!result.languages||['fr','en'].some(l=>result.languages[l]?.verified!==true)))fail('MEDIA_UNVERIFIED');
   if(result.publicationApproved===true)fail('PUBLICATION_FORBIDDEN');
   results[stage]=result;events.push({stage,status:outcome});await persist('running');
  }
  const status=events.some(e=>e.status==='not-implemented')?'production-incomplete-review-required':'production-complete-review-required';await persist(status);return {dir,...report(status)};
 }catch{
  events.push({stage:active,status:'blocked'});await persist('production-blocked');return {dir,...report('production-blocked')};
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{if(process.argv.length!==3||process.argv[2]!=='plan')fail('USAGE: node src/core/orchestrator.mjs plan');console.log(JSON.stringify(planProduction({scenarioId:'vid-auth-001',environment:'isolated-test',mode:'plan',publicationApproved:false}),null,2));}catch{console.error('PRODUCTION_PLAN_INVALID');process.exitCode=1;}
}
