import {readFile,lstat,writeFile} from 'node:fs/promises';
import {createInterface} from 'node:readline/promises';
import {regenerateScene} from '../src/core/editorial.mjs';
const [report,draftFile,stepId,out,style,...rest]=process.argv.slice(2);
try{if(!report||!draftFile||!stepId||!out||rest.length||!process.stdin.isTTY)throw Error('USAGE');const st=await lstat(draftFile);if(!st.isFile()||st.size>256*1024)throw Error('SIZE');const draft=JSON.parse((await readFile(draftFile,'utf8')).replace(/^\uFEFF/,''));const rl=createInterface({input:process.stdin,output:process.stdout});try{const next=await regenerateScene({draft,stepId,style,reportPath:report,approve:async(_,facts)=>{console.log(JSON.stringify(facts,null,2));return await rl.question('Faits et confidentialité vérifiés ? Tapez OUI : ')==='OUI';}});await writeFile(out,JSON.stringify(next,null,2),{flag:'wx',mode:0o600});}finally{rl.close();}}catch{console.error('REGENERATION_FAILED');process.exitCode=1;}
