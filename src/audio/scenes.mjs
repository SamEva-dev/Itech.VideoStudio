import {readFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {batchBackend,validateProfile} from './voices.mjs';
import {inspectWav,MODEL} from './kokoro.mjs';
const ids=['navigation','form','review'];
const languages=['fr','en'];
export function validateInputs(n,t){
 if(n?.version!==1||n.id!=='VID-013'||n.mode!=='dry-run'||n.status!=='draft'||n.publicationApproved!==false) throw Error('Narration VID-013 dry-run attendue');
 if(!Array.isArray(n.scenes)||n.scenes.length!==3||n.scenes.some((s,i)=>s.id!==ids[i]))throw Error('Scènes de narration invalides');
 if(t?.version!==1||t.timebase!=='seconds'||t.publicationApproved!==false||!Number.isFinite(t.durationSeconds)||t.durationSeconds<=0||!Array.isArray(t.scenes)||t.scenes.length!==3)throw Error('Chronologie invalide');
 for(const [i,s] of t.scenes.entries())if(s.id!==ids[i]||!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start<0||s.end<=s.start||s.end>t.durationSeconds||(i&&s.start<t.scenes[i-1].end))throw Error('Scène vidéo invalide');
 for(const pair of [n.intro,...n.scenes.map(s=>s.narration),n.outro])for(const lang of languages)if(typeof pair?.[lang]!=='string'||!pair[lang].trim()||pair[lang].length>350||/[\r\n\x00]/.test(pair[lang]))throw Error('Texte bilingue invalide');
}
export function srtTime(ms){if(!Number.isSafeInteger(ms)||ms<0)throw Error('Temps invalide');return `${String(Math.floor(ms/3600000)).padStart(2,'0')}:${String(Math.floor(ms/60000)%60).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')},${String(ms%1000).padStart(3,'0')}`;}
export function buildPlan(entries,timeline){
 let cursor=0; const segments=entries.map(e=>{const source=timeline.scenes.find(s=>s.id===e.id);const audioMs=Math.ceil(e.media.durationSeconds*1000);if(!Number.isSafeInteger(audioMs)||audioMs<=0)throw Error('Durée audio invalide');const sourceMs=source?Math.ceil((source.end-source.start)*1000):0;const durationMs=Math.max(sourceMs,audioMs+400);const result={...e,source:source?{start:source.start,end:source.end}:null,kind:source?'video':'title-card',startMs:cursor,endMs:cursor+durationMs,audioEndMs:cursor+audioMs,holdMs:source?durationMs-sourceMs:0};cursor+=durationMs;return result;});
 return {durationMs:cursor,segments};
}
export function makeSrt(segments){return segments.map((s,i)=>`${i+1}\n${srtTime(s.startMs)} --> ${srtTime(s.audioEndMs)}\n${s.text.trim()}\n`).join('\n');}
export async function generateScenes({narration,timeline,profile,root='output/pedagora/scene-audio',backend=batchBackend,probe=inspectWav}){
 validateInputs(narration,timeline);validateProfile(profile);
 const dir=resolve(root,randomUUID());await mkdir(dir,{recursive:true});
 const parts=[{id:'intro',pair:narration.intro},...narration.scenes.map(s=>({id:s.id,pair:s.narration})),{id:'outro',pair:narration.outro}];
 const jobs=languages.flatMap(lang=>parts.map(p=>({id:p.id,lang,...profile[lang],text:p.pair[lang].trim(),output:join(dir,lang,`${p.id}.wav`)})));
 for(const lang of languages)await mkdir(join(dir,lang));
 const start=performance.now();await backend(jobs);
 const report={version:1,id:narration.id,mode:narration.mode,model:MODEL,narrationModel:narration.model,publicationApproved:false,subtitleAlignment:'estimated-whole-scene',timelineAlignment:timeline.alignment,totalGenerationSeconds:(performance.now()-start)/1000,languages:{}};
 for(const lang of languages){const entries=[];for(const j of jobs.filter(j=>j.lang===lang)){const media=await probe(j.output);if(media.codec!=='pcm_s16le'||media.sampleRate!==24000||media.channels!==1||!Number.isFinite(media.durationSeconds)||media.durationSeconds<=0||!(await stat(j.output)).size)throw Error('WAV invalide');entries.push({id:j.id,voice:j.voice,speed:j.speed,text:j.text,file:`${lang}/${j.id}.wav`,media});}const plan=buildPlan(entries,timeline);report.languages[lang]=plan;await writeFile(join(dir,lang,'subtitles.srt'),makeSrt(plan.segments),'utf8');}
 await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2)+'\n');return dir;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const [n,t,p='config/voices/pedagora.json']=process.argv.slice(2);if(!n||!t)throw Error('Usage: node src/audio/scenes.mjs <narration.json> <timeline.json> [profil.json]');const load=async path=>JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''));console.log('Audio par scène : '+await generateScenes({narration:await load(n),timeline:await load(t),profile:await load(p)}));}catch(e){console.error(e.message);process.exitCode=1;}}
