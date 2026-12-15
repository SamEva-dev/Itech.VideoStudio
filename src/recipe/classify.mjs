import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
const hash = v => createHash('sha256').update(v).digest('hex');
const slug = /^[a-z][a-z0-9-]{0,79}$/;
const idPattern = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\d+[A-Z]?$/;
const hex = /^[a-f0-9]{64}$/;
const normalize = s => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const categories = ['tutorial-candidate','qa-security','qa-destructive','qa-negative','qa-technical','qa-regression','manual-review'];
const securityFamilies = new Set(['SEC-REPRISE','INV-REPRISE','TEN-UI','JUR-TEN','DEA-RBAC']);
const regressionFamilies = new Set(['DAT-UI','ORG-SPEC']);
const destructive = /\b(supprim\w*|suppression\w*|purg\w*|destruction|revoqu\w*|revocation|suspend\w*|suspension|archiv\w*|retirer|retrait|restaurer le jeu|reinitialis\w*)\b/;
const security = /\b(isolation|fuite|contamination|hors perimetre|hors droits|inter.organisations?|autre tenant|autre centre|autre organisation|centre tiers|droits insuffisants|non autoris\w*|elevation|jeton|callback|mfa|authgate indisponible|mot de passe)\b/;
const negative = /\b(blocage|bloqu\w*|refus\w*|rejet\w*|interdi\w*|erreur\w*|echec\w*|invalide\w*|incoherent\w*|manquant\w*|incorrect\w*|errone\w*|doublon\w*|double clic|impossible|non eligible|indisponib\w*|obligatoire\w*)\b/;
const technical = /\b(endpoint|json|http|api|signalr|idempotent\w*|task-\d+|get |put |post |delete )/;
const regression = /\b(non.regression|rechargement|reconnexion|rafraichissement|persistance|actualisation|coherence inter.ecrans|etat initial|etats? vides?|liste vide|compteurs? a zero)\b/;
function assertPolicy(p){
 if(p?.version!==1||p.app!=='pedagora'||!hex.test(p.sourceSha256??'')||!p.modules||!p.shortlist) throw new Error('Invalid classification policy');
 for(const [family,module] of Object.entries(p.modules))if(!/^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*$/.test(family)||!slug.test(module))throw new Error('Invalid module policy');
 for(const [id,c] of Object.entries(p.shortlist))if(!idPattern.test(id)||!slug.test(c?.feature??'')||!hex.test(c?.titleSha256??''))throw new Error('Invalid shortlist policy');
}
function classifyOne(s,p,sourceMatched){
 const family=s.id.slice(0,s.id.lastIndexOf('-')); const module=Object.hasOwn(p.modules,family)?p.modules[family]:'unmapped';
 const text=normalize(s.title), candidate=Object.hasOwn(p.shortlist,s.id)?p.shortlist[s.id]:null;
 const meta=s.metadata.map(m=>typeof m?.text==='string'?m.text:'').join('\n');
 const priority=/priorit[ée]\s*:\s*(P[0-3])\b/i.exec(meta)?.[1]?.toUpperCase()??null;
 const type=normalize(/\btype\s*:\s*([^•|\n]+)/i.exec(meta)?.[1]??'');
 const hasUi=/\b(ui|ihm)\b/.test(type); const apiOnly=/\bapi\b/.test(type)&&!hasUi;
 let category='manual-review', reason='unselected-or-ambiguous', feature=null;
 // A candidate is a reviewed topic seed, never a permitted action. No raw text is exported.
 if(apiOnly||technical.test(text)){category='qa-technical';reason='technical-or-api';}
 else if(securityFamilies.has(family)){category='qa-security';reason='security-family';}
 else if(destructive.test(text)){category='qa-destructive';reason='state-removal-or-restoration';}
 else if(candidate&&sourceMatched&&hash(s.title)===candidate.titleSha256&&hasUi){category='tutorial-candidate';reason='curated-source-matched-ui';feature=candidate.feature;}
 else if(security.test(text)){category='qa-security';reason='security-indicator';}
 else if(negative.test(text)){category='qa-negative';reason='negative-test-indicator';}
 else if(regressionFamilies.has(family)||regression.test(text)){category='qa-regression';reason='regression-indicator';}
 else if(candidate){reason='shortlist-source-or-title-or-ui-mismatch';}
 return {id:s.id,key:s.key,module,category,reason,feature,qaPriority:priority,source:{startIndex:s.source.startIndex,endIndex:s.source.endIndex},executionApproved:false,publicationApproved:false};
}
export function classifyRecipe(input,policy){
 assertPolicy(policy);
 if(input?.version!==1||input.status!=='recipe-extraction-complete'||input.classification!=='restricted-qa-source'||input.executionApproved!==false||input.publicationApproved!==false||!hex.test(input.source?.sha256??'')||!Array.isArray(input.scenarios)||!Array.isArray(input.issues)||input.issues.length||!input.scenarios.length)throw new Error('Invalid or incomplete restricted recipe extraction');
 const seen=new Set();let steps=0;
 for(const s of input.scenarios){
  if(!idPattern.test(s?.id??'')||typeof s.title!=='string'||!Number.isSafeInteger(s.source?.startIndex)||s.source.startIndex<1||!Number.isSafeInteger(s.source.endIndex)||s.source.endIndex<s.source.startIndex||s.key!==`${s.id}@${s.source.startIndex}`||seen.has(s.id)||!Array.isArray(s.metadata)||!Array.isArray(s.steps)||!['given','when','then'].every(k=>s.steps.some(x=>x?.keyword===k))||s.executionApproved!==false||s.publicationApproved!==false)throw new Error('Invalid scenario identity, completeness or approval state');
  seen.add(s.id);steps+=s.steps.length;
 }
 for(const [k,v] of Object.entries({scenarios:seen.size,uniqueIds:seen.size,completeGwt:seen.size,steps,issues:0}))if(input.statistics?.[k]!==v)throw new Error('Extraction statistics mismatch');
 const sourceMatched=input.source.sha256===policy.sourceSha256;
 const records=input.scenarios.map(s=>classifyOne(s,policy,sourceMatched));
 const byCategory=Object.fromEntries(categories.map(c=>[c,0]));const byModule={};const features=new Set();
 for(const r of records){byCategory[r.category]++;byModule[r.module]=(byModule[r.module]??0)+1;if(r.feature)features.add(r.feature);}
 return {version:1,status:'recipe-classification-complete',app:'pedagora',classification:'restricted-qa-index',sourceSha256:input.source.sha256,policySourceMatched:sourceMatched,executionApproved:false,publicationApproved:false,statistics:{scenarios:records.length,byCategory,byModule,candidateFeatures:features.size},records};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const source=process.argv[2];if(!source)throw new Error('Usage: node src/recipe/classify.mjs scenarios.json [classification.json]');const out=resolve(process.argv[3]??`output/pedagora/recipe-classifications/${randomUUID()}/classification.json`);const raw=readFileSync(source);if(raw.length>32*1024*1024)throw new Error('Input exceeds size limit');const policy=JSON.parse(readFileSync(new URL('../../config/recipe/pedagora-classification.json',import.meta.url),'utf8'));const result=classifyRecipe(JSON.parse(raw.toString('utf8')),policy);result.extractionSha256=hash(raw);mkdirSync(dirname(out),{recursive:true});writeFileSync(out,JSON.stringify(result,null,2),{flag:'wx',mode:0o600});console.log(JSON.stringify({status:result.status,policySourceMatched:result.policySourceMatched,statistics:result.statistics,output:out},null,2));}catch(e){console.error(e.message);process.exitCode=1;}
}
