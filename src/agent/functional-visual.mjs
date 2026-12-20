import {alternativeRoute} from './functional-resilience.mjs';
import {inspectAutomationElement,validAutoRoute} from './functional-automation.mjs';
import {observeRegion,validRegion} from '../core/functional-focus.mjs';
import {createPrivacyCapture} from '../core/privacy.mjs';

// No selectors, text, credentials, or arbitrary coordinates are returned to the server.
export function validVisualCandidates(candidates){
 return Array.isArray(candidates)&&candidates.length>=1&&candidates.length<=8&&
  candidates.every(c=>c&&Object.keys(c).length===2&&validAutoRoute(c.route)&&validRegion(c.region))&&
  new Set(candidates.map(c=>c.route)).size===candidates.length;
}
export async function inspectVisualCandidate(action,chosen,origin,automation){
 const meta=await chosen.handle.evaluate(inspectAutomationElement).catch(()=>null);
 const route=alternativeRoute(action,chosen,meta,origin,automation);
 if(!route)return null;
 const region=await chosen.handle.evaluate(observeRegion).catch(()=>null);
 return validRegion(region)?{route,region}:null;
}
export async function collectVisualCandidates(action,candidates,origin,automation,signal){
 if(action.kind!=='navigate'||!automation?.routes?.length)return [];
 const results=[];
 for(const chosen of candidates){
  signal.throwIfAborted();
  if(chosen.kind!=='link'||candidates.filter(c=>c.kind===chosen.kind&&c.label.toLowerCase()===chosen.label.toLowerCase()).length!==1)continue;
  const item=await inspectVisualCandidate(action,chosen,origin,automation);
  if(item)results.push({chosen,item});
 }
 // Reject ambiguous destinations; don't arbitrarily truncate the visual alternatives.
 return validVisualCandidates(results.map(r=>r.item))?results:[];
}
export const equalVisual=(a,b)=>a&&b&&a.route===b.route&&a.region.x===b.region.x&&a.region.y===b.region.y&&a.region.width===b.region.width&&a.region.height===b.region.height;
export async function withVisualFrame({session,tab,origin,signal,review}){
 const valid=()=>{try{const u=new URL(session.page(tab).url());return !signal.aborted&&session.activeId()===tab&&session.list().length===1&&u.origin===origin&&!u.search&&!u.hash&&!u.username&&!u.password;}catch{return false;}};
 if(!valid())throw Error('FUNCTIONAL_APP_CONTEXT');
 let frame;
 const guard=createPrivacyCapture({session,approve:valid,sink:async bytes=>{frame=bytes;}});
 try{
  guard.setStage('demo-content');await guard.capture();
  if(!valid()||!frame)throw Error('FUNCTIONAL_TARGET_CHANGED');
  return await review(frame);
 }finally{guard.close();frame?.fill(0);}
}
