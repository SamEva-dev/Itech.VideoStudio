import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,mkdir,copyFile,rm,access} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {loadProfile} from './profile.mjs';
import {validateMedia} from '../video/polish.mjs';
const exec=promisify(execFile),opts={windowsHide:true,timeout:600000,maxBuffer:16*1024*1024};
const load=async p=>JSON.parse((await readFile(p,'utf8')).replace(/^\uFEFF/,''));
const titles={fr:'Préparer une promotion',en:'Prepare a training cohort'};
const labels={fr:'TUTORIEL  /  DÉMONSTRATION',en:'TUTORIAL  /  DEMONSTRATION'};
const ids=['intro','navigation','form','review','outro'];
export function planIntro(m,p,lang){
 if(!['fr','en'].includes(lang)||m?.version!==1||p?.version!==1||m.id!=='VID-013'||p.id!==m.id||m.mode!=='dry-run'||p.mode!==m.mode||m.status!=='montage-complete'||p.status!=='polish-complete'||m.publicationApproved!==false||p.publicationApproved!==false)throw Error('Rapports incompatibles');
 const l=m.languages?.[lang],q=p.languages?.[lang],base=`VID-013-${lang.toUpperCase()}`;
 if(l?.file!==base+'.mp4'||q?.file!==l.file||q.srt!==base+'.srt'||q.audioAndSubtitlePayloadUnchanged!==true||l.scenes?.length!==5)throw Error('Version incompatible');
 let frames=0;for(const [i,s] of l.scenes.entries()){
  if(s.id!==ids[i]||s.startFrame!==frames||!Number.isSafeInteger(s.frames)||s.frames<1||s.frames>9000||!Number.isFinite(s.duration)||Math.abs(s.duration-s.frames/30)>1e-6)throw Error('Scène invalide');frames+=s.frames;
 }
 if(frames!==q.frames||!Number.isFinite(q.durationSeconds)||Math.abs(q.durationSeconds-frames/30)>.05||!Number.isFinite(l.durationSeconds)||Math.abs(l.durationSeconds-frames/30)>.05||l.scenes[0].frames<60)throw Error('Durée invalide');
 return {file:l.file,srt:q.srt,frames,introFrames:l.scenes[0].frames};
}
export function introFilter(p,profile,lang){
 if(!titles[lang]||!Number.isSafeInteger(p.introFrames)||p.introFrames<60)throw Error('Intro invalide');
 const c=k=>'0x'+profile.palette[k].slice(1),enable=`enable='lt(n,${p.introFrames})'`,speed=Math.max(.1,profile.animation.fadeSeconds),alpha=delay=>`clip((t-${delay})/${speed},0,1)`;
 const text=(file,size,color,x,y,delay)=>`drawtext=fontfile=font.ttf:textfile=${file}:expansion=none:fontsize=${size}:fontcolor=${color}:x=${x}:y=${y}:alpha='${alpha(delay)}':${enable}`;
 const filters=[`drawbox=x=0:y=0:w=iw:h=ih:color=${c('background')}:t=fill:${enable}`,`drawbox=x=0:y=0:w=18:h=ih:color=${c('accent')}:t=fill:${enable}`,`drawbox=x=860:y=650:w=200:h=5:color=${c('accent')}:t=fill:${enable}`,text('label.txt',30,c('accent'),'(w-tw)/2','230',.1),text('brand-left.txt',110,c('foreground'),'w/2-tw-8','350',.2),text('brand-right.txt',110,c('accent'),'w/2+8','350',.2),text('title.txt',64,c('foreground'),'(w-tw)/2','510',.6),text('tagline.txt',38,c('foreground'),'(w-tw)/2','720',.9)];
 const base=`[0:v]${filters.join(',')}[card]`;
 return profile.logo?`${base};[1:v]scale=120:120:force_original_aspect_ratio=decrease,format=rgba[logo];[card][logo]overlay=x=1790-overlay_w:y=65:eof_action=repeat:repeatlast=1:${enable},format=yuv420p[v]`:`${base};[card]format=yuv420p[v]`;
}
async function probe(p){return JSON.parse((await exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',p],opts)).stdout);}
async function signature(p,stream){return JSON.parse((await exec('ffprobe',['-v','error','-select_streams',stream,'-show_packets','-show_data_hash','sha256','-show_entries','packet=pts_time,dts_time,duration_time,data_hash','-of','json',p],opts)).stdout).packets;}
async function fontFile(){for(const p of [process.env.VIDEOSTUDIO_FONT,process.env.WINDIR&&join(process.env.WINDIR,'Fonts','arialbd.ttf'),'/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'].filter(Boolean)){try{await access(p);return resolve(p);}catch{}}throw Error('Police introuvable : définir VIDEOSTUDIO_FONT vers un TTF local');}
export async function brandIntro(polishedDir,montageDir,root='output/pedagora/branded-intro',profileFile='config/branding/pedagora.json'){
 const m=await load(join(montageDir,'report.json')),p=await load(join(polishedDir,'report.json')),profile=await loadProfile(profileFile,'pedagora');
 if(profile.name!=='PedagoraPilot')throw Error('Profil PedagoraPilot requis');
 const plans=Object.fromEntries(['fr','en'].map(l=>[l,planIntro(m,p,l)]));
 const dir=resolve(root,randomUUID()),work=join(dir,'work');await mkdir(work,{recursive:true});
 const report={version:1,id:m.id,mode:m.mode,status:'branded-intro-complete',publicationApproved:false,interfaceLanguage:p.interfaceLanguage,subtitleAlignment:p.subtitleAlignment,brand:profile.name,logoMode:profile.logo?'local-png':'text-wordmark',languages:{}};
 try{await copyFile(await fontFile(),join(work,'font.ttf'));for(const lang of ['fr','en']){
 const q=plans[lang],src=resolve(polishedDir,q.file),out=join(dir,q.file);validateMedia(await probe(src),q);
 for(const [name,value] of Object.entries({label:labels[lang],'brand-left':'Pedagora','brand-right':'Pilot',title:titles[lang],tagline:profile.copy[lang].tagline}))await writeFile(join(work,name+'.txt'),value,'utf8');
 const args=['-nostdin','-n','-v','error','-filter_complex_threads','2','-i',src];
 if(profile.logo)args.push('-i',resolve(dirname(profileFile),profile.logo));
 await exec('ffmpeg',[...args,'-filter_complex',introFilter(q,profile,lang),'-map','[v]','-map','0:a:0','-map','0:s:0','-c:v','libx264','-preset','veryfast','-crf','18','-threads','4','-c:a','copy','-c:s','copy','-movie_timescale','48000','-movflags','+faststart',out],{...opts,cwd:work});
 const media=validateMedia(await probe(out),q);for(const stream of ['a:0','s:0'])if(JSON.stringify(await signature(src,stream))!==JSON.stringify(await signature(out,stream)))throw Error('Paquets ou horodatages modifiés : '+stream);
 await copyFile(join(polishedDir,q.srt),join(dir,q.srt));await exec('ffmpeg',['-nostdin','-v','error','-xerror','-i',out,'-map','0:v:0','-map','0:a:0','-f','null','-'],opts);
 report.languages[lang]={file:q.file,srt:q.srt,...media,introFrames:q.introFrames,audioAndSubtitlePacketsUnchanged:true};}
 await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});return dir;
 }catch(e){await writeFile(join(dir,'diagnostic.json'),JSON.stringify({status:'failed',publicationApproved:false,error:e.message},null,2));throw e;}finally{await rm(work,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{if(process.argv.length!==4)throw Error('Usage: node src/branding/intro.mjs <dossier polished> <dossier montages>');console.log(await brandIntro(process.argv[2],process.argv[3]));}catch(e){console.error(e.message);process.exitCode=1;}}
