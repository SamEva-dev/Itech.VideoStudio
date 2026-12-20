import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {validateFunctionalNarration,produceFunctionalNarration} from '../src/agent/functional-narration.mjs';
import {renderManifest,renderProduction} from '../src/agent/render-production.mjs';
import {validObservation,focusAction,focusFilter,validCue} from '../src/core/functional-focus.mjs';
const id=(n:number)=>`a1234567-1234-1234-1234-${String(n).padStart(12,'0')}`;
const base=new URL(`https://localhost/api/v1/production-worker/${id(1)}/${id(9)}`);
const segment={stepId:id(5),sha256:'A'.repeat(64),durationSeconds:6,actionCount:3,verificationCount:2};
const run={id:id(2),leaseId:id(3),projectId:id(4),scenarioId:id(6),scenarioRevision:2,narrationStudioRevision:1,functionalCapture:true,captureSegments:[segment],stage:'narration',state:'running',languagePolicy:{sourceLanguage:'fr',exportLanguages:['fr']}};
const bundle=()=>({version:2,mode:'script',model:'qwen:4b',workspaceId:id(1),projectId:id(4),scenarioId:id(6),revision:2,studioRevision:1,languages:['fr'],sourceLanguage:'fr',scenes:[{...segment,id:id(5),title:'Dashboard',given:'Dashboard is open',when:'Open demo properties',then:'List visible',actions:[{phase:'given',kind:'verify',target:'Dashboard',instruction:'Check heading'},{phase:'when',kind:'click',target:'Properties',instruction:'Click properties'},{phase:'then',kind:'verify',target:'List',instruction:'Check demo list'}],fr:null,en:null}]});
const signal=new AbortController().signal;
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const ff=(args:string[])=>execFileSync('ffmpeg',['-nostdin','-v','error',...args],{timeout:60000});
test('single-language script and separate translation use scoped schema and preserve source exactly',async()=>{
 const b=bundle();
 const script=await produceFunctionalNarration({bundle:b,run,base,key:'test',signal,client:{models:async()=>['qwen:4b'],chat:async(_m:string,p:string,_i:any,s:any)=>{assert.match(p,/French\./);assert.deepEqual(s.required,['fr']);return {fr:'La liste apparaît.'};}},send:async()=>assert.fail()});
 assert.deepEqual(script,[{stepId:id(5),fr:'La liste apparaît.',en:''}]);
 const translation={...b,mode:'translate',languages:['en'],scenes:[{...b.scenes[0],fr:'La liste apparaît.',en:''}]};
 const texts=await produceFunctionalNarration({bundle:translation,run,base,key:'test',signal,client:{models:async()=>['qwen:4b'],chat:async(_m:string,p:string,i:any,s:any)=>{assert.match(p,/French to English/);assert.deepEqual(Object.keys(i).sort(),['clipSeconds','spokenWordBudget','text']);assert.deepEqual(Object.keys(i.spokenWordBudget),['en']);assert.equal(i.text,'La liste apparaît.');assert.deepEqual(s.required,['en']);return {en:'The list appears.'};}},send:async()=>assert.fail()});
 assert.deepEqual(texts,[{stepId:id(5),fr:'La liste apparaît.',en:'The list appears.'}]);
 for(const invalid of [{...b,languages:['en']},{...translation,languages:['fr']},{...b,languages:['fr','fr']},{...b,version:1}])assert.throws(()=>validateFunctionalNarration(invalid,run,base));
});
test('one selected WAV is generated and uploaded, with unselected script preserved',{timeout:60000},async()=>{
 const b={...bundle(),mode:'voice',model:null,scenes:[{...bundle().scenes[0],fr:'La liste apparaît.',en:'The list appears.'}]};
 const calls:string[]=[];let firstHash='';
 const texts=await produceFunctionalNarration({bundle:b,run,base,key:'test',signal,profile:{fr:{voice:'ff_siwis',speed:1},en:{voice:'af_heart',speed:1}},client:{models:async()=>assert.fail()},backend:async(jobs:any[])=>{assert.equal(jobs.length,1);assert.equal(jobs[0].lang,'fr');ff(['-f','lavfi','-i','sine=frequency=440:sample_rate=24000','-t','0.5','-c:a','pcm_s16le',jobs[0].output]);},send:async(url:URL,init:any)=>{assert.equal(hash(init.body),url.searchParams.get('sha256'));calls.push(url.searchParams.get('language')!);if(calls.length===1){firstHash=hash(init.body);return new Response('{',{status:201});}assert.equal(hash(init.body),firstHash);return Response.json({mediaId:id(8)},{status:200});},sleep:async()=>{}});
 assert.deepEqual(calls,['fr','fr']);assert.equal(texts[0].en,'The list appears.');
});
test('geometry proof and cue reject out-of-bounds, non-target action and excessive zoom',()=>{
 const region={x:65,y:30,width:20,height:10};
 assert.ok(validObservation({actionIndex:2,region},3));assert.ok(!validObservation({actionIndex:3,region},3));assert.ok(!validObservation({actionIndex:2,region:{...region,width:50}},3));
 assert.ok(focusAction({phase:'when',kind:'fill'}));assert.ok(focusAction({phase:'then',kind:'verify'}));assert.ok(!focusAction({phase:'when',kind:'authenticate'}));
 const cue={startSeconds:1,durationSeconds:1,region,zoom:140,highlight:true};assert.ok(validCue(cue,2));assert.match(focusFilter(cue,2),/between\(on,30,59\)/);assert.throws(()=>focusFilter({...cue,zoom:300},2));assert.throws(()=>focusFilter({...cue,startSeconds:2},2));
});
test('real FFmpeg render produces only selected language with timed focused segment and exact frames',{timeout:180000},async()=>{
 const root=await mkdtemp(join(tmpdir(),'ivs-enrich-'));try{
  const path=join(root,'clip.mp4');ff(['-f','lavfi','-i','color=blue:s=1920x1080:r=30','-vf','drawbox=x=1300:y=350:w=160:h=120:color=red:t=fill','-t','2','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',path]);
  const bytes=await readFile(path),video={id:id(8),bytes:bytes.length,sha256:hash(bytes),contentType:'video/mp4'};
  const focus={startSeconds:1,durationSeconds:1,region:{x:65,y:30,width:15,height:20},zoom:140,highlight:true};
  const b={version:5,languages:['fr'],workspaceId:id(1),projectId:id(4),scenarioId:id(6),revision:2,studioRevision:1,format:'16:9',scenes:[{stepId:id(5),fr:'Texte français',en:'',subtitleFr:'Texte français',subtitleEn:'',duration:2,zoom:100,transition:'cut',focus,video,voiceFr:null,voiceEn:null}]};
  assert.throws(()=>renderManifest({...b,languages:['en']},run));assert.throws(()=>renderManifest({...b,version:4},run));
  const result=new Map<string,Buffer>();let downloads=0,uploads=0;const send=async(url:URL,init:any)=>{if(url.pathname.includes('render-inputs')){if(++downloads===1)throw Error('network');return new Response(bytes,{headers:{'Content-Type':'video/mp4'}});}const body=init.body as Buffer;assert.equal(hash(body),url.searchParams.get('sha256'));const key=url.searchParams.get('language')+'-'+url.searchParams.get('kind');if(result.has(key))assert.deepEqual(body,result.get(key));result.set(key,body);if(++uploads===1)return new Response('{',{status:201});return Response.json({mediaId:id(10)},{status:200});};
  assert.equal(await renderProduction({bundle:b,base,run,key:'test',signal,send,outputRoot:join(root,'renders'),sleep:async()=>{}}),true);
  assert.equal(downloads,2);assert.equal(uploads,3);assert.deepEqual([...result.keys()].sort(),['fr-subtitle','fr-video']);const out=join(root,'out.mp4');await writeFile(out,result.get('fr-video')!);
  const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',out],{timeout:15000}).toString());
  assert.equal(info.streams.find((s:any)=>s.codec_type==='video').nb_frames,'60');assert.equal(info.streams.find((s:any)=>s.codec_type==='subtitle')?.tags?.language,'fra');
  // Real frames: target changes size/position only during the approved interval.
  const frame=(at:string)=>execFileSync('ffmpeg',['-v','error','-ss',at,'-i',out,'-frames:v','1','-vf','scale=160:90','-f','rawvideo','-pix_fmt','rgb24','-'],{timeout:15000});
  const redPixels=(b:Buffer)=>{let n=0;for(let i=0;i<b.length;i+=3)if(b[i]>160&&b[i+1]<90&&b[i+2]<90)n++;return n;};
  assert.ok(redPixels(frame('1.5'))>redPixels(frame('0.5'))*1.3);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('render plan deduplicates identical scoped assets and rejects inconsistent metadata',()=>{
 const video={id:id(8),bytes:32768,sha256:'A'.repeat(64),contentType:'video/mp4'};
 const logo={id:id(11),bytes:2048,sha256:'B'.repeat(64),contentType:'image/png'};
 const brand={name:'Demo',primary:'#FF6600',secondary:'#102030',position:'top-right',chapters:true,cta:'',website:'',logo};
 const scene={stepId:id(5),fr:'Texte',en:'',subtitleFr:'Texte',subtitleEn:'',duration:2,zoom:100,transition:'cut',video,voiceFr:null,voiceEn:null,brand};
 const b={version:5,languages:['fr'],workspaceId:id(1),projectId:id(4),scenarioId:id(6),revision:2,studioRevision:1,format:'16:9',scenes:[scene,{...scene,stepId:id(7),video:{...video,sha256:video.sha256.toLowerCase()}}]};
 const p=renderManifest(b,run);assert.equal(p.inputs.length,2);
 assert.equal(p.manifest.scenes[0].video,p.manifest.scenes[1].video);
 assert.equal(p.manifest.scenes[0].brand.logo,p.manifest.scenes[1].brand.logo);
 for(const change of [{bytes:32769},{sha256:'C'.repeat(64)}])assert.throws(()=>renderManifest({...b,scenes:[scene,{...scene,stepId:id(7),video:{...video,...change}}]},run),/INVALID/);
});
