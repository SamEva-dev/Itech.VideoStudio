// CORE-GEN-001: trusted assisted authentication adapters for the durable job runner.
import {readFile,writeFile,mkdir,rm,lstat,realpath,open} from 'node:fs/promises';
import {resolve,join,relative,dirname,isAbsolute} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {validateAuthProfile} from './authentication.mjs';
import {createEmailAdapter,validateEmailProfile} from './email-verification.mjs';
import {runCapturedAuthWorkflow} from './auth-capture.mjs';
import {draftNarration,synthesizeNarration} from './scene-narration.mjs';
import {renderScenes,validateManifest} from './scene-render.mjs';
import {validateProfile} from '../audio/voices.mjs';
const exec=promisify(execFile),opts={windowsHide:true,timeout:600000,maxBuffer:4*1024*1024};
const langs=['fr','en'],ids=['register-empty','login-empty','authenticated-home'];
const assert=(ok,code)=>{if(!ok)throw Error(code);};
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
async function readJson(p){return JSON.parse(await readFile(p,'utf8'));}
async function writeJson(p,x){await writeFile(p,JSON.stringify(x,null,2)+'\n',{flag:'wx',mode:0o600});}
function rel(dir,p){const r=relative(dir,p).split('\\').join('/');assert(!isAbsolute(r)&&/^artifacts\/[a-zA-Z0-9_.\/-]+$/.test(r)&&r.split('/').every(x=>x&&x!=='.'&&x!=='..'),'PILOT_PATH_INVALID');return r;}
async function checked(dir,p){rel(dir,p);assert((await lstat(p)).isFile()&&await realpath(p)===join(await realpath(dir),relative(dir,p)),'PILOT_FILE_INVALID');return p;}
async function attempt(dir,stage){const p=join(dir,'artifacts',`${stage}-${randomUUID()}`);await mkdir(p,{mode:0o700});return p;}
function previousFile(ctx,stage,name){const files=ctx.previous[stage]?.artifacts??[];const hits=files.filter(p=>p.endsWith('/'+name));assert(hits.length===1,'PILOT_CHECKPOINT_MISSING');const p=resolve(ctx.dir,hits[0]);rel(ctx.dir,p);return p;}
export async function stillToClip(input,output){await exec('ffmpeg',['-nostdin','-n','-v','error','-loop','1','-framerate','30','-i',input,'-vf','scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1','-t','2','-an','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',output],opts);}
export async function verifyExport(path,frames){const q=JSON.parse((await exec('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_streams','-show_format','-of','json',path],opts)).stdout);const v=q.streams.find(x=>x.codec_type==='video'),a=q.streams.find(x=>x.codec_type==='audio'),s=q.streams.find(x=>x.codec_type==='subtitle');assert(v?.codec_name==='h264'&&v.width===1920&&v.height===1080&&v.avg_frame_rate==='30/1'&&Number(v.nb_frames)===frames&&a?.codec_name==='aac'&&s?.codec_name==='mov_text'&&Math.abs(Number(q.format.duration)-frames/30)<.15,'PILOT_EXPORT_INVALID');return true;}
function facts(mode,authMode){return [
 {id:ids[0],kind:'clip',video:'register-empty.mp4',facts:{fr:"Voici la page d'inscription avant la saisie des informations.",en:'This is the registration page before entering account details.'}},
 {id:'private-registration',kind:'card',video:null,title:{fr:'Étapes confidentielles non filmées',en:'Private steps not recorded'},facts:{fr:mode==='required'?"La création du compte et la confirmation par e-mail ont été vérifiées. Ces étapes ne sont pas filmées.":"La création du compte a été vérifiée. La confirmation e-mail est désactivée pour ce test.",en:mode==='required'?'Account creation and email verification were checked. These steps are not recorded.':'Account creation was checked. Email verification is disabled for this test.'}},
 {id:ids[1],kind:'clip',video:'login-empty.mp4',facts:{fr:authMode==='sso'?'Voici la page de connexion avant authentification SSO.':'Voici la page de connexion avant authentification standard.',en:authMode==='sso'?'This is the sign-in page before SSO authentication.':'This is the sign-in page before standard authentication.'}},
 {id:authMode==='sso'?'private-sso':'private-login',kind:'card',video:null,title:{fr:'Authentification non filmée',en:'Authentication not recorded'},facts:{fr:authMode==='sso'?"L'authentification SSO a été vérifiée sans filmer les identifiants.":"L'authentification standard a été vérifiée sans filmer les identifiants.",en:authMode==='sso'?'SSO authentication was checked without recording credentials.':'Standard authentication was checked without recording credentials.'}},
 {id:ids[2],kind:'clip',video:'authenticated-home.mp4',facts:{fr:'Une page protégée de la session authentifiée a été vérifiée par un opérateur.',en:'An operator checked a protected page of the authenticated session.'}}
 ];}
// Durable conservative reservation: one assisted registration per application origin
// and job root until offline operator reconciliation. Never automatically release.
export async function reserveRegistration(jobRoot,origin,jobId){
 const key=digest(new URL(origin).origin),root=join(jobRoot,'.registration-claims');
 await mkdir(root,{recursive:true,mode:0o700});
 try{const file=await open(join(root,`${key}.json`),'wx',0o600);try{await file.writeFile(JSON.stringify({version:1,jobId,createdAt:new Date().toISOString(),status:'registration-may-occur',publicationApproved:false})+'\n');await file.sync();}finally{await file.close();}}
 catch(e){if(e.code==='EEXIST')throw Error('REGISTRATION_RECONCILIATION_REQUIRED');throw e;}
}
// All callbacks are trusted local operator interfaces, never imported from QA data.
export function createAuthenticationAdapters({scenarioId,browser,authProfile,emailProfile,voiceProfile,approve,assist,reviewFrame,reviewStills,reviewNarration,reviewExports,verifyIsolation,extraMasks=[],model='qwen3:8b',client,backend,probe,services={}}={}){
 assert(typeof scenarioId==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9-]{0,63}$/.test(scenarioId),'SCENARIO_ID_INVALID');
 const p=validateAuthProfile(authProfile),voices=validateProfile(structuredClone(voiceProfile));
 assert(Array.isArray(extraMasks)&&extraMasks.every(x=>typeof x==='string'&&x.trim()),'PILOT_MASKS_INVALID');extraMasks=Object.freeze([...extraMasks]);
 assert([approve,assist,reviewFrame,reviewStills,reviewNarration,reviewExports,verifyIsolation].every(f=>typeof f==='function'),'PILOT_OPERATOR_REQUIRED');
 assert(browser&&typeof browser.newContext==='function','PILOT_BROWSER_REQUIRED');
 const email=p.emailVerification==='required'?validateEmailProfile(emailProfile):null;
 if(email){assert([email.appUrl,email.mailboxUrl].filter(Boolean).every(u=>p.origins.includes(new URL(u).origin)),'PILOT_MAIL_ORIGIN_INVALID');}
 const emailAdapter=email?createEmailAdapter(emailProfile,{assist}):undefined;
 const fingerprint=digest({p,email,voices,extraMasks,model});
 const capture=services.capture??runCapturedAuthWorkflow,convert=services.convert??stillToClip,render=services.render??renderScenes,verify=services.verify??verifyExport;
 const validate=async ctx=>{assert(ctx.plan.scenarioId===scenarioId,'SCENARIO_MISMATCH');const dir=await attempt(ctx.dir,'validate');const file=join(dir,'profile.json');await writeJson(file,{fingerprint,publicationApproved:false});return {ok:true,artifacts:[rel(ctx.dir,file)]};};
 const guard=async ctx=>{assert(ctx.plan.scenarioId===scenarioId,'SCENARIO_MISMATCH');const v=await readJson(previousFile(ctx,'validate','profile.json'));assert(v.fingerprint===fingerprint,'PILOT_PROFILE_CHANGED');};
 const stage=fn=>async ctx=>{await guard(ctx);return fn(ctx);};
 const receipt=(name,reason)=>stage(async ctx=>{const dir=await attempt(ctx.dir,name),file=join(dir,`${name}.json`);await writeJson(file,{stage:name,status:reason.endsWith('not-implemented')?'not-implemented':'not-applicable',reason,publicationApproved:false});return {ok:true,status:reason.endsWith('not-implemented')?'not-implemented':'not-applicable',artifacts:[rel(ctx.dir,file)]};});
 return {
 validate,
 authorize:stage(async()=>({ok:true,isolationVerified:await verifyIsolation(p)===true})),
 capture:stage(async ctx=>{assert(await verifyIsolation(p)===true,'ISOLATION_UNVERIFIED');const root=await attempt(ctx.dir,'capture');let r;try{r=await capture(browser,p,{approve:async id=>{if(await approve(id)!==true)return false;if(id==='approve-account-creation')await reserveRegistration(dirname(ctx.dir),p.appOrigin,ctx.jobId);return true;},assist,reviewFrame,emailAdapter,extraMasks,outputRoot:root});if(r.status!=='auth-stills-complete'){const d=r.diagnostic??{};const steps=['isolation-approval','browser-context','register-navigation','register-capture','register-approval','register-assist','register-marker','email-confirmation','logout-assist','logout-verification','login-navigation','login-capture','login-approval','login-assist','session-verification','home-capture'];const codes=['APPROVAL_DENIED','OPERATOR_INCOMPLETE','APP_ORIGIN_MISMATCH','NAVIGATION_FAILED','NAVIGATION_BLOCKED','ORIGIN_DENIED','TAB_NOT_FOUND','SESSION_STILL_ACTIVE','PROTECTED_ROUTE_NOT_REACHED','EMAIL_UNCONFIRMED','CAPTURE_CHECKPOINT_FAILED','CAPTURE_ROUTE_MISMATCH','CAPTURE_NOT_APPROVED','CAPTURE_INVALIDATED','CAPTURE_MAIN_FRAME_NAVIGATED','CAPTURE_PAGE_CLOSED','CAPTURE_STATE_CHANGED','CAPTURE_SESSION_INVALID','CAPTURE_TAB_CHANGED','CAPTURE_URL_CHANGED','CAPTURE_URL_UNSAFE','CAPTURE_SCREENSHOT_FAILED','CAPTURE_PNG_INVALID','CAPTURE_BLOCKED','REGISTRATION_MARKER_NOT_FOUND','REGISTRATION_RECONCILIATION_REQUIRED','AUTH_STEP_FAILED'];await writeJson(join(ctx.dir,'capture-diagnostic.json'),{step:steps.includes(d.step)?d.step:'unknown',code:codes.includes(d.code)?d.code:'PILOT_CAPTURE_FAILED',accountMayExist:r.accountMayExist!==false,retryAllowed:false,publicationApproved:false});}assert(r.status==='auth-stills-complete'&&r.mode===p.mode&&r.emailVerification===p.emailVerification&&r.executionApproved===true&&r.recordingPerformed===false&&r.publicationApproved===false&&r.frames?.map(f=>f.id).join(',')===ids.join(','),'PILOT_CAPTURE_FAILED');const files=[];for(const id of ids)files.push(await checked(ctx.dir,join(r.dir,`${id}.png`)));assert(await reviewStills(Object.freeze([...files]))===true,'PILOT_STILLS_REJECTED');const report=join(root,'review.json');await writeJson(report,{privacyReviewedBy:'operator',authVerifiedBy:'assisted-workflow',captureKind:'reviewed-stills',emailVerification:p.emailVerification,publicationApproved:false});return {ok:true,privacyProtected:true,authVerified:true,artifacts:[...files,report].map(x=>rel(ctx.dir,x))};}catch(e){await rm(root,{recursive:true,force:true});throw e;}}),
 narration:stage(async ctx=>{const dir=await attempt(ctx.dir,'narration');const clips=[];for(const id of ids){const input=previousFile(ctx,'capture',`${id}.png`),out=join(dir,`${id}.mp4`);await convert(input,out);clips.push(out);}const input={version:1,id:scenarioId,privacyReviewed:true,publicationApproved:false,scenes:facts(p.emailVerification,p.mode)};const draft=await draftNarration({input,approve,client,model});const file=join(dir,'draft.json');await writeJson(file,draft);return {ok:true,artifacts:[...clips,file].map(x=>rel(ctx.dir,x))};}),
 voice:stage(async ctx=>{const source=previousFile(ctx,'narration','draft.json'),draft=await readJson(source);assert(await reviewNarration(structuredClone(draft))===true,'NARRATION_REVIEW_REQUIRED');const root=await attempt(ctx.dir,'voice');const r=await synthesizeNarration({draft,profile:voices,inputRoot:dirname(source),outputRoot:root,approve,backend,probe});assert(r.status==='generic-narration-complete','PILOT_VOICE_FAILED');const file=join(r.dir,'manifest.json'),m=validateManifest(await readJson(file));const files=[file,...m.scenes.flatMap(s=>[...(s.kind==='clip'?[join(r.dir,s.video)]:[]),...langs.map(l=>join(r.dir,s.audio[l]))])];return {ok:true,artifacts:files.map(x=>rel(ctx.dir,x))};}),
 cut:receipt('cut','still-clips-already-prepared'),
 montage:stage(async ctx=>{const source=previousFile(ctx,'voice','manifest.json'),manifest=await readJson(source),root=await attempt(ctx.dir,'montage');const r=await render({manifest,inputRoot:dirname(source),outputRoot:root,approve});assert(r.status==='generic-render-complete'&&r.id===scenarioId&&r.publicationApproved===false,'PILOT_RENDER_FAILED');const files=[join(r.dir,'report.json'),...langs.flatMap(l=>[join(r.dir,`${scenarioId}-${l.toUpperCase()}.mp4`),join(r.dir,`${scenarioId}-${l.toUpperCase()}.srt`)])];return {ok:true,artifacts:files.map(x=>rel(ctx.dir,x))};}),
 finalize:receipt('finalize','subtitles-integrated-by-generic-renderer'),
 polish:receipt('polish','advanced-effects-not-implemented'),
 intro:receipt('intro','branded-intro-not-implemented'),
 outro:receipt('outro','branded-outro-not-implemented'),
 chapters:receipt('chapters','chapter-overlays-not-implemented'),
 'media-validation':stage(async ctx=>{const r=await readJson(previousFile(ctx,'montage','report.json'));assert(r.status==='generic-render-complete'&&r.id===scenarioId&&r.publicationApproved===false,'PILOT_REPORT_INVALID');for(const l of langs){const f=r.languages?.[l];assert(Number.isSafeInteger(f?.frames)&&f.frames>0&&f.cueCount>0,'PILOT_REPORT_INVALID');assert(await verify(previousFile(ctx,'montage',`${scenarioId}-${l.toUpperCase()}.mp4`),f.frames)===true,'PILOT_EXPORT_INVALID');assert((await readFile(previousFile(ctx,'montage',`${scenarioId}-${l.toUpperCase()}.srt`),'utf8')).trim(),'PILOT_SUBTITLE_EMPTY');}return {ok:true,languages:{fr:{verified:true},en:{verified:true}}};}),
 review:stage(async ctx=>{const files=langs.map(l=>previousFile(ctx,'montage',`${scenarioId}-${l.toUpperCase()}.mp4`));assert(await reviewExports(Object.freeze(files))===true,'PILOT_EXPORT_REVIEW_REQUIRED');const dir=await attempt(ctx.dir,'review'),file=join(dir,'review.json');await writeJson(file,{status:scenarioId==='vid-auth-001'?'reviewed-local-pilot':'reviewed-local-authentication',publicationApproved:false,captureKind:'reviewed-stills',branding:'not-implemented',interfaceLanguage:'not-verified'});return {ok:true,artifacts:[rel(ctx.dir,file)]};})
 };
}
