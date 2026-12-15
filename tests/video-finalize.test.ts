import {test} from 'node:test';
import assert from 'node:assert/strict';
import {subtitles,formatSrt,measurement,normalizedFilter} from '../src/video/finalize.mjs';
function fixture(){const ids=['intro','navigation','form','review','outro'];const common={version:1,id:'VID-013',mode:'dry-run',publicationApproved:false};return [{...common,status:'montage-complete',languages:{fr:{file:'VID-013-FR.mp4',durationSeconds:15,scenes:ids.map((id,i)=>({id,frames:90,startFrame:i*90,duration:3,audioDuration:2}))}}},{...common,languages:{fr:{segments:ids.map(id=>({id,text:'Une phrase de test pour vérifier la synchronisation des sous-titres.',media:{durationSeconds:2}}))}}}];}
test('sous-titres ancrés aux images',()=>{const [m,a]=fixture();const c=subtitles(m,a,'fr');assert.equal(c[0].start,0);assert.equal(c.at(-1).end,14000);assert.ok(c.every(x=>x.text.split('\n').every(l=>l.length<=42)));});
test('chronologie non contiguë rejetée',()=>{const [m,a]=fixture();m.languages.fr.scenes[1].startFrame++;assert.throws(()=>subtitles(m,a,'fr'));});
test('durée audio incompatible rejetée',()=>{const [m,a]=fixture();a.languages.fr.segments[0].media.durationSeconds=1;assert.throws(()=>subtitles(m,a,'fr'));});
test('publication non approuvée obligatoire',()=>{const [m,a]=fixture();m.publicationApproved=true;assert.throws(()=>subtitles(m,a,'fr'));});
test('format SRT',()=>assert.equal(formatSrt([{start:1001,end:2500,text:'Bonjour'}]),'1\n00:00:01,001 --> 00:00:02,500\nBonjour\n'));
test('mesures loudnorm et filtre',()=>{const d=measurement('log\n'+JSON.stringify({input_i:'-25',input_tp:'-5',input_lra:'2',input_thresh:'-35',target_offset:'0.2'}));assert.match(normalizedFilter(d),/measured_I=-25/);assert.throws(()=>measurement('{"input_i":"-inf"}'));});
