// CORE-002: assisted authentication workflow. No recording or automatic secret entry.
import {createNavigationSession,createOriginPolicy} from './navigation.mjs';
const fail=code=>{throw new Error(code);};
const required=['register','login','protected'];
export function validateAuthProfile(p){
 if(!p||p.environment!=='isolated-test'||!['disabled','required'].includes(p.emailVerification)||!['sso','standard'].includes(p.mode))fail('AUTH_PROFILE_INVALID');
 const policy=createOriginPolicy(p.origins,{allowLoopbackHttp:p.allowLoopbackHttp===true});
 const urls=Object.fromEntries(required.map(k=>[k,policy.assert(p.urls?.[k])]));
 const appOrigin=new URL(urls.login).origin;
 if(required.some(k=>new URL(urls[k]).origin!==appOrigin))fail('APP_ORIGIN_MISMATCH');
 for(const k of ['registrationSuccess','loginForm','protectedMarker'])if(typeof p.markers?.[k]!=='string'||!p.markers[k].trim())fail('AUTH_MARKER_REQUIRED');
 if(p.mode==='sso'&&(typeof p.markers.ssoButton!=='string'||!p.markers.ssoButton.trim()))fail('SSO_MARKER_REQUIRED');
 return {origins:[...p.origins],allowLoopbackHttp:p.allowLoopbackHttp===true,environment:p.environment,emailVerification:p.emailVerification,mode:p.mode,urls,markers:{...p.markers},appOrigin};
}
// All operator actions are assisted; browser is a trusted dependency and must be dedicated.
export async function runAuthWorkflow(browser,profile,{approve,assist,emailAdapter,captureCheckpoint}={}){
 const p=validateAuthProfile(profile);
 if(captureCheckpoint!==undefined&&typeof captureCheckpoint!=='function')fail('CAPTURE_CHECKPOINT_INVALID');
 if(typeof approve!=='function'||typeof assist!=='function')fail('OPERATOR_REQUIRED');
 if(p.emailVerification==='required'&&typeof emailAdapter!=='function')fail('EMAIL_ADAPTER_REQUIRED');
 const events=[]; let stage='isolation', step='isolation-approval', session, accountMayExist=false;
 const codes=new Set(['APPROVAL_DENIED','OPERATOR_INCOMPLETE','APP_ORIGIN_MISMATCH','NAVIGATION_FAILED','NAVIGATION_BLOCKED','ORIGIN_DENIED','TAB_NOT_FOUND','SESSION_STILL_ACTIVE','PROTECTED_ROUTE_NOT_REACHED','EMAIL_UNCONFIRMED','CAPTURE_CHECKPOINT_FAILED','CAPTURE_ROUTE_MISMATCH','CAPTURE_NOT_APPROVED','CAPTURE_INVALIDATED','CAPTURE_MAIN_FRAME_NAVIGATED','CAPTURE_PAGE_CLOSED','CAPTURE_STATE_CHANGED','CAPTURE_SESSION_INVALID','CAPTURE_TAB_CHANGED','CAPTURE_URL_CHANGED','CAPTURE_URL_UNSAFE','CAPTURE_SCREENSHOT_FAILED','CAPTURE_PNG_INVALID','CAPTURE_BLOCKED','REGISTRATION_RECONCILIATION_REQUIRED']);
 const report=()=>({version:1,status:'auth-workflow-blocked',mode:p.mode,emailVerification:p.emailVerification,accountMayExist,executionApproved:false,publicationApproved:false,recordingPerformed:false,events:[...events]});
 const ask=async id=>{session?.list();if(await approve(id)!==true)fail('APPROVAL_DENIED');session?.list();};
 const verify=async(id,selector)=>{const page=session.page(id); await page.locator(selector).waitFor({state:'visible',timeout:30000});session.list();if(new URL(page.url()).origin!==p.appOrigin)fail('APP_ORIGIN_MISMATCH');};
 const mark=id=>events.push({stage:id,status:'passed'});
 const capture=async (id,tab)=>{if(captureCheckpoint&&await captureCheckpoint(id,{session,tab})!==true)fail('CAPTURE_CHECKPOINT_FAILED');};
 try{
  await ask('confirm-isolated-environment'); mark(stage);
  step='browser-context'; session=await createNavigationSession(browser,p);
  stage='register'; step='register-navigation'; const tab=await session.open(p.urls.register);
  step='register-capture'; await capture('register-empty',tab);
  step='register-approval'; await ask('approve-account-creation'); accountMayExist=true;
  step='register-assist'; if(await assist('register',{session,tab})!==true)fail('OPERATOR_INCOMPLETE');
  step='register-marker'; await verify(tab,p.markers.registrationSuccess); mark(stage);
  stage='email'; step='email-confirmation'; if(p.emailVerification==='required'){await ask('approve-email-confirmation');if(await emailAdapter({session,tab})!==true)fail('EMAIL_UNCONFIRMED');await session.activate(tab);mark(stage);}else events.push({stage,status:'skipped'});
  stage='logout'; step='logout-assist'; if(await assist('logout',{session,tab})!==true)fail('OPERATOR_INCOMPLETE');
  // Verify a protected route no longer exposes the authenticated marker.
  step='logout-verification'; await session.navigate(tab,p.urls.protected); await verify(tab,p.markers.loginForm);
  if(await session.page(tab).locator(p.markers.protectedMarker).isVisible())fail('SESSION_STILL_ACTIVE'); mark(stage);
  stage='login'; step='login-navigation'; await session.navigate(tab,p.urls.login); await verify(tab,p.markers.loginForm);
  step='login-capture'; await capture('login-empty',tab);
  step='login-approval'; await ask('approve-authentication'); step='login-assist';
  if(p.mode==='sso')await session.page(tab).locator(p.markers.ssoButton).click({timeout:30000});
  if(await assist(p.mode,{session,tab})!==true)fail('OPERATOR_INCOMPLETE'); mark(stage);
  stage='session'; step='session-verification'; const active=session.activeId(); if(!active)fail('TAB_NOT_FOUND');
  await verify(active,p.markers.protectedMarker); await session.navigate(active,p.urls.protected); await verify(active,p.markers.protectedMarker);
  if(new URL(session.page(active).url()).pathname!==new URL(p.urls.protected).pathname)fail('PROTECTED_ROUTE_NOT_REACHED');
  await ask('confirm-account-and-context');
  step='home-capture'; await capture('authenticated-home',active); mark(stage);
  return {...report(),status:'auth-workflow-passed-assisted',executionApproved:true,modeVerifiedBy:'operator',publicationApproved:false};
 }catch(e){events.push({stage,status:'blocked'});return {...report(),diagnostic:{stage,step,code:codes.has(e?.message)?e.message:step==='register-marker'?'REGISTRATION_MARKER_NOT_FOUND':'AUTH_STEP_FAILED',accountMayExist}};}
 finally{if(session)await session.close();}
}
