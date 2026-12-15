import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {classifyRecipe} from './classify.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
// Closed vocabulary: never translate QA prose into runnable browser commands.
const kinds=new Set(['navigate','click','fill','select','scroll','wait-visible','switch-tab','open-mailbox','wait-email','open-email','confirm-email','enter-code','authenticate-sso','verify','approval','manual']);
const slug=/^[a-z][a-z0-9-]{0,79}$/;
export function draftStep(id,kind,options={}){
 if(!slug.test(id)||!kinds.has(kind))throw Error('Invalid draft step');
 const {effect='unknown',condition='always',secretRef=null}=options;
 if(!['read','write','unknown'].includes(effect)||!['always','email-required'].includes(condition)||!(secretRef===null||slug.test(secretRef)))throw Error('Invalid draft step options');
 return {id,kind,effect,condition,secretRef,target:null,expected:null,timeoutMs:30000,requiresApproval:effect!=='read',capturePolicy:secretRef||['open-mailbox','open-email','confirm-email','enter-code','authenticate-sso'].includes(kind)?'pause-until-safe':'review-required',resolved:false};
}
function plan(feature){
 if(feature==='sign-in-sso')return [draftStep('open-login','navigate',{effect:'read'}),draftStep('choose-sso','click'),draftStep('sso','authenticate-sso',{secretRef:'test-account'}),draftStep('verify-session','verify',{effect:'read'})];
 if(feature==='sign-in-standard')return [draftStep('open-login','navigate',{effect:'read'}),draftStep('credentials','fill',{secretRef:'test-account'}),draftStep('submit-login','click'),draftStep('verify-session','verify',{effect:'read'})];
 return [draftStep('open-feature','navigate',{effect:'read'}),draftStep('perform-feature','manual'),draftStep('verify-result','verify',{effect:'read'})];
}
export function registrationDraft(){
 return {version:1,id:'vid-auth-001',app:'pedagora',feature:'register-then-sso',status:'draft',executionApproved:false,publicationApproved:false,environment:'isolated-test',emailVerification:'unresolved',languages:['fr','en'],steps:[draftStep('open-register','navigate',{effect:'read'}),draftStep('fill-registration','fill',{secretRef:'test-registration'}),draftStep('approve-account','approval'),draftStep('submit-registration','click',{effect:'write'}),draftStep('verify-registration','verify',{effect:'read'}),draftStep('open-mail','open-mailbox',{condition:'email-required',secretRef:'test-mailbox'}),draftStep('wait-mail','wait-email',{condition:'email-required',effect:'read'}),draftStep('read-mail','open-email',{condition:'email-required'}),draftStep('confirm-account','confirm-email',{condition:'email-required',effect:'write'}),draftStep('return-app','switch-tab',{effect:'read'}),draftStep('end-session','manual'),...plan('sign-in-sso')],sourceRefs:[],blockers:['isolated-environment-required','registration-selectors-unverified','email-mode-unverified','capture-privacy-unverified','generic-runner-required']};
}
export function prepareProduction(extractionRaw,classificationRaw,policy){
 const input=JSON.parse(extractionRaw.toString('utf8')), supplied=JSON.parse(classificationRaw.toString('utf8'));
 const expected=classifyRecipe(input,policy);
 if(!expected.policySourceMatched)throw Error('Recipe source does not match policy');
 expected.extractionSha256=hash(extractionRaw);
 if(!isDeepStrictEqual(supplied,expected))throw Error('Classification does not match recomputed extraction');
 const drafts=expected.records.filter(r=>r.category==='tutorial-candidate').map(r=>({version:1,id:`draft-${r.id.toLowerCase()}`,app:expected.app,feature:r.feature,module:r.module,qaPriority:r.qaPriority,status:'draft',executionApproved:false,publicationApproved:false,environment:'isolated-test',languages:['fr','en'],sourceRefs:[{id:r.id,key:r.key,startIndex:r.source.startIndex,endIndex:r.source.endIndex}],steps:plan(r.feature),blockers:['targets-unresolved','expected-results-unresolved','human-review-required','generic-runner-required']}));
 return {version:1,status:'production-drafts-complete',app:expected.app,sourceSha256:expected.sourceSha256,extractionSha256:hash(extractionRaw),classificationSha256:hash(classificationRaw),executionApproved:false,publicationApproved:false,statistics:{drafts:drafts.length,features:new Set(drafts.map(d=>d.feature)).size,excluded:expected.records.length-drafts.length,executable:0},drafts,pilot:registrationDraft()};
}
function readLimited(path){const b=readFileSync(path);if(b.length>32*1024*1024)throw Error('Input exceeds size limit');return b;}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const [source,index,target]=process.argv.slice(2);if(!source||!index)throw Error('Usage: node src/recipe/production.mjs scenarios.json classification.json [drafts.json]');const out=resolve(target??`output/pedagora/production-drafts/${randomUUID()}/drafts.json`);const policy=JSON.parse(readFileSync(new URL('../../config/recipe/pedagora-classification.json',import.meta.url),'utf8'));const result=prepareProduction(readLimited(source),readLimited(index),policy);mkdirSync(dirname(out),{recursive:true});writeFileSync(out,JSON.stringify(result,null,2),{flag:'wx',mode:0o600});console.log(JSON.stringify({status:result.status,statistics:result.statistics,pilot:result.pilot.id,output:out},null,2));}catch(e){console.error(e.message);process.exitCode=1;}
}
