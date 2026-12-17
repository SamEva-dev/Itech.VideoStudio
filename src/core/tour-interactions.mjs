// BACK-011C: constrained, locally approved interactions in an isolated test app.
const fail=code=>{throw Error(code);};
export const testIdPattern=/^testid:[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
export function validateInteraction(step,policy){
 if(!['click','wait-visible','fill-demo','submit-demo'].includes(step.action)||typeof step.target!=='string'||!testIdPattern.test(step.target)||!Number.isInteger(step.timeoutSeconds)||step.timeoutSeconds<1||step.timeoutSeconds>30)fail('TOUR_INTERACTION_INVALID');
 if(step.action==='submit-demo'&&step.expectedUrl===undefined)fail('TOUR_INTERACTION_INVALID');
 if(step.expectedUrl!==undefined){if(!['click','submit-demo'].includes(step.action)||typeof step.expectedUrl!=='string')fail('TOUR_INTERACTION_INVALID');const u=new URL(policy.assert(step.expectedUrl));if(u.search||u.hash||step.action==='submit-demo'&&!['localhost','127.0.0.1','[::1]'].includes(u.hostname))fail('TOUR_INTERACTION_INVALID');}
}
export async function executeTourInteraction({session,tab,step,policy,signal}){
 validateInteraction(step,policy);
 const check=()=>{if(signal?.aborted)fail('TOUR_CANCELLED');};
 check();const page=session.page(tab),before=new URL(policy.assert(page.url()));
 if(before.search||before.hash)fail('TOUR_UNEXPECTED_PAGE');
 const assertBefore=()=>{check();if(session.page(tab).url()!==before.href||session.activeId()!==tab||session.list().length!==1)fail('TOUR_UNEXPECTED_PAGE');};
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
   if(!eligible)fail('TOUR_TARGET_UNSUPPORTED');assertBefore();
   await target.click({timeout});check();
   if(step.expectedUrl!==undefined)await page.waitForURL(new URL(step.expectedUrl).href,{timeout,waitUntil:'domcontentloaded'});
  }
  if(step.action==='submit-demo'){
   if(!['localhost','127.0.0.1','[::1]'].includes(before.hostname)||new URL(step.expectedUrl).origin!==before.origin)fail('TOUR_TARGET_UNSUPPORTED');
   // Explicit opt-in on both form and button; only fixed demo text, no credentials or hidden inputs.
   const eligible=await target.evaluate(el=>{
    const form=el.form;
    if(el.tagName.toLowerCase()!=='button'||el.type!=='submit'||el.disabled||!form||el.closest('form')!==form||el.getAttribute('data-ivs-demo-submit')!=='true'||form.getAttribute('data-ivs-demo-submit')!=='true'||el.closest('[data-sensitive],[data-private]')||form.closest('[data-sensitive],[data-private]'))return false;
    if(['formaction','formmethod','formtarget','formenctype','formnovalidate','name'].some(a=>el.hasAttribute(a))||form.noValidate||form.method.toLowerCase()!=='post'||form.target&&form.target!=='_self')return false;
    const doc=el.ownerDocument;
    const action=new URL(form.action,doc.baseURI);
    if(action.origin!==new URL(doc.URL).origin||action.username||action.password||action.search||action.hash)return false;
    const controls=Array.from(form.elements),sensitive=/password|passcode|secret|token|email|phone|otp|code|credential|card|iban|auth|payment/i;
    if(controls.length<2||controls.length>21)return false;
    return controls.includes(el)&&controls.every(c=>c===el||(['input','textarea'].includes(c.tagName.toLowerCase())&&(c.tagName.toLowerCase()==='textarea'||c.type==='text')&&c.getAttribute('data-ivs-demo')==='true'&&!c.disabled&&!c.readOnly&&!c.closest('[data-sensitive],[data-private]')&&!sensitive.test([c.name,c.id,c.getAttribute('autocomplete'),c.getAttribute('data-testid'),c.getAttribute('placeholder'),c.getAttribute('aria-label')].join(' '))&&c.value==='Demo test'&&c.validity.valid));
   },undefined,{timeout});
   if(!eligible)fail('TOUR_TARGET_UNSUPPORTED');assertBefore();
   // No retries. A timeout after this click is an ambiguous business outcome.
   await target.click({timeout});check();await page.waitForURL(new URL(step.expectedUrl).href,{timeout,waitUntil:'domcontentloaded'});
  }
  if(step.action==='fill-demo'){
   // Only an explicitly opted-in, empty test field; never use values from a scenario or from the environment.
   const eligible=await target.evaluate(el=>{
    const tag=el.tagName.toLowerCase(),sensitive=/password|passcode|secret|token|email|phone|otp|code|credential|card|iban/i;
    return (tag==='input'&&el.type==='text'||tag==='textarea')&&el.getAttribute('data-ivs-demo')==='true'&&!el.disabled&&!el.readOnly&&!el.value&&!el.closest('[data-sensitive],[data-private]')&&!sensitive.test([el.name,el.id,el.getAttribute('autocomplete'),el.getAttribute('data-testid'),el.getAttribute('placeholder'),el.getAttribute('aria-label')].join(' '))&&(el.maxLength<0||el.maxLength>=9);
   },undefined,{timeout});
   if(!eligible)fail('TOUR_TARGET_UNSUPPORTED');assertBefore();
   await target.fill('Demo test',{timeout});check();
   if(await target.inputValue({timeout})!=='Demo test')fail('TOUR_INTERACTION_FAILED');
  }
  check();const actual=new URL(policy.assert(session.page(tab).url()));
  const expected=step.expectedUrl===undefined?before.href:new URL(step.expectedUrl).href;
  if(actual.href!==expected||session.activeId()!==tab||session.list().length!==1)fail('TOUR_UNEXPECTED_PAGE');
 }catch(e){if(signal?.aborted)fail('TOUR_CANCELLED');if(/^TOUR_[A-Z_]+$/.test(e?.message??''))throw e;fail('TOUR_INTERACTION_FAILED');}
}
