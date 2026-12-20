import {withoutAgentSecrets} from '../core/child-environment.mjs';
import {createNavigationSession,createOriginPolicy} from '../core/navigation.mjs';
import {createManualContexts,validatedContexts,classifyContext} from './manual-contexts.mjs';
import {publishRecorderFrame} from './recorder-preview.mjs';
import {captureControlSnapshot,executeRemoteCommand,validControlRoutes,validControlRules,validDispatchedCommand} from './manual-recorder-control.mjs';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const route=/^\/[A-Za-z_.\/-]*$/;
export function safeRecordedRoute(raw,origin){
 try{const u=new URL(raw);return u.origin===origin&&!u.search&&!u.hash&&!u.username&&!u.password&&u.pathname.length<=120&&route.test(u.pathname)&&!u.pathname.includes('//')&&!u.pathname.split('/').some(x=>x==='.'||x==='..')?u.pathname:null;}catch{return null;}
}
export function safeLabel(raw){
 const value=typeof raw==='string'?raw.trim().replace(/\s+/g,' '):'';
 return value.length<=100&&/^\p{L}[\p{L} .’'_-]*$/u.test(value)?value:'Control';
}
export function createManualLog(origin){
 const actions=[];let protectedMode=false,lastScroll=0,lastInput=false;
 const push=(kind,target)=>{if(actions.length>=100)return;actions.push({kind,target});};
 return {
  actions:()=>actions.map(a=>({...a})),private:()=>protectedMode,full:()=>actions.length>=100,
  protect(){if(!protectedMode){protectedMode=true;push('private','protected');}},
  navigate(raw){const path=safeRecordedRoute(raw,origin);if(!path||protectedMode){this.protect();return;}if(actions.at(-1)?.kind!=='navigate'||actions.at(-1)?.target!==path)push('navigate',path);lastInput=false;},
  event(kind,target,now=Date.now()){
   if(kind==='context'&&['application','identity','mail'].includes(target)){push(kind,target);lastInput=false;return;}
   if(kind==='context-protected'){push(kind,'protected');lastInput=false;return;}
   if(kind==='private'){this.protect();return;}
   if(kind==='input'){this.protect();if(!lastInput)push('input','field');lastInput=true;return;}
   if(kind==='click'){push('click',protectedMode?'Control':safeLabel(target));lastInput=false;return;}
   if(kind==='scroll'&&(target==='up'||target==='down')&&now-lastScroll>=450){push('scroll',target);lastScroll=now;lastInput=false;}
  }
 };
}
// This source runs in the local browser only. Never read field values, keys, selectors,
// hrefs, arbitrary page text, storage or clipboard. The exposed binding is untrusted draft input.
export function installRecorderEvents(primaryOrigin){
 if(window!==window.top)return;
 const protectedContext=()=>primaryOrigin!==undefined&&primaryOrigin!==null&&(location.origin!==primaryOrigin||location.search||location.hash||!/^\/[A-Za-z_.\/-]*$/.test(location.pathname)||location.pathname.length>120||location.pathname.includes('//')||location.pathname.split('/').some(s=>s==='.'||s==='..'));
 const send=(kind,target)=>{void window.__ivsManualEvent(kind,target).catch(()=>{});};
 const field=e=>e instanceof Element&&e.closest('input:not([type=button]):not([type=submit]):not([type=reset]),textarea,select,[contenteditable],[role=textbox],[data-sensitive],[data-private]');
 let privateMode=false;
 document.addEventListener('focusin',e=>{if(e.isTrusted&&protectedContext()){send('context-protected','protected');return;}if(e.isTrusted&&field(e.target)){privateMode=true;send('private','protected');}},true);
 document.addEventListener('input',e=>{if(e.isTrusted&&protectedContext()){send('context-protected','protected');return;}if(e.isTrusted&&field(e.target)){privateMode=true;send('input','field');}},true);
 document.addEventListener('change',e=>{if(e.isTrusted&&protectedContext()){send('context-protected','protected');return;}if(e.isTrusted&&field(e.target)){privateMode=true;send('input','field');}},true);
 document.addEventListener('click',e=>{
  if(!e.isTrusted)return;if(protectedContext()){send('context-protected','protected');return;}if(!(e.target instanceof Element)||field(e.target))return;
  const control=e.target.closest('button,a,[role=button],[role=link],input[type=button],input[type=submit]');
  if(control)send('click',privateMode?'Control':(control.getAttribute('aria-label')||control.innerText||'Control').slice(0,100));
 },true);
 document.addEventListener('wheel',e=>{if(e.isTrusted&&protectedContext()){send('context-protected','protected');return;}if(e.isTrusted&&Math.abs(e.deltaY)>5)send('scroll',e.deltaY>0?'down':'up');},{capture:true,passive:true});
}
export async function pollManualRecorder(target,key,signal,{send=fetch,log=console.log,launch,delayMs=2500,controlOptIn=false,advancedOptIn=false,contextsOptIn=false}={}){
 const base=new URL(target);base.pathname=base.pathname.replace('/agent-heartbeat/','/agent-manual-recorder/');
 const post=(path,body,s=signal)=>send(new URL(base.pathname+path,base),{method:'POST',headers:{'X-Agent-Key':key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.any([s,AbortSignal.timeout(10000)])});
 const response=await post('/claim');
 if(response.status!==200){await response.body?.cancel();return response.status;}
 const job=await response.json();
 if(!uuid.test(job?.id??'')||!uuid.test(job?.leaseId??'')||typeof job.origin!=='string'||typeof job.url!=='string')throw Error('MANUAL_RECORDER_INVALID');
 const policy=createOriginPolicy([job.origin],{allowLoopbackHttp:true});
 const url=new URL(policy.assert(job.url));if(url.origin!==job.origin||url.search||url.hash)throw Error('MANUAL_RECORDER_INVALID');
 const protocol=job.controlProtocol===true,remote=job.remoteControl===true,routes=job.routes??[],rules=job.rules??[];
 if(protocol&&!controlOptIn||remote&&!protocol||!validControlRoutes(routes)||!validControlRules(rules)||rules.length>0&&(!remote||!advancedOptIn))throw Error('MANUAL_RECORDER_CONTROL_NOT_AUTHORIZED');
 const configured=validatedContexts(job.origin,job.contexts??[]);
 if(!configured||configured.length>0&&(!remote||!contextsOptIn))throw Error('MANUAL_CONTEXT_NOT_AUTHORIZED');
 const multi=configured.length>0;
 const observed=createManualLog(job.origin);
 let browser,session,tab,frame=null,status=0,terminal='failed',stopping=false,closed=false,lastUrl='',snapshot=null,ack=null,paused=false,pausedDirty=false,contextController;
 const end=async()=>{if(closed)return;closed=true;await browser?.close().catch(()=>{});};
 const abort=()=>{void end();};signal.addEventListener('abort',abort,{once:true});
 const exchange=async(final=null)=>{
  const publicFrame=final||observed.private()||paused||multi&&!contextController?.safePrimary()?null:frame;
  const r=await post('/'+job.id+'/exchange',{leaseId:job.leaseId,actions:observed.actions(),frame:publicFrame,terminal:final,...(protocol?{frameId:publicFrame?snapshot?.id:null,ackId:ack?.id??null,ackStatus:ack?.status??null}:{}) ,...(multi?{contextState:contextController?.state()??null}:{})});
  status=r.status;if(r.status!==200){await r.body?.cancel();throw Error('MANUAL_RECORDER_UNAVAILABLE');}const data=await r.json();ack=null;return data;
 };
 try{
  // Check the lease again immediately before opening the headed browser.
  const initial=await exchange();if(initial.state==='stopping'){terminal='stopped';stopping=true;return status;}if(initial.state!=='recording'||initial.command)throw Error('MANUAL_RECORDER_INVALID_STATE');
  browser=launch?await launch() : await (await import('playwright')).chromium.launch({headless:false,env:withoutAgentSecrets()});
  if(signal.aborted){await browser.close();signal.throwIfAborted();}
  const origins=[job.origin,...configured.map(c=>c.origin)];
  session=await createNavigationSession(browser,{origins,navigationOrigins:origins,allowLoopbackHttp:true});
  const attach=async(page,role)=>{
  await page.exposeBinding('__ivsManualEvent',(source,kind,value)=>{
    if(!stopping&&!signal.aborted&&source.page===page&&source.frame===page.mainFrame()&&typeof kind==='string'){
     if(paused){pausedDirty=true;return;}
     if(multi){
      const privateContext=role!=='application'||classifyContext(page.url(),job.origin,configured)!=='application';
      if(privateContext||kind==='context-protected'){contextController?.markProtected();return;}
      if(contextController?.state()?.reviewRequired){if(kind==='private'||kind==='input')observed.event(kind,value);return;}
      if(!['click','scroll','input','private'].includes(kind))return;
     }
     if(!['click','scroll','input','private'].includes(kind))return;
     if(safeRecordedRoute(page.url(),job.origin)===null)observed.protect();
     observed.event(kind,value);
    }
  });
  await page.addInitScript(installRecorderEvents,multi?(role==='application'?job.origin:'protected-context'):undefined);
  };
  if(multi){
   contextController=createManualContexts({session,primary:{role:'application',origin:job.origin,url:job.url},contexts:configured,attach,signal,record:(kind,target)=>{if(paused)pausedDirty=true;else observed.event(kind,target);}});
   if(!await contextController.open('application'))throw Error('MANUAL_CONTEXT_INVALID');tab=contextController.primaryTab();
  }else{tab=await session.open();await attach(session.page(tab),'application');}
  const page=session.page(tab);
  const observeUrl=()=>{
   const current=page.url();
   if(multi&&!contextController.safePrimary()){lastUrl='';return;}
   if(current!==lastUrl){lastUrl=current;if(paused)pausedDirty=true;else observed.navigate(current);}
  };
  page.on('framenavigated',f=>{if(f===page.mainFrame()&&!stopping){if(multi){lastUrl='';if(paused)pausedDirty=true;}else observeUrl();}});
  if(!multi)await session.navigate(tab,job.url);
  observeUrl();
  const allowTabs=multi?()=>contextController.safePrimary():undefined;
  const privateNow=()=>observed.private()||paused||multi&&!contextController.safePrimary();
  log('Enregistrement manuel : navigateur local ouvert. Arrêt depuis VideoStudio.');
  while(!signal.aborted){
   if(page.isClosed()){terminal='stopped';break;}
   if(multi){if(!await contextController.refresh()){terminal='stopped';break;}if(!contextController.safePrimary())lastUrl='';}
   else if(session.list().length!==1){observed.protect();throw Error('MANUAL_RECORDER_EXTRA_TAB');}
   // Also captures SPA history changes without copying search/hash.
   if(!multi&&safeRecordedRoute(page.url(),job.origin)===null){if(paused)pausedDirty=true;else observed.protect();}
   else observeUrl();
   frame=null;
   if(!privateNow()){
    if(protocol){
     snapshot=await captureControlSnapshot({session,tab,origin:job.origin,routes,rules,signal,isPrivate:privateNow,previous:snapshot,projectTargets:remote,allowTabs});
     frame=snapshot?.frame??null;
    }else await publishRecorderFrame({session,tab,origin:job.origin,state:'observed',signal,publish:async p=>{if(!observed.private()&&p.frame?.length<=2097152)frame=p.frame.toString('base64');}});
   }else snapshot=null;
   if(multi){if(!await contextController.refresh()){terminal='stopped';break;}if(!contextController.safePrimary()){frame=null;snapshot=null;lastUrl='';}}
   const result=await exchange();
   if(result.state==='stopping'||observed.full()){terminal='stopped';break;}
   if(result.state!==(paused?'paused':'recording'))throw Error('MANUAL_RECORDER_UNAVAILABLE');
   if(result.command){
    const command=result.command;if(!protocol||!validDispatchedCommand(command))throw Error('MANUAL_RECORDER_INVALID_COMMAND');
    let outcome='rejected';
    if(Date.parse(command.expiresAtUtc)>Date.now()&&!signal.aborted){
     if(command.kind==='pause'&&!paused){paused=true;pausedDirty=false;outcome='applied';}
     else if(command.kind==='resume'&&paused){paused=false;if(pausedDirty)observed.protect();pausedDirty=false;outcome='applied';}
     else if(multi&&remote&&!paused&&(command.kind.startsWith('tab-')||command.kind==='review-context')){
      if(command.kind!=='review-context'||!observed.private())outcome=await contextController.command(command.kind);
      lastUrl='';if(outcome==='applied'&&command.kind==='review-context')observeUrl();
     }
     else if(remote&&!paused&&(!multi||await contextController.refresh()&&contextController.safePrimary()))outcome=await executeRemoteCommand({command,snapshot,session,tab,origin:job.origin,routes,rules,signal,isPrivate:privateNow,allowTabs,record:(kind,target)=>observed.event(kind,target),protect:()=>observed.protect()});
    }
    ack={id:command.id,status:outcome};frame=null;snapshot=null;
   }
   await new Promise(resolve=>setTimeout(resolve,delayMs));
  }
 }catch{/* no private URL or error data in logs */}
 finally{
  stopping=true;frame=null;snapshot=null;await end();signal.removeEventListener('abort',abort);
  if(!signal.aborted)try{await exchange(terminal);}catch{/* lease expired or server unavailable */}
  log('Enregistrement manuel terminé.');
 }
 return status;
}
