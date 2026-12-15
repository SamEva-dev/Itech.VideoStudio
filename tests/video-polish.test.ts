import test from 'node:test';
import assert from 'node:assert/strict';
import {plan,filter,validateMedia} from '../src/video/polish.mjs';
function fixture(){const scenes=['intro','navigation','form','review','outro'].map((id,i)=>({id,startFrame:i*90,frames:90,duration:3,audioDuration:2,sourceDuration:i===0||i===4?0:1}));const m={version:1,id:'VID-013',mode:'dry-run',status:'montage-complete',publicationApproved:false,languages:{fr:{file:'VID-013-FR.mp4',durationSeconds:15,scenes}}};const f={...m,status:'finalization-complete',languages:{fr:{file:'VID-013-FR.mp4',srt:'VID-013-FR.srt',durationSeconds:15,loudnessWithinTolerance:true}}};return {m,f};}
test('zoom uniquement après action navigation et review',()=>{const {m,f}=fixture();assert.deepEqual(plan(m,f,'fr').zoom,[{id:'navigation',start:120,end:179},{id:'review',start:300,end:359}]);});
test('fondu sans changement de cadence',()=>{const {m,f}=fixture();const p=plan(m,f,'fr');assert.equal(p.frames,450);assert.match(filter(p),/d=1:s=1920x1080:fps=30/);assert.match(filter(p),/fade=out:s=437:n=12/);});
test('rejet chronologie discontinue',()=>{const {m,f}=fixture();m.languages.fr.scenes[2].startFrame++;assert.throws(()=>plan(m,f,'fr'));});
test('rejet finalisation non conforme',()=>{const {m,f}=fixture();f.languages.fr.loudnessWithinTolerance=false;assert.throws(()=>plan(m,f,'fr'));});
test('rejet chemin non canonique',()=>{const {m,f}=fixture();f.languages.fr.srt='../x.srt';assert.throws(()=>plan(m,f,'fr'));});
test('contrôle des flux et du nombre exact de frames',()=>{const {m,f}=fixture();const p=plan(m,f,'fr');const media={format:{duration:'15'},streams:[{codec_type:'video',codec_name:'h264',width:1920,height:1080,avg_frame_rate:'30/1',nb_frames:'450'},{codec_type:'audio',codec_name:'aac'},{codec_type:'subtitle',codec_name:'mov_text'}]};assert.equal(validateMedia(media,p).frames,450);media.streams[0].nb_frames='449';assert.throws(()=>validateMedia(media,p));});
