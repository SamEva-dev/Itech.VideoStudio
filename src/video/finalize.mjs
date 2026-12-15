import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
const exec=promisify(execFile), opts={windowsHide:true,timeout:600000,maxBuffer:4*1024*1024}, ids=['intro','navigation','form','review','outro'];
const load=async p=>JSON.parse((await readFile(p,'utf8')).replace(/^\uFEFF/,''));
const near=(a,b,t=.05)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const stamp=ms=>`${String(Math.floor(ms/3600000)).padStart(2,'0')}:${String(Math.floor(ms/60000)%60).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')},${String(ms%1000).padStart(3,'0')}`;
export function subtitles(m,a,lang){
 if(m?.version!==1||a?.version!==1||m.id!=='VID-013'||a.id!==m.id||m.mode!=='dry-run'||a.mode!==m.mode||m.status!=='montage-complete'||m.publicationApproved!==false||a.publicationApproved!==false||!['fr','en'].includes(lang))throw Error('Rapports incompatibles');
 const l=m.languages?.[lang], s=l?.scenes, t=a.languages?.[lang]?.segments;
 if(l?.file!==`VID-013-${lang.toUpperCase()}.mp4`||s?.length!==5||t?.length!==5)throw Error('Scènes manquantes');
 let frame=0; const cues=[];
 for(let i=0;i<5;i++){const x=s[i],y=t[i];if(x.id!==ids[i]||y.id!==x.id||x.startFrame!==frame||!Number.isSafeInteger(x.frames)||x.frames<=0||x.frames>9000||!near(x.duration,x.frames/30,1e-6)||!near(x.audioDuration,y.media?.durationSeconds,.001)||x.audioDuration<=0||x.audioDuration>x.duration||typeof y.text!=='string'||!y.text.trim()||y.text.length>350||/[\r\n\x00<>]/.test(y.text))throw Error('Scène invalide : '+ids[i]);
 const words=y.text.trim().split(/\s+/), chunks=[];let line='';for(const w of words){if(w.length>42)throw Error('Mot trop long');if(line&&line.length+1+w.length>42){chunks.push(line);line=w;}else line+=(line?' ':'')+w;}if(line)chunks.push(line);
 const groups=[];for(let j=0;j<chunks.length;j+=2)groups.push(chunks.slice(j,j+2).join('\n'));
 const start=Math.round(frame*1000/30),end=Math.floor(start+x.audioDuration*1000),weight=groups.reduce((n,g)=>n+g.length,0);let used=0,prev=start;
 for(const g of groups){used+=g.length;const next= start+Math.round((end-start)*used/weight);if(next<=prev)throw Error('Sous-titre trop court');cues.push({start:prev,end:next,text:g});prev=next;}frame+=x.frames;
 }
 if(!near(l.durationSeconds,frame/30,.05))throw Error('Durée incohérente');return cues;
}
export function formatSrt(cues){return cues.map((c,i)=>`${i+1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join('\n');}
export function measurement(stderr){const raw=stderr.match(/\{\s*"input_i"[\s\S]*?\}/g)?.at(-1);if(!raw)throw Error('Mesure loudnorm absente');const d=JSON.parse(raw);for(const k of ['input_i','input_tp','input_lra','input_thresh','target_offset'])if(!Number.isFinite(Number(d[k])))throw Error('Mesure invalide : '+k);return d;}
const target='loudnorm=I=-16:TP=-1.5:LRA=11';
export function normalizedFilter(d){return `${target}:measured_I=${Number(d.input_i)}:measured_TP=${Number(d.input_tp)}:measured_LRA=${Number(d.input_lra)}:measured_thresh=${Number(d.input_thresh)}:offset=${Number(d.target_offset)}:linear=true:print_format=json`;}
async function probe(p){return JSON.parse((await exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',p],opts)).stdout);}
async function measure(p){return measurement((await exec('ffmpeg',['-nostdin','-hide_banner','-i',p,'-vn','-sn','-af',target+':print_format=json','-f','null','-'],opts)).stderr);}
export async function finalize(montageDir,audioDir,root='output/pedagora/finalized'){
 const m=await load(join(montageDir,'report.json')),a=await load(join(audioDir,'report.json'));const plans=Object.fromEntries(['fr','en'].map(l=>[l,subtitles(m,a,l)]));
 const dir=resolve(root,randomUUID());await mkdir(dir,{recursive:true});const report={version:1,id:m.id,mode:m.mode,status:'finalization-complete',publicationApproved:false,interfaceLanguage:m.interfaceLanguage,subtitleAlignment:'scene-frame-aligned-estimated-text-timing',targetLUFS:-16,targetTruePeak:-1.5,languages:{}};
 try{for(const lang of ['fr','en']){const l=m.languages[lang],source=resolve(montageDir,l.file),p=await probe(source),v=p.streams.find(x=>x.codec_type==='video'),au=p.streams.find(x=>x.codec_type==='audio');if(v?.codec_name!=='h264'||v.width!==1920||v.height!==1080||v.avg_frame_rate!=='30/1'||au?.codec_name!=='aac'||!near(Number(p.format.duration),l.durationSeconds,.1))throw Error('Source MP4 incompatible');
 const before=await measure(source),srt=`VID-013-${lang.toUpperCase()}.srt`,file=`VID-013-${lang.toUpperCase()}.mp4`,out=join(dir,file);await writeFile(join(dir,srt),formatSrt(plans[lang]),{flag:'wx'});
 await exec('ffmpeg',['-nostdin','-n','-v','error','-i',source,'-i',join(dir,srt),'-map','0:v:0','-map','0:a:0','-map','1:0','-c:v','copy','-af',normalizedFilter(before)+`,aresample=48000,apad,atrim=duration=${l.durationSeconds}`,'-c:a','aac','-b:a','192k','-c:s','mov_text','-metadata:s:s:0',`language=${lang==='fr'?'fra':'eng'}`,'-disposition:s:0','0','-movflags','+faststart',out],opts);
 const q=await probe(out),vv=q.streams.find(x=>x.codec_type==='video'),aa=q.streams.find(x=>x.codec_type==='audio'),ss=q.streams.find(x=>x.codec_type==='subtitle'),after=await measure(out);if(vv?.codec_name!=='h264'||vv.width!==1920||vv.height!==1080||vv.avg_frame_rate!=='30/1'||aa?.codec_name!=='aac'||ss?.codec_name!=='mov_text'||!near(Number(q.format.duration),l.durationSeconds,.1)||!near(Number(aa.duration),l.durationSeconds,.1))throw Error('Export non conforme');
 const pass=near(Number(after.input_i),-16,1)&&Number(after.input_tp)<=-1.0;report.languages[lang]={file,srt,durationSeconds:Number(q.format.duration),cueCount:plans[lang].length,beforeLUFS:Number(before.input_i),afterLUFS:Number(after.input_i),afterTruePeak:Number(after.input_tp),loudnessWithinTolerance:pass};if(!pass)report.status='review-required';}
 await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});return dir;}catch(e){await writeFile(join(dir,'diagnostic.json'),JSON.stringify({status:'failed',publicationApproved:false,error:e.message},null,2));throw e;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{if(process.argv.length!==4)throw Error('Usage: node src/video/finalize.mjs <dossier montages> <dossier scene-audio>');console.log(await finalize(process.argv[2],process.argv[3]));}catch(e){console.error(e.message);process.exitCode=1;}}
