import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {samples,inspectWav,MODEL} from './kokoro.mjs';
const catalog={fr:['ff_siwis'],en:['af_heart','am_michael']};
// Local pronunciation aliases only: bounded whole words, not arbitrary scripts or commands.
const validPronunciations=p=>p===undefined||p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length<=32&&Object.entries(p).every(([word,spoken])=>/^[\p{L}\p{N}][\p{L}\p{N}-]{0,31}$/u.test(word)&&typeof spoken==='string'&&spoken.length<=80&&/^[\p{L}\p{N}]+(?:[ '’-][\p{L}\p{N}]+)*$/u.test(spoken));
export function validateProfile(p){
 if(!p||Object.keys(p).sort().join(',')!=='en,fr')throw Error('Profil FR/EN obligatoire');
 for(const lang of ['fr','en']){const v=p[lang];if(!v||!catalog[lang].includes(v.voice)||typeof v.speed!=='number'||!Number.isFinite(v.speed)||v.speed<0.8||v.speed>1.2||(v.pauseMs!==undefined&&(!Number.isInteger(v.pauseMs)||v.pauseMs<0||v.pauseMs>1000))||!validPronunciations(v.pronunciations))throw Error(`Profil invalide: ${lang}`);}
 return p;
}
export function batchBackend(jobs){
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
 const python=join(root,'.venv-tts',...(process.platform==='win32'?['Scripts','python.exe']:['bin','python']));
 const r=spawnSync(python,[join(root,'src/audio/voices_worker.py')],{input:JSON.stringify(jobs),encoding:'utf8',timeout:600000,windowsHide:true,env:{...process.env,PYTHONUTF8:'1'},maxBuffer:4*1024*1024});
 if(r.error||r.status!==0)throw Error(`Kokoro: ${r.error?.message??r.stderr??'échec'}`);
}
export async function generateProfile({profile,root='output/pedagora/voices',backend=batchBackend,probe=inspectWav}={}){
 validateProfile(profile); const dir=resolve(root,randomUUID()); await mkdir(dir,{recursive:true});
 const jobs=['fr','en'].map(lang=>({lang,...profile[lang],text:samples.find(s=>s.lang===lang).text,output:join(dir,`${lang}-${profile[lang].voice}.wav`)}));
 const start=performance.now(); await backend(jobs);
 const report={model:MODEL,backend:'kokoro-python-batch',publicationApproved:false,totalGenerationSeconds:(performance.now()-start)/1000,samples:[]};
 for(const {output,...job} of jobs){const media=await probe(output);if(media.sampleRate!==24000||media.channels!==1||media.codec!=='pcm_s16le'||!Number.isFinite(media.durationSeconds)||media.durationSeconds<=0)throw Error('Format audio inattendu');report.samples.push({...job,file:`${job.lang}-${job.voice}.wav`,media});}
 await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2));return dir;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const profile=JSON.parse(await readFile(process.argv[2]??'config/voices/pedagora.json','utf8'));console.log(await generateProfile({profile}));}catch(e){console.error(e.message);process.exitCode=1;}}
