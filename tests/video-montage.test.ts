import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planMontage,renderArgs} from '../src/video/montage.mjs';
function fixture(){const ids=['intro','navigation','form','review','outro'];const cut={version:1,status:'cut-complete',publicationApproved:false,alignment:'estimated',segments:ids.slice(1,4).map((id,i)=>({id,file:id+'.mp4',start:i*2,end:i*2+2,media:{durationSeconds:2}}))};const segments=ids.map((id,i)=>({id,file:`fr/${id}.wav`,media:{durationSeconds:2.1},startMs:i*2500,endMs:(i+1)*2500,audioEndMs:i*2500+2100,source:i>0&&i<4?{start:(i-1)*2,end:i*2}:null}));return {cut,audio:{version:1,id:'VID-013',mode:'dry-run',publicationApproved:false,timelineAlignment:'estimated',languages:{fr:{durationMs:12500,segments}}}};}
test('plan frame-aligned',()=>{const {cut,audio}=fixture();const p=planMontage(cut,audio,'fr');assert.equal(p.length,5);assert.equal(p[4].startFrame,300);assert.equal(p[0].frames,75);});
test('reject mismatched source',()=>{const {cut,audio}=fixture();cut.segments[0].start=.2;assert.throws(()=>planMontage(cut,audio,'fr'));});
test('reject unsafe filename',()=>{const {cut,audio}=fixture();audio.languages.fr.segments[0].file='../x.wav';assert.throws(()=>planMontage(cut,audio,'fr'));});
test('reject incorrect chronology',()=>{const {cut,audio}=fixture();audio.languages.fr.segments[1].startMs++;assert.throws(()=>planMontage(cut,audio,'fr'));});
test('reject commit mode',()=>{const {cut,audio}=fixture();audio.mode='commit';assert.throws(()=>planMontage(cut,audio,'fr'));});
test('render preserves voice speed and pads to frames',()=>{const {cut,audio}=fixture();const args=renderArgs(planMontage(cut,audio,'fr'),'C:/cut folder','C:/audio folder','fr','out.mp4');const graph=args[args.indexOf('-filter_complex')+1];assert.match(graph,/tpad=stop_mode=clone/);assert.match(graph,/atrim=end_sample=120000/);assert.doesNotMatch(graph,/atempo/);assert.ok(args.includes('-n'));});
