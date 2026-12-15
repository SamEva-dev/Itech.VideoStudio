import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {validateMedia} from './media.mjs';
const exec=promisify(execFile);
const opts={windowsHide:true,timeout:300000,maxBuffer:4*1024*1024};
export function planCuts(timeline,duration){
 if(timeline?.version!==1||timeline.timebase!=='seconds'||!Number.isFinite(duration)||duration<=0||!Number.isFinite(timeline.durationSeconds)||Math.abs(timeline.durationSeconds-duration)>0.05||!Array.isArray(timeline.scenes)||!timeline.scenes.length) throw Error('Chronologie incompatible avec la vidéo');
 const ids=new Set();let previous=0;
 return timeline.scenes.map(s=>{
 if(typeof s.id!=='string'||!/^[a-z][a-z0-9-]{0,63}$/.test(s.id)||ids.has(s.id)||!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start<previous||s.end<=s.start||s.end>duration+0.001)throw Error('Scène invalide ou chevauchement');
 ids.add(s.id);previous=s.end;return {id:s.id,start:s.start,end:s.end,duration:s.end-s.start};
 });
}
export function cutArgs(input,output,s){return ['-nostdin','-n','-ss',String(s.start),'-i',input,'-t',String(s.duration),'-map','0:v:0','-an','-sn','-dn','-vf','fps=30,setsar=1','-c:v','libx264','-preset','fast','-crf','19','-pix_fmt','yuv420p','-movflags','+faststart',output];}
async function probe(path){const {stdout}=await exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',path],opts);return validateMedia(JSON.parse(stdout));}
export async function cutVideo(input,timelinePath,root='output/pedagora/cuts'){
 input=resolve(input);const timeline=JSON.parse(await readFile(timelinePath,'utf8'));const source=await probe(input);const scenes=planCuts(timeline,source.durationSeconds);
 const dir=resolve(root,randomUUID());await mkdir(dir,{recursive:true});const segments=[];
 for(const scene of scenes){const file=scene.id+'.mp4';const output=join(dir,file);await exec('ffmpeg',cutArgs(input,output,scene),opts);const media=await probe(output);if(Math.abs(media.durationSeconds-scene.duration)>0.1)throw Error('Durée de découpe non conforme : '+scene.id);segments.push({...scene,file,media});}
 const report={version:1,status:'cut-complete',publicationApproved:false,alignment:timeline.alignment,sourceDuration:source.durationSeconds,retainedSeconds:segments.reduce((a,s)=>a+s.media.durationSeconds,0),segments};await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2),{flag:'wx'});return dir;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{if(process.argv.length!==4)throw Error('Usage: node src/video/cut.mjs <preview.mp4> <timeline.json>');console.log(await cutVideo(process.argv[2],process.argv[3]));}catch(e){console.error(e.message);process.exitCode=1;}}
