import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
const exec=promisify(execFile), opts={windowsHide:true,timeout:600000,maxBuffer:8*1024*1024};
const ids=['intro','navigation','form','review','outro'];
const load=async p=>JSON.parse((await readFile(p,'utf8')).replace(/^\uFEFF/,''));
const near=(a,b,t=.05)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
export function plan(m,f,lang){
 if(!['fr','en'].includes(lang)||m?.version!==1||f?.version!==1||m.id!=='VID-013'||f.id!==m.id||m.mode!=='dry-run'||f.mode!==m.mode||m.status!=='montage-complete'||f.status!=='finalization-complete'||m.publicationApproved!==false||f.publicationApproved!==false)throw Error('Rapports incompatibles');
 const l=m.languages?.[lang],q=f.languages?.[lang],base=`VID-013-${lang.toUpperCase()}`;
 if(l?.file!==base+'.mp4'||q?.file!==l.file||q.srt!==base+'.srt'||q.loudnessWithinTolerance!==true||l.scenes?.length!==5||!near(l.durationSeconds,q.durationSeconds))throw Error('Version incompatible');
 let frames=0;const zoom=[];
 for(const [i,s] of l.scenes.entries()){
  if(s.id!==ids[i]||s.startFrame!==frames||!Number.isSafeInteger(s.frames)||s.frames<1||s.frames>9000||!near(s.duration,s.frames/30,1e-6)||!Number.isFinite(s.sourceDuration)||s.sourceDuration<0||s.sourceDuration>s.duration+.04||!Number.isFinite(s.audioDuration)||s.audioDuration<=0||s.audioDuration>s.duration)throw Error('Scène invalide');
  if(['navigation','review'].includes(s.id)&&s.sourceDuration>0){const start=frames+Math.ceil(s.sourceDuration*30),end=frames+s.frames-1;if(end-start>=30)zoom.push({id:s.id,start,end});}
  frames+=s.frames;
 }
 if(!near(frames/30,l.durationSeconds))throw Error('Durée invalide');
 return {file:l.file,srt:q.srt,frames,zoom,fadeFrames:Math.min(12,l.scenes[0].frames-1,l.scenes[4].frames-1)};
}
export function filter(p){const z='1'+p.zoom.map(({start,end})=>`+if(between(on,${start},${end}),0.025*pow(sin(PI*(on-${start})/${end-start}),2),0)`).join('');return `zoompan=z='${z}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=1920x1080:fps=30,fade=in:s=0:n=${p.fadeFrames},fade=out:s=${p.frames-1-p.fadeFrames}:n=${p.fadeFrames},format=yuv420p`;}
async function probe(p){return JSON.parse((await exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',p],opts)).stdout);}
export function validateMedia(p,expected){const v=p.streams.filter(x=>x.codec_type==='video'),a=p.streams.filter(x=>x.codec_type==='audio'),s=p.streams.filter(x=>x.codec_type==='subtitle');if(v.length!==1||a.length!==1||s.length!==1||v[0].codec_name!=='h264'||v[0].width!==1920||v[0].height!==1080||v[0].avg_frame_rate!=='30/1'||Number(v[0].nb_frames)!==expected.frames||a[0].codec_name!=='aac'||s[0].codec_name!=='mov_text'||!near(Number(p.format.duration),expected.frames/30,.1))throw Error('Flux ou durée non conformes');return {frames:expected.frames,durationSeconds:Number(p.format.duration),audioCodec:a[0].codec_name,subtitleCodec:s[0].codec_name};}
async function hash(p,map){return (await exec('ffmpeg',['-nostdin','-v','error','-i',p,'-map',map,'-c','copy','-f','hash','-hash','sha256','-'],opts)).stdout.trim();}
export async function polish(finalDir,montageDir,root='output/pedagora/polished'){
 const f=await load(join(finalDir,'report.json')),m=await load(join(montageDir,'report.json')),plans=Object.fromEntries(['fr','en'].map(l=>[l,plan(m,f,l)]));
 const dir=resolve(root,randomUUID());await mkdir(dir,{recursive:true});const report={version:1,id:m.id,mode:m.mode,status:'polish-complete',publicationApproved:false,interfaceLanguage:f.interfaceLanguage,subtitleAlignment:f.subtitleAlignment,languages:{}};
 try{for(const lang of ['fr','en']){const p=plans[lang],src=resolve(finalDir,p.file),out=join(dir,p.file);validateMedia(await probe(src),p);await copyFile(join(finalDir,p.srt),join(dir,p.srt));
 await exec('ffmpeg',['-nostdin','-n','-v','error','-i',src,'-map','0:v:0','-map','0:a:0','-map','0:s:0','-vf',filter(p),'-c:v','libx264','-preset','fast','-crf','18','-threads','4','-c:a','copy','-c:s','copy','-movflags','+faststart',out],opts);
 const media=validateMedia(await probe(out),p);for(const stream of ['0:a:0','0:s:0'])if(await hash(src,stream)!==await hash(out,stream))throw Error('Flux modifié : '+stream);
 await exec('ffmpeg',['-nostdin','-v','error','-xerror','-i',out,'-map','0:v:0','-map','0:a:0','-f','null','-'],opts);
 report.languages[lang]={file:p.file,srt:p.srt,...media,zoom:p.zoom,fadeFrames:p.fadeFrames,audioAndSubtitlePayloadUnchanged:true};}
 await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});return dir;}catch(e){await writeFile(join(dir,'diagnostic.json'),JSON.stringify({status:'failed',publicationApproved:false,error:e.message},null,2));throw e;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{if(process.argv.length!==4)throw Error('Usage: node src/video/polish.mjs <dossier finalized> <dossier montages>');console.log(await polish(process.argv[2],process.argv[3]));}catch(e){console.error(e.message);process.exitCode=1;}}
