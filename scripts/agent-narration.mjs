import {readFile,lstat,writeFile} from 'node:fs/promises';
import {createInterface} from 'node:readline/promises';
import {verifyTour} from '../src/core/verify-tour.mjs';
import {validateNarrationScope} from '../src/agent/narration-input.mjs';
import {runReviewedNarration} from '../src/core/narration-package.mjs';
import {verifyNarrationPackage} from '../src/core/verify-narration-package.mjs';
import {generateEditorial} from '../src/core/editorial.mjs';
import {OllamaClient} from '../src/ollama/client.ts';
async function load(path){const st=await lstat(path);if(!st.isFile()||st.size>128*1024)throw Error('INPUT_SIZE');return JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''));}
try{
 const [inputPath,bundleText,marker]=process.argv.slice(2);const bundle=JSON.parse(bundleText);const input=await load(inputPath);
 if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('INTERACTIVE_REQUIRED');
 const report=await verifyTour(input.reportPath);validateNarrationScope(bundle,report);
 const client=new OllamaClient(process.env.IVS_OLLAMA_URL??'http://127.0.0.1:11434');
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{
 const result=await runReviewedNarration({reportPath:input.reportPath,facts:await load(input.factsPath),profile:await load(input.profilePath),model:bundle.model,style:input.style??'tutorial',generate:opts=>generateEditorial({...opts,client}),approve:async(stage,scenes)=>{console.log(stage,JSON.stringify(scenes,null,2));return (await rl.question('Confirmer la revue et la confidentialité (OUI) : '))==='OUI';}});
 await verifyNarrationPackage(result.dir);if(marker)await writeFile(marker,JSON.stringify({dir:result.dir}),{flag:'wx',mode:0o600});console.log('Paquet de narration vérifié : '+result.dir);
 }finally{rl.close();}
}catch{console.error('NARRATION_AGENT_FAILED');process.exitCode=1;}
