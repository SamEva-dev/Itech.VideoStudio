import {readFile,mkdir,mkdtemp,rm,rename,realpath} from 'node:fs/promises';
import {join,resolve,basename} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {verifyNarrationPackage} from './verify-narration-package.mjs';
import {renderScenes} from './scene-render.mjs';
import {renderBrand} from './brand-render.mjs';
export async function renderVerifiedPackage({dir,format='16:9',profileFile,outputRoot='output/core/package-renders',approve,signal}={}){
 if(typeof approve!=='function'||await approve('render-reviewed-package')!==true)throw Error('MEDIA_REVIEW_REQUIRED');
 const root=await realpath(dir),verified=await verifyNarrationPackage(root),manifest=JSON.parse(await readFile(join(root,'manifest.json'),'utf8'));
 if(manifest.id!==verified.source.scenarioId)throw Error('RENDER_PACKAGE_SCOPE');
 const out=resolve(outputRoot);await mkdir(out,{recursive:true});const staging=await mkdtemp(join(out,'.pending-'));
 try{
 const raw=await renderScenes({manifest,inputRoot:root,outputRoot:staging,approve:()=>true,format:profileFile?'16:9':format,signal});
 const result=profileFile?await renderBrand({inputDir:raw.dir,profileFile,format,outputRoot:staging,approve:()=>true}):raw;
 const inventory=[];for(const lang of ['fr','en'])for(const kind of ['file','srt']){const name=result.languages[lang][kind];if(basename(name)!==name)throw Error('RENDER_PACKAGE_PATH');const bytes=await readFile(join(result.dir,name));inventory.push({language:lang,kind:kind==='file'?'video':'subtitle',name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});}
 const report={version:1,status:result.status,source:verified.source,format,publicationApproved:false,files:inventory};
 const {writeFile}=await import('node:fs/promises');await writeFile(join(result.dir,'export-inventory.json'),JSON.stringify(report,null,2),{flag:'wx',mode:0o600});
 const target=join(out,randomUUID());await rename(result.dir,target);return {dir:target,...report};
 }finally{await rm(staging,{recursive:true,force:true});}
}
