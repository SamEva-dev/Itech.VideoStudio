// Offline post-production, independent of application or scenario ID.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,mkdir,copyFile,realpath,stat,access} from 'node:fs/promises';
import {resolve,join,dirname,relative,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {loadProfile,validateProfile} from '../branding/profile.mjs';
import {measurement,normalizedFilter} from '../video/finalize.mjs';
const exec=promisify(execFile),opts={windowsHide:true,timeout:600000,maxBuffer:4*1024*1024};
const formats={'16:9':[1920,1080],'9:16':[1080,1920],'1:1':[1080,1080]};
const fail=()=>{throw Error('BRAND_INPUT_INVALID')};
const slug=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9-]{0,63}$/.test(x);
const load=async p=>JSON.parse((await readFile(p,'utf8')).replace(/^\uFEFF/,''));
export function brandPlan(report,profile,format){
 validateProfile(profile);if(!Object.hasOwn(formats,format)||report?.status!=='generic-render-complete'||report.publicationApproved!==false||!slug(report.id))fail();
 const [width,height]=formats[format],languages={};
 for(const lang of ['fr','en']){const l=report.languages?.[lang],base=`${report.id}-${lang.toUpperCase()}`;if(l?.file!==base+'.mp4'||l.srt!==base+'.srt'||!Array.isArray(l.scenes)||l.scenes.length<1||l.scenes.length>50)fail();let frame=0;const ids=new Set();for(const s of l.scenes){if(!slug(s.id)||ids.has(s.id)||s.startFrame!==frame||!Number.isSafeInteger(s.frames)||s.frames<1||s.frames>9000)fail();ids.add(s.id);frame+=s.frames;}if(frame!==l.frames||!Number.isFinite(l.durationSeconds)||Math.abs(l.durationSeconds-frame/30)>.15)fail();languages[lang]={file:l.file,srt:l.srt,frames:frame,chapters:l.scenes.map(s=>({id:s.id,start:s.startFrame/30,end:(s.startFrame+s.frames)/30}))};}
 if(languages.fr.chapters.map(x=>x.id).join(',')!==languages.en.chapters.map(x=>x.id).join(','))fail();return {width,height,languages};
}
async function local(root,name){const p=await realpath(join(root,name)),r=relative(root,p);if(!r||r.startsWith('..')||isAbsolute(r)||!(await stat(p)).isFile())fail();return p;}
const probe=async p=>JSON.parse((await exec('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_streams','-show_format','-of','json',p],opts)).stdout);
const measure=async p=>measurement((await exec('ffmpeg',['-nostdin','-hide_banner','-protocol_whitelist','file,pipe','-i',p,'-vn','-sn','-af','loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json','-f','null','-'],opts)).stderr);
export async function renderBrand({inputDir,profileFile,format='16:9',outputRoot='output/core/branded-renders',approve}={}){
 const root=await realpath(inputDir),report=await load(join(root,'report.json')),profile=await loadProfile(profileFile),plan=brandPlan(report,profile,format);if(typeof approve!=='function'||await approve('reviewed-brand-and-media')!==true)throw Error('BRAND_REVIEW_REQUIRED');
 const dir=resolve(outputRoot,randomUUID());await mkdir(dir,{recursive:true});const result={version:1,id:report.id,brandId:profile.id,status:'generic-brand-complete',format,publicationApproved:false,interfaceLanguage:report.interfaceLanguage,subtitleAlignment:report.subtitleAlignment,languages:{}};
 try{let font;for(const p of [process.env.VIDEOSTUDIO_FONT,process.env.WINDIR&&join(process.env.WINDIR,'Fonts','arial.ttf'),'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].filter(Boolean)){try{await access(p);font=p;break;}catch{}}if(!font)throw Error('FONT_REQUIRED');await copyFile(font,join(dir,'font.ttf'));await writeFile(join(dir,'brand.txt'),profile.name);
 const logo=profile.logo&&await local(await realpath(dirname(resolve(profileFile))),profile.logo);if(logo)await copyFile(logo,join(dir,'logo.png'));
 const {width:w,height:h}=plan,bg='0x'+profile.palette.background.slice(1),fg='0x'+profile.palette.foreground.slice(1),accent='0x'+profile.palette.accent.slice(1),bar=100,inner=h-bar*2;
 for(const lang of ['fr','en']){const l=plan.languages[lang],source=await local(root,l.file),srt=await local(root,l.srt),q=await probe(source),v=q.streams.find(x=>x.codec_type==='video'),a=q.streams.find(x=>x.codec_type==='audio'),s=q.streams.find(x=>x.codec_type==='subtitle');if(v?.codec_name!=='h264'||v.width!==1920||v.height!==1080||v.avg_frame_rate!=='30/1'||Number(v.nb_frames)!==l.frames||a?.codec_name!=='aac'||s?.codec_name!=='mov_text'||q.streams.length!==3)fail();
 const before=await measure(source),duration=l.frames/30;
 await writeFile(join(dir,`${lang}-tag.txt`),profile.copy[lang].tagline);await writeFile(join(dir,`${lang}-outro.txt`),profile.copy[lang].outro);
 let vf=`scale=${w}:${inner}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=${bg},setsar=1,drawbox=x=0:y=96:w=iw:h=4:color=${accent}:t=fill,drawtext=fontfile=font.ttf:textfile=brand.txt:expansion=none:fontcolor=${fg}:fontsize=32:x=24:y=16,drawtext=fontfile=font.ttf:textfile=${lang}-tag.txt:expansion=none:fontcolor=${fg}:fontsize=20:x=24:y=57`;
 for(const [i,c] of l.chapters.entries()){const name=`${lang}-chapter-${i}.txt`;await writeFile(join(dir,name),`${profile.copy[lang].chapterLabel} ${i+1} — ${c.id}`);vf+=`,drawtext=fontfile=font.ttf:textfile=${name}:expansion=none:fontcolor=${fg}:fontsize=24:x=24:y=h-82:enable='gte(t,${c.start})*lt(t,${Math.min(c.end,c.start+3)})'`;}
 // The final message is an overlay, not a new scene; no subtitle offsets required.
 vf+=`,drawtext=fontfile=font.ttf:textfile=${lang}-outro.txt:expansion=none:fontcolor=${fg}:fontsize=20:x=24:y=h-40:enable='gte(t,${Math.max(0,duration-3)})'`;
 const f=Math.min(profile.animation.fadeSeconds,duration/4);if(f>0)vf+=`,fade=t=in:st=0:d=${f},fade=t=out:st=${duration-f}:d=${f}`;
 const args=['-nostdin','-n','-v','error','-filter_complex_threads','2','-protocol_whitelist','file,pipe','-i',source];
 if(logo&&profile.watermark.enabled){const pos=profile.watermark.position,x=pos.endsWith('left')?'24':'W-w-24',y=pos.startsWith('top')?'110':'H-h-110';args.push('-i','logo.png','-filter_complex',`[0:v]${vf}[base];[1:v]scale=120:80:force_original_aspect_ratio=decrease,format=rgba,colorchannelmixer=aa=${profile.watermark.opacity}[logo];[base][logo]overlay=${x}:${y}[v]`,'-map','[v]');}else args.push('-vf',vf,'-map','0:v:0');
 await copyFile(srt,join(dir,l.srt));args.push('-map','0:a:0','-map','0:s:0','-map_metadata','-1','-map_chapters','-1','-af',normalizedFilter(before)+`,aresample=48000,apad,atrim=duration=${duration}`,'-c:v','libx264','-threads','4','-preset','veryfast','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-c:s','copy','-movflags','+faststart',join(dir,l.file));await exec('ffmpeg',args,{...opts,cwd:dir});
 const out=join(dir,l.file),after=await measure(out),p=await probe(out),vv=p.streams.find(x=>x.codec_type==='video'),aa=p.streams.find(x=>x.codec_type==='audio'),ss=p.streams.find(x=>x.codec_type==='subtitle');if(vv?.codec_name!=='h264'||vv.width!==w||vv.height!==h||Number(vv.nb_frames)!==l.frames||vv.avg_frame_rate!=='30/1'||aa?.codec_name!=='aac'||ss?.codec_name!=='mov_text'||Math.abs(Number(p.format.duration)-duration)>.15)throw Error('BRAND_EXPORT_INVALID');const loudnessWithinTolerance=Math.abs(Number(after.input_i)+16)<=1&&Number(after.input_tp)<=-1;if(!loudnessWithinTolerance)result.status='review-required';result.languages[lang]={file:l.file,srt:l.srt,width:w,height:h,frames:l.frames,durationSeconds:Number(p.format.duration),chapters:l.chapters.length,beforeLUFS:Number(before.input_i),afterLUFS:Number(after.input_i),afterTruePeak:Number(after.input_tp),loudnessWithinTolerance};}
 await writeFile(join(dir,'report.json'),JSON.stringify(result,null,2),{flag:'wx'});return {dir,...result};}catch{await writeFile(join(dir,'diagnostic.json'),JSON.stringify({status:'failed',publicationApproved:false}));throw Error('GENERIC_BRAND_FAILED');}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{if(process.argv.length!==6||process.argv[5]!=='--reviewed-brand-and-media')fail();console.log(JSON.stringify(await renderBrand({inputDir:process.argv[2],profileFile:process.argv[3],format:process.argv[4],approve:()=>true}),null,2));}catch(e){console.error(e.message);process.exitCode=1;}}
