import {readFile,lstat,writeFile} from 'node:fs/promises';
import {createInterface} from 'node:readline/promises';
import {generateEditorial} from '../src/core/editorial.mjs';
const [report,factsFile,model,out,style,...rest]=process.argv.slice(2);
try{
 if(!report||!factsFile||!model||!out||rest.length||!process.stdin.isTTY)throw Error('USAGE');
 const st=await lstat(factsFile);if(!st.isFile()||st.size>128*1024)throw Error('FACTS_SIZE');
 const facts=JSON.parse((await readFile(factsFile,'utf8')).replace(/^\uFEFF/,''));
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{const draft=await generateEditorial({style:style??'tutorial',reportPath:report,facts,model,approve:async(_,scenes)=>{console.log(JSON.stringify(scenes,null,2));return (await rl.question('Faits et confidentialité vérifiés ? Tapez OUI : '))==='OUI';}});await writeFile(out,JSON.stringify(draft,null,2)+'\n',{flag:'wx',mode:0o600});console.log('Brouillon FR/EN créé ; revue éditoriale obligatoire.');}finally{rl.close();}
}catch{console.error('CAPTURE_NARRATION_FAILED — vérifier paramètres, fichiers, approbation et Ollama local.');process.exitCode=1;}
