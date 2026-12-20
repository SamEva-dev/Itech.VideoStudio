import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {renderManifest,renderProduction} from '../src/agent/render-production.mjs';
import {runAgent} from '../src/agent/worker.ts';
const uid=(n:number)=>`12345678-1234-1234-1234-${String(n).padStart(12,'0')}`;
const source={workspaceId:uid(1),projectId:uid(2),scenarioId:uid(3),revision:1};
const run={id:uid(4),leaseId:uid(5),projectId:source.projectId,scenarioId:source.scenarioId,scenarioRevision:1,narrationStudioRevision:2};
const base=new URL(`https://localhost/api/v1/production-worker/${source.workspaceId}/${uid(7)}`);
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const ff=(args:string[])=>execFileSync('ffmpeg',['-nostdin','-v','error',...args],{timeout:30000});
const fp=(path:string)=>JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',path],{timeout:15000}).toString());
const env={IVS_API_ORIGIN:'https://example.com',IVS_WORKSPACE_ID:uid(1),IVS_AGENT_ID:uid(7),IVS_AGENT_KEY:'A'.repeat(64)};
const collect=async()=>({version:'0.2.0',tools:['ollama'],ollamaModels:['qwen:4b'],hardware:{platform:'win32',architecture:'x64',logicalCpus:8,memoryMiB:16384}});
async function fixture(fn:(root:string,packageBundle:any,planBundle:any,blobs:Map<string,Buffer>)=>Promise<void>){
 const root=await mkdtemp(join(tmpdir(),'ivs-studio-render-'));try{
  ff(['-f','lavfi','-i','testsrc2=s=320x180:r=30','-t','2','-c:v','libx264','-pix_fmt','yuv420p',join(root,'clip.mp4')]);
  for(const [lang,duration] of [['fr','1.2'],['en','0.5']])ff(['-f','lavfi','-i','sine=frequency=440:sample_rate=24000','-t',duration,'-c:a','pcm_s16le',join(root,lang+'.wav')]);
  const blobs=new Map<string,Buffer>();const ref=async(n:number,name:string,contentType:string)=>{const bytes=await readFile(join(root,name)),id=uid(n);blobs.set(id,bytes);return {id,bytes:bytes.length,sha256:hash(bytes),contentType};};
  const plan={...source,version:1,studioRevision:2,format:'1:1',scenes:[{stepId:uid(6),fr:'Bonjour à tous.',en:'Hello everyone.',subtitleFr:'Bonjour !',subtitleEn:'Hello!',duration:1,zoom:125,transition:'fade',video:await ref(8,'clip.mp4','video/mp4'),voiceFr:await ref(9,'fr.wav','audio/wav'),voiceEn:await ref(10,'en.wav','audio/wav')}]};
  await fn(root,null,plan,blobs);
 }finally{await rm(root,{recursive:true,force:true});}
}
test('direct Studio render accepts reviewed draft revision 1 without a scenario or source SRT', {timeout:90000},()=>fixture(async(root,_bundle,plan,blobs)=>{
 const empty='00000000-0000-0000-0000-000000000000';
 const directRun={...run,scenarioId:empty,scenarioRevision:0,narrationStudioRevision:1,directStudioRender:true};
 const bundle={...plan,scenarioId:empty,revision:0,studioRevision:1,directStudioRender:true};
 assert.throws(()=>renderManifest({...bundle,directStudioRender:false},directRun));
 assert.throws(()=>renderManifest(bundle,{...directRun,directStudioRender:false}));
 assert.throws(()=>renderManifest({...bundle,studioRevision:2},directRun));
 const files=new Map<string,Buffer>();const send=async(url:URL,init:RequestInit)=>{assert.equal(url.searchParams.get('leaseId'),directRun.leaseId);if(url.pathname.includes('render-inputs')){const id=url.pathname.split('/').at(-1)!;return new Response(blobs.get(id),{headers:{'Content-Type':id===uid(8)?'video/mp4':'audio/wav'}});}const body=init.body as Buffer;assert.equal(hash(body),url.searchParams.get('sha256'));files.set(url.searchParams.get('language')+'-'+url.searchParams.get('kind'),body);return Response.json({mediaId:uid(12)},{status:201});};
 assert.equal(await renderProduction({bundle,base,run:directRun,key:'test',signal:new AbortController().signal,send,outputRoot:join(root,'direct')}),true);
 assert.equal(files.size,4);
 for(const lang of ['fr','en']){const path=join(root,lang+'-direct.mp4');await writeFile(path,files.get(lang+'-video')!);const p=fp(path);assert.equal(p.streams.find((s:any)=>s.codec_type==='video').codec_name,'h264');assert.equal(p.streams.find((s:any)=>s.codec_type==='audio').codec_name,'aac');assert.equal(p.streams.find((s:any)=>s.codec_type==='subtitle').codec_name,'mov_text');assert.match(files.get(lang+'-subtitle')!.toString(),lang==='fr'?/Bonjour !/:/Hello!/);}
}));
test('direct render advertised and polled only with explicit opt-in and FFmpeg tools',async()=>{
 for(const [enabled,tools] of [[true,['ffmpeg','ffprobe']],[false,['ffmpeg','ffprobe']],[true,['ffmpeg']]] as const){
  const c=new AbortController();let advertised=false;const paths:string[]=[];
  await runAgent({...env,IVS_PRODUCTION_ENABLED:'1',IVS_RENDER_ENABLED:enabled?'1':'0'},c.signal,{enableJobs:true,collect:async()=>({...await collect(),tools:[...tools]}),send:async(url,init)=>{paths.push(String(url));if(String(url).includes('/agent-heartbeat/'))advertised=JSON.parse(String(init?.body)).tools.includes('studio-render:v1');return new Response(null,{status:204});},sleep:async()=>c.abort(),log:()=>{}});
  assert.equal(advertised,enabled&&tools.length===2);assert.equal(paths.some(p=>p.endsWith('/claim-render')),enabled);
 }
});
test('modern direct FR-only two-scene private export with one voiced scene and one silent scene', {timeout:90000},()=>fixture(async(root,_bundle,plan,blobs)=>{
 const empty='00000000-0000-0000-0000-000000000000';
 const directRun={...run,scenarioId:empty,scenarioRevision:0,narrationStudioRevision:1,directStudioRender:true,renderLanguages:['fr']};
 const first={...plan.scenes[0],en:'',subtitleEn:'',voiceEn:null};
 const second={...first,stepId:uid(16),fr:'',subtitleFr:'',voiceFr:null,transition:'cut',zoom:100};
 const bundle={...plan,version:6,languages:['fr'],scenarioId:empty,revision:0,studioRevision:1,directStudioRender:true,scenes:[first,second]};
 assert.throws(()=>renderManifest({...bundle,languages:['en']},directRun));
 assert.throws(()=>renderManifest(bundle,{...directRun,renderLanguages:null}));
 assert.throws(()=>renderManifest({...bundle,version:5},directRun));
 assert.throws(()=>renderManifest({...bundle,scenes:[{...first,voiceEn:plan.scenes[0].voiceEn}]},directRun));
 const prepared=renderManifest(bundle,directRun);assert.equal(prepared.inputs.length,2);
 const files=new Map<string,Buffer>();const send=async(url:URL,init:RequestInit)=>{assert.equal(url.searchParams.get('leaseId'),directRun.leaseId);if(url.pathname.includes('render-inputs')){const id=url.pathname.split('/').at(-1)!;assert.notEqual(id,uid(10));return new Response(blobs.get(id),{headers:{'Content-Type':id===uid(8)?'video/mp4':'audio/wav'}});}const body=init.body as Buffer;assert.equal(hash(body),url.searchParams.get('sha256'));files.set(url.searchParams.get('language')+'-'+url.searchParams.get('kind'),body);return Response.json({mediaId:uid(12)},{status:201});};
 assert.equal(await renderProduction({bundle,base,run:directRun,key:'test',signal:new AbortController().signal,send,outputRoot:join(root,'modern')}),true);
 assert.deepEqual([...files.keys()].sort(),['fr-subtitle','fr-video']);assert.match(files.get('fr-subtitle')!.toString(),/Bonjour !/);
 const path=join(root,'fr-final.mp4');await writeFile(path,files.get('fr-video')!);const p=fp(path);assert.equal(p.streams.find((s:any)=>s.codec_type==='video').codec_name,'h264');assert.equal(p.streams.find((s:any)=>s.codec_type==='audio').codec_name,'aac');assert.ok(Number(p.format.duration)>=2);
}));
