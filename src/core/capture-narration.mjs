// BACK-012ABC: reviewed capture -> bilingual narration draft, no publication.
import {verifyTour} from './verify-tour.mjs';
import {draftNarration} from './scene-narration.mjs';
import {OllamaClient} from '../ollama/client.ts';
const fail=()=>{throw Error('CAPTURE_NARRATION_INVALID');};
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const keys=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===k.split(',').sort().join(',');
const text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=350&&!/[\x00-\x1f<>]/.test(v)&&v.split(/\s+/).every(w=>w.length<=42);
export function prepareCaptureFacts(verified,facts){
 const s=verified?.source;
 if(verified?.status!=='verified-for-manual-import'||verified.publicationApproved!==false||!s||![s.workspaceId,s.projectId,s.scenarioId].every(v=>typeof v==='string'&&guid.test(v))||!Number.isSafeInteger(s.revision)||s.revision<1||!keys(facts,'version,source,scenes')||facts.version!==1||!keys(facts.source,'workspaceId,projectId,scenarioId,revision')||Object.keys(facts.source).some(k=>facts.source[k]!==s[k])||!Array.isArray(verified.steps)||verified.steps.length<1||verified.steps.length>20||!Array.isArray(facts.scenes)||facts.scenes.length!==verified.steps.length)fail();
 const byId=new Map();
 for(const row of facts.scenes){if(!keys(row,'stepId,sha256,fr,en')||typeof row.stepId!=='string'||!guid.test(row.stepId)||byId.has(row.stepId)||!text(row.fr)||!text(row.en)||typeof row.sha256!=='string'||!/^[a-f0-9]{64}$/.test(row.sha256))fail();byId.set(row.stepId,row);}
 const seen=new Set();
 const scenes=verified.steps.map(step=>{const row=byId.get(step.stepId);if(!row||row.sha256!==step.sha256||seen.has(step.stepId))fail();seen.add(step.stepId);return {id:step.stepId,kind:'clip',video:step.clip,facts:{fr:row.fr.trim(),en:row.en.trim()}};});
 return {version:1,id:s.scenarioId,privacyReviewed:true,publicationApproved:false,scenes};
}
export async function generateCaptureNarration({reportPath,facts,model,approve,client=new OllamaClient('http://127.0.0.1:11434'),verify=verifyTour}={}){
 if(typeof model!=='string'||model.length>160||!model.trim()||/[\s\x00-\x1f]/.test(model)||typeof approve!=='function')fail();
 const verified=await verify(reportPath);const input=prepareCaptureFacts(verified,facts);
 if(await approve('reviewed-facts',input.scenes.map(s=>({id:s.id,facts:s.facts})))!==true)throw Error('FACT_REVIEW_REQUIRED');
 if(!(await client.models()).includes(model))throw Error('NARRATION_MODEL_NOT_INSTALLED');
 const draft=await draftNarration({input,model,client,approve:()=>true});
 return {...draft,source:verified.source,model,captureSegments:verified.steps.map(({stepId,sha256,durationSeconds})=>({stepId,sha256,durationSeconds}))};
}
