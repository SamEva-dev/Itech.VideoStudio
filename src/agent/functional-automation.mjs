import {exactTarget,targetReference} from './functional-targets.mjs';
// Explicit, narrowly scoped automation. No model-generated URL, selector, data or assertion result.
export const visibleInstruction='visible';
export const validAutoRoute=path=>typeof path==='string'&&path.length>=1&&path.length<=120&&/^\/[A-Za-z0-9_./-]*$/.test(path)&&!/[\r\n]/.test(path)&&!path.includes('//')&&!path.split('/').some(s=>s==='.'||s==='..');
export function validateAutomation(policy){
 if(policy==null)return null;
 if(!policy||typeof policy!=='object'||Array.isArray(policy)||Object.keys(policy).some(k=>!['routes','verifyVisible','formRoutes','readOnlyLinkClicks','takeoverRules'].includes(k))||!Array.isArray(policy.routes)||policy.routes.length>12||new Set(policy.routes).size!==policy.routes.length||!policy.routes.every(validAutoRoute)||typeof policy.verifyVisible!=='boolean'||(policy.formRoutes!=null&&(!Array.isArray(policy.formRoutes)||policy.formRoutes.length>12||new Set(policy.formRoutes).size!==policy.formRoutes.length||!policy.formRoutes.every(validAutoRoute)))||(policy.readOnlyLinkClicks!==undefined&&(typeof policy.readOnlyLinkClicks!=='boolean'||policy.readOnlyLinkClicks&&!policy.routes.length))||(!policy.routes.length&&!policy.verifyVisible&&!policy.formRoutes?.length))throw Error('FUNCTIONAL_AUTOMATION_POLICY');
 const risky=/sso|oauth|openid|sign.in|log.in|log.out|login|logout|connexion|deconnexion|déconnexion|delete|remove|destroy|supprim|effac|purchase|payment|payer|acheter|publish|publier|send|envoyer|submit|soumettre|reset|réinitialis|save|enregistrer|confirm|valider|register|inscription|checkout|token|callback|authorize|oidc|api|create|new|edit|update|modifier|creer|créer|password|mot de passe|passcode|secret|identifiant|otp|mfa|iban/i;
 const rules=policy.takeoverRules;
 if(rules!=null&&(!Array.isArray(rules)||rules.length<1||rules.length>8||rules.some(r=>!r||Object.keys(r).some(k=>!['kind','route','label'].includes(k))||!['button','field'].includes(r.kind)||!policy.routes.includes(r.route)||/\d/.test(r.route)||typeof r.label!=='string'||!/^\p{L}[\p{L} .’'_-]{0,99}$/u.test(r.label)||risky.test(r.route+' '+r.label)||r.kind==='field'&&!policy.formRoutes?.includes(r.route))||new Set(rules.map(r=>JSON.stringify([r.kind,r.route,r.label]))).size!==rules.length))throw Error('FUNCTIONAL_AUTOMATION_POLICY');
 return Object.freeze({...(rules?{takeoverRules:Object.freeze(rules.map(r=>Object.freeze({...r})))}:{}),routes:Object.freeze([...policy.routes]),verifyVisible:policy.verifyVisible,...(policy.readOnlyLinkClicks?{readOnlyLinkClicks:true}:{}),...(policy.formRoutes?.length?{formRoutes:Object.freeze([...policy.formRoutes])}:{})});
}
// This function is evaluated on the *same* element handle, independently of model output.
export function inspectAutomationElement(el,allowOffscreen=false){
 if(!el.isConnected||!el.getClientRects().length||getComputedStyle(el).visibility!=='visible'||el.closest('[hidden],[inert],[aria-hidden="true"],[data-private],[data-sensitive],form'))return null;
 const rect=el.getBoundingClientRect();
 if(rect.width<=0||rect.height<=0)return null;
 const offscreen=rect.right<=0||rect.bottom<=0||rect.x>=innerWidth||rect.y>=innerHeight;
 if(offscreen&&allowOffscreen!==true)return null;
 if(!offscreen){
  const x=(Math.max(rect.left,0)+Math.min(rect.right,innerWidth))/2,y=(Math.max(rect.top,0)+Math.min(rect.bottom,innerHeight))/2;
  const hit=document.elementFromPoint(x,y);if(!hit||!el.contains(hit))return null;
 }
 for(let p=el;p;p=p.parentElement){if(Number(getComputedStyle(p).opacity)===0)return null;}
 const text=(el.innerText??'').trim().replace(/\s+/g,' ');
 if(!text||text.length>160)return null;
 const tag=el.tagName.toLowerCase(),role=el.getAttribute('role');
 if(tag==='a'){
  if(el.hasAttribute('download')||el.hasAttribute('ping')||!['','_self'].includes(el.target)||el.getAttribute('aria-disabled')==='true')return null;
  const raw=el.getAttribute('href');
  // Relative or absolute URL from a real link, parsed again outside the page.
  if(!raw||raw.includes('\\')||raw.includes('%')||raw.includes('?')||raw.includes('#')||raw.split('/').some(x=>x==='.'||x==='..'))return null;
  return {kind:'link',text,href:el.href,...(offscreen?{offscreen:true}:{})};
 }
 if(/^h[1-4]$/.test(tag)||['status','alert'].includes(role)||el.hasAttribute('data-ivs-demo')){
  if(el.matches('input,textarea,select,button,[role="button"],[contenteditable]')||el.querySelector('input,textarea,select,button,[contenteditable]'))return null;
  return {kind:'text',text,...(offscreen?{offscreen:true}:{})};
 }
 return null;
}
export function automaticDecision(policy,action,chosen,meta,origin){
 if(!policy||!meta||meta.kind!==chosen.kind||!exactTarget(action,{kind:meta.kind,label:meta.text})||!exactTarget(action,chosen))return null;
 if(action.kind==='verify'&&action.instruction===visibleInstruction&&policy.verifyVisible&&(meta.kind==='text'||meta.kind==='link'&&targetReference(action.target).typed))return {kind:'verify'};
 const readOnlyClick=action.kind==='click'&&policy.readOnlyLinkClicks===true;
 if((action.kind!=='navigate'&&!readOnlyClick)||meta.kind!=='link')return null;
 const sensitive=/sso|oauth|openid|sign.in|log.in|log.out|connexion|déconnexion|delete|remove|destroy|supprim|effac|purchase|payment|payer|acheter|publish|publier|send|envoyer|submit|soumettre|reset|réinitialis|save|enregistrer|confirm|valider/i;
 if(readOnlyClick&&sensitive.test(action.target+' '+action.instruction+' '+meta.href))return null;
 // Only literal allowlisted routes. Never trigger arbitrary DOM click handlers.
 try{
  const url=new URL(meta.href);
  if(url.origin!==origin||url.username||url.password||url.search||url.hash||!validAutoRoute(url.pathname)||!policy.routes.includes(url.pathname))return null;
  return {kind:'navigate',url:url.href};
 }catch{return null;}
}
export function acceptsAutomationProof(policy,plan,step){
 const a=step.automaticCount,v=step.automaticVerificationCount,i=step.automaticInputCount,f=step.automaticFieldCheckCount;
 if(!policy)return a==null&&v==null&&i==null&&f==null;
 if(!Number.isInteger(a)||!Number.isInteger(v)||v<0||a<v||a>step.actionCount||v>step.verificationCount)return false;
 const checks=policy.verifyVisible?plan.actions.filter(x=>x.kind==='verify'&&x.instruction===visibleInstruction).length:0;
 const nav=policy.routes.length?plan.actions.filter(x=>x.kind==='navigate'||policy.readOnlyLinkClicks&&x.kind==='click').length:0;
 if(!policy.formRoutes?.length)return i==null&&f==null&&v<=checks&&a-v<=nav;
 const valued=x=>x.demoValue!=null||x.hasDemoValue===true;
 const inputs=plan.actions.filter(x=>['fill','select'].includes(x.kind)&&valued(x)).length;
 const fields=plan.actions.filter(x=>x.kind==='verify'&&x.instruction==='value'&&valued(x)).length;
 return Number.isInteger(i)&&Number.isInteger(f)&&i>=0&&f>=0&&i<=inputs&&f<=fields&&f<=v&&i<=a-v&&v-f<=checks&&a-v-i<=nav;
}
