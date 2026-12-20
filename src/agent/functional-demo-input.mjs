// Reviewed demonstration literals are never inferred from live field values.
export const valueInstruction='value';
export function validDemoValue(value){
 if(typeof value!=='string'||value.length<1||value.length>120||value!==value.trim()||!value.trim()||/[\uD800-\uDFFF]/.test(value))return false;
 if(value.includes('@'))return /^[A-Za-z0-9._+-]{1,48}@example\.(com|net|org|invalid)$/i.test(value)&&!/[\r\n]/.test(value);
 return /^[\p{L}\p{Nd} .,'’_()+:\-]+$/u.test(value)&&!/[\r\n]/.test(value);
}
export function validActionValue(action){
 const value=action?.demoValue,check=action?.kind==='verify'&&action?.instruction===valueInstruction;
 return value==null?!check:validDemoValue(value)&&(['fill','select'].includes(action.kind)||check);
}
// Runs on a fixed element handle. Return metadata and comparison booleans only, never actual values/options.
export function inspectDemoInput(el,{expected}){
 if(!el.isConnected||!el.getClientRects().length||getComputedStyle(el).visibility!=='visible'||el.closest('[hidden],[inert],[aria-hidden="true"],[data-private],[data-sensitive],[contenteditable="true"]'))return null;
 const rect=el.getBoundingClientRect();
 if(rect.width<=0||rect.height<=0||rect.right<=0||rect.bottom<=0||rect.x>=innerWidth||rect.y>=innerHeight)return null;
 const x=(Math.max(rect.left,0)+Math.min(rect.right,innerWidth))/2,y=(Math.max(rect.top,0)+Math.min(rect.bottom,innerHeight))/2;
 const hit=document.elementFromPoint(x,y);if(!hit||!el.contains(hit))return null;
 for(let p=el;p;p=p.parentElement){if(Number(getComputedStyle(p).opacity)===0)return null;}
 const tag=el.tagName.toLowerCase(),type=(el.type??'').toLowerCase();
 if(!['input','textarea','select'].includes(tag)||el.disabled||el.readOnly||el.getAttribute('aria-disabled')==='true'||el.multiple||el.matches(':disabled'))return null;
 if(el.closest('form')?.querySelector('input[type="password"],input[autocomplete="one-time-code"]'))return null;
 const labelText=node=>{
  if(node.nodeType===3)return node.textContent??'';
  if(node.nodeType!==1||node.matches('input,textarea,select,button,[contenteditable],[hidden],[inert],[aria-hidden="true"],[data-private],[data-sensitive]')||getComputedStyle(node).display==='none'||getComputedStyle(node).visibility!=='visible')return '';
  return Array.from(node.childNodes).map(labelText).join(' ');
 };
 const associated=(el.getAttribute('aria-labelledby')??'').split(/\s+/).filter(Boolean).map(id=>document.getElementById(id)).filter(Boolean);
 const explicit=el.getAttribute('aria-label')||associated.map(labelText).join(' ').trim()||Array.from(el.labels??[]).map(labelText).join(' ');
 const label=explicit.trim().replace(/\s+/g,' ');
 if(!label||label.length>160)return null;
 const identity=[label,el.getAttribute('name'),el.id,el.getAttribute('autocomplete'),el.getAttribute('placeholder'),type].join(' ');
 if(/password|passcode|secret|token|mot de passe|otp|mfa|2fa|credential|recovery|carte bancaire|card number|credit.card|cc-|cvv|cvc|iban|bank|account.number|routing.number|username|identifiant de connexion|security.code|passport|social.security|ssn|api.key|access.key|authentication|authentification|code pin|\bpin\b|\blogin\b/i.test(identity))return null;
 if(tag==='select'){
  // Native single-select only; compare the human label, never expose underlying option values.
  const options=Array.from(el.options),matching=options.map((o,i)=>({o,i})).filter(({o})=>o.label.trim().replace(/\s+/g,' ')===expected&&!o.disabled&&!o.closest('optgroup')?.disabled);
  const selected=options[el.selectedIndex];
  if(matching.length!==1)return null;
  return {kind:'select',label,type:'select-one',empty:!selected||selected.value==='',matching:el.selectedIndex===matching[0].i,optionIndex:matching[0].i,valid:el.validity?.valid!==false};
 }
 if(tag==='input'&&!['text','search','number','date','email'].includes(type))return null;
 if(tag==='input'&&type==='number'&&!/^-?\d{1,10}(?:\.\d{1,4})?$/.test(expected))return null;
 if(tag==='input'&&type==='date'&&!/^\d{4}-\d{2}-\d{2}$/.test(expected))return null;
 if(tag==='input'&&type==='email'&&!/^[A-Za-z0-9._+-]{1,48}@example\.(com|net|org|invalid)$/i.test(expected))return null;
 if(el.maxLength>=0&&expected.length>el.maxLength)return null;
 return {kind:'field',label,type:tag==='textarea'?'textarea':type,empty:el.value==='',matching:el.value===expected,valid:el.validity?.valid!==false};
}
const normalize=text=>typeof text==='string'?text.trim().replace(/\s+/g,' ').toLowerCase():'';
export function matchingDemoField(action,chosen,meta){
 return validActionValue(action)&&action.demoValue!=null&&!!meta&&meta.kind===chosen.kind&&
  normalize(meta.label)===normalize(action.target)&&normalize(chosen.label)===normalize(action.target)&&
  (action.kind==='fill'?meta.kind==='field':action.kind==='select'?meta.kind==='select':action.kind==='verify'&&action.instruction===valueInstruction&&['field','select'].includes(meta.kind));
}
export function demoDecision(policy,action,chosen,meta,url,origin){
 if(!policy?.formRoutes?.length||!matchingDemoField(action,chosen,meta))return null;
 let path;try{const u=new URL(url);if(u.origin!==origin||u.search||u.hash||u.username||u.password)return null;path=u.pathname;}catch{return null;}
 if(!policy.formRoutes.includes(path))return null;
 if(action.kind==='verify')return {kind:'field-check',type:meta.type};
 // Do not overwrite pre-filled values without an explicit operator intervention.
 if(!meta.empty&&!meta.matching)return null;
 return {kind:action.kind,type:meta.type,optionIndex:meta.optionIndex??null,matching:meta.matching};
}
