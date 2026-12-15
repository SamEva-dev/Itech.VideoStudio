import test from 'node:test';
import assert from 'node:assert/strict';
import {planIntro,introFilter} from '../src/branding/intro.mjs';
import {loadProfile} from '../src/branding/profile.mjs';
function fixture(){const scenes=['intro','navigation','form','review','outro'].map((id,i)=>({id,startFrame:i*90,frames:90,duration:3}));const m={version:1,id:'VID-013',mode:'dry-run',status:'montage-complete',publicationApproved:false,languages:{fr:{file:'VID-013-FR.mp4',durationSeconds:15,scenes}}};const p={...m,status:'polish-complete',languages:{fr:{file:'VID-013-FR.mp4',srt:'VID-013-FR.srt',frames:450,durationSeconds:15,audioAndSubtitlePayloadUnchanged:true}}};return {m,p};}
test('la durée et le nombre de frames sont conservés',()=>{const {m,p}=fixture();assert.deepEqual(planIntro(m,p,'fr'),{file:'VID-013-FR.mp4',srt:'VID-013-FR.srt',frames:450,introFrames:90});});
test('le filtre ne remplace que les images de l’introduction',async()=>{const {m,p}=fixture();const profile=await loadProfile('config/branding/pedagora.json','pedagora');const f=introFilter(planIntro(m,p,'fr'),profile,'fr');assert.equal((f.match(/enable='lt\(n,90\)'/g)||[]).length,8);assert.match(f,/0xF8A11A/i);assert.match(f,/expansion=none/);assert.match(f,/alpha='clip/);});
test('refuse une chronologie discontinue',()=>{const {m,p}=fixture();m.languages.fr.scenes[1].startFrame++;assert.throws(()=>planIntro(m,p,'fr'));});
test('refuse un montage dont les flux ont été modifiés',()=>{const {m,p}=fixture();p.languages.fr.audioAndSubtitlePayloadUnchanged=false;assert.throws(()=>planIntro(m,p,'fr'));});
test('refuse une durée ou un nombre d’images incohérents',()=>{const {m,p}=fixture();p.languages.fr.frames--;assert.throws(()=>planIntro(m,p,'fr'));});
test('refuse les chemins non canoniques et les rapports approuvés',()=>{const {m,p}=fixture();p.languages.fr.srt='../autre.srt';assert.throws(()=>planIntro(m,p,'fr'));p.languages.fr.srt='VID-013-FR.srt';p.publicationApproved=true;assert.throws(()=>planIntro(m,p,'fr'));});
test('le logo optionnel est limité à la plage d’introduction',async()=>{const {m,p}=fixture();const profile=await loadProfile('config/branding/pedagora.json','pedagora');profile.logo='assets/logo.png';const f=introFilter(planIntro(m,p,'fr'),profile,'fr');assert.match(f,/\[1:v\]scale=120:120/);assert.match(f,/overlay=.*enable='lt\(n,90\)'/);});
