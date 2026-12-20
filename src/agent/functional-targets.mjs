// A typed reference is intentional, not an instruction to guess a different label.
// Keep plain visible assertions exact and fail closed for absent/ambiguous targets.
export const normalizeLabel=text=>typeof text==='string'?text.trim().replace(/\s+/g,' ').toLowerCase():'';
export function targetReference(text){
 const raw=typeof text==='string'?text.trim():'';
 const match=/^(menu|lien|link)\s+(?:«\s*([^«»]+?)\s*»|"([^"]+)"|“([^”]+)”)$/iu.exec(raw);
 if(!match)return {label:raw,typed:false};
 return {label:(match[2]??match[3]??match[4]).trim(),typed:true};
}
export function exactTarget(action,candidate){
 const ref=targetReference(action.target);
 return (!ref.typed||candidate.kind==='link')&&normalizeLabel(candidate.label)===normalizeLabel(ref.label);
}

// Browser-side, no arbitrary selectors or clicks. Only native disclosure
// containing exactly one requested link to an already authorized route.
export function revealNativeMenu({label,origin,routes}){
 const norm=s=>s.trim().replace(/\s+/g,' ').toLowerCase();
 const links=[...document.querySelectorAll('a[href]')];
 if(links.length>500)return false;
 const matches=links.filter(a=>norm(a.textContent??'')===norm(label));
 if(matches.length!==1)return false;
 const a=matches[0],details=a.closest('details:not([open])');
 if(!details||details.parentElement?.closest('details:not([open])')||a.closest('form,[hidden],[inert],[aria-hidden="true"],[data-private],[data-sensitive]')||a.querySelector('[data-private],[data-sensitive]')||a.hasAttribute('download')||a.hasAttribute('ping')||!['','_self'].includes(a.target))return false;
 const raw=a.getAttribute('href');
 if(!raw||/[\\%?#]/.test(raw)||raw.split('/').some(s=>s==='.'||s==='..'))return false;
 const url=new URL(a.href);
 if(url.origin!==origin||url.username||url.password||url.search||url.hash||!routes.includes(url.pathname))return false;
 if(/sso|oauth|openid|login|logout|connexion|sign.in|delete|remove|destroy|payment|purchase|publish|send|submit|reset|save|confirm|valider|register|inscription|checkout|token|callback|authorize|oidc|api|create|new|edit|update|modifier|creer|créer|password|secret|otp/i.test(label+' '+url.pathname))return false;
 if(!details.getClientRects().length||getComputedStyle(details).visibility!=='visible')return false;
 details.open=true;
 return true;
}
