import {readFile,lstat,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {buildVoiceInventory} from './narration-package.mjs';
import {buildTiming} from './capture-voice.mjs';
import {validateManifest} from './scene-render.mjs';
import {formatSrt} from '../video/finalize.mjs';
import {inspectWav} from '../audio/kokoro.mjs';
const check=v=>{if(!v)throw Error('NARRATION_PACKAGE_VERIFICATION_FAILED');};
const langs=['fr','en'];
const sameSource=(a,b)=>['workspaceId','projectId','scenarioId','revision'].every(k=>a?.[k]===b?.[k]);
async function readBound(root,name,max){const p=join(root,name);const st=await lstat(p);check(st.isFile()&&st.size>0&&st.size<=max&&await realpath(p)===p);const bytes=await readFile(p);check(bytes.length===st.size);return bytes;}
export async function verifyNarrationPackage(dir,{probe=inspectWav}={}){
 const root=await realpath(dir), inventory=JSON.parse(await readBound(root,'inventory.json',1024*1024));
 const actual=await buildVoiceInventory(root);
 check(inventory.version===1&&inventory.status==='local-inventory'&&inventory.publicationApproved===false&&sameSource(inventory.source,actual.source)&&isDeepStrictEqual(inventory.files,actual.files));
 const manifest=validateManifest(JSON.parse(await readBound(root,'manifest.json',1024*1024)));
 const timing=JSON.parse(await readBound(root,'timing.json',1024*1024));
 check(timing.version===1&&timing.fps===30&&timing.subtitleAlignment==='estimated-scene-timing'&&sameSource(timing.source,inventory.source)&&Array.isArray(timing.captureSegments)&&timing.captureSegments.length===manifest.scenes.length);
 const durations=[];
 for(const [i,s] of manifest.scenes.entries()){
  const seg=timing.captureSegments[i];check(s.kind==='clip'&&seg.stepId===s.id&&/^[a-f0-9]{64}$/.test(seg.sha256)&&Number.isFinite(seg.durationSeconds)&&seg.durationSeconds>=1&&seg.durationSeconds<=15);
  const bytes=await readBound(root,s.video,50*1024*1024);check(createHash('sha256').update(bytes).digest('hex')===seg.sha256);
  const pair={};for(const l of langs){const p=await probe(join(root,s.audio[l]));check(p.codec==='pcm_s16le'&&p.sampleRate===24000&&p.channels===1&&Number.isFinite(p.durationSeconds)&&p.durationSeconds>0&&p.durationSeconds<=299);pair[l]=p.durationSeconds;}durations.push(pair);
 }
 const computed=buildTiming(manifest,timing.captureSegments,durations);
 check(isDeepStrictEqual(computed,timing.languages));
 for(const l of langs)check((await readBound(root,`${l}.srt`,1024*1024)).toString('utf8')===formatSrt(computed[l].cues));
 return {version:1,status:'verified-local-narration',source:inventory.source,publicationApproved:false,scenes:manifest.scenes.length,files:actual.files.length,languages:Object.fromEntries(langs.map(l=>[l,{durationSeconds:computed[l].durationSeconds,frames:computed[l].frames}]))};
}
