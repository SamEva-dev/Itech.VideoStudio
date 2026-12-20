import {validatedContexts} from './manual-contexts.mjs';
import {validControlRoute} from './manual-recorder-control.mjs';
import {readFile,mkdir,writeFile,rm,realpath} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
const fail=()=>{throw Error('FUNCTIONAL_APP_CONTEXT');};
export function contextRole(target){
 const value=typeof target==='string'?target.trim().toLowerCase():'';
 return ['application','application principale','main application'].includes(value)?'application':['identity','authgate'].includes(value)?'identity':['mail','mailbox'].includes(value)?'mail':null;
}
export function validateProductionContexts(bundle){
 const raw=bundle.contexts??[],origin=bundle.scenario.appOrigin;if(!Array.isArray(raw))fail();
 const requires=bundle.scenes.some(s=>s.plan.actions.some(a=>a.kind==='switch_context'||a.kind==='authenticate'&&(bundle.application.identityOrigin||bundle.application.mailOrigin)));
 if(!requires&&!raw.length)return [];
 const contexts=validatedContexts(origin,raw);
 if(!contexts?.length||bundle.remoteReview!==true||bundle.uiApprovals!==true||contexts.some(c=>c.origin!==bundle.application[c.role==='identity'?'identityOrigin':'mailOrigin']))fail();
 if(['identity','mail'].some(role=>bundle.application[role==='identity'?'identityOrigin':'mailOrigin']&&!contexts.some(c=>c.role===role)))fail();
 for(const scene of bundle.scenes){
  let active='application';
  for(const a of scene.plan.actions){
   if(a.kind==='switch_context'){const role=contextRole(a.target);if(!role||role!=='application'&&!contexts.some(c=>c.role===role))fail();active=role;}
   else if(active!=='application'&&!['authenticate','request_input'].includes(a.kind))fail();
  }
  if(active!=='application')fail();
 }
 return contexts;
}
export function createProductionContexts({session,tab,origin,contexts,signal}){
 const slots=new Map([['application',tab]]);let role='application',reviewRequired=false,returnUrl=null;
 const known=()=>{signal.throwIfAborted();const list=session.list();if(list.length!==slots.size||list.some(t=>![...slots.values()].includes(t.id)))fail();return list;};
 const active=()=>{known();if(session.activeId()!==slots.get(role))fail();return session.page(slots.get(role));};
 const safe=()=>{
  const p=active(),url=new URL(p.url());
  if(role!=='application'||slots.size!==1||reviewRequired||url.origin!==origin||url.search||url.hash||url.username||url.password||!validControlRoute(url.pathname))fail();
  return p;
 };
 const sameTabVisible=async()=>{if(await active().evaluate(()=>document.visibilityState==='visible').catch(()=>false)!==true)fail();};
 async function confirmReturn(request){
  // The operator sees the physical browser; no image or URL is sent before review.
  reviewRequired=true;await session.activate(tab);role='application';
  if(await request('context-return')!==true)throw Error('FUNCTIONAL_DECLINED');
  await sameTabVisible();reviewRequired=false;returnUrl=safe().url();
 }
 async function protectedAction(action,request){
  known();reviewRequired=true;returnUrl=null;
  if(action.kind==='switch_context'){
   const next=contextRole(action.target);if(!next)fail();
   if(next==='application'){
    for(const [key,id] of [...slots])if(key!=='application'){await session.closeTab(id);slots.delete(key);}
    await confirmReturn(request);
   }else{
    const config=contexts.find(c=>c.role===next);if(!config)fail();
    if(await request('context-open')!==true)throw Error('FUNCTIONAL_DECLINED');
    known();
    if(!slots.has(next)){const id=await session.open(config.url);slots.set(next,id);}
    else await session.activate(slots.get(next));
    role=next;await sameTabVisible();
   }
  }else if(['authenticate','request_input'].includes(action.kind)){
   await sameTabVisible();
   if(await request('manual')!==true)throw Error('FUNCTIONAL_DECLINED');
   known();active();
   if(role==='application')await confirmReturn(request);
  }else fail();
  known();return 'manual';
 }
 async function assertReady(){await sameTabVisible();const page=safe();if(returnUrl!==null&&page.url()!==returnUrl)fail();returnUrl=null;return page;}
 function boundaryState(){return JSON.stringify({role,active:session.activeId(),tabs:known().map(t=>[t.id,session.page(t.id).url()])});}
 return {protectedAction,assertReady,boundaryState};
}
// A fixed bilingual privacy card, never a screenshot: four identical reviewed frames keep
// the established two-second-per-action timeline without claiming to show protected content.
export async function protectedSegment({root,approve,review,signal}){
 signal.throwIfAborted();if(await approve()!==true)throw Error('FUNCTIONAL_DECLINED');signal.throwIfAborted();
 const card=await readFile(new URL('./protected-context.png',import.meta.url));
 const frames=Array.from({length:4},()=>Buffer.from(card));let dir;
 try{
  if(await review(frames)!==true)throw Error('FUNCTIONAL_DECLINED');
  signal.throwIfAborted();dir=join(await realpath(root),randomUUID());await mkdir(dir);
  for(let i=0;i<frames.length;i++){signal.throwIfAborted();await writeFile(join(dir,'frame-'+String(i).padStart(4,'0')+'.png'),card,{flag:'wx',mode:0o600});}
  return {dir,version:1,status:'sampled-segment-reviewed',fps:2,frames:4,durationSeconds:2,privacyReviewed:true,publicationApproved:false};
 }catch(e){if(dir)await rm(dir,{recursive:true,force:true});throw e;}
 finally{frames.forEach(f=>f.fill(0));card.fill(0);}
}
