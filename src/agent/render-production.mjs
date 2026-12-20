import {createHash} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {mkdir,mkdtemp,rm,readFile,lstat,realpath} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {renderScenes,validateManifest} from '../core/scene-render.mjs';
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const fail=()=>{throw Error('RENDER_PRODUCTION_INVALID');};
const languages=['fr','en'];
const formats=['16:9','9:16','1:1'];
const asset=(a,types)=>a&&guid.test(a.id)&&Number.isSafeInteger(a.bytes)&&a.bytes>=16&&a.bytes<=52428800&&/^[a-f0-9]{64}$/i.test(a.sha256)&&types.includes(a.contentType);
export function renderManifest(bundle,run){
 const direct=run.directStudioRender===true,modern=bundle?.version===6,optional=[4,5,6].includes(bundle?.version);
 if(modern?(!direct||run.functionalCapture===true||!Array.isArray(run.renderLanguages)):optional&&run.functionalCapture!==true||run.renderLanguages!=null)fail();
 const empty='00000000-0000-0000-0000-000000000000';
 if(direct?(bundle?.directStudioRender!==true||run.scenarioId!==empty||run.scenarioRevision!==0):(bundle?.directStudioRender===true||run.scenarioId===empty||!Number.isSafeInteger(run.scenarioRevision)||run.scenarioRevision<1))fail();
 if(!bundle||![1,2,3,4,5,6].includes(bundle.version)||!['workspaceId','projectId','scenarioId'].every(k=>guid.test(bundle[k]))||bundle.projectId!==run.projectId||bundle.scenarioId!==run.scenarioId||bundle.revision!==run.scenarioRevision||bundle.studioRevision!==run.narrationStudioRevision||!Number.isSafeInteger(bundle.studioRevision)||bundle.studioRevision<(direct||optional?1:2)||!formats.includes(bundle.format)||!Array.isArray(bundle.scenes)||bundle.scenes.length<1||bundle.scenes.length>20)fail();
 const ls=[5,6].includes(bundle.version)?bundle.languages:languages;
 const expected=modern?run.renderLanguages:run.languagePolicy?.exportLanguages??languages;
 if(!Array.isArray(ls)||ls.length<1||ls.length>2||new Set(ls).size!==ls.length||!ls.every(l=>languages.includes(l))||JSON.stringify(ls)!==JSON.stringify(expected)||bundle.version===5&&(!run.functionalCapture||direct))fail();
 // Reuse a verified asset only within this lease's render plan. Preserve the existing
 // logical size limit, and reject contradictory metadata before any network access.
 const inputs=[],assets=new Map(),seen=new Set(),extras={};let logicalBytes=0;
 const addInput=(asset,path)=>{
  logicalBytes+=asset.bytes;if(logicalBytes>1073741824)fail();
  const id=asset.id.toLowerCase(),previous=assets.get(id);
  if(previous){if(previous.bytes!==asset.bytes||previous.sha256.toLowerCase()!==asset.sha256.toLowerCase()||previous.contentType!==asset.contentType)fail();return previous.path;}
  const entry={...asset,path};assets.set(id,entry);inputs.push(entry);return path;
 };
 const scenes=bundle.scenes.map((s,i)=>{
  if(!guid.test(s.stepId)||seen.has(s.stepId)||!asset(s.video,['video/mp4'])||(!optional||s.voiceFr!==null)&&!asset(s.voiceFr,['audio/wav','audio/x-wav'])||(!optional||s.voiceEn!==null)&&!asset(s.voiceEn,['audio/wav','audio/x-wav']))fail();seen.add(s.stepId);
  const video=addInput(s.video,`video-${s.stepId}.mp4`),audio={fr:`fr-${s.stepId}.wav`,en:`en-${s.stepId}.wav`};
  for(const [lang,voice] of [['fr',s.voiceFr],['en',s.voiceEn]]){if(!ls.includes(lang)){if(voice!==null)fail();audio[lang]=null;}else if(optional&&voice===null)audio[lang]=null;else audio[lang]=addInput(voice,audio[lang]);}
  let brand;
  if(s.brand!=null){if(![2,3,4,5,6].includes(bundle.version)||typeof s.brand!=='object')fail();const {logo,intro,outro,...settings}=s.brand;brand={...settings,logo:null};
   for(const [kind,value,allowed] of [['intro',intro,i===0],['outro',outro,i===bundle.scenes.length-1]])if(value!=null){if(![3,4,5,6].includes(bundle.version)||!allowed||!asset(value,['video/mp4']))fail();const path=`${kind}.mp4`;extras[kind]=addInput(value,path);}
   if(logo!=null){if(!asset(logo,['image/png','image/jpeg'])||logo.bytes>5242880)fail();const path=`logo-${s.stepId}.${logo.contentType==='image/png'?'png':'jpg'}`;brand.logo=addInput(logo,path);}}
  if(s.highlight!=null&&![3,4,5,6].includes(bundle.version)||s.focus!=null&&![5,6].includes(bundle.version))fail();
  return {brand,...(s.highlight!=null?{highlight:s.highlight}:{}),...(s.focus!=null?{focus:s.focus}:{}),id:s.stepId,kind:'clip',video,audio,narration:{fr:s.fr,en:s.en},duration:s.duration,zoom:s.zoom,transition:s.transition,subtitles:{fr:optional?s.subtitleFr:s.subtitleFr||s.fr,en:optional?s.subtitleEn:s.subtitleEn||s.en}};
 });
 if(bundle.music!=null){if(![3,4,5,6].includes(bundle.version)||!asset(bundle.music,['audio/wav','audio/x-wav']))fail();extras.music=addInput(bundle.music,'music.wav');}
 if(bundle.version===2&&!scenes.some(s=>s.brand)||bundle.version===3&&Object.keys(extras).length===0&&!scenes.some(s=>s.highlight))fail();
 return {manifest:validateManifest({version:1,id:run.id,publicationApproved:false,privacyReviewed:true,...(optional?{optionalNarration:true}:{}),...([5,6].includes(bundle.version)?{languages:ls}:{}),scenes,...extras}),format:bundle.format,inputs};
}
async function fetchInputOnce({base,run,key,signal,send,root,input}){
 const url=new URL(`${base.pathname}/${run.id}/render-inputs/${input.id}`,base);url.searchParams.set('leaseId',run.leaseId);
 const s=AbortSignal.any([signal,AbortSignal.timeout(120000)]);let r;
 try{r=await send(url,{headers:{'X-Agent-Key':key},redirect:'error',signal:s});}
 catch{signal.throwIfAborted();throw Object.assign(Error('RENDER_INPUT_RETRY'),{retryMs:1000});}
 if(r.status!==200||!r.body||r.headers.get('Content-Type')!==input.contentType){const retry=[408,429,500,502,503,504].includes(r.status);const seconds=Number(r.headers.get('Retry-After'));await r.body?.cancel();if(retry)throw Object.assign(Error('RENDER_INPUT_RETRY'),{retryMs:seconds>0&&Number.isFinite(seconds)?Math.min(60000,seconds*1000):r.status===429?60000:1000});fail();}
 let count=0;const hash=createHash('sha256');const check=new Transform({transform(chunk,_,cb){count+=chunk.length;if(count>input.bytes){cb(Error('RENDER_INPUT_LENGTH'));return;}hash.update(chunk);cb(null,chunk);}});
 try{await pipeline(Readable.fromWeb(r.body),check,createWriteStream(join(root,input.path),{flags:'wx',mode:0o600}),{signal:s});}
 catch(e){signal.throwIfAborted();if(s.aborted||['ERR_STREAM_PREMATURE_CLOSE','ECONNRESET','ETIMEDOUT','UND_ERR_SOCKET'].includes(e?.code)||['ECONNRESET','ETIMEDOUT','UND_ERR_SOCKET'].includes(e?.cause?.code))throw Object.assign(Error('RENDER_INPUT_RETRY'),{retryMs:1000});throw e;}
 if(count<input.bytes)throw Object.assign(Error('RENDER_INPUT_RETRY'),{retryMs:1000});
 if(count!==input.bytes||hash.digest('hex')!==input.sha256.toLowerCase())fail();
}
async function fetchInput(args){for(let i=0;i<4;i++){try{return await fetchInputOnce(args);}catch(e){args.signal.throwIfAborted();await rm(join(args.root,args.input.path),{force:true});if(i===3||!e.retryMs)throw e;await args.sleep(e.retryMs,undefined,{signal:args.signal});}}}
async function upload({path,kind,language,base,run,key,signal,send,sleep}){
 const st=await lstat(path),max=kind==='video'?209715200:1048576;if(!st.isFile()||st.size<16||st.size>max||await realpath(path)!==path)fail();
 const bytes=await readFile(path);if(bytes.length!==st.size)fail();const sha=createHash('sha256').update(bytes).digest('hex');
 const url=new URL(`${base.pathname}/${run.id}/export-assets`,base);for(const [k,v] of Object.entries({leaseId:run.leaseId,language,kind,sha256:sha}))url.searchParams.set(k,v);
 for(let i=0;i<4;i++){
  signal.throwIfAborted();let r;try{r=await send(url,{method:'POST',headers:{'X-Agent-Key':key,'Content-Type':kind==='video'?'video/mp4':'application/x-subrip','Content-Length':String(bytes.length)},body:bytes,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(55000)])});}catch{signal.throwIfAborted();}
  let wait=1000*(i+1);if(r){if(r.status===200||r.status===201){let result;try{result=await r.json();}catch{signal.throwIfAborted();if(i<3)await sleep(wait,undefined,{signal});continue;}if(!guid.test(result?.mediaId??''))fail();return;}if(r.status===429){const t=Number(r.headers.get('Retry-After'));wait=Number.isFinite(t)&&t>0?Math.min(60000,t*1000):60000;}await r.body?.cancel();if(![408,429,500,502,503,504].includes(r.status))fail();}
  if(i<3)await sleep(wait,undefined,{signal});
 }fail();
}
export async function renderProduction({bundle,base,run,key,signal,send=fetch,render=renderScenes,outputRoot='output/core/orchestrated-renders',sleep=delay,progress=()=>{}}){
 if(!guid.test(run.id)||!guid.test(run.leaseId)||bundle?.workspaceId?.toLowerCase()!==base.pathname.split('/').at(-2)?.toLowerCase())fail();
 const plan=renderManifest(bundle,run);signal.throwIfAborted();const root=await mkdtemp(join(tmpdir(),'ivs-render-'));
 try{
  for(const input of plan.inputs){signal.throwIfAborted();await fetchInput({base,run,key,signal,send,root,input,sleep});}
  await mkdir(resolve(outputRoot),{recursive:true});
  const result=await render({manifest:plan.manifest,inputRoot:root,outputRoot,format:plan.format,approve:()=>true,signal,progress});
  if(result?.status!=='generic-render-complete'||result.publicationApproved!==false||result.id!==run.id||result.format!==plan.format)fail();
  const dir=await realpath(result.dir);
  for(const language of plan.manifest.languages??languages){const l=result.languages?.[language],stem=`${run.id}-${language.toUpperCase()}`;const needsSubtitles=!plan.manifest.optionalNarration||plan.manifest.scenes.some(s=>s.subtitles?.[language]);
   if(l?.file!==stem+'.mp4'||l.srt!==(needsSubtitles?stem+'.srt':null))fail();for(const [kind,name] of [['video',l.file],...(needsSubtitles?[['subtitle',l.srt]]:[])])await upload({path:join(dir,name),kind,language,base,run,key,signal,send,sleep});}
  return true;
 }finally{await rm(root,{recursive:true,force:true});}
}
