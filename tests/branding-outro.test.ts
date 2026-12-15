import test from 'node:test';
import assert from 'node:assert/strict';
import {planOutro,outroFilter,ctaFor} from '../src/branding/outro.mjs';
import {loadProfile} from '../src/branding/profile.mjs';
function fixture(){const scenes=['intro','navigation','form','review','outro'].map((id,i)=>({id,startFrame:i*90,frames:90,duration:3}));const m={version:1,id:'VID-013',mode:'dry-run',status:'montage-complete',publicationApproved:false,languages:{fr:{file:'VID-013-FR.mp4',durationSeconds:15,scenes}}};const p={...m,brand:'PedagoraPilot',status:'branded-intro-complete',languages:{fr:{file:'VID-013-FR.mp4',srt:'VID-013-FR.srt',frames:450,durationSeconds:15,introFrames:90,audioAndSubtitlePacketsUnchanged:true}}};return {m,p};}
test('la conclusion conserve la chronologie',()=>{const {m,p}=fixture();assert.deepEqual(planOutro(m,p,'fr'),{file:'VID-013-FR.mp4',srt:'VID-013-FR.srt',frames:450,outroStart:360,outroFrames:90});});
test('seules les dernières images sont habillées',async()=>{const {m,p}=fixture(),profile=await loadProfile('config/branding/pedagora.json','pedagora');const f=outroFilter(planOutro(m,p,'fr'),profile,'fr');assert.equal((f.match(/enable='gte\(n,360\)'/g)||[]).length,8);assert.match(f,/t-12-/);});
test('CTA par défaut bilingue et surcharge',async()=>{const p=await loadProfile('config/branding/pedagora.json','pedagora');assert.equal(ctaFor(p,'fr'),'Découvrez PedagoraPilot');assert.equal(ctaFor(p,'en'),'Discover PedagoraPilot');p.copy.fr.cta='Essayez PedagoraPilot';assert.equal(ctaFor(p,'fr'),'Essayez PedagoraPilot');});
test('CTA invalide refusé',async()=>{const p=await loadProfile('config/branding/pedagora.json','pedagora');p.copy.fr.cta='a\nb';assert.throws(()=>ctaFor(p,'fr'));});
test('refuse une introduction non vérifiée',()=>{const {m,p}=fixture();p.languages.fr.audioAndSubtitlePacketsUnchanged=false;assert.throws(()=>planOutro(m,p,'fr'));});
test('refuse la discontinuité de montage',()=>{const {m,p}=fixture();m.languages.fr.scenes[4].startFrame++;assert.throws(()=>planOutro(m,p,'fr'));});
test('refuse un rapport approuvé ou une autre marque',()=>{const {m,p}=fixture();p.publicationApproved=true;assert.throws(()=>planOutro(m,p,'fr'));p.publicationApproved=false;p.brand='Autre';assert.throws(()=>planOutro(m,p,'fr'));});
