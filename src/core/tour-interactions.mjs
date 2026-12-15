// BACK-011C: constrained, locally approved interactions in an isolated test app.
const fail=code=>{throw Error(code);};
export const testIdPattern=/^testid:[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
export function validateInteraction(step,policy){
 if(!['click','wait-visible'].includes(step.action)||typeof step.target!=='string'||!testIdPattern.test(step.target)||!Number.isInteger(step.timeoutSeconds)||step.timeoutSeconds<1||step.timeoutSeconds>30)fail('TOUR_INTERACTION_INVALID');
 if(step.expectedUrl!==undefined){if(step.action!=='click'||typeof step.expectedUrl!=='string')fail('TOUR_INTERACTION_INVALID');const u=new URL(policy.assert(step.expectedUrl));if(u.search||u.hash)fail('TOUR_INTERACTION_INVALID');}
}
export async function executeTourInteraction({session,tab,step,policy,signal}){
 validateInteraction(step,policy);
 const check=()=>{if(signal?.aborted)fail('TOUR_CANCELLED');};
 check();const page=session.page(tab),before=new URL(policy.assert(page.url()));
 if(before.search||before.hash)fail('TOUR_UNEXPECTED_PAGE');
 const target=page.getByTestId(step.target.slice(7)),timeout=step.timeoutSeconds*1000;
 try{
  await target.waitFor({state:'visible',timeout});check();
  if(await target.count()!==1)fail('TOUR_TARGET_AMBIGUOUS');
  if(step.action==='click'){
   // Only test-marked links and non-submit buttons. JS handlers remain trusted app code.
   const eligible=await target.evaluate(el=>{
    const tag=el.tagName.toLowerCase();
    if(tag==='button')return el.type==='button'&&!el.closest('form')&&!el.disabled;
    if(tag==='a')return !!el.getAttribute('href')&&!el.hasAttribute('download')&&(!el.target||el.target==='_self')&&!el.closest('form');
    return false;
   },undefined,{timeout});
   if(!eligible)fail('TOUR_TARGET_UNSUPPORTED');check();
   await target.click({timeout});check();
   if(step.expectedUrl!==undefined)await page.waitForURL(new URL(step.expectedUrl).href,{timeout,waitUntil:'domcontentloaded'});
  }
  check();const actual=new URL(policy.assert(session.page(tab).url()));
  const expected=step.expectedUrl===undefined?before.href:new URL(step.expectedUrl).href;
  if(actual.href!==expected||session.activeId()!==tab||session.list().length!==1)fail('TOUR_UNEXPECTED_PAGE');
 }catch(e){if(signal?.aborted)fail('TOUR_CANCELLED');if(/^TOUR_[A-Z_]+$/.test(e?.message??''))throw e;fail('TOUR_INTERACTION_FAILED');}
}
