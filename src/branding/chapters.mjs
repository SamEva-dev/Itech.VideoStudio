import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,mkdir,copyFile,rm,access} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {planOutro} from './outro.mjs';
import {loadProfile} from './profile.mjs';
import {validateMedia} from '../video/polish.mjs';
const exec=promisify(execFile),opts={windowsHide:true,timeout:600000,maxBuffer:16*1024*1024};
const load=async p=>JSON.parse((await readFile(p,'utf8')).replace(/^\uFEFF/,''));
const labels={fr:['Ouvrir les promotions','Renseigner le formulaire','Vérifier sans enregistrer'],en:['Open training cohorts','Complete the form','Review without saving']};
export function planChapters(m,p,lang){
 if(p?.status!=='branded-outro-complete')throw Error('Conclusion requise');
 const l=m?.languages?.[lang],q=p?.languages?.[lang];
 const base=planOutro(m,{...p,status:'branded-intro-complete',languages:{...p.languages,[lang]:{...q,introFrames:l?.scenes?.[0]?.frames}}},lang);
 if(q.outroStart!==base.outroStart||q.outroFrames!==base.outroFrames)throw Error('Conclusion incohérente');
 return {...base,contentStart:l.scenes[1].startFrame,chapters:l.scenes.slice(1,4).map((s,i)=>({id:s.id,start:s.startFrame,end:s.startFrame+Math.min(s.frames,90)-1,label:labels[lang][i]}))};
}
export function chapterFilter(p,profile){
 const c=k=>'0x'+profile.palette[k].slice(1),filters=[];
 for(const [i,s] of p.chapters.entries()){
  const enable=`enable='between(n,${s.start},${s.end})'`,fade=Math.max(1,Math.min(12,Math.floor((s.end-s.start+1)/2))),alpha=`clip((n-${s.start})/${fade},0,1)*clip((${s.end}-n)/${fade},0,1)`;
  filters.push(`drawtext=fontfile=font.ttf:textfile=chapter${i}.txt:expansion=none:fontsize=30:fontcolor=${c('foreground')}:box=1:boxcolor=${c('background')}@0.94:boxborderw=14:x=310:y=790:alpha='${alpha}':${enable}`);
 }
 if(profile.watermark.enabled&&profile.watermark.opacity>0){const pos=profile.watermark.position;filters.push(`drawtext=fontfile=font.ttf:textfile=brand.txt:expansion=none:fontsize=22:fontcolor=${c('foreground')}@${profile.watermark.opacity}:box=1:boxcolor=${c('background')}@${profile.watermark.opacity}:boxborderw=8:x=${pos.endsWith('left')?'30':'w-tw-30'}:y=${pos.startsWith('top')?'30':'h-th-110'}:enable='between(n,${p.contentStart},${p.outroStart-1})'`);}
 return `[0:v]${filters.join(',')},format=yuv420p[v]`;
}
async function probe(p){return JSON.parse((await exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',p],opts)).stdout);}
async function signature(p,stream){return JSON.parse((await exec('ffprobe',['-v','error','-select_streams',stream,'-show_packets','-show_data_hash','sha256','-show_entries','packet=pts_time,dts_time,duration_time,data_hash','-of','json',p],opts)).stdout).packets;}
async function fontFile(){for(const p of [process.env.VIDEOSTUDIO_FONT,process.env.WINDIR&&join(process.env.WINDIR,'Fonts','arialbd.ttf'),'/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'].filter(Boolean)){try{await access(p);return resolve(p);}catch{}}throw Error('Police introuvable : définir VIDEOSTUDIO_FONT vers un TTF local');}
export async function brandChapters(introDir,montageDir,root='output/pedagora/branded-chapters',profileFile='config/branding/pedagora.json'){
 const m=await load(join(montageDir,'report.json')),p=await load(join(introDir,'report.json')),profile=await loadProfile(profileFile,'pedagora');
 if(profile.name!=='PedagoraPilot')throw Error('Profil PedagoraPilot requis');
 const plans=Object.fromEntries(['fr','en'].map(l=>[l,planChapters(m,p,l)]));
 const dir=resolve(root,randomUUID()),work=join(dir,'work');await mkdir(work,{recursive:true});
 const report={version:1,id:m.id,mode:m.mode,status:'branded-chapters-complete',publicationApproved:false,interfaceLanguage:p.interfaceLanguage,subtitleAlignment:p.subtitleAlignment,brand:profile.name,logoMode:profile.logo?'local-png':'text-wordmark',languages:{}};
 try{await copyFile(await fontFile(),join(work,'font.ttf'));for(const lang of ['fr','en']){
 const q=plans[lang],src=resolve(introDir,q.file),out=join(dir,q.file);validateMedia(await probe(src),q);
 for(const [i,chapter] of q.chapters.entries())await writeFile(join(work,`chapter${i}.txt`),`${profile.copy[lang].chapterLabel} ${i+1}/3  ·  ${chapter.label}`,'utf8');
 await writeFile(join(work,'brand.txt'),profile.name,'utf8');
 const args=['-nostdin','-n','-v','error','-filter_complex_threads','2','-i',src];
 await exec('ffmpeg',[...args,'-filter_complex',chapterFilter(q,profile),'-map','[v]','-map','0:a:0','-map','0:s:0','-c:v','libx264','-preset','veryfast','-crf','18','-threads','4','-c:a','copy','-c:s','copy','-movie_timescale','48000','-movflags','+faststart',out],{...opts,cwd:work});
 const media=validateMedia(await probe(out),q);for(const stream of ['a:0','s:0'])if(JSON.stringify(await signature(src,stream))!==JSON.stringify(await signature(out,stream)))throw Error('Paquets ou horodatages modifiés : '+stream);
 await copyFile(join(introDir,q.srt),join(dir,q.srt));await exec('ffmpeg',['-nostdin','-v','error','-xerror','-i',out,'-map','0:v:0','-map','0:a:0','-f','null','-'],opts);
 report.languages[lang]={file:q.file,srt:q.srt,...media,chapters:q.chapters,watermarkEnabled:profile.watermark.enabled&&profile.watermark.opacity>0,audioAndSubtitlePacketsUnchanged:true};}
 await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});return dir;
 }catch(e){await writeFile(join(dir,'diagnostic.json'),JSON.stringify({status:'failed',publicationApproved:false,error:e.message},null,2));throw e;}finally{await rm(work,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{if(process.argv.length!==4)throw Error('Usage: node src/branding/chapters.mjs <dossier branded-outro> <dossier montages>');console.log(await brandChapters(process.argv[2],process.argv[3]));}catch(e){console.error(e.message);process.exitCode=1;}}
