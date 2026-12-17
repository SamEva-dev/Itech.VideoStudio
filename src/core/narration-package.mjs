import {readFile,lstat,realpath,writeFile,mkdtemp, mkdir,rename,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {generateEditorial} from './editorial.mjs';
import {voiceCapture} from './capture-voice.mjs';
import {validateProfile} from '../audio/voices.mjs';
const langs=['fr','en'];
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const check=(x)=>{if(!x)throw Error('NARRATION_PACKAGE_INVALID');};
async function evidence(root,name,limit){
 const path=join(root,name); const st=await lstat(path);
 check(st.isFile()&&st.size>0&&st.size<=limit&&await realpath(path)===path);
 const bytes=await readFile(path);check(bytes.length===st.size);
 return {path:name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
}
export async function buildVoiceInventory(dir){
 const root=await realpath(dir);
 for(const name of ['manifest.json','timing.json'])await evidence(root,name,1024*1024);
 const manifest=JSON.parse(await readFile(join(root,'manifest.json'),'utf8'));
 const timing=JSON.parse(await readFile(join(root,'timing.json'),'utf8'));
 check(manifest.publicationApproved===false&&timing.publicationApproved===false&&timing.status==='capture-voice-ready-for-review'&&['workspaceId','projectId','scenarioId'].every(k=>typeof timing.source?.[k]==='string'&&guid.test(timing.source[k]))&&Number.isSafeInteger(timing.source.revision)&&timing.source.revision>0&&manifest.id===timing.source.scenarioId&&Array.isArray(manifest.scenes)&&manifest.scenes.length>0&&manifest.scenes.length<=20);
 const seen=new Set(), files=[];
 for(const scene of manifest.scenes){check(guid.test(scene.id)&&!seen.has(scene.id));seen.add(scene.id);for(const lang of langs){const name=`${lang}/${scene.id}.wav`;check(scene.audio?.[lang]===name);files.push({stepId:scene.id,lang,kind:'audio',...await evidence(root,name,50*1024*1024)});}}
 for(const lang of langs)files.push({lang,kind:'subtitle',...await evidence(root,`${lang}.srt`,1024*1024)});
 for(const name of ['manifest.json','timing.json'])files.push({kind:'metadata',...await evidence(root,name,1024*1024)});
 return {version:1,status:'local-inventory',source:timing.source,publicationApproved:false,files};
}
export async function runReviewedNarration({reportPath,facts,model,profile,style='tutorial',approve,outputRoot='output/core/narration-packages',generate=generateEditorial,voice=voiceCapture}={}){
 validateProfile(profile);check(typeof approve==='function');
 const root=resolve(outputRoot);await mkdir(root,{recursive:true});const staging=await mkdtemp(join(root,'.pending-'));
 try{
 const draft=await generate({reportPath,facts,model,style,approve});
 const result=await voice({reportPath,draft,profile,approve,outputRoot:staging});
 const inventory=await buildVoiceInventory(result.dir);
 await writeFile(join(result.dir,'inventory.json'),JSON.stringify(inventory,null,2),{flag:'wx',mode:0o600});
 const dir=join(root,randomUUID());await rename(result.dir,dir);return {dir,status:'local-package-ready',publicationApproved:false,files:inventory.files.length};
 }finally{await rm(staging,{recursive:true,force:true});}
}
