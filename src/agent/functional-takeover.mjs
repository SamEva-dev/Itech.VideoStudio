import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {captureControlSnapshot,executeRemoteCommand,readNavigationTargets,authorizedHit,validControlRoute} from './manual-recorder-control.mjs';

// Navigation is deliberately GET-only and restricted to already approved exact routes.
const risky=/sso|oauth|openid|sign.in|log.in|log.out|login|logout|connexion|deconnexion|déconnexion|delete|remove|destroy|supprim|effac|purchase|payment|payer|acheter|publish|publier|send|envoyer|submit|soumettre|reset|réinitialis|save|enregistrer|confirm|valider|register|inscription|checkout|token|callback|authorize|oidc|api|create|new|edit|update|modifier|creer|créer/i;
export const takeoverRoutes=routes=>Array.isArray(routes)?routes.filter(r=>validControlRoute(r)&&!risky.test(r)):[];
const fail=()=>{throw Error('FUNCTIONAL_TARGET_CHANGED');};
export async function runPausedBrowser({session,tab,origin,automation,sceneId,actionIndex,action,signal,exchange,onProtected=()=>{},snapshotProvider=captureControlSnapshot,execute=executeRemoteCommand,now=()=>Date.now()}){
 const page=session.page(tab),anchor=page.url(),sessionId=randomUUID();
 const safeUrl=url=>{try{const u=new URL(url);return u.origin===origin&&!u.search&&!u.hash&&!u.username&&!u.password&&validControlRoute(u.pathname);}catch{return false;}};
 let expected=anchor,allowedNavigation=null,navigations=0,invalid=false,previous=null,ack=null;
 const valid=()=>{try{return !signal.aborted&&!invalid&&session.activeId()===tab&&session.list().length===1&&session.page(tab)===page&&safeUrl(page.url())&&page.url()===expected;}catch{return false;}};
 if(!valid())fail();
 const routes=takeoverRoutes(automation?.routes),field=action?.kind==='fill',canClick=!field&&routes.includes(new URL(anchor).pathname);
 const configured=automation?.takeoverRules??[],runtime=configured.flatMap((r,index)=>routes.includes(r.route)&&!risky.test(r.label)&&(field?r.kind==='field'&&r.label===action.target&&r.route===new URL(anchor).pathname&&action.demoValue!=null:r.kind==='button')?[{...r,index,...(field?{value:action.demoValue}:{})}]:[]);
 let protectedView=false;
 const destinations=canClick?routes:[];
 // A private navigation history only contains exact GET routes actually visited in this pause.
 let history=[anchor],cursor=0;
 const remember=url=>{if(history[cursor]!==url){history=history.slice(0,cursor+1);history.push(url);cursor=history.length-1;}};
 const changed=frame=>{if(frame!==page.mainFrame?.())return;if(allowedNavigation===null||++navigations>1||page.url()!==allowedNavigation)invalid=true;};
 const closed=()=>{invalid=true;};
 page.on?.('framenavigated',changed);page.on?.('close',closed);
 const protect=()=>{invalid=true;};
 const capture=()=>snapshotProvider({session,tab,origin,routes:destinations,rules:runtime,signal,isPrivate:()=>!valid(),previous,projectTargets:true});
 try{
  for(;;){
   signal.throwIfAborted();if(!valid())fail();
   const snapshot=protectedView?null:await capture();if(!valid())fail();
   previous=snapshot;
   const available=runtime.filter(r=>expected===anchor&&snapshot?.projection?.targets?.filter(t=>t.kind===r.kind&&t.route===r.route&&t.label===r.label).length===1).map(r=>r.index);
   const reply=await exchange({sessionId,sceneId,actionIndex,frameId:snapshot?.id??null,frame:snapshot?.frame??null,atAnchor:expected===anchor,canClick:canClick&&!protectedView,...(configured.length?{ruleIndices:available,protected:protectedView}:{}),...(canClick&&!protectedView&&snapshot?{route:new URL(expected).pathname,canBack:cursor>0,canForward:cursor<history.length-1}:{}),ackId:ack?.id??null,ackStatus:ack?.status??null});
   if(!valid())fail();ack=null;
   if(reply?.state==='running'){if(expected!==anchor||reply.command)fail();return;}
   if(reply?.state!=='paused')throw Error('FUNCTIONAL_PAUSE_FAILED');
   const command=reply.command;
   if(!command)continue;
   if(command.frameId!==snapshot?.id||command.status!=='dispatched'||!Number.isFinite(Date.parse(command.expiresAtUtc)))throw Error('FUNCTIONAL_PAUSE_FAILED');
   let status='rejected';
   if(now()<Date.parse(command.expiresAtUtc)){
    if(command.kind==='rule'&&available.includes(command.ruleIndex)&&!protectedView&&snapshot){
     const rule=runtime.find(r=>r.index===command.ruleIndex);
     const t=snapshot.projection.targets.find(t=>t.kind===rule.kind&&t.route===rule.route&&t.label===rule.label);
     const [l,top,r,b]=t.rect, x=Math.floor((Math.max(0,l)+Math.min(1920,r))/2),y=Math.floor((Math.max(0,top)+Math.min(1080,b))/2);
     const hit=await page.evaluate(readNavigationTargets,{routes:destinations,rules:runtime.map(({kind,route,label})=>({kind,route,label})),point:{x,y}});
     const target=authorizedHit(snapshot,hit,x,y,destinations,runtime);
     if(target?.kind===rule.kind&&target.label===rule.label&&target.route===rule.route&&valid()){
      status=await execute({command:{...command,kind:'click',x,y},snapshot,session,tab,origin,routes:destinations,rules:runtime,signal,isPrivate:()=>!valid(),record:()=>{},protect:field?()=>{protectedView=true;onProtected();}:protect,snapshotProvider,now});
      if(field&&protectedView&&status!=='applied')invalid=true;
     }
    }else if(['return','back','forward','refresh'].includes(command.kind)){
     const nextCursor=command.kind==='back'?cursor-1:command.kind==='forward'?cursor+1:cursor;
     const dest=command.kind==='return'?anchor:command.kind==='refresh'?expected:history[nextCursor];
     if(canClick&&!protectedView&&dest&&destinations.includes(new URL(dest).pathname)&&
       (command.kind!=='return'||expected!==anchor)&&command.x==null&&command.y==null&&command.ruleIndex==null){
      const fresh=await capture();
      if(valid()&&fresh&&snapshot&&fresh.id===snapshot.id&&fresh.hash===snapshot.hash&&now()<Date.parse(command.expiresAtUtc)){
       allowedNavigation=dest;navigations=0;expected=dest;
       try{const response=await page.goto(dest,{waitUntil:'domcontentloaded',timeout:8000});if(!response?.ok()||!valid()||now()>=Date.parse(command.expiresAtUtc))fail();status='applied';if(command.kind==='return'){history=[anchor];cursor=0;}else cursor=nextCursor;}catch{invalid=true;}finally{allowedNavigation=null;}
      }
     }
    }else if(command.kind==='click'&&canClick&&Number.isInteger(command.x)&&Number.isInteger(command.y)&&snapshot){
     const point={x:command.x,y:command.y};
     const hit=await page.evaluate(readNavigationTargets,{routes:destinations,rules:runtime.map(({kind,route,label})=>({kind,route,label})),point});
     const target=authorizedHit(snapshot,hit,point.x,point.y,destinations,runtime);
     if(target&&!target.kind&&!risky.test(hit.target.label)&&valid()){
      const dest=origin+target.route;
      // During the single correlated command only, accept its exact main-frame navigation.
      allowedNavigation=dest;navigations=0;
      try{
       status=await execute({command,snapshot,session,tab,origin,routes:destinations,rules:runtime,signal,isPrivate:()=>invalid||signal.aborted,record:()=>{},protect,snapshotProvider,now});
       if(status==='applied'){expected=dest;remember(dest);}
       else if(page.url()!==expected||navigations>0)invalid=true;
      }finally{allowedNavigation=null;}
     }
    }else if(['scroll-up','scroll-down'].includes(command.kind)){
     status=await execute({command,snapshot,session,tab,origin,routes:destinations,rules:runtime,signal,isPrivate:()=>!valid(),record:()=>{},protect,snapshotProvider,now});
    }
   }
   if(!valid())fail();
   if(status!=='applied'&&status!=='rejected')throw Error('FUNCTIONAL_PAUSE_FAILED');
   ack={id:command.id,status};previous=null;
  }
 }finally{page.off?.('framenavigated',changed);page.off?.('close',closed);}
}


// Refresh only while the normal agent is awaiting a non-sensitive approval.
// Await shutdown of the sampler before the approved action may execute.
export async function sampleWhileWaiting({request,sample,signal,interval=4000}){
 const stop=new AbortController(),active=AbortSignal.any([signal,stop.signal]);
 const loop=(async()=>{while(!active.aborted){try{await delay(interval,undefined,{signal:active});if(!active.aborted)await sample(active);}catch{if(active.aborted)return;}}})();
 try{return await request();}finally{stop.abort();await loop;}
}
