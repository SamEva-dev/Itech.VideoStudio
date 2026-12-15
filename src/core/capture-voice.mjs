// BACK-012DEF: verified capture + reviewed narration -> local audio and timing package.
import {mkdir,mkdtemp,readFile,writeFile,rm,rename} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {verifyTour} from './verify-tour.mjs';
import {synthesizeNarration} from './scene-narration.mjs';
import {planScene,sceneCues} from './scene-render.mjs';
import {formatSrt} from '../video/finalize.mjs';
import {inspectWav} from '../audio/kokoro.mjs';
const fail=()=>{throw Error('CAPTURE_VOICE_MISMATCH');};
const langs=['fr','en'];
export function bindCaptureDraft(draft,verified){
 const s=verified?.source;
 if(verified?.status!=='verified-for-manual-import'||verified.publicationApproved!==false||!s||draft?.status!=='narration-draft'||draft.id!==s.scenarioId||draft.publicationApproved!==false||draft.privacyReviewed!==true||draft.narrationReviewed!==false||!['workspaceId','projectId','scenarioId','revision'].every(k=>draft.source?.[k]===s[k])||!Array.isArray(draft.scenes)||!Array.isArray(draft.captureSegments)||draft.scenes.length!==verified.steps.length||draft.captureSegments.length!==verified.steps.length)fail();
 for(const [i,v] of verified.steps.entries()){const a=draft.scenes[i],b=draft.captureSegments[i];if(a?.id!==v.stepId||a.kind!=='clip'||a.video!==v.clip||b?.stepId!==v.stepId||b.sha256!==v.sha256||b.durationSeconds!==v.durationSeconds)fail();}
 return draft;
}
export function buildTiming(manifest,steps,durations){
 const languages={};
 for(const lang of langs){let frame=0;const scenes=[],cues=[];for(const [i,s] of manifest.scenes.entries()){const p=planScene(steps[i].durationSeconds,durations[i][lang],frame);scenes.push({stepId:s.id,...p,holdSeconds:Math.max(0,p.duration-p.videoSeconds)});cues.push(...sceneCues(s.narration[lang],p));frame+=p.frames;}languages[lang]={frames:frame,durationSeconds:frame/30,scenes,cues};}
 return languages;
}
export async function voiceCapture({reportPath,draft,profile,approve,outputRoot='output/core/capture-voices',verify=verifyTour,backend,probe=inspectWav}={}){
 const verified=await verify(reportPath);const reviewed=bindCaptureDraft(structuredClone(draft),verified);
 if(typeof approve!=='function'||await approve('reviewed-narration-and-media',reviewed.scenes.map(s=>({id:s.id,facts:s.facts,narration:s.narration})))!==true)throw Error('NARRATION_REVIEW_REQUIRED');
 const root=resolve(outputRoot);await mkdir(root,{recursive:true});const staging=await mkdtemp(join(root,'.pending-'));
 try{
 const result=await synthesizeNarration({draft:reviewed,profile,inputRoot:dirname(resolve(reportPath)),outputRoot:staging,approve:()=>true,backend,probe});
 const manifest=JSON.parse(await readFile(join(result.dir,'manifest.json'),'utf8'));
 const durations=[];
 for(const [i,s] of manifest.scenes.entries()){
 const clip=join(result.dir,s.video);if(createHash('sha256').update(await readFile(clip)).digest('hex')!==verified.steps[i].sha256)fail();
 const pair={};for(const l of langs){const p=await probe(join(result.dir,s.audio[l]));if(p.codec!=='pcm_s16le'||p.channels!==1||p.sampleRate!==24000)fail();pair[l]=p.durationSeconds;}durations.push(pair);
 }
 const languages=buildTiming(manifest,verified.steps,durations);
 for(const l of langs)await writeFile(join(result.dir,`${l}.srt`),formatSrt(languages[l].cues),{flag:'wx'});
 const timing={version:1,status:'capture-voice-ready-for-review',source:verified.source,model:reviewed.model,profile,publicationApproved:false,subtitleAlignment:'estimated-scene-timing',fps:30,languages,captureSegments:reviewed.captureSegments};
 await writeFile(join(result.dir,'timing.json'),JSON.stringify(timing,null,2),{flag:'wx'});
 const dir=join(root,randomUUID());await rename(result.dir,dir);return {dir,status:timing.status,publicationApproved:false};
 }finally{await rm(staging,{recursive:true,force:true});}
}
