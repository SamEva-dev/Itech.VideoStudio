// CORE-003: assisted, dedicated webmail/Mailpit verification. No recording or token extraction.
import {createOriginPolicy} from './navigation.mjs';
const fail=code=>{throw new Error(code);};
export function validateEmailProfile(p){
 if(!p||!['webmail','mailpit','manual'].includes(p.provider)||p.dedicatedMailbox!==true)fail('EMAIL_PROFILE_INVALID');
 const policy=createOriginPolicy(p.origins,{allowLoopbackHttp:p.allowLoopbackHttp===true});
 const appUrl=policy.assert(p.verifiedUrl);
 const mailboxUrl=p.provider==='manual'?null:policy.assert(p.mailboxUrl);
 if(mailboxUrl&&new URL(mailboxUrl).origin===new URL(appUrl).origin)fail('MAILBOX_ORIGIN_MUST_DIFFER');
 if(typeof p.verifiedMarker!=='string'||!p.verifiedMarker.trim())fail('EMAIL_MARKER_REQUIRED');
 const timeoutMs=p.timeoutMs??30000;
 if(!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>120000)fail('EMAIL_TIMEOUT_INVALID');
 if(new URL(appUrl).search||new URL(appUrl).hash||mailboxUrl&&(new URL(mailboxUrl).search||new URL(mailboxUrl).hash))fail('EMAIL_URL_MUST_NOT_CONTAIN_TOKEN');
 return Object.freeze({provider:p.provider,appUrl,mailboxUrl,verifiedMarker:p.verifiedMarker,timeoutMs});
}
// Callback must select only the message for the new test account, and return true
// after confirmation. It may navigate existing tabs or open a confirmation popup.
// A trusted operator is required; the adapter never reads or logs mailbox content.
export function createEmailAdapter(profile,{assist}={}){
 const p=validateEmailProfile(profile);
 if(typeof assist!=='function')fail('EMAIL_OPERATOR_REQUIRED');
 return async ({session,tab})=>{
  let mailboxTab=null, initial;
  try{
   initial=new Set(session.list().map(t=>t.id));
   if(!initial.has(tab)||new URL(session.page(tab).url()).origin!==new URL(p.appUrl).origin)fail('EMAIL_APP_TAB_INVALID');
   // Refuse stale success evidence before starting the mail operation.
   if(await session.page(tab).locator(p.verifiedMarker).isVisible())fail('EMAIL_ALREADY_VERIFIED');
   if(p.mailboxUrl)mailboxTab=await session.open(p.mailboxUrl);
   if(await assist('confirm-email',{session,tab,mailboxTab,provider:p.provider})!==true)fail('EMAIL_OPERATOR_INCOMPLETE');
   await session.activate(tab);
   await session.navigate(tab,p.appUrl);
   const page=session.page(tab);
   await page.locator(p.verifiedMarker).waitFor({state:'visible',timeout:p.timeoutMs});
   session.list();
   const actual=new URL(page.url()), expected=new URL(p.appUrl);
   if(actual.origin!==expected.origin||actual.pathname!==expected.pathname)fail('EMAIL_VERIFICATION_ROUTE_MISMATCH');
   // Close all tabs opened during the mail step, including confirmation popups.
   for(const t of session.list())if(!initial.has(t.id))await session.closeTab(t.id);
   await session.activate(tab);
   return true;
  }catch{
   // Do not leak exception messages, URLs, mail contents or codes.
   try{if(initial)for(const t of session.list())if(!initial.has(t.id))await session.closeTab(t.id);}catch{}
   try{await session.activate(tab);}catch{}
   return false;
  }
 };
}
