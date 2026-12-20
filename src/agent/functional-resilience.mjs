import {validAutoRoute,inspectAutomationElement} from './functional-automation.mjs';

// No executable selectors, page URLs with parameters, values, or model output leave this module.
export const recoveryReasons=Object.freeze({
 FUNCTIONAL_NO_TARGET:'no_target',
 FUNCTIONAL_TARGET_UNRESOLVED:'unresolved',
 FUNCTIONAL_DOM_LIMIT:'dom_limit'
});
export const recoveryReason=error=>Object.hasOwn(recoveryReasons,error?.message)?recoveryReasons[error.message]:null;
const sensitive=new Set('logout signout delete remove destroy submit payment payments checkout token callback authorize oauth oidc reset-password deconnexion supprimer paiement confirmer confirm api create new edit update register inscription modifier creer'.split(' '));
const risky=/sso|oauth|openid|sign.in|log.in|log.out|connexion|déconnexion|delete|remove|destroy|supprim|effac|purchase|payment|payer|acheter|publish|publier|send|envoyer|submit|soumettre|reset|réinitialis|save|enregistrer|confirm|valider/i;
const words=text=>String(text).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
const ignored=new Set('a au aux de des du la le les un une ouvrir afficher consulter voir page ecran the a an of open display view screen page list liste'.split(' '));
const meaningful=text=>words(text).filter(w=>w.length>=3&&!ignored.has(w));
export function alternativeRoute(action,chosen,meta,origin,automation){
 // Only a semantic navigation can receive a different observed route. Never alter a check, form or click.
 if(action.kind!=='navigate'||/^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(action.target.trim())||chosen.kind!=='link'||meta?.kind!=='link'||typeof meta.text!=='string'||typeof meta.href!=='string'||!automation?.routes?.length||
    !/^\p{L}[\p{L}\p{M} '’\-]{1,79}$/u.test(chosen.label)||meta.text.trim().replace(/\s+/g,' ').toLowerCase()!==chosen.label.trim().toLowerCase()||
    risky.test(action.target+' '+action.instruction+' '+chosen.label+' '+meta.href))return null;
 const authored=new Set(meaningful(action.target)),label=meaningful(chosen.label);
 if(!label.length||!label.every(w=>authored.has(w)))return null;
 try{
  const u=new URL(meta.href);
  if(u.origin!==origin||u.username||u.password||u.search||u.hash||!validAutoRoute(u.pathname)||!automation.routes.includes(u.pathname)||u.pathname.split('/').some(s=>sensitive.has(s.toLowerCase())))return null;
  return u.pathname;
 }catch{return null;}
}
export async function suggestAlternative(action,candidates,origin,automation,signal){
 if(action.kind!=='navigate'||!automation?.routes?.length)return null;
 const eligible=[];
 for(const c of candidates){
  signal.throwIfAborted();
  if(c.kind!=='link'||candidates.filter(o=>o.kind===c.kind&&o.label.toLowerCase()===c.label.toLowerCase()).length!==1)continue;
  const meta=await c.handle.evaluate(inspectAutomationElement).catch(()=>null);
  const route=alternativeRoute(action,c,meta,origin,automation);
  if(route)eligible.push({chosen:c,route});
 }
 // Do not rank guesses or offer a list containing unrelated application data.
 return eligible.length===1?eligible[0]:null;
}
