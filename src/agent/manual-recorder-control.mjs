import {createHash,randomUUID} from 'node:crypto';
import {validDemoValue,inspectDemoInput} from './functional-demo-input.mjs';
import {publishRecorderFrame} from './recorder-preview.mjs';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const validControlRoute=path=>typeof path==='string'&&path.length>=1&&path.length<=120&&/^\/[A-Za-z_.\/-]*$/.test(path)&&!path.includes('//')&&!path.split('/').some(s=>s==='.'||s==='..');
export const validControlRoutes=paths=>Array.isArray(paths)&&paths.length<=12&&new Set(paths).size===paths.length&&paths.every(validControlRoute);
const safeLabel=s=>typeof s==='string'&&s.trim().length<=100&&/^\p{L}[\p{L} .’'_-]*$/u.test(s.trim())?s.trim():'Control';
const labelPattern=/^[\p{L}][\p{L} .’'_-]{0,99}$/u;
export function validControlRules(rules){
 return Array.isArray(rules)&&rules.length<=8&&rules.every(r=>r&&validControlRoute(r.route)&&typeof r.label==='string'&&labelPattern.test(r.label)&&(r.kind==='button'?r.value==null:r.kind==='field'&&validDemoValue(r.value)))&&new Set(rules.map(r=>JSON.stringify([r.kind,r.route,r.label]))).size===rules.length;
}
const publicRules=rules=>rules.map(({kind,route,label})=>({kind,route,label}));
// Browser-local projection. No selector, URL with query, DOM content or coordinates
// of candidate elements leave the worker; only the masked frame and its nonce do.
export function readNavigationTargets({routes,rules=[],point=null,handle=false}){
 const forbidden='form,[data-private],[data-sensitive],[inert],[aria-disabled="true"]';
 const allowed=new Set(routes);
 const inspect=a=>{
  if(!(a instanceof HTMLAnchorElement)||a.closest(forbidden)||a.hasAttribute('download')||a.target&&a.target.toLowerCase()!=='_self')return null;
  let u;try{u=new URL(a.href);}catch{return null;}
  if(u.origin!==location.origin||u.search||u.hash||u.username||u.password||!allowed.has(u.pathname))return null;
  const style=getComputedStyle(a);if(style.visibility!=='visible'||style.display==='none'||style.pointerEvents==='none'||Number(style.opacity)===0)return null;
  const r=a.getBoundingClientRect();if(r.width<2||r.height<2||r.right<=0||r.bottom<=0||r.left>=innerWidth||r.top>=innerHeight)return null;
  const label=(a.getAttribute('aria-label')||a.innerText||'Control').trim().replace(/\s+/g,' ').slice(0,100);
  return {route:u.pathname,label,rect:[r.left,r.top,r.right,r.bottom].map(n=>Math.round(n*100)/100)};
 };
 const advanced=el=>{
  if(!el||el.closest('[data-private],[data-sensitive],[inert],[hidden],[aria-hidden="true"],[aria-disabled="true"]')||el.disabled||el.readOnly||el.matches(':disabled'))return null;
  const tag=el.tagName.toLowerCase(),kind=tag==='button'?'button':'field';
  if(kind==='button'&&(el.type!=='button'||el.form||el.closest('form')||!['true','false'].includes(el.getAttribute('aria-expanded'))&&!['true','menu','listbox','tree','grid','dialog'].includes(el.getAttribute('aria-haspopup'))))return null;
  if(kind==='field'&&!(tag==='textarea'||tag==='input'&&['text','search'].includes(el.type)))return null;
  const label=(el.getAttribute('aria-label')||(kind==='button'?el.innerText:Array.from(el.labels??[]).map(l=>l.innerText).join(' '))||'').trim().replace(/\s+/g,' ');
  if(!rules.some(r=>r.kind===kind&&r.route===location.pathname&&r.label===label))return null;
  const identity=[label,el.getAttribute('name'),el.id,el.getAttribute('autocomplete'),el.getAttribute('placeholder')].join(' ');
  if(/password|passcode|secret|token|mot de passe|otp|mfa|2fa|credential|card|carte bancaire|iban|bank|username|identifiant|login|logout|connexion|déconnexion|authentifi|sso|submit|delete|supprim|paiement|pay|purchase|acheter|enregistrer|save|send|envoyer|publier|publish/i.test(identity))return null;
  const style=getComputedStyle(el),r=el.getBoundingClientRect();if(style.visibility!=='visible'||style.display==='none'||style.pointerEvents==='none'||Number(style.opacity)===0||r.width<2||r.height<2||r.right<=0||r.bottom<=0||r.left>=innerWidth||r.top>=innerHeight)return null;
  if(el.closest('form')?.querySelector('input[type="password"],input[autocomplete="one-time-code"]'))return null;
  return {kind,route:location.pathname,label,rect:[r.left,r.top,r.right,r.bottom].map(n=>Math.round(n*100)/100)};
 };
 const viewport={width:innerWidth,height:innerHeight,x:scrollX,y:scrollY,path:location.pathname};
 const hit=point?document.elementFromPoint(point.x,point.y):null;
 if(point){
  const element=hit?.closest('button,input,textarea');
  const target=advanced(element);
  if(handle)return target?element:null;
  return {viewport,target:target??(hit?.closest('a[href]')?inspect(hit.closest('a[href]')):null)};
 }
 const targets=[];for(const a of document.querySelectorAll('a[href]')){const t=inspect(a);if(t)targets.push(t);if(targets.length>200)return {viewport,targets:[]};}
 if(rules.length)for(const el of document.querySelectorAll('button,input,textarea')){const t=advanced(el);if(t)targets.push(t);if(targets.length>200)return {viewport,targets:[]};}
 return {viewport,targets};
}
const signature=value=>JSON.stringify(value);
export async function captureControlSnapshot({session,tab,origin,routes,rules=[],signal,isPrivate,previous,projectTargets=true,allowTabs}){
 if(signal.aborted||isPrivate())return null;
 const page=session.page(tab);const valid=()=>!signal.aborted&&!isPrivate()&&session.activeId()===tab&&(allowTabs?allowTabs():session.list().length===1)&&new URL(page.url()).origin===origin;
 if(!valid())return null;
 let before,after,frame=null;
 try{
  before=projectTargets?await page.evaluate(readNavigationTargets,{routes,rules:publicRules(rules)}):null;
  await publishRecorderFrame({session,tab,origin,state:'observed',signal,allowTabs,publish:async p=>{if(valid()&&p.frame?.length<=2097152)frame=p.frame.toString('base64');}});
  if(!frame||!valid())return null;
  after=projectTargets?await page.evaluate(readNavigationTargets,{routes,rules:publicRules(rules)}):null;
  if(!valid()||signature(before)!==signature(after))return null;
  const hash=createHash('sha256').update(frame).update(signature(after)).update(page.url()).digest('hex');
  return {id:previous?.hash===hash?previous.id:randomUUID(),hash,frame,url:page.url(),projection:after};
 }catch{return null;}
}
export function authorizedHit(snapshot,hit,x,y,routes,rules=[]){
 if(!snapshot?.projection||!hit?.target||signature(snapshot.projection.viewport)!==signature(hit.viewport)||hit.viewport.width!==1920||hit.viewport.height!==1080)return null;
 const target=hit.target;if(!validControlRoute(target.route)||!(target.kind?rules.some(r=>r.kind===target.kind&&r.route===target.route&&r.label===target.label):routes.includes(target.route))||!Array.isArray(target.rect)||target.rect.length!==4||!target.rect.every(Number.isFinite))return null;
 const [left,top,right,bottom]=target.rect;
 if(x<left||x>=right||y<top||y>=bottom||!snapshot.projection.targets.some(t=>signature(t)===signature(target)))return null;
 return {route:target.route,label:safeLabel(target.label),...(target.kind?{kind:target.kind}:{})};
}
export function validDispatchedCommand(command){
 if(!command||!uuid.test(command.id??'')||command.status!=='dispatched'||!Number.isFinite(Date.parse(command.expiresAtUtc)))return false;
 if(['pause','resume','tab-application','tab-identity','tab-mail','review-context'].includes(command.kind))return command.frameId==null&&command.x==null&&command.y==null;
 if(!uuid.test(command.frameId??''))return false;
 if(command.kind==='click')return Number.isInteger(command.x)&&command.x>=0&&command.x<1920&&Number.isInteger(command.y)&&command.y>=0&&command.y<1080;
 return ['scroll-up','scroll-down'].includes(command.kind)&&command.x==null&&command.y==null;
}
// Explicit, bounded controls only: exact GET links, opted-in menu toggles and protected demo fields.
export async function executeRemoteCommand({command,snapshot,session,tab,origin,routes,rules=[],signal,isPrivate,record,protect=()=>{},snapshotProvider=captureControlSnapshot,now=()=>Date.now(),allowTabs}){
 const live=()=>!signal.aborted&&!isPrivate()&&now()<Date.parse(command.expiresAtUtc);
 if(!validDispatchedCommand(command)||!live()||!snapshot||snapshot.id!==command.frameId||!validControlRoutes(routes)||!validControlRules(rules))return 'rejected';
 let navigationAttempted=false;
 try{
  const fresh=await snapshotProvider({session,tab,origin,routes,rules,signal,isPrivate,previous:snapshot,projectTargets:true,allowTabs});
  if(!live()||!fresh||fresh.id!==snapshot.id||fresh.hash!==snapshot.hash||fresh.url!==snapshot.url)return 'rejected';
  const page=session.page(tab);if(page.url()!==snapshot.url||!(allowTabs?allowTabs():session.list().length===1))return 'rejected';
  if(command.kind==='click'){
   const point={x:command.x,y:command.y};const hit=await page.evaluate(readNavigationTargets,{routes,rules:publicRules(rules),point});
   const target=authorizedHit(snapshot,hit,point.x,point.y,routes,rules);
   if(!target||!live()||page.url()!==snapshot.url)return 'rejected';
   if(target.kind){
    const rule=rules.find(r=>r.kind===target.kind&&r.route===target.route&&r.label===target.label);
    if(!rule||snapshot.projection.targets.filter(t=>t.kind===target.kind&&t.route===target.route&&t.label===target.label).length!==1)return 'rejected';
    const raw=await page.evaluateHandle(readNavigationTargets,{routes,rules:publicRules(rules),point,handle:true});
    const el=raw.asElement();try{
     if(!el||!live()||page.url()!==snapshot.url)return 'rejected';
     const confirmed=await page.evaluate(readNavigationTargets,{routes,rules:publicRules(rules),point});
     if(signature(confirmed)!==signature(hit)||!live()||!await el.evaluate((node,p)=>node.isConnected&&node.contains(document.elementFromPoint(p.x,p.y)),point)||!live()||page.url()!==snapshot.url)return 'rejected';
     if(target.kind==='button'){
      // Exact opt-in for a visible native menu toggle, outside forms.
      navigationAttempted=true;
      await el.click({timeout:3000});
      if(!live()||page.url()!==snapshot.url||!(allowTabs?allowTabs():session.list().length===1)){protect();return 'rejected';}
      return 'applied';
     }
     const meta=await el.evaluate(inspectDemoInput,{expected:rule.value});
     if(!meta||meta.kind!=='field'||meta.label!==rule.label||(!meta.empty&&!meta.matching)||!['text','search','textarea'].includes(meta.type)||!live())return 'rejected';
     // No further preview after a fill: the application might echo the value elsewhere.
     protect();record('input','field');navigationAttempted=true;
     if(!meta.matching)await el.fill(rule.value,{timeout:3000});
     const after=await el.evaluate(inspectDemoInput,{expected:rule.value});
     return after?.matching===true&&after.valid===true&&page.url()===snapshot.url&&!signal.aborted?'applied':'rejected';
    }finally{await raw.dispose().catch(()=>{});}
   }
   record('click',target.label); // Observed request; the actual navigation is recorded separately.
   const url=new URL(target.route,origin).href;
   navigationAttempted=true;
   await page.goto(url,{waitUntil:'domcontentloaded',timeout:8000});
   if(!live()||page.url()!==url){protect();return 'rejected';}
   return 'applied';
  }
  if(command.kind==='scroll-up'||command.kind==='scroll-down'){
   if(!live())return 'rejected';
   const moved=await page.evaluate(({url,delta})=>{if(location.href!==url)return false;const before=window.scrollY;window.scrollBy({top:delta,left:0,behavior:'instant'});return window.scrollY!==before;},{url:snapshot.url,delta:command.kind==='scroll-down'?480:-480});
   if(!moved)return 'rejected';
   record('scroll',command.kind==='scroll-down'?'down':'up');return 'applied';
  }
 }catch{if(navigationAttempted)protect();/* no untrusted page or network details in logs */}
 return 'rejected';
}
