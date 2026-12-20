import {validSpokenText,subtitleGroups} from './spoken-text.mjs';
// Generic offline renderer. Inputs must be reviewed, local, and free of secrets.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,readFile,writeFile,realpath,stat,copyFile,access} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {validCue,focusFilter} from './functional-focus.mjs';
import {formatSrt} from '../video/finalize.mjs';
const exec=promisify(execFile), opts={windowsHide:true,timeout:600000,maxBuffer:4*1024*1024};
const langs=['fr','en'];
const formats={'16:9':[1920,1080],'9:16':[1080,1920],'1:1':[1080,1080]};
const slug=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9-]{0,63}$/.test(x);
const textOk=validSpokenText;
const optionalText=x=>x===''||textOk(x);
const fileOk=(x,ext)=>typeof x==='string'&&x.split('/').every(s=>/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)?$/.test(s))&&x.endsWith(ext);
const fail=()=>{throw Error('GENERIC_SCENE_INPUT_INVALID');};
// Keep branding entirely in reserved bars; choose readable foreground based on
// relative luminance and wrap without dropping customer-provided text.
export function brandBarLayout(b,width,hasLogo,lang,index){
 const left=b.position.endsWith('left'),top=b.position.startsWith('top');
 const light=b.secondary.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 const luminance=light[0]*.2126+light[1]*.7152+light[2]*.0722,color=luminance>.179?'black':'white';
 const area=header=>{
  const reserve=hasLogo&&header===top?144:0;
  return {x:16+(left?reserve:0),available:width-32-reserve};
 };
 const fit=(value,header,maxFont,maxLines)=>{
  const {x,available}=area(header),chars=Array.from(value);
  let font=maxFont,capacity;
  do{capacity=Math.max(1,Math.floor(available/(font*1.25)));if(Math.ceil(chars.length/capacity)<=maxLines)break;font--;}while(font>8);
  const lines=[];while(chars.length){let n=Math.min(capacity,chars.length);if(n<chars.length){const space=chars.slice(0,n).lastIndexOf(' ');if(space>n/2)n=space+1;}lines.push(chars.splice(0,n).join('').trimEnd());}
  // Hard-wrap if word wrapping would overflow the bar.
  const text=lines.length<=maxLines?lines.join('\n'):Array.from(value).reduce((a,c,i)=>a+(i&&i%capacity===0?'\n':'')+c,'');
  return {x,font,text};
 };
 return {color,head:fit(b.name+(b.chapters?' — '+(lang==='fr'?'Étape':'Step')+' '+(index+1):''),true,25,2),foot:fit([b.cta,b.website].filter(Boolean).join(' · '),false,18,3)};
}
const brandText=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
export function validateSceneBrand(b){
 if(!b||!brandText(b.name,60)||!b.name.trim()||!brandText(b.cta,100)||!brandText(b.website,100)||![b.primary,b.secondary].every(x=>typeof x==='string'&&/^#[a-f0-9]{6}$/i.test(x))||!['top-left','top-right','bottom-left','bottom-right'].includes(b.position)||typeof b.chapters!=='boolean'||(b.logo!==null&&!fileOk(b.logo,'.png')&&!fileOk(b.logo,'.jpg')))fail();return b;
}
export function validateHighlight(h){if(!h||!['x','y','width','height'].every(k=>Number.isInteger(h[k]))||h.x<0||h.y<0||h.width<1||h.height<1||h.x+h.width>100||h.y+h.height>100)fail();return h;}
export function validateManifest(m){
 if(m?.languages!==undefined&&(!m.optionalNarration||!Array.isArray(m.languages)||m.languages.length<1||m.languages.length>2||new Set(m.languages).size!==m.languages.length||!m.languages.every(l=>langs.includes(l))))fail();
 if(m?.version!==1||(m.optionalNarration!==undefined&&m.optionalNarration!==true)||!slug(m.id)||m.publicationApproved!==false||m.privacyReviewed!==true||!Array.isArray(m.scenes)||m.scenes.length<1||m.scenes.length>50)fail();
 for(const k of ['intro','outro','music'])if(m[k]!==undefined&&!fileOk(m[k],k==='music'?'.wav':'.mp4'))fail();
 const seen=new Set();for(const s of m.scenes){if(!slug(s.id)||seen.has(s.id)||!['clip','card'].includes(s.kind)|| (s.kind==='clip'?!fileOk(s.video,'.mp4'):s.video!==null))fail();if(s.duration!==undefined&&(!Number.isInteger(s.duration)||s.duration<1||s.duration>300)||s.zoom!==undefined&&(!Number.isInteger(s.zoom)||s.zoom<100||s.zoom>200)||s.transition!==undefined&&!['cut','fade'].includes(s.transition)||s.subtitles!==undefined&&!langs.every(l=>(m.optionalNarration?optionalText:textOk)(s.subtitles?.[l])))fail();if(m.optionalNarration&&s.subtitles===undefined)fail();if(s.brand!==undefined)validateSceneBrand(s.brand);if(s.highlight!==undefined)validateHighlight(s.highlight);if(s.focus!==undefined&&(!m.optionalNarration||s.kind!=='clip'||s.highlight!==undefined||(s.zoom??100)!==100||!validCue(s.focus,s.duration)))fail();seen.add(s.id);for(const l of langs){if(!(m.optionalNarration&&s.audio?.[l]===null)&&!fileOk(s.audio?.[l],'.wav')||!(m.optionalNarration?optionalText:textOk)(s.narration?.[l]))fail();if(s.kind==='card'&&(!textOk(s.title?.[l])||s.title[l].length>70||/[\r\n]/.test(s.title[l])))fail();}}return m;
}
export function planScene(videoSeconds,audioSeconds,startFrame=0){if(!Number.isFinite(videoSeconds)||videoSeconds<0||videoSeconds>300||!Number.isFinite(audioSeconds)||audioSeconds<=0||audioSeconds>299||!Number.isSafeInteger(startFrame)||startFrame<0)fail();const frames=Math.ceil(Math.max(videoSeconds,audioSeconds+.4)*30-1e-8);return {startFrame,frames,duration:frames/30,audioSeconds,videoSeconds};}
function planVisual(videoSeconds, startFrame=0){
 if(!Number.isFinite(videoSeconds)||videoSeconds<=0||videoSeconds>300||!Number.isSafeInteger(startFrame)||startFrame<0)fail();
 const frames=Math.ceil(videoSeconds*30-1e-8);return {startFrame,frames,duration:frames/30,videoSeconds,audioSeconds:0};
}
export function sceneCues(text,p){if(!textOk(text))fail();const groups=subtitleGroups(text);const start=Math.round(p.startFrame*1000/30),end=Math.floor(start+p.audioSeconds*1000),weight=groups.reduce((n,g)=>n+g.length,0);let used=0,prev=start;return groups.map(g=>{used+=g.length;const next=start+Math.round((end-start)*used/weight);if(next<=prev)fail();const c={start:prev,end:next,text:g};prev=next;return c;});}
// Conservative constant gain: preserve timing and dynamics, do not amplify silence,
 // noise floors or unmeasurable short takes. Headroom is measured before AAC encoding.
 export function narrationGain(measured){
  if(!measured||typeof measured.input_i!=='string'||typeof measured.input_tp!=='string')throw Error('GENERIC_AUDIO_MEASUREMENT_INVALID');
  const loudness=Number(measured.input_i),peak=Number(measured.input_tp);
  if(measured.input_tp==='-inf'&&measured.input_i==='-inf')return {gainDb:0,integratedLUFS:null,truePeakDb:null,reason:'unmeasurable'};
  if(measured.input_i==='-inf'&&measured.input_tp.trim()&&Number.isFinite(peak))return {gainDb:Math.min(0,Math.floor((-2-peak)*100)/100),integratedLUFS:null,truePeakDb:peak,reason:'unmeasurable'};
  if(!measured.input_i.trim()||!measured.input_tp.trim()||!Number.isFinite(loudness)||!Number.isFinite(peak))throw Error('GENERIC_AUDIO_MEASUREMENT_INVALID');
  const gain=Math.min(12,-2-peak,loudness< -45?0:-16-loudness);
  return {gainDb:Math.floor(gain*100)/100,integratedLUFS:loudness,truePeakDb:peak,reason:loudness< -45?'quiet-preserved':'levelled'};
 }
 async function measureNarration(path,runOpts){
  const {stderr}=await exec('ffmpeg',['-nostdin','-hide_banner','-protocol_whitelist','file,pipe','-i',path,'-vn','-sn','-af','loudnorm=I=-16:TP=-2:LRA=11:print_format=json','-f','null','-'],runOpts);
  const raw=stderr.match(/\{\s*"input_i"[\s\S]*?\}/g)?.at(-1);
  if(!raw)throw Error('GENERIC_AUDIO_MEASUREMENT_INVALID');
  return narrationGain(JSON.parse(raw));
 }
 const near=(value,expected,tolerance)=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))&&Math.abs(Number(value)-expected)<=tolerance;
 export function validateExportProbe(q,{width,height,frames,language,hasCues}){
  const streams=q?.streams??[],v=streams.find(x=>x.codec_type==='video'),a=streams.find(x=>x.codec_type==='audio'),s=streams.find(x=>x.codec_type==='subtitle');
  const tag=language==='fr'?'fra':'eng',duration=frames/30;
  if(streams.length!==(hasCues?3:2)||!q?.format?.format_name?.split(',').includes('mp4')||v?.codec_name!=='h264'||v.pix_fmt!=='yuv420p'||v.width!==width||v.height!==height||v.sample_aspect_ratio!=='1:1'||v.avg_frame_rate!=='30/1'||Number(v.nb_frames)!==frames||!near(v.start_time,0,.04)||!near(v.duration,duration,.04)||a?.codec_name!=='aac'||Number(a.sample_rate)!==48000||a.channels!==1||a.tags?.language!==tag||!near(a.start_time,0,.04)||!near(a.duration,duration,.08)||(hasCues?(s?.codec_name!=='mov_text'||s.tags?.language!==tag):!!s)||!near(q.format.duration,duration,.15))throw Error('GENERIC_EXPORT_INVALID');
  return true;
 }
 // Extract the embedded subtitle track and compare it with the requested text/timing.
 // FFmpeg can use CRLF on Windows; only normalize line endings and terminal whitespace.
 export function validateEmbeddedSubtitles(extracted,cues){
  const normalized=s=>s.replace(/\r\n/g,'\n').trimEnd();
  if(normalized(extracted)!==normalized(formatSrt(cues)))throw Error('GENERIC_SUBTITLE_MISMATCH');
  return true;
 }
 async function probe(p,options=opts){return JSON.parse((await exec('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_streams','-show_format','-of','json',p],options)).stdout);}
async function local(root,name){const p=await realpath(join(root,name)),r=relative(root,p);if(!r||r.startsWith('..')||isAbsolute(r)||!(await stat(p)).isFile())fail();return p;}
export async function renderScenes({manifest,inputRoot,outputRoot='output/core/generic-renders',approve,format='16:9',signal,progress=()=>{}}={}){
 if(!Object.hasOwn(formats,format))fail();const [width,height]=formats[format],runOpts={...opts,signal};signal?.throwIfAborted();
 const m=validateManifest(structuredClone(manifest));if(typeof approve!=='function'||await approve('reviewed-local-media')!==true)throw Error('MEDIA_REVIEW_REQUIRED');
 const selected=m.languages??langs;const root=await realpath(inputRoot),inputs=[],voiceLevels=new Map();for(const s of m.scenes){const v=s.kind==='clip'?await local(root,s.video):null;let vd=0;if(v){const p=await probe(v,runOpts),stream=p.streams.find(x=>x.codec_type==='video');if(!p.format?.format_name?.split(',').includes('mp4')||!stream||p.streams.some(x=>x.codec_type==='audio')||s.focus&&(stream.width!==1920||stream.height!==1080||stream.avg_frame_rate!=='30/1'))fail();vd=Number(p.format.duration);if(!(vd>0&&vd<=300)||s.focus&&s.focus.startSeconds+s.focus.durationSeconds>vd+.04)fail();}const audio={};for(const l of selected){if(m.optionalNarration&&s.audio[l]===null){audio[l]=null;planVisual(s.duration??vd);continue;}const path=await local(root,s.audio[l]),p=await probe(path,runOpts),a=p.streams.find(x=>x.codec_type==='audio');if(p.format?.format_name!=='wav'||a?.codec_name!=='pcm_s16le'||a.channels!==1||Number(a.sample_rate)!==24000||p.streams.length!==1)fail();audio[l]={path,duration:Number(p.format.duration)};planScene(s.duration??vd,audio[l].duration);if(!voiceLevels.has(path))voiceLevels.set(path,await measureNarration(path,runOpts));audio[l].level=voiceLevels.get(path);}let logo=null;if(s.brand?.logo){logo=await local(root,s.brand.logo);const q=await probe(logo,runOpts),image=q.streams[0];if(q.streams.length!==1||!['png','mjpeg'].includes(image?.codec_name)||!image.width||!image.height||image.width>4096||image.height>4096)fail();}inputs.push({s,v,vd,audio,logo});}
 const bumpers={};for(const kind of ['intro','outro'])if(m[kind]){const path=await local(root,m[kind]),q=await probe(path,runOpts),v=q.streams.find(x=>x.codec_type==='video'),d=Number(q.format?.duration);if(!q.format?.format_name?.split(',').includes('mp4')||!v||!Number.isFinite(d)||d<.1||d>30||v.width>4096||v.height>4096)fail();bumpers[kind]={path,frames:Math.ceil(d*30-1e-8)};}
 let music=null;if(m.music){music=await local(root,m.music);const q=await probe(music,runOpts),a=q.streams[0],d=Number(q.format?.duration);if(q.format?.format_name!=='wav'||q.streams.length!==1||a?.codec_type!=='audio'||!['pcm_s16le','pcm_s24le','pcm_s32le','pcm_f32le'].includes(a.codec_name)||![1,2].includes(a.channels)||!Number.isFinite(d)||d<.25||d>600||Number(a.sample_rate)<8000||Number(a.sample_rate)>96000)fail();}
 const dir=resolve(outputRoot,randomUUID());await mkdir(dir,{recursive:true});const report={version:1,id:m.id,status:'generic-render-complete',publicationApproved:false,interfaceLanguage:'not-verified',subtitleAlignment:'estimated-scene-timing',format,languages:{}};
 const videoEncodes=new Map();
 try{if(m.scenes.some(s=>s.kind==='card'||s.brand)){let font;for(const p of [process.env.VIDEOSTUDIO_FONT,process.env.WINDIR&&join(process.env.WINDIR,'Fonts','arial.ttf'),'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].filter(Boolean)){try{await access(p);font=p;break;}catch{}}if(!font)throw Error('FONT_REQUIRED');await copyFile(font,join(dir,'font.ttf'));}for(const l of selected){let frame=0;const plans=[],cues=[],clips=[],voices=[],durations=[];
 const bumper=async kind=>{const b=bumpers[kind];if(!b)return;const name=`${l}-${kind}.mp4`,voice=`${l}-${kind}.wav`,duration=b.frames/30;
 await exec('ffmpeg',['-nostdin','-n','-v','error','-filter_threads','2','-protocol_whitelist','file,pipe','-i',b.path,'-map','0:v:0','-an','-vf',`scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,tpad=stop_mode=clone:stop_duration=${duration},trim=end_frame=${b.frames},setpts=PTS-STARTPTS`,'-frames:v',String(b.frames),'-map_metadata','-1','-map_chapters','-1','-c:v','libx264','-threads','4','-preset','veryfast','-pix_fmt','yuv420p','-video_track_timescale','90000',join(dir,name)],runOpts);
 await exec('ffmpeg',['-nostdin','-n','-v','error','-f','lavfi','-i','anullsrc=r=48000:cl=mono','-af',`atrim=end_sample=${b.frames*1600}`,'-c:a','pcm_s16le',join(dir,voice)],runOpts);
 clips.push(name);voices.push(voice);durations.push(duration);frame+=b.frames;};
 await bumper('intro');for(const [i,{s,v,vd,audio,logo}] of inputs.entries()){signal?.throwIfAborted();const p=audio[l]?planScene(s.duration??vd,audio[l].duration,frame):planVisual(s.duration??vd,frame);frame+=p.frames;plans.push({id:s.id,...p,narrationLevel:audio[l]?.level??null});const subtitle=s.subtitles?.[l]??s.narration[l];if(subtitle)cues.push(...sceneCues(subtitle,audio[l]?p:{...p,audioSeconds:p.duration}));const reusable=v&&!s.brand?i+':'+p.frames:null;
 const prior=reusable!==null?videoEncodes.get(reusable):null;
 const name=prior??`${l}-${i}.mp4`,out=join(dir,name);
 if(!prior){const args=['-nostdin','-n','-v','error','-filter_threads','2'];let vf=`${s.focus?focusFilter(s.focus,s.duration)+',':''}scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30`;if(v)args.push('-protocol_whitelist','file,pipe','-i',v);else{args.push('-f','lavfi','-i',`color=c=0x122743:s=${width}x${height}:r=30`);const title=`${l}-${i}.txt`;await writeFile(join(dir,title),s.title[l]);vf+=`,drawtext=fontfile=font.ttf:textfile=${title}:expansion=none:fontcolor=white:fontsize=48:x=(w-tw)/2:y=(h-th)/2`;}
 if((s.zoom??100)>100){const cw=Math.floor(width*100/s.zoom/2)*2,ch=Math.floor(height*100/s.zoom/2)*2;vf+=`,crop=${cw}:${ch},scale=${width}:${height}`;}
 if(s.highlight){const h=s.highlight;vf+=`,drawbox=x=iw*${h.x}/100:y=ih*${h.y}/100:w=iw*${h.width}/100:h=ih*${h.height}/100:color=0xFFCC00:t=8`;}
 vf+=`,tpad=stop_mode=clone:stop_duration=${p.duration},trim=end_frame=${p.frames},setpts=PTS-STARTPTS`;if(s.transition==='fade'){const f=Math.min(.25,p.duration/4);vf+=`,fade=t=in:st=0:d=${f},fade=t=out:st=${p.duration-f}:d=${f}`;}if(s.brand){const b=s.brand,bg='0x'+b.secondary.slice(1),accent='0x'+b.primary.slice(1),prefix=`brand-${l}-${i}`;
 const layout=brandBarLayout(b,width,!!logo,l,i);
 await writeFile(join(dir,prefix+'-head.txt'),layout.head.text);await writeFile(join(dir,prefix+'-foot.txt'),layout.foot.text);
 // Reserve top/bottom margins instead of obscuring the captured UI.
 vf+=`,scale=${width}:${height-160}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${bg},drawbox=x=0:y=0:w=iw:h=80:color=${bg}:t=fill,drawbox=x=0:y=76:w=iw:h=4:color=${accent}:t=fill,drawbox=x=0:y=ih-80:w=iw:h=80:color=${bg}:t=fill,drawtext=fontfile=font.ttf:textfile=${prefix}-head.txt:expansion=none:fontcolor=${layout.color}:fontsize=${layout.head.font}:x=${layout.head.x}:y=(76-th)/2,drawtext=fontfile=font.ttf:textfile=${prefix}-foot.txt:expansion=none:fontcolor=${layout.color}:fontsize=${layout.foot.font}:x=${layout.foot.x}:y=h-80+(80-th)/2`;
 }
 if(logo){const pos=s.brand.position,x=pos.endsWith('left')?'16':'W-w-16',y=pos.startsWith('top')?'(76-h)/2':'H-80+(80-h)/2';args.push('-i',logo,'-filter_complex_threads','2','-filter_complex',`[0:v]${vf}[base];[1:v]scale=120:60:force_original_aspect_ratio=decrease[mark];[base][mark]overlay=${x}:${y}:eof_action=repeat[v]`,'-map','[v]');}else args.push('-map','0:v:0','-vf',vf);
 args.push('-an','-frames:v' ,String(p.frames),'-map_metadata','-1','-map_chapters','-1','-c:v','libx264','-threads','4','-preset','veryfast','-pix_fmt','yuv420p','-video_track_timescale','90000',out);await exec('ffmpeg',args,{...runOpts,cwd:dir});if(reusable!==null)videoEncodes.set(reusable,name);}
 const voice=`${l}-${i}.wav`;await exec('ffmpeg',['-nostdin','-n','-v','error',...(audio[l]?['-protocol_whitelist','file,pipe','-i',audio[l].path,'-map','0:a:0','-vn','-af',`aresample=48000,volume=${audio[l].level.gainDb}dB,apad,atrim=end_sample=${p.frames*1600}`]:['-f','lavfi','-i','anullsrc=r=48000:cl=mono','-af',`atrim=end_sample=${p.frames*1600}`]),'-ar','48000','-ac','1','-c:a','pcm_s16le',join(dir,voice)],runOpts);clips.push(name);voices.push(voice);durations.push(p.duration);await progress({language:l,completed:i+1,total:inputs.length});}
 await bumper('outro');
 const list=`${l}-concat.txt`,voiceList=`${l}-voice-concat.txt`,srt=`${m.id}-${l.toUpperCase()}.srt`,file=`${m.id}-${l.toUpperCase()}.mp4`;const concatList=names=>names.map((c,i)=>`file '${c}'\nduration ${durations[i].toFixed(9)}`).join('\n')+'\n';await writeFile(join(dir,list),concatList(clips));await writeFile(join(dir,voiceList),concatList(voices));const hasCues=cues.length>0;if(hasCues)await writeFile(join(dir,srt),formatSrt(cues));await exec('ffmpeg',['-nostdin','-n','-v','error','-f','concat','-safe','1','-i',join(dir,list),'-f','concat','-safe','1','-i',join(dir,voiceList),...(hasCues?['-i',join(dir,srt)]:[]),...(music?['-stream_loop','-1','-protocol_whitelist','file,pipe','-i',music,'-filter_complex_threads','1','-filter_complex',`[1:a]asplit=2[voice][key];[${hasCues?3:2}:a]aresample=48000,aformat=channel_layouts=mono,volume=0.20,atrim=end_sample=${frame*1600}[bed];[bed][key]sidechaincompress=threshold=0.015:ratio=8:attack=20:release=250[ducked];[voice][ducked]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.84:level=0:latency=1,atrim=end_sample=${frame*1600}[mixed]`]:[]),'-map','0:v:0','-map',music?'[mixed]':'1:a:0',...(hasCues?['-map','2:0']:[]),'-c:v','copy','-c:a','aac','-b:a','128k','-metadata:s:a:0',`language=${l==='fr'?'fra':'eng'}`,...(hasCues?['-c:s','mov_text','-metadata:s:s:0',`language=${l==='fr'?'fra':'eng'}`,'-disposition:s:0','0']:[]),'-map_metadata','-1','-map_chapters','-1','-movflags','+faststart',join(dir,file)],runOpts);const q=await probe(join(dir,file),runOpts);validateExportProbe(q,{width,height,frames:frame,language:l,hasCues});
 if(hasCues){const {stdout}=await exec('ffmpeg',['-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',join(dir,file),'-map','0:s:0','-f','srt','-'],runOpts);validateEmbeddedSubtitles(stdout,cues);}
 report.languages[l]={file,srt:hasCues?srt:null,frames:frame,durationSeconds:Number(q.format.duration),scenes:plans,cueCount:cues.length,introFrames:bumpers.intro?.frames??0,outroFrames:bumpers.outro?.frames??0,musicMixed:music!==null,quality:{technicalCheckPassed:true,subtitleRoundTrip:hasCues?'matched':'not-requested',narrationTargetLUFS:-16,narrationPeakHeadroomDb:-2,narrationMaxBoostDb:12}};}
 await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2));return {dir,...report};}catch(e){const code=['GENERIC_EXPORT_INVALID','GENERIC_SUBTITLE_MISMATCH','GENERIC_AUDIO_MEASUREMENT_INVALID'].includes(e?.message)?e.message:'GENERIC_RENDER_FAILED';await writeFile(join(dir,'diagnostic.json'),JSON.stringify({status:'failed',publicationApproved:false,code}));throw Error('GENERIC_RENDER_FAILED');}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{if(process.argv.length!==5||process.argv[4]!=='--reviewed-local-media')fail();const manifest=JSON.parse((await readFile(process.argv[2],'utf8')).replace(/^\uFEFF/,''));console.log(JSON.stringify(await renderScenes({manifest,inputRoot:process.argv[3],approve:()=>true}),null,2));}catch{console.error('GENERIC_RENDER_FAILED');process.exitCode=1;}}
