import {validatePublicTour} from './public-tour.mjs';
const guid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const check=(ok,code)=>{if(!ok)throw Error(code);};
// A saved scenario is input, never authorization. Local operator still approves every step.
export function scenarioTour(bundle){
 const s=bundle?.scenario, steps=bundle?.steps;
 check(bundle?.version===1&&s&&[s.id,s.workspaceId,s.projectId].every(v=>typeof v==='string'&&guid.test(v))&&Number.isSafeInteger(s.revision)&&s.revision>0&&s.mode==='assisted','TOUR_SCENARIO_INVALID');
 check(typeof s.appOrigin==='string'&&Array.isArray(steps)&&steps.length>0&&steps.length<=20,'TOUR_SCENARIO_INVALID');
 const ids=new Set();
 const sorted=[...steps].sort((a,b)=>a?.position-b?.position);
 const mapped=sorted.map((step,i)=>{
  check(step&&step.position===i&&typeof step.id==='string'&&guid.test(step.id)&&!ids.has(step.id),'TOUR_SCENARIO_INVALID');ids.add(step.id);
  check(step.action==='Navigate'&&step.tab===0&&step.modifies===false&&step.requiresApproval===true&&step.failure==='stop'&&!step.precondition&&!step.expected,'TOUR_SCENARIO_UNSUPPORTED');
  check(typeof step.target==='string'&&step.target.length<=500,'TOUR_SCENARIO_INVALID');
  return {id:step.id,url:step.target,seconds:3,fps:2};
 });
 const profile=validatePublicTour({version:1,environment:'isolated-test',origins:[s.appOrigin],allowLoopbackHttp:true,publicationApproved:false,steps:mapped});
 return {profile,source:{workspaceId:s.workspaceId,projectId:s.projectId,scenarioId:s.id,revision:s.revision}};
}
