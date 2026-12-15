import {readFile,lstat} from 'node:fs/promises';
import {createInterface} from 'node:readline/promises';
import {voiceCapture} from '../src/core/capture-voice.mjs';
const [report,draftFile,profileFile,...rest]=process.argv.slice(2);
async function load(path){const s=await lstat(path);if(!s.isFile()||s.size>256*1024)throw Error('INPUT_SIZE');return JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''));}
try{if(!report||!draftFile||!profileFile||rest.length||!process.stdin.isTTY)throw Error('USAGE');const rl=createInterface({input:process.stdin,output:process.stdout});try{const result=await voiceCapture({reportPath:report,draft:await load(draftFile),profile:await load(profileFile),approve:async(_,scenes)=>{console.log(JSON.stringify(scenes,null,2));return (await rl.question('Narration et médias relus, confidentialité vérifiée ? Tapez OUI : '))==='OUI';}});console.log(JSON.stringify(result,null,2));}finally{rl.close();}}catch{console.error('CAPTURE_VOICE_FAILED — vérifier les captures, la narration, le profil et Kokoro.');process.exitCode=1;}
