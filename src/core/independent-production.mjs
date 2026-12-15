import {readFile,writeFile,mkdir,realpath,lstat} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {stillToClip} from './authentication-adapters.mjs';
import {draftNarration,synthesizeNarration} from './scene-narration.mjs';
import {renderScenes} from './scene-render.mjs';
import {renderBrand} from './brand-render.mjs';
const ids=['register-empty','login-empty','authenticated-home'];
const fail=()=>{throw Error('INDEPENDENT_RECIPE_INVALID');};
const hash=b=>createHash('sha256').update(b).digest('hex');
const load=async p=>JSON.parse((await readFile(p,'utf8')).replace(/^\uFEFF/,''));
export function validateFixtureReport(r){
 if(r?.version!==1||r.status!=='auth-stills-complete'||!['standard','sso'].includes(r.mode)||r.emailVerification!==(r.mode==='sso'?'required':'disabled')||r.publicationApproved!==false||r.capturePerformed!==true||r.recordingPerformed!==false||r.executionApproved!==true||r.accountMayExist!==true||r.privacyReviewed!==false)fail();
 const expected=['isolation','register','email','logout','login','session'];
 if(!Array.isArray(r.events)||r.events.length!==expected.length||!expected.every((stage,i)=>r.events[i]?.stage===stage&&r.events[i]?.status===(stage==='email'&&r.mode==='standard'?'skipped':'passed')))fail();
 if(!Array.isArray(r.frames)||r.frames.length!==3||!ids.every((id,i)=>r.frames[i]?.id===id&&r.frames[i]?.file===id+'.png'&&r.frames[i]?.kind==='still'&&r.frames[i]?.reviewRequired===true))fail();return r.mode;
}
export function fixtureFacts(mode){if(!['standard','sso'].includes(mode))fail();return {version:1,id:`independent-${mode}`,privacyReviewed:true,publicationApproved:false,scenes:[
 {id:ids[0],kind:'clip',video:ids[0]+'.mp4',facts:{fr:mode==='sso'?"Le compte fictif a été créé et son e-mail confirmé dans le service simulé.":"Le compte fictif a été créé sans confirmation par e-mail.",en:mode==='sso'?'The synthetic account was created and its email confirmed in the simulated service.':'The synthetic account was created without email confirmation.'}},
 {id:ids[1],kind:'clip',video:ids[1]+'.mp4',facts:{fr:mode==='sso'?"Après déconnexion, le fournisseur SSO simulé permet la connexion.":"Après déconnexion, la connexion standard est effectuée.",en:mode==='sso'?'After signing out, sign in through the simulated SSO provider.':'After signing out, standard sign-in is performed.'}},
 {id:ids[2],kind:'clip',video:ids[2]+'.mp4',facts:{fr:"La session de démonstration a été vérifiée sur le tableau de bord.",en:'The demo session was verified on the dashboard.'}}]};}
async function localFile(root,name){const p=join(root,name);const s=await lstat(p);if(!s.isFile()||s.isSymbolicLink()||s.size>20*1024*1024)fail();return readFile(p);}
export async function prepareIndependent({source,outputRoot='output/core/independent-production',approve,client,convert=stillToClip}){
 const root=await realpath(source),raw=await localFile(root,'report.json'),mode=validateFixtureReport(JSON.parse(raw.toString('utf8')));const frames=await Promise.all(ids.map(async id=>{const b=await localFile(root,id+'.png');if(b.length<24||b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')fail();return b;}));
 if(typeof approve!=='function'||await approve('reviewed-fixture-images-and-facts')!==true)throw Error('FIXTURE_REVIEW_REQUIRED');
 const dir=resolve(outputRoot,randomUUID());await mkdir(dir,{recursive:true});const hashes={};
 for(let i=0;i<ids.length;i++){const png=join(dir,ids[i]+'.png'),clip=ids[i]+'.mp4';await writeFile(png,frames[i],{flag:'wx'});await convert(png,join(dir,clip));hashes[clip]=hash(await localFile(dir,clip));}
 const draft=await draftNarration({input:fixtureFacts(mode),approve:()=>true,client});await writeFile(join(dir,'draft.json'),JSON.stringify(draft,null,2),{flag:'wx'});await writeFile(join(dir,'receipt.json'),JSON.stringify({version:1,mode,reportSha256:hash(raw),clips:hashes,publicationApproved:false},null,2),{flag:'wx'});return {dir,mode,status:'independent-draft-ready',publicationApproved:false};
}
export async function finishIndependent({source,voiceFile,brandFile,format='16:9',outputRoot='output/core/independent-production',approve,services={}}){
 const root=await realpath(source),receipt=await load(join(root,'receipt.json')),draft=await load(join(root,'draft.json'));const facts=fixtureFacts(receipt.mode);
 if(receipt.version!==1||receipt.publicationApproved!==false||draft.id!==facts.id||draft.scenes?.length!==3||draft.privacyReviewed!==true||draft.publicationApproved!==false||!facts.scenes.every((s,i)=>['id','kind','video','facts'].every(k=>JSON.stringify(s[k])===JSON.stringify(draft.scenes[i][k]))))fail();
 for(const id of ids){const name=id+'.mp4';if(hash(await localFile(root,name))!==receipt.clips?.[name])fail();}
 if(typeof approve!=='function'||await approve('reviewed-narration-and-media')!==true)throw Error('NARRATION_REVIEW_REQUIRED');
 const dir=resolve(outputRoot,randomUUID());await mkdir(dir,{recursive:true});const voice=await (services.voice??synthesizeNarration)({draft,profile:await load(voiceFile),inputRoot:root,outputRoot:join(dir,'voice'),approve:()=>true});const render=await (services.render??renderScenes)({manifest:await load(join(voice.dir,'manifest.json')),inputRoot:voice.dir,outputRoot:join(dir,'render'),approve:()=>true});const brand=await (services.brand??renderBrand)({inputDir:render.dir,profileFile:brandFile,format,outputRoot:join(dir,'brand'),approve:()=>true});
 const result={version:1,status:brand.status==='review-required'?'review-required':'independent-production-complete',mode:receipt.mode,sourceReportSha256:receipt.reportSha256,voiceDir:voice.dir,renderDir:render.dir,brandDir:brand.dir,publicationApproved:false,humanFinalReviewRequired:true};await writeFile(join(dir,'report.json'),JSON.stringify(result,null,2),{flag:'wx'});return {dir,...result};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{const [cmd,source,a,b,c,d]=process.argv.slice(2);let r;if(cmd==='prepare'&&a==='--reviewed-fixture'&&!b)r=await prepareIndependent({source,approve:()=>true});else if(cmd==='render'&&d==='--reviewed-narration-and-media')r=await finishIndependent({source,voiceFile:a,brandFile:b,format:c,approve:()=>true});else fail();console.log(JSON.stringify(r,null,2));}catch(e){console.error(['FIXTURE_REVIEW_REQUIRED','NARRATION_REVIEW_REQUIRED','INDEPENDENT_RECIPE_INVALID'].includes(e.message)?e.message:'INDEPENDENT_PRODUCTION_FAILED');process.exitCode=1;}}
