import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {buildVoiceInventory} from '../src/core/narration-package.mjs';
import {buildTiming} from '../src/core/capture-voice.mjs';
import {formatSrt} from '../src/video/finalize.mjs';
import {verifyNarrationPackage} from '../src/core/verify-narration-package.mjs';
const id='12345678-1234-1234-1234-123456789abc';
const source={workspaceId:id,projectId:id,scenarioId:id,revision:1};
const probe=()=>({codec:'pcm_s16le',channels:1,sampleRate:24000,durationSeconds:1});
async function fixture(fn){const root=await mkdtemp(join(tmpdir(),'verified-narration-'));try{const manifest={version:1,id,privacyReviewed:true,publicationApproved:false,scenes:[{id,kind:'clip',video:'clip.mp4',narration:{fr:'Bonjour',en:'Hello'},audio:{fr:`fr/${id}.wav`,en:`en/${id}.wav`}}]};const captureSegments=[{stepId:id,sha256:createHash('sha256').update('video').digest('hex'),durationSeconds:3}];const languages=buildTiming(manifest,captureSegments,[{fr:1,en:1}]);const timing={version:1,source,status:'capture-voice-ready-for-review',publicationApproved:false,fps:30,subtitleAlignment:'estimated-scene-timing',captureSegments,languages};for(const l of ['fr','en']){await mkdir(join(root,l));await writeFile(join(root,l,id+'.wav'),'audio');await writeFile(join(root,l+'.srt'),formatSrt(languages[l].cues));}await writeFile(join(root,'clip.mp4'),'video');await writeFile(join(root,'manifest.json'),JSON.stringify(manifest));await writeFile(join(root,'timing.json'),JSON.stringify(timing));await writeFile(join(root,'inventory.json'),JSON.stringify(await buildVoiceInventory(root)));await fn(root);}finally{await rm(root,{recursive:true,force:true});}}
test('verifies complete package',()=>fixture(async root=>{assert.equal((await verifyNarrationPackage(root,{probe})).scenes,1);}));
test('rejects altered audio',()=>fixture(async root=>{await writeFile(join(root,'fr',id+'.wav'),'wrong');await assert.rejects(verifyNarrationPackage(root,{probe}));}));
test('rejects modified video',()=>fixture(async root=>{await writeFile(join(root,'clip.mp4'),'wrong');await assert.rejects(verifyNarrationPackage(root,{probe}));}));
test('rejects altered timing even with fresh inventory',()=>fixture(async root=>{const p=join(root,'timing.json'),t=JSON.parse(await readFile(p,'utf8'));t.languages.fr.frames++;await writeFile(p,JSON.stringify(t));await writeFile(join(root,'inventory.json'),JSON.stringify(await buildVoiceInventory(root)));await assert.rejects(verifyNarrationPackage(root,{probe}));}));
test('rejects altered SRT even with fresh inventory',()=>fixture(async root=>{await writeFile(join(root,'fr.srt'),'wrong');await writeFile(join(root,'inventory.json'),JSON.stringify(await buildVoiceInventory(root)));await assert.rejects(verifyNarrationPackage(root,{probe}));}));

test('verifies real PCM WAV with FFprobe',()=>fixture(async root=>{for(const lang of ['fr','en']){execFileSync('ffmpeg',['-nostdin','-v','error','-y','-f','lavfi','-i','anullsrc=r=24000:cl=mono','-t','1','-c:a','pcm_s16le',join(root,lang,id+'.wav')],{timeout:15000});}await writeFile(join(root,'inventory.json'),JSON.stringify(await buildVoiceInventory(root)));assert.equal((await verifyNarrationPackage(root)).scenes,1);}));
