import test from 'node:test';
import assert from 'node:assert/strict';
import {validateManifest,planScene,sceneCues,renderScenes} from '../src/core/scene-render.mjs';
const fixture=()=>({version:1,id:'vid-auth-001',publicationApproved:false,privacyReviewed:true,scenes:[{id:'register',kind:'clip',video:'register.mp4',audio:{fr:'fr/register.wav',en:'en/register.wav'},narration:{fr:'Créer un compte.',en:'Create an account.'}},{id:'sso',kind:'card',video:null,title:{fr:'Connexion',en:'Sign in'},audio:{fr:'fr/sso.wav',en:'en/sso.wav'},narration:{fr:'Se connecter.',en:'Sign in.'}}]});
test('arbitrary ordered scene IDs',()=>assert.equal(validateManifest(fixture()).scenes.length,2));
test('duplicate scene rejected',()=>{const m=fixture();m.scenes[1].id='register';assert.throws(()=>validateManifest(m));});
test('path traversal rejected',()=>{const m=fixture();m.scenes[0].video='../private.mp4';assert.throws(()=>validateManifest(m));});
test('publication blocked',()=>{const m=fixture();m.publicationApproved=true;assert.throws(()=>validateManifest(m));});
test('bilingual narration required',()=>{const m=fixture();m.scenes[0].narration.en='';assert.throws(()=>validateManifest(m));});
test('frame plan holds source or audio',()=>{assert.equal(planScene(2,1).frames,60);assert.equal(planScene(1,2).frames,72);});
test('subtitles relative to scene frames',()=>{const c=sceneCues('Créer un compte.',planScene(1,1,60));assert.equal(c[0].start,2000);assert.equal(c.at(-1)?.end,3000);});
test('approval precedes media access',async()=>assert.rejects(renderScenes({manifest:fixture(),inputRoot:'missing',approve:()=>false}),/MEDIA_REVIEW_REQUIRED/));

test('reviewed focus uses bounded eased zoom and FFmpeg retains frame count',async()=>{
 const {focusFilter}=await import('../src/core/functional-focus.mjs');
 const {execFileSync}=await import('node:child_process');
 const f=focusFilter({startSeconds:1,durationSeconds:1,region:{x:25,y:25,width:20,height:20},zoom:130,highlight:true},3);
 assert.match(f,/cos\(PI\*/);assert.match(f,/between\(on,30,59\)/);
 // Synthetic image, no application data. Frame hashes outside interval must be identical.
 const raw=execFileSync('ffmpeg',['-v','error','-filter_threads','1','-f','lavfi','-i','color=c=gray:s=1920x1080:r=30:d=3','-vf','drawbox=x=400:y=300:w=300:h=300:color=white:t=fill,'+f+',scale=160:90','-an','-f','framemd5','-'],{encoding:'utf8',timeout:30000});
 const hashes=raw.split('\n').filter(l=>/^0,/.test(l)).map(l=>l.split(',').at(-1)?.trim());
 assert.equal(hashes.length,90);assert.equal(hashes[0],hashes[29]);assert.equal(hashes[0],hashes[60]);assert.notEqual(hashes[40],hashes[0]);assert.notEqual(hashes[30],hashes[40]);
});

test('real bilingual rendering reuses identical clip encoding, not longer or language-specific scenes',{timeout:120000},async()=>{
 const {mkdtemp,readFile,writeFile,rm,readdir}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {execFileSync}=await import('node:child_process');
 const ff=(args:string[])=>execFileSync('ffmpeg',['-v','error',...args],{timeout:30000});
 const root=await mkdtemp(join(tmpdir(),'ivs-s06-'));
 try{
  ff(['-f','lavfi','-i','color=blue:s=320x180:r=30:d=1','-c:v','libx264','-threads','2',join(root,'clip.mp4')]);
  for(const [name,duration,frequency] of [['fr','0.4','440'],['en','0.5','550'],['long','1.2','660']])ff(['-f','lavfi','-i','sine=frequency='+frequency+':sample_rate=24000','-t',duration,'-c:a','pcm_s16le',join(root,name+'.wav')]);
  const first={id:'equal',kind:'clip',video:'clip.mp4',audio:{fr:'fr.wav',en:'en.wav'},narration:{fr:'Bonjour',en:'Hello'}};
  const m={version:1,id:'s06',publicationApproved:false,privacyReviewed:true,scenes:[first,{...first,id:'longer',audio:{...first.audio,en:'long.wav'}},{...first,id:'card',kind:'card',video:null,title:{fr:'Bonjour',en:'Hello'}}]};
  const result=await renderScenes({manifest:m,inputRoot:root,outputRoot:root,approve:()=>true});
  const files=await readdir(result.dir);
  assert.ok(files.includes('fr-0.mp4'));assert.ok(!files.includes('en-0.mp4'));
  assert.ok(files.includes('en-1.mp4'));assert.ok(files.includes('en-2.mp4'));
  assert.match(await readFile(join(result.dir,'en-concat.txt'),'utf8'),/file 'fr-0.mp4'/);
  assert.equal(result.languages.fr.scenes[0].frames,result.languages.en.scenes[0].frames);
  assert.ok(result.languages.en.scenes[1].frames>result.languages.fr.scenes[1].frames);
  assert.match(await readFile(join(result.dir,'s06-FR.srt'),'utf8'),/Bonjour/);
  assert.match(await readFile(join(result.dir,'s06-EN.srt'),'utf8'),/Hello/);
  assert.notDeepEqual(await readFile(join(result.dir,'fr-0.wav')),await readFile(join(result.dir,'en-0.wav')));
 }finally{await rm(root,{recursive:true,force:true});}
});

test('narration gain limits boosts, preserves silence and reserves peak headroom',async()=>{
 const {narrationGain}=await import('../src/core/scene-render.mjs');
 assert.equal(narrationGain({input_i:'-30',input_tp:'-18'}).gainDb,12);
 assert.equal(narrationGain({input_i:'-20',input_tp:'-1'}).gainDb,-1);
 assert.equal(narrationGain({input_i:'-10',input_tp:'-3'}).gainDb,-6);
 assert.equal(narrationGain({input_i:'-50',input_tp:'-30'}).gainDb,0);
 assert.equal(narrationGain({input_i:'-inf',input_tp:'-inf'}).gainDb,0);
 assert.equal(narrationGain({input_i:'-inf',input_tp:'-0.5'}).gainDb,-1.5);
 assert.throws(()=>narrationGain({input_i:'NaN',input_tp:'-3'}),/MEASUREMENT/);
});
test('technical validation rejects missing duration, incorrect pixel format, language and extra streams',async()=>{
 const {validateExportProbe}=await import('../src/core/scene-render.mjs');
 const expected={width:1920,height:1080,frames:60,language:'fr',hasCues:true};
 const v={codec_type:'video',codec_name:'h264',pix_fmt:'yuv420p',width:1920,height:1080,sample_aspect_ratio:'1:1',avg_frame_rate:'30/1',nb_frames:'60',start_time:'0',duration:'2'};
 const a={codec_type:'audio',codec_name:'aac',sample_rate:'48000',channels:1,start_time:'0',duration:'2',tags:{language:'fra'}};
 const s={codec_type:'subtitle',codec_name:'mov_text',tags:{language:'fra'}};
 const q={format:{format_name:'mov,mp4',duration:'2'},streams:[v,a,s]};
 assert.equal(validateExportProbe(q,expected),true);
 for(const variant of [{...q,format:{...q.format,duration:'N/A'}},{...q,streams:[{...v,pix_fmt:'yuv444p'},a,s]},{...q,streams:[v,{...a,duration:undefined},s]},{...q,streams:[v,a,{...s,tags:{language:'eng'}}]},{...q,streams:[v,a,s,{codec_type:'data'}]}])assert.throws(()=>validateExportProbe(variant,expected),/EXPORT_INVALID/);
 assert.equal(validateExportProbe({...q,streams:[v,a]},{...expected,hasCues:false}),true);
});
test('embedded subtitles must retain exact text, order and timing, including accents and line breaks',async()=>{
 const {validateEmbeddedSubtitles}=await import('../src/core/scene-render.mjs');
 const {formatSrt}=await import('../src/video/finalize.mjs');
 const cues=[{start:0,end:580,text:'Écran de connexion\nBienvenue'},{start:700,end:1400,text:'Cliquez sur le bouton.'}];
 const srt=formatSrt(cues);assert.equal(validateEmbeddedSubtitles(srt.replaceAll('\n','\r\n'),cues),true);
 for(const bad of [srt.replace('Écran','Ecran'),srt.replace('00:00:00,580','00:00:00,581'),formatSrt(cues.slice(0,1))])assert.throws(()=>validateEmbeddedSubtitles(bad,cues),/SUBTITLE_MISMATCH/);
});
test('real WAV levels are adjusted independently and silent narration stays silent',{timeout:120000},async()=>{
 const {mkdtemp,readFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {execFileSync}=await import('node:child_process');
 const ff=(args:string[])=>execFileSync('ffmpeg',['-v','error',...args],{timeout:30000});
 const root=await mkdtemp(join(tmpdir(),'ivs-s07-'));
 try{
  ff(['-f','lavfi','-i','color=blue:s=320x180:r=30:d=1','-c:v','libx264','-threads','2',join(root,'clip.mp4')]);
  for(const [name,volume] of [['quiet','0.7'],['loud','3'],['silent','0']])ff(['-f','lavfi','-i','sine=frequency=440:sample_rate=24000','-t','1.5','-af','volume='+volume,'-c:a','pcm_s16le',join(root,name+'.wav')]);
  const m={version:1,id:'s07',publicationApproved:false,privacyReviewed:true,optionalNarration:true,languages:['fr'],scenes:['quiet','loud','silent'].map(name=>({id:name,kind:'clip',video:'clip.mp4',audio:{fr:name+'.wav',en:null},narration:{fr:name==='silent'?'':'Bienvenue à la démonstration.',en:''},subtitles:{fr:name==='silent'?'':'Bienvenue à la démonstration.',en:''}}))};
  const result=await renderScenes({manifest:m,inputRoot:root,outputRoot:root,approve:()=>true});
  const l=result.languages.fr;assert.ok(l.scenes[0].narrationLevel.gainDb>0);assert.ok(l.scenes[1].narrationLevel.gainDb<0);assert.equal(l.scenes[2].narrationLevel.gainDb,0);
  assert.equal(l.quality.subtitleRoundTrip,'matched');assert.equal(l.quality.technicalCheckPassed,true);
  const pcm=(path:string)=>ff(['-i',path,'-f','s16le','-']);
  const peak=(b:Buffer)=>{let p=0;for(let i=0;i<b.length;i+=2)p=Math.max(p,Math.abs(b.readInt16LE(i)));return p;};
  const a=peak(pcm(join(result.dir,'fr-0.wav'))),b=peak(pcm(join(result.dir,'fr-1.wav')));
  assert.ok(a>peak(pcm(join(root,'quiet.wav'))));assert.ok(b<peak(pcm(join(root,'loud.wav'))));assert.ok(Math.abs(20*Math.log10(a/b))<2);assert.equal(peak(pcm(join(result.dir,'fr-2.wav'))),0);
  assert.match(await readFile(join(result.dir,l.srt),'utf8'),/Bienvenue à la démonstration/);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('brand bars choose contrasting text, reserve logo space and bound long text in vertical format',async()=>{
 const {brandBarLayout}=await import('../src/core/scene-render.mjs');
 const brand={name:'N'.repeat(60),cta:'A'.repeat(100),website:'B'.repeat(100),secondary:'#ffffff',position:'bottom-left',chapters:true};
 const layout=brandBarLayout(brand,1080,true,'fr',0);
 assert.equal(layout.color,'black');assert.equal(layout.head.x,16);assert.equal(layout.foot.x,160);
 assert.ok(layout.foot.text.split('\n').length<=3);assert.equal(layout.foot.text.replaceAll('\n',''),'A'.repeat(100)+' · '+'B'.repeat(100));
 assert.equal(brandBarLayout({...brand,secondary:'#101010',position:'top-left'},1080,true,'en',0).color,'white');
});

test('real vertical branded MP4 keeps logo in top margin rather than covering source pixels',{timeout:60000},async()=>{
 const {mkdtemp,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {execFileSync}=await import('node:child_process');
 const ff=(args:string[])=>execFileSync('ffmpeg',['-v','error',...args],{timeout:30000});
 const root=await mkdtemp(join(tmpdir(),'ivs-brand-s06-'));
 try{
  ff(['-f','lavfi','-i','color=blue:s=320x180:r=30:d=1','-c:v','libx264','-threads','2',join(root,'clip.mp4')]);
  ff(['-f','lavfi','-i','color=red:s=64x64','-frames:v','1','-threads','1',join(root,'logo.png')]);
  const m={version:1,id:'brand',optionalNarration:true,languages:['fr'],publicationApproved:false,privacyReviewed:true,scenes:[{id:'one',kind:'clip',video:'clip.mp4',audio:{fr:null,en:null},narration:{fr:'',en:''},subtitles:{fr:'',en:''},brand:{name:'Démo générique',cta:'Découvrir',website:'example.test',primary:'#005599',secondary:'#ffffff',position:'top-right',chapters:true,logo:'logo.png'}}]};
  const r=await renderScenes({manifest:m,inputRoot:root,outputRoot:root,format:'9:16',approve:()=>true});
  const file=join(r.dir,r.languages.fr.file);
  const pixel=(x:number,y:number)=>ff(['-i',file,'-frames:v','1','-vf','crop=2:2:'+x+':'+y+',format=rgb24','-an','-f','rawvideo','-threads','1','pipe:1']);
  const logo=pixel(1030,36);assert.ok(logo[0]>180&&logo[1]<70&&logo[2]<70);
  const app=pixel(540,960);assert.ok(app[2]>180&&app[0]<70);
  const oldLogo=pixel(1030,120);assert.ok(!(oldLogo[0]>180&&oldLogo[1]<70&&oldLogo[2]<70),'no red logo outside the top bar');
  assert.equal(r.languages.fr.frames,30);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('spoken blocks produce separate subtitle cues and respect bounded input',async()=>{
 const {validSpokenText}=await import('../src/core/spoken-text.mjs');
 const p=planScene(2,3,30);
 assert.deepEqual(sceneCues('Premier bloc.\r\n\r\nSecond bloc.',p).map(c=>c.text),['Premier bloc.','Second bloc.']);
 assert.equal(sceneCues('Premier bloc.\nSecond bloc.',p).at(-1)?.end,4000);
 for(const bad of ['a\rb','a\tb','a\u0085b','<b>','a'.repeat(43),Array(9).fill('a').join('\n')])assert.equal(validSpokenText(bad),false);
});

test('real private export preserves multiple spoken blocks and extends to measured voice',{timeout:60000},async()=>{
 const {mkdtemp,readFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {execFileSync}=await import('node:child_process');
 const ff=(args:string[])=>execFileSync('ffmpeg',['-v','error',...args],{timeout:30000});
 const root=await mkdtemp(join(tmpdir(),'ivs-blocks-'));
 try{
  ff(['-f','lavfi','-i','color=blue:s=320x180:r=30:d=1','-c:v','libx264','-threads','2',join(root,'clip.mp4')]);
  ff(['-f','lavfi','-i','sine=frequency=440:sample_rate=24000','-t','2','-c:a','pcm_s16le',join(root,'fr.wav')]);
  const spoken='Premier bloc.\nSecond bloc.';
  const m={version:1,id:'blocks',publicationApproved:false,privacyReviewed:true,optionalNarration:true,languages:['fr'],scenes:[{id:'one',kind:'clip',video:'clip.mp4',audio:{fr:'fr.wav',en:null},narration:{fr:spoken,en:''},subtitles:{fr:spoken,en:''}}]};
  const result=await renderScenes({manifest:m,inputRoot:root,outputRoot:root,approve:()=>true});
  const l=result.languages.fr;assert.equal(l.frames,72);assert.equal(l.cueCount,2);assert.equal(l.quality.subtitleRoundTrip,'matched');
  const srt=await readFile(join(result.dir,l.srt),'utf8');assert.match(srt,/Premier bloc\./);assert.match(srt,/Second bloc\./);assert.match(srt,/00:00:02,000/);
 }finally{await rm(root,{recursive:true,force:true});}
});
