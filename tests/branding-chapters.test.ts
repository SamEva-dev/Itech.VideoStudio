import test from 'node:test';
import assert from 'node:assert/strict';
import {planChapters,chapterFilter} from '../src/branding/chapters.mjs';
import {loadProfile} from '../src/branding/profile.mjs';
function fixture(){const scenes=['intro','navigation','form','review','outro'].map((id,i)=>({id,startFrame:i*120,frames:120,duration:4}));const m={version:1,id:'VID-013',mode:'dry-run',status:'montage-complete',publicationApproved:false,languages:{fr:{file:'VID-013-FR.mp4',durationSeconds:20,scenes}}};const p={...m,brand:'PedagoraPilot',status:'branded-outro-complete',languages:{fr:{file:'VID-013-FR.mp4',srt:'VID-013-FR.srt',frames:600,durationSeconds:20,outroStart:480,outroFrames:120,audioAndSubtitlePacketsUnchanged:true}}};return {m,p};}
test('trois chapitres bornés',()=>{const {m,p}=fixture();assert.deepEqual(planChapters(m,p,'fr').chapters.map(({start,end})=>[start,end]),[[120,209],[240,329],[360,449]]);});
test('refuse rapport non vérifié',()=>{const {m,p}=fixture();p.languages.fr.audioAndSubtitlePacketsUnchanged=false;assert.throws(()=>planChapters(m,p,'fr'));});
test('refuse décalage outro',()=>{const {m,p}=fixture();p.languages.fr.outroStart++;assert.throws(()=>planChapters(m,p,'fr'));});
test('refuse discontinuité',()=>{const {m,p}=fixture();m.languages.fr.scenes[2].startFrame++;assert.throws(()=>planChapters(m,p,'fr'));});
test('filigrane désactivé par défaut',async()=>{const {m,p}=fixture();const profile=await loadProfile('config/branding/pedagora.json','pedagora');const f=chapterFilter(planChapters(m,p,'fr'),profile);assert.doesNotMatch(f,/brand.txt/);assert.match(f,/between\(n,120,209\)/);});
test('filigrane borné au contenu',async()=>{const {m,p}=fixture();const profile=await loadProfile('config/branding/pedagora.json','pedagora');profile.watermark.enabled=true;profile.watermark.position='bottom-left';const f=chapterFilter(planChapters(m,p,'fr'),profile);assert.match(f,/brand.txt/);assert.match(f,/x=30:y=h-th-110:enable='between\(n,120,479\)'/);});
