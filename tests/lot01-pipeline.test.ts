import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {buildVoiceInventory} from '../src/core/narration-package.mjs';
import {buildTiming} from '../src/core/capture-voice.mjs';
import {formatSrt} from '../src/video/finalize.mjs';
import {uploadVerifiedNarration} from '../src/agent/narration-upload.mjs';
import {renderManifest,renderProduction} from '../src/agent/render-production.mjs';
import {renderScenes} from '../src/core/scene-render.mjs';
import {renderVerifiedPackage} from '../src/core/render-package.mjs';
const uid=(n:number)=>`12345678-1234-1234-1234-${String(n).padStart(12,'0')}`;
const source={workspaceId:uid(1),projectId:uid(2),scenarioId:uid(3),revision:1};
const run={id:uid(4),leaseId:uid(5),projectId:source.projectId,scenarioId:source.scenarioId,scenarioRevision:1,narrationStudioRevision:2};
const step=uid(6),model='qwen3:8b',base=new URL(`https://localhost/api/v1/production-worker/${source.workspaceId}/${uid(7)}`);
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const ff=(args:string[])=>execFileSync('ffmpeg',['-nostdin','-v','error',...args],{timeout:30000});
const fp=(path:string)=>JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',path],{timeout:15000}).toString());
async function fixture(fn:(root:string,packageBundle:any,planBundle:any,blobs:Map<string,Buffer>)=>Promise<void>){
 const root=await mkdtemp(join(tmpdir(),'ivs-lot01-'));try{
  const manifest={version:1,id:source.scenarioId,privacyReviewed:true,publicationApproved:false,scenes:[{id:step,kind:'clip',video:'clip.mp4',narration:{fr:'Bonjour à tous.',en:'Hello everyone.'},audio:{fr:`fr/${step}.wav`,en:`en/${step}.wav`}}]};
  ff(['-f','lavfi','-i','testsrc2=s=320x180:r=30','-t','2','-c:v','libx264','-pix_fmt','yuv420p',join(root,'clip.mp4')]);
  for(const [lang,duration] of [['fr','1.2'],['en','0.5']]){await mkdir(join(root,lang));ff(['-f','lavfi','-i','sine=frequency=440:sample_rate=24000','-t',duration,'-c:a','pcm_s16le',join(root,lang,step+'.wav')]);}
  const video=await readFile(join(root,'clip.mp4'));const captureSegments=[{stepId:step,sha256:hash(video),durationSeconds:2}];const languages=buildTiming(manifest,captureSegments,[{fr:1.2,en:0.5}]);const timing={version:1,source,status:'capture-voice-ready-for-review',model,publicationApproved:false,fps:30,subtitleAlignment:'estimated-scene-timing',captureSegments,languages};
  for(const lang of ['fr','en'])await writeFile(join(root,lang+'.srt'),formatSrt(languages[lang].cues));await writeFile(join(root,'manifest.json'),JSON.stringify(manifest));await writeFile(join(root,'timing.json'),JSON.stringify(timing));await writeFile(join(root,'inventory.json'),JSON.stringify(await buildVoiceInventory(root)));
  const blobs=new Map<string,Buffer>();const ref=async(n:number,name:string,contentType:string)=>{const bytes=await readFile(join(root,name)),id=uid(n);blobs.set(id,bytes);return {id,bytes:bytes.length,sha256:hash(bytes),contentType};};
  const planBundle={...source,version:1,studioRevision:2,format:'1:1',scenes:[{stepId:step,fr:'Bonjour à tous.',en:'Hello everyone.',subtitleFr:'Bonjour !',subtitleEn:'Hello!',duration:1,zoom:125,transition:'fade',video:await ref(8,'clip.mp4','video/mp4'),voiceFr:await ref(9,`fr/${step}.wav`,'audio/wav'),voiceEn:await ref(10,`en/${step}.wav`,'audio/wav')}]};
  await fn(root,{...source,model,segments:[{stepId:step,sha256:hash(video),bytes:video.length}]},planBundle,blobs);
 }finally{await rm(root,{recursive:true,force:true});}
}
test('agent transfers WAV and SRT, retries 429, sends scoped hashes and bilingual texts',()=>fixture(async(root,bundle)=>{
 const calls:URL[]=[];let first=true;const texts=await uploadVerifiedNarration({dir:root,bundle,base,runId:run.id,leaseId:run.leaseId,key:'test',signal:new AbortController().signal,sleep:async()=>{},send:async(url:URL,init:RequestInit)=>{calls.push(url);assert.equal(url.searchParams.get('leaseId'),run.leaseId);assert.equal(url.searchParams.get('sha256'),hash(init.body as Buffer));if(first){first=false;return new Response(null,{status:429,headers:{'Retry-After':'1'}});}return Response.json({mediaId:uid(11)},{status:201});}});
 assert.equal(calls.length,5);assert.equal(calls.filter(u=>!u.searchParams.has('stepId')).length,2);assert.deepEqual(texts,[{stepId:step,fr:'Bonjour à tous.',en:'Hello everyone.'}]);
}));
test('narration rejects mismatched capture before any HTTP transfer',()=>fixture(async(root,bundle)=>{
 await assert.rejects(uploadVerifiedNarration({dir:root,bundle:{...bundle,segments:[{...bundle.segments[0],sha256:'0'.repeat(64)}]},base,runId:run.id,leaseId:run.leaseId,key:'test',signal:new AbortController().signal,send:()=>{throw Error('unexpected network');}}),/NARRATION_UPLOAD_INVALID/);
}));
test('render manifest rejects stale studio revision and unsupported filter input',()=>fixture(async(_root,_bundle,plan)=>{
 assert.throws(()=>renderManifest({...plan,studioRevision:3},run));assert.throws(()=>renderManifest({...plan,scenes:[{...plan.scenes[0],zoom:500}]},run));assert.equal(renderManifest(plan,run).manifest.scenes[0].subtitles.fr,'Bonjour !');
}));
test('real render worker downloads verified inputs and uploads both actual MP4 and SRT files', {timeout:90000},()=>fixture(async(root,_bundle,plan,blobs)=>{
 const out=join(root,'output');const uploaded=new Map<string,Buffer>();const progress:any[]=[];
 const send=async(url:URL,init:RequestInit)=>{assert.equal(url.searchParams.get('leaseId'),run.leaseId);const h=init.headers as Record<string,string>;assert.equal(h['X-Agent-Key'],'test');if(url.pathname.includes('render-inputs')){const id=url.pathname.split('/').at(-1)!;return new Response(blobs.get(id),{headers:{'Content-Type':id===uid(8)?'video/mp4':'audio/wav'}});}const body=init.body as Buffer;assert.equal(hash(body),url.searchParams.get('sha256'));uploaded.set(`${url.searchParams.get('language')}-${url.searchParams.get('kind')}`,body);return Response.json({mediaId:uid(12)},{status:201});};
 assert.equal(await renderProduction({bundle:plan,base,run,key:'test',signal:new AbortController().signal,send,outputRoot:out,progress:p=>{progress.push(p);}}),true);
 assert.equal(uploaded.size,4);assert.equal(progress.length,2);
 for(const [lang,frames] of [['fr',48],['en',30]] as const){const path=join(root,lang+'.mp4');await writeFile(path,uploaded.get(lang+'-video')!);const p=fp(path),v=p.streams.find((s:any)=>s.codec_type==='video');assert.equal(v.codec_name,'h264');assert.equal(v.width,1080);assert.equal(v.height,1080);assert.equal(Number(v.nb_frames),frames);assert.equal(p.streams.find((s:any)=>s.codec_type==='audio').codec_name,'aac');assert.equal(p.streams.find((s:any)=>s.codec_type==='subtitle').codec_name,'mov_text');assert.match(uploaded.get(lang+'-subtitle')!.toString(),lang==='fr'?/Bonjour !/:/Hello!/);}
}));
test('render worker refuses corrupted download without rendering or uploading',()=>fixture(async(root,_bundle,plan,blobs)=>{
 let requests=0;await assert.rejects(renderProduction({bundle:plan,base,run,key:'test',signal:new AbortController().signal,outputRoot:join(root,'output'),render:()=>{throw Error('unexpected render');},send:async()=>{requests++;return new Response(Buffer.alloc(blobs.get(uid(8))!.length),{headers:{'Content-Type':'video/mp4'}});}}),/RENDER_PRODUCTION_INVALID/);assert.equal(requests,1);
}));
test('verified local package exports both languages and a SHA256 inventory', {timeout:90000},()=>fixture(async(root)=>{
 const r=await renderVerifiedPackage({dir:root,format:'16:9',outputRoot:join(root,'rendered'),approve:()=>true});assert.equal(r.publicationApproved,false);assert.equal(r.files.length,4);for(const file of r.files)assert.equal(hash(await readFile(join(r.dir,file.name))),file.sha256);
}));
test('local branded package produces real portrait videos and preserves subtitle tracks', {timeout:90000},()=>fixture(async(root)=>{
 const profile=join(root,'brand.json');await mkdir(join(root,'assets'));ff(['-f','lavfi','-i','color=c=orange:s=100x60','-frames:v','1','-threads','1',join(root,'assets','logo.png')]);
 await writeFile(profile,JSON.stringify({version:1,id:'demo',name:'VideoStudio',publicationApproved:false,palette:{background:'#122743',foreground:'#FFFFFF',accent:'#F8A11A'},logo:'assets/logo.png',watermark:{enabled:true,position:'top-right',opacity:.75},copy:{fr:{tagline:'Démo',outro:'Merci',chapterLabel:'Étape'},en:{tagline:'Demo',outro:'Thank you',chapterLabel:'Step'}},animation:{fadeSeconds:.2,maxZoom:1}}));
 const r=await renderVerifiedPackage({dir:root,format:'9:16',profileFile:profile,outputRoot:join(root,'branded'),approve:()=>true});assert.ok(['generic-brand-complete','review-required'].includes(r.status));assert.equal(r.files.length,4);for(const file of r.files.filter(f=>f.kind==='video')){const p=fp(join(r.dir,file.name)),v=p.streams.find((s:any)=>s.codec_type==='video');assert.equal(v.width,1080);assert.equal(v.height,1920);assert.equal(p.streams.find((s:any)=>s.codec_type==='subtitle').codec_name,'mov_text');}
}));
test('multi-scene concat preserves exact frame count and audio timing in both languages', {timeout:90000},async()=>{
 const root=await mkdtemp(join(tmpdir(),'ivs-lot01-multi-'));try{
 ff(['-f','lavfi','-i','color=c=blue:s=320x180:r=30','-t','1','-c:v','libx264','-pix_fmt','yuv420p',join(root,'v.mp4')]);
 for(const [name,duration] of [['fr1',1.21],['en1',.5],['fr2',.81],['en2',1.14],['fr3',1.34],['en3',.57]])ff(['-f','lavfi','-i','sine=frequency=440:sample_rate=24000','-t',String(duration),'-c:a','pcm_s16le',join(root,name+'.wav')]);
 const manifest={version:1,id:'demo',privacyReviewed:true,publicationApproved:false,scenes:[1,2,3].map(n=>({id:'s'+n,kind:'clip',video:'v.mp4',audio:{fr:`fr${n}.wav`,en:`en${n}.wav`},narration:{fr:'Bonjour ici.',en:'Hello here.'}}))};
 const r=await renderScenes({manifest,inputRoot:root,outputRoot:root,approve:()=>true});
 for(const [lang,frames] of [['fr',139],['en',107]] as const){const p=fp(join(r.dir,r.languages[lang].file)),v=p.streams.find((s:any)=>s.codec_type==='video'),a=p.streams.find((s:any)=>s.codec_type==='audio');assert.equal(Number(v.nb_frames),frames);assert.equal(v.avg_frame_rate,'30/1');assert.ok(Math.abs(Number(a.duration)-frames/30)<.08);assert.equal(p.streams.find((s:any)=>s.codec_type==='subtitle').codec_name,'mov_text');assert.equal(r.languages[lang].cueCount,3);}
 }finally{await rm(root,{recursive:true,force:true});}
});
test('v2 branded SaaS bundle downloads a scoped logo and renders both real MP4s', {timeout:90000},()=>fixture(async(root,_bundle,plan,blobs)=>{
 const logoPath=join(root,'logo.png');ff(['-f','lavfi','-i','color=c=red:s=64x64','-frames:v','1','-threads','1',logoPath]);const logo=await readFile(logoPath);blobs.set(uid(13),logo);
 const brand={name:'VideoStudio',primary:'#FF6600',secondary:'#102030',position:'top-right',chapters:true,cta:'Demo',website:'https://example.test',logo:{id:uid(13),bytes:logo.length,sha256:hash(logo),contentType:'image/png'}};
 const bundle={...plan,version:2,scenes:[{...plan.scenes[0],brand}]};assert.throws(()=>renderManifest({...bundle,version:1},run));assert.throws(()=>renderManifest({...bundle,scenes:[{...bundle.scenes[0],brand:{...brand,primary:'red;bad'}}]},run));
 const files=new Map<string,Buffer>();const send=async(url:URL,init:RequestInit)=>{if(url.pathname.includes('render-inputs')){const id=url.pathname.split('/').at(-1)!;return new Response(blobs.get(id),{headers:{'Content-Type':id===uid(13)?'image/png':id===uid(8)?'video/mp4':'audio/wav'}});}files.set(`${url.searchParams.get('language')}-${url.searchParams.get('kind')}`,init.body as Buffer);return Response.json({mediaId:uid(12)},{status:201});};
 assert.equal(await renderProduction({bundle,base,run,key:'test',signal:new AbortController().signal,send,outputRoot:join(root,'branded')}),true);assert.equal(files.size,4);
 for(const [lang,frames] of [['fr',48],['en',30]] as const){const path=join(root,lang+'.mp4');await writeFile(path,files.get(lang+'-video')!);const p=fp(path);assert.equal(Number(p.streams.find((s:any)=>s.codec_type==='video').nb_frames),frames);assert.equal(p.streams.find((s:any)=>s.codec_type==='subtitle').codec_name,'mov_text');}
}));
test('v3 worker renders intro/outro, offsets SRT and mixes a looped WAV', {timeout:120000},()=>fixture(async(root,_bundle,plan,blobs)=>{
 const media=async(n:number,name:string,type:string)=>{const bytes=await readFile(join(root,name)),id=uid(n);blobs.set(id,bytes);return {id,bytes:bytes.length,sha256:hash(bytes),contentType:type};};
 for(const [name,color,seconds] of [['intro','red','0.5'],['outro','blue','0.7']])ff(['-f','lavfi','-i',`color=c=${color}:s=320x180:r=30`,'-t',seconds,'-c:v','libx264','-pix_fmt','yuv420p',join(root,name+'.mp4')]);
 ff(['-f','lavfi','-i','sine=frequency=220:sample_rate=48000','-t','0.3','-c:a','pcm_s16le',join(root,'music.wav')]);
 const intro=await media(14,'intro.mp4','video/mp4'),outro=await media(15,'outro.mp4','video/mp4'),music=await media(16,'music.wav','audio/wav');
 const brand={name:'VideoStudio',primary:'#FF6600',secondary:'#102030',position:'top-right',chapters:true,cta:'Demo',website:'',logo:null,intro,outro};
 const bundle={...plan,version:3,music,scenes:[{...plan.scenes[0],brand}]};
 assert.throws(()=>renderManifest({...bundle,version:2},run));assert.throws(()=>renderManifest({...bundle,music:{...music,contentType:'video/mp4'}},run));
 const files=new Map<string,Buffer>();const send=async(url:URL,init:RequestInit)=>{if(url.pathname.includes('render-inputs')){const id=url.pathname.split('/').at(-1)!;return new Response(blobs.get(id),{headers:{'Content-Type':[uid(8),intro.id,outro.id].includes(id)?'video/mp4':'audio/wav'}});}files.set(`${url.searchParams.get('language')}-${url.searchParams.get('kind')}`,init.body as Buffer);return Response.json({mediaId:uid(12)},{status:201});};
 assert.equal(await renderProduction({bundle,base,run,key:'test',signal:new AbortController().signal,send,outputRoot:join(root,'extended')}),true);assert.equal(files.size,4);
 for(const [lang,frames] of [['fr',84],['en',66]] as const){const path=join(root,lang+'.mp4');await writeFile(path,files.get(lang+'-video')!);const p=fp(path);assert.equal(Number(p.streams.find((s:any)=>s.codec_type==='video').nb_frames),frames);assert.ok(Math.abs(Number(p.streams.find((s:any)=>s.codec_type==='audio').duration)-frames/30)<.08);assert.match(files.get(lang+'-subtitle')!.toString(),/00:00:00,500 -->/);
 const pcm=execFileSync('ffmpeg',['-v','error','-i',path,'-vn','-sn','-t','0.3','-f','s16le','-ac','1','-ar','48000','pipe:1']);let energy=0;for(let i=0;i<pcm.length;i+=2)energy+=pcm.readInt16LE(i)**2;assert.ok(energy/Math.max(1,pcm.length/2)>100,'music is audible before narration');
 const band=(start:string)=>{const bytes=execFileSync('ffmpeg',['-v','error','-ss',start,'-i',path,'-vn','-sn','-t','0.2','-f','s16le','-ac','1','-ar','48000','pipe:1']);let x=0,y=0;for(let i=0;i<bytes.length/2;i++){const sample=bytes.readInt16LE(i*2),phase=2*Math.PI*220*i/48000;x+=sample*Math.cos(phase);y+=sample*Math.sin(phase);}return Math.hypot(x,y)/(bytes.length/2);};assert.ok(band('0.75')<band('0.15')*.8,'music attenuates during narration');}
}));
test('v3 static highlight is bounded and encoded as real pixels', {timeout:90000},()=>fixture(async(root,_bundle,plan)=>{
 const highlight={x:25,y:25,width:50,height:50};const bundle={...plan,version:3,scenes:[{...plan.scenes[0],highlight,transition:'cut',zoom:100}]};
 const built=renderManifest(bundle,run);assert.deepEqual(built.manifest.scenes[0].highlight,highlight);
 assert.throws(()=>renderManifest({...bundle,version:1},run));assert.throws(()=>renderManifest({...bundle,scenes:[{...bundle.scenes[0],highlight:{...highlight,x:90}}]},run));
 const manifest={...built.manifest,scenes:[{...built.manifest.scenes[0],video:'clip.mp4',audio:{fr:`fr/${step}.wav`,en:`en/${step}.wav`}}]};
 const result=await renderScenes({manifest,inputRoot:root,outputRoot:join(root,'highlighted'),format:'1:1',approve:()=>true});
 for(const lang of ['fr','en']){const pixels=execFileSync('ffmpeg',['-v','error','-ss','0.2','-i',join(result.dir,result.languages[lang].file),'-frames:v','1','-vf','crop=2:2:272:300,format=rgb24','-f','rawvideo','-threads','1','pipe:1']);assert.ok(pixels[0]>180&&pixels[1]>140&&pixels[2]<80,`expected yellow border: ${pixels.subarray(0,3).join(',')}`);}
}));
