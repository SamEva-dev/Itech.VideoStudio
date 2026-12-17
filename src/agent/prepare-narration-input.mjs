import {mkdir,mkdtemp,realpath,readFile,lstat,writeFile,rm,link} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {verifyTour} from '../core/verify-tour.mjs';
import {prepareCaptureFacts} from '../core/capture-narration.mjs';
import {validateProfile} from '../audio/voices.mjs';
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const descriptions={navigate:['Une page de l’application est affichée.','An application page is displayed.'],click:['Un élément de l’interface a été sélectionné.','An interface element was clicked.'],'fill-demo':['Un champ de démonstration est renseigné.','A demo field is filled in.'],'submit-demo':['Le formulaire de démonstration a été soumis et la page attendue est affichée.','The demo form was submitted and the expected page is displayed.'],'wait-visible':['Un élément attendu de l’interface est visible.','An expected interface element is visible.']};
// No DOM, URLs, credentials, or invented business facts. Operator reviews and enriches the draft.
export function draftCaptureFacts(verified){
 const s=verified?.source;
 const facts={version:1,source:{workspaceId:s?.workspaceId,projectId:s?.projectId,scenarioId:s?.scenarioId,revision:s?.revision},scenes:(verified?.steps??[]).map(step=>{
  if(!Object.hasOwn(descriptions,step.action))throw Error('NARRATION_INPUT_ACTION');
  const [fr,en]=descriptions[step.action];return {stepId:step.stepId,sha256:step.sha256,fr,en};
 })};
 prepareCaptureFacts(verified,facts);return facts;
}
export async function prepareNarrationInput({runId,root,reportPath,voiceProfilePath,verified,signal}={}){
 if(typeof runId!=='string'||!guid.test(runId)||!root||!reportPath||!voiceProfilePath||signal?.aborted)throw Error('NARRATION_INPUT_CONFIG');
 const report=verified??await verifyTour(reportPath);const facts=draftCaptureFacts(report);
 const sourceProfile=await realpath(voiceProfilePath),st=await lstat(sourceProfile);
 if(!st.isFile()||st.size>128*1024)throw Error('NARRATION_INPUT_PROFILE');
 const profile=validateProfile(JSON.parse((await readFile(sourceProfile,'utf8')).replace(/^\uFEFF/,'')));
 await mkdir(resolve(root),{recursive:true});const base=await realpath(root),inputPath=join(base,runId+'.json');
 const dir=await mkdtemp(join(base,runId+'-'));let published=false;
 try{
  const factsPath=join(dir,'facts.json'),profilePath=join(dir,'voices.json'),staging=join(dir,'input.json');
  await writeFile(factsPath,JSON.stringify(facts,null,2),{flag:'wx',mode:0o600});
  await writeFile(profilePath,JSON.stringify(profile,null,2),{flag:'wx',mode:0o600});
  await writeFile(staging,JSON.stringify({reportPath:await realpath(reportPath),factsPath,profilePath,style:'tutorial'},null,2),{flag:'wx',mode:0o600});
  if(signal?.aborted)throw Error('NARRATION_INPUT_CANCELLED');
  try{await link(staging,inputPath);}catch(e){if(e?.code==='EEXIST')return {status:'existing',inputPath};throw e;}
  published=true;return {status:'prepared',inputPath,factsPath};
 }finally{if(!published)await rm(dir,{recursive:true,force:true});}
}
