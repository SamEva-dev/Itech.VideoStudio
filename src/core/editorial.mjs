import {generateCaptureNarration} from './capture-narration.mjs';
import {bindCaptureDraft} from './capture-voice.mjs';
import {verifyTour} from './verify-tour.mjs';
import {OllamaClient} from '../ollama/client.ts';
const styles={tutorial:'Give concise sequential guidance.',commercial:'Explain only benefits directly supported by the facts; no invented claims.',training:'Explain the verified action and its purpose if documented.',demo:'Describe the visible feature concisely.'};
function styled(client,style){if(!Object.hasOwn(styles,style))throw Error('EDITORIAL_STYLE_INVALID');return {models:()=>client.models(),chat:(model,system,payload,schema)=>client.chat(model,system+' '+styles[style],payload,schema)};}
export function editorialQuality(draft){return draft.scenes.flatMap((s,i)=>['fr','en'].map(lang=>{const text=s.narration[lang];const words=text.trim().split(/\s+/).length;const estimatedSeconds=words/2.5;return {stepId:s.id,lang,words,estimatedSeconds,exceedsCapture:estimatedSeconds>draft.captureSegments[i].durationSeconds};}));}
export async function generateEditorial({style='tutorial',client=new OllamaClient('http://127.0.0.1:11434'),...opts}){const draft=await generateCaptureNarration({...opts,client:styled(client,style)});return {...draft,editorialStyle:style,quality:editorialQuality(draft)};}
export async function regenerateScene({draft,stepId,style=draft?.editorialStyle??'tutorial',reportPath,approve,client=new OllamaClient('http://127.0.0.1:11434'),verify=verifyTour}){
 const verified=await verify(reportPath);bindCaptureDraft(draft,verified);const index=draft.scenes.findIndex(s=>s.id===stepId);if(index<0)throw Error('SCENE_NOT_FOUND');
 const s=draft.scenes[index],v=verified.steps[index];const source=verified.source;const result=await generateEditorial({style,client,reportPath,model:draft.model,approve,verify:async()=>({...verified,steps:[v]}),facts:{version:1,source:{workspaceId:source.workspaceId,projectId:source.projectId,scenarioId:source.scenarioId,revision:source.revision},scenes:[{stepId,sha256:v.sha256,...s.facts}]}});
 const next=structuredClone(draft);next.scenes[index]=result.scenes[0];next.scenes[index].editorialStyle=style;next.quality=editorialQuality(next);return next;
}
