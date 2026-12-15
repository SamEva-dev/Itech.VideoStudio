import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,mkdir,writeFile,copyFile,rm,access} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
const exec=promisify(execFile), ids=['intro','navigation','form','review','outro'];
const opts={windowsHide:true,timeout:600000,maxBuffer:4*1024*1024};
const load=async p=>JSON.parse((await readFile(p,'utf8')).replace(/^\uFEFF/,''));
async function probe(p){const {stdout}=await exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',p],opts);return JSON.parse(stdout);}
const near=(a,b,t=.05)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
export function planMontage(cut,audio,lang){
 if(cut?.status!=='cut-complete'||cut.version!==1||audio?.version!==1||audio.id!=='VID-013'||audio.mode!=='dry-run'||!['fr','en'].includes(lang)||cut.publicationApproved!==false||audio.publicationApproved!==false||cut.alignment!==audio.timelineAlignment)throw Error('Rapports incompatibles');
 const c=cut.segments,a=audio.languages?.[lang]?.segments;
 if(!Array.isArray(c)||c.length!==3||!Array.isArray(a)||a.length!==5||c.some((s,i)=>s.id!==ids[i+1])||a.some((s,i)=>s.id!==ids[i]))throw Error('Ordre des scènes invalide');
 let cursor=0,frames=0;
 const result=a.map(s=>{const clip=c.find(x=>x.id===s.id), ad=s.media?.durationSeconds;
 if(s.file!==`${lang}/${s.id}.wav`||!Number.isFinite(ad)||ad<=0||ad>300||s.startMs!==cursor||!Number.isSafeInteger(s.endMs)||s.endMs<=cursor||s.endMs-cursor>300000||s.audioEndMs!==cursor+Math.ceil(ad*1000)||s.audioEndMs>s.endMs)throw Error('Plan audio invalide : '+s.id);
 const source=clip?.media?.durationSeconds??0;
 if(clip&&(clip.file!==`${s.id}.mp4`||!near(clip.start,s.source?.start,.001)||!near(clip.end,s.source?.end,.001)||source<=0||!near(source,clip.end-clip.start,.1)))throw Error('Clip incompatible : '+s.id);
 if(!clip&&s.source!==null)throw Error('Carton incompatible');
 const count=Math.ceil(Math.max((s.endMs-cursor)/1000,ad+.4,source)*30-1e-8);cursor=s.endMs;
 const out={id:s.id,frames:count,startFrame:frames,duration:count/30,audioDuration:ad,sourceDuration:source};frames+=count;return out;});
 if(cursor!==audio.languages[lang].durationMs)throw Error('Durée totale incohérente');return result;
}
async function fontFile(){for(const p of [process.env.VIDEOSTUDIO_FONT,process.env.WINDIR&&join(process.env.WINDIR,'Fonts','arial.ttf'),'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].filter(Boolean)){try{await access(p);return p;}catch{}}throw Error('Police introuvable : définir VIDEOSTUDIO_FONT vers un fichier TTF');}
export function renderArgs(plan,cutDir,audioDir,lang,output){
 const args=['-nostdin','-n','-v','error','-filter_complex_threads','2'];const filters=[];
 for(const [i,s] of plan.entries()){
 const vi=i*2, ai=vi+1, d=s.duration.toFixed(9);
 if(s.sourceDuration){args.push('-i',join(cutDir,`${s.id}.mp4`));filters.push(`[${vi}:v]fps=30,setsar=1,tpad=stop_mode=clone:stop_duration=${d},trim=end_frame=${s.frames},setpts=PTS-STARTPTS,format=yuv420p[v${i}]`);}
 else {args.push('-f','lavfi','-i',`color=c=0x122743:s=1920x1080:r=30:d=${d}`);filters.push(`[${vi}:v]drawtext=fontfile=font.ttf:text=PedagoraPilot:fontsize=76:fontcolor=white:x=(w-tw)/2:y=350,drawtext=fontfile=font.ttf:textfile=${lang}-${s.id}.txt:expansion=none:fontsize=50:fontcolor=white:x=(w-tw)/2:y=500,trim=end_frame=${s.frames},setsar=1,setpts=PTS-STARTPTS,format=yuv420p[v${i}]`);}
 args.push('-i',join(audioDir,lang,`${s.id}.wav`));filters.push(`[${ai}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=mono,apad,atrim=end_sample=${s.frames*1600},asetpts=PTS-STARTPTS[a${i}]`);
 }
 filters.push(plan.map((_,i)=>`[v${i}][a${i}]`).join('')+`concat=n=${plan.length}:v=1:a=1[v][a]`);
 return [...args,'-filter_complex',filters.join(';'),'-map','[v]','-map','[a]','-r','30','-c:v','libx264','-threads','4','-preset','veryfast','-crf','19','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart',output];
}
export async function montage(cutDir,audioDir,root='output/pedagora/montages'){
 cutDir=resolve(cutDir);audioDir=resolve(audioDir);const cut=await load(join(cutDir,'report.json')),audio=await load(join(audioDir,'report.json'));
 const plans=Object.fromEntries(['fr','en'].map(l=>[l,planMontage(cut,audio,l)]));
 for(const s of cut.segments){const p=await probe(join(cutDir,s.file)),v=p.streams.find(x=>x.codec_type==='video');if(v?.width!==1920||v.height!==1080||v.codec_name!=='h264'||v.avg_frame_rate!=='30/1'||p.streams.some(x=>x.codec_type==='audio')||!near(Number(p.format.duration),s.media.durationSeconds))throw Error('MP4 incompatible : '+s.id);}
 for(const lang of ['fr','en'])for(const s of plans[lang]){const p=await probe(join(audioDir,lang,s.id+'.wav')),a=p.streams.find(x=>x.codec_type==='audio');if(a?.codec_name!=='pcm_s16le'||a.channels!==1||Number(a.sample_rate)!==24000||!near(Number(p.format.duration),s.audioDuration,.01))throw Error('WAV incompatible : '+lang+'/'+s.id);}
 const dir=resolve(root,randomUUID());await mkdir(dir,{recursive:true});const work=join(dir,'work');await mkdir(work);const report={version:1,id:audio.id,status:'montage-complete',publicationApproved:false,interfaceLanguage:'not-verified-shared-capture',mode:audio.mode,languages:{}};
 try{await copyFile(await fontFile(),join(work,'font.ttf'));
 for(const lang of ['fr','en']){await writeFile(join(work,`${lang}-intro.txt`),lang==='fr'?'Préparer une promotion':'Prepare a training cohort');await writeFile(join(work,`${lang}-outro.txt`),lang==='fr'?'Démonstration sans enregistrement':'Demo without saving');const file=`VID-013-${lang.toUpperCase()}.mp4`,output=join(dir,file);await exec('ffmpeg',renderArgs(plans[lang],cutDir,audioDir,lang,output),{...opts,cwd:work});const p=await probe(output),v=p.streams.find(x=>x.codec_type==='video'),a=p.streams.find(x=>x.codec_type==='audio'),duration=plans[lang].reduce((x,s)=>x+s.duration,0);if(v?.width!==1920||v.height!==1080||v.codec_name!=='h264'||v.avg_frame_rate!=='30/1'||a?.codec_name!=='aac'||!near(Number(p.format.duration),duration,.1)||!near(Number(a.duration),duration,.1))throw Error('Export non conforme : '+lang);report.languages[lang]={file,durationSeconds:Number(p.format.duration),scenes:plans[lang],videoCodec:v.codec_name,audioCodec:a.codec_name};}
 await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});return dir;
 }catch(e){await writeFile(join(dir,'diagnostic.json'),JSON.stringify({status:'failed',publicationApproved:false,error:e.message},null,2));throw e;}finally{await rm(work,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{if(process.argv.length!==4)throw Error('Usage: node src/video/montage.mjs <dossier cuts> <dossier scene-audio>');console.log(await montage(process.argv[2],process.argv[3]));}catch(e){console.error(e.message);process.exitCode=1;}}
