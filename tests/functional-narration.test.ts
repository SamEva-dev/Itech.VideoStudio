import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {validateFunctionalNarration,produceFunctionalNarration} from '../src/agent/functional-narration.mjs';
import {pollProduction} from '../src/agent/production.ts';
import {renderManifest,renderProduction} from '../src/agent/render-production.mjs';
import {runAgent} from '../src/agent/worker.ts';
const id=(n:number)=>`a1234567-1234-1234-1234-${String(n).padStart(12,'0')}`;
const base=new URL(`https://localhost/api/v1/production-worker/${id(1)}/${id(9)}`);
const segment={stepId:id(5),sha256:'A'.repeat(64),durationSeconds:6,actionCount:3,verificationCount:2};
const run={id:id(2),leaseId:id(3),projectId:id(4),scenarioId:id(6),scenarioRevision:2,narrationStudioRevision:1,functionalCapture:true,captureSegments:[segment],stage:'narration',state:'running'};
const bundle=()=>({version:1,mode:'script',model:'qwen:4b',workspaceId:id(1),projectId:id(4),scenarioId:id(6),revision:2,studioRevision:1,scenes:[{...segment,id:id(5),title:'Dashboard',given:'Dashboard is open',when:'Open demo properties',then:'List visible',actions:[{phase:'given',kind:'verify',target:'Dashboard',instruction:'Check heading'},{phase:'when',kind:'click',target:'Properties',instruction:'Click properties'},{phase:'then',kind:'verify',target:'List',instruction:'Check demo list'}],fr:null,en:null}]});
const signal=new AbortController().signal;
const profile={fr:{voice:'ff_siwis',speed:1},en:{voice:'af_heart',speed:1}};
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const ff=(args:string[])=>execFileSync('ffmpeg',['-nostdin','-v','error',...args],{timeout:30000});
const probe=(path:string)=>JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',path],{timeout:15000}).toString());
test('functional narration requires exact lease source and capture attestation',()=>{
 assert.doesNotThrow(()=>validateFunctionalNarration(bundle(),run,base));
 for(const mutate of [(b:any)=>b.revision++, (b:any)=>b.scenes[0].sha256='b'.repeat(64),(b:any)=>b.scenes[0].verificationCount=1,(b:any)=>b.scenes[0].actions[2].kind='click',(b:any)=>b.scenes.push(b.scenes[0]),(b:any)=>b.studioRevision=0,(b:any)=>b.mode='voice']){
  const b=bundle();mutate(b);assert.throws(()=>validateFunctionalNarration(b,run,base));
 }
});
test('script-only uses assigned local model and reviewed actions without audio upload',async()=>{
 const texts=await produceFunctionalNarration({bundle:bundle(),run,base,key:'test',signal,client:{models:async()=>['qwen:4b'],chat:async(model:string,prompt:string,input:any,schema:any)=>{
  assert.equal(model,'qwen:4b');assert.match(prompt,/operator-confirmed result/);assert.equal(input.confirmedVerificationCount,2);assert.equal(input.clipSeconds,6);assert.equal(input.reviewedActions[1].target,'Properties');assert.equal(schema.additionalProperties,false);return {fr:'La liste des biens de démonstration apparaît.',en:'The demo properties list appears.'};
 }},send:async()=>assert.fail('script must not upload media')});
 assert.equal(texts[0].stepId,id(5));assert.match(texts[0].fr,/liste/);
});
test('missing model and invalid AI output cannot mark narration ready',async()=>{
 for(const client of [{models:async()=>[]},{models:async()=>['qwen:4b'],chat:async()=>({fr:'<script>',en:'Bad'})}]){
  await assert.rejects(produceFunctionalNarration({bundle:bundle(),run,base,key:'test',signal,client,send:async()=>assert.fail()}));
 }
});
test('voice-only uses saved edited text, no model call, validates and hashes audio before transfer',{timeout:60000},async()=>{
 const b:any=bundle();b.mode='voice';b.model=null;b.scenes[0].fr='Script modifié manuellement.';b.scenes[0].en='Manually edited script.';
 const calls:string[]=[];
 const texts=await produceFunctionalNarration({bundle:b,run,base,key:'test',signal,profile,client:{models:async()=>assert.fail('voice must not call Ollama')},backend:async(jobs:any[])=>{
  assert.deepEqual(jobs.map(x=>x.text),[b.scenes[0].fr,b.scenes[0].en]);
  // Real WAV fixture, not speech synthesis: verifies upload and format contract without the Kokoro model.
  for(const j of jobs)ff(['-f','lavfi','-i','sine=frequency=440:sample_rate=24000','-t','0.5','-c:a','pcm_s16le',j.output]);
 },send:async(url:URL,init:any)=>{assert.equal(url.searchParams.get('stepId'),id(5));assert.equal(url.searchParams.get('leaseId'),run.leaseId);assert.equal(url.searchParams.get('sha256'),hash(init.body));calls.push(url.searchParams.get('language')!);return Response.json({mediaId:id(calls.length+10)},{status:201});}});
 assert.deepEqual(calls,['fr','en']);assert.equal(texts[0].fr,b.scenes[0].fr);
});
test('functional narration claims dedicated endpoint, only successful texts complete upload',async()=>{
 const target=new URL(base.href.replace('production-worker','agent-heartbeat'));const calls:string[]=[];
 const send:typeof fetch=async(url,init)=>{calls.push(String(url));if(String(url).endsWith('/claim-functional-narration'))return Response.json({run,captureBundle:bundle()});const body=JSON.parse(String(init?.body));assert.equal(body.leaseId,run.leaseId);assert.deepEqual(body.texts,[{stepId:id(5),fr:'Texte.',en:'Text.'}]);return new Response(null,{status:204});};
 const result=await pollProduction(target,'test',signal,()=>assert.fail(),send,30000,undefined,undefined,false,false,async()=>[{stepId:id(5),fr:'Texte.',en:'Text.'}]);
 assert.equal(result,204);assert.ok(calls[0].endsWith('/claim-functional-narration'));assert.ok(calls[1].endsWith('/complete-narration-upload'));
});
test('script capability advertised only with flag and reported Ollama model',async()=>{
 for(const enabled of [false,true]){
  const ac=new AbortController();let advertised=false;const paths:string[]=[];
  await runAgent({IVS_API_ORIGIN:'https://example.com',IVS_WORKSPACE_ID:id(1),IVS_AGENT_ID:id(9),IVS_AGENT_KEY:'A'.repeat(64),IVS_PRODUCTION_ENABLED:'1',IVS_FUNCTIONAL_SCRIPT_ENABLED:enabled?'1':'0'},ac.signal,{enableJobs:true,collect:async()=>({version:'1',tools:['ollama'],ollamaModels:['qwen:4b'],hardware:{platform:'win32',architecture:'x64',logicalCpus:8,memoryMiB:1024}}),send:async(url,init)=>{paths.push(String(url));if(String(url).includes('agent-heartbeat'))advertised=JSON.parse(String(init?.body)).tools.includes('functional-script:v1');return new Response(null,{status:204});},sleep:async()=>ac.abort(),log:()=>{}});
  assert.equal(advertised,enabled);assert.equal(paths.some(p=>p.endsWith('/claim-functional-narration')),enabled);
 }
});
test('functional render with no voice exports real silent MP4; subtitle is optional per language',{timeout:120000},async()=>{
 const root=await mkdtemp(join(tmpdir(),'ivs-functional-render-'));try{
  const path=join(root,'clip.mp4');ff(['-f','lavfi','-i','testsrc2=s=320x180:r=30','-t','1','-c:v','libx264','-pix_fmt','yuv420p',path]);
  const bytes=await readFile(path),video={id:id(8),bytes:bytes.length,sha256:hash(bytes),contentType:'video/mp4'};
  const b={version:4,workspaceId:id(1),projectId:id(4),scenarioId:id(6),revision:2,studioRevision:1,format:'1:1',scenes:[{stepId:id(5),fr:'Texte français',en:'',subtitleFr:'Texte français',subtitleEn:'',duration:1,zoom:100,transition:'cut',video,voiceFr:null,voiceEn:null}]};
  const plan=renderManifest(b,run);assert.equal(plan.inputs.length,1);assert.equal(plan.manifest.scenes[0].audio.fr,null);
  assert.throws(()=>renderManifest(b,{...run,functionalCapture:false}));
  const files=new Map<string,Buffer>();const send=async(url:URL,init:any)=>{if(url.pathname.includes('render-inputs'))return new Response(bytes,{headers:{'Content-Type':'video/mp4'}});const body=init.body as Buffer;assert.equal(hash(body),url.searchParams.get('sha256'));files.set(url.searchParams.get('language')+'-'+url.searchParams.get('kind'),body);return Response.json({mediaId:id(10)},{status:201});};
  assert.equal(await renderProduction({bundle:b,base,run,key:'test',signal,send,outputRoot:join(root,'renders')}),true);
  assert.deepEqual([...files.keys()].sort(),['en-video','fr-subtitle','fr-video']);assert.match(files.get('fr-subtitle')!.toString(),/Texte français/);
  for(const lang of ['fr','en']){const p=join(root,lang+'.mp4');await writeFile(p,files.get(lang+'-video')!);const info=probe(p);assert.equal(info.streams.find((s:any)=>s.codec_type==='video').nb_frames,'30');assert.equal(info.streams.some((s:any)=>s.codec_type==='subtitle'),lang==='fr');const pcm=execFileSync('ffmpeg',['-v','error','-i',p,'-map','0:a:0','-f','s16le','-'],{timeout:15000});assert.ok(pcm.every(x=>x===0));}
 }finally{await rm(root,{recursive:true,force:true});}
});
test('functional narration distinguishes reviewed demo input and field checks without sending literal fields',async()=>{
 const b:any=bundle(),s=b.scenes[0];s.actions=[{phase:'given',kind:'verify',target:'Form',instruction:'visible',hasDemoValue:false},{phase:'when',kind:'fill',target:'Name',instruction:'Fill demo name',hasDemoValue:true},{phase:'then',kind:'verify',target:'Name',instruction:'value',hasDemoValue:true}];
 const proof={automaticCount:3,automaticVerificationCount:2,automaticInputCount:1,automaticFieldCheckCount:1};
 Object.assign(s,proof);
 const autoRun={...run,automation:{routes:[],verifyVisible:true,formRoutes:['/properties/new']},captureSegments:[{...segment,...proof}]};
 assert.doesNotThrow(()=>validateFunctionalNarration(b,autoRun,base));
 assert.throws(()=>validateFunctionalNarration({...b,scenes:[{...s,automaticInputCount:2}]},autoRun,base));
 await produceFunctionalNarration({bundle:b,run:autoRun,base,key:'test',signal,client:{models:async()=>['qwen:4b'],chat:async(_model:string,prompt:string,input:any)=>{
  assert.equal(input.automaticInputCount,1);assert.equal(input.automaticFieldCheckCount,1);assert.match(prompt,/not proof of persistence/);assert.ok(!input.reviewedActions.some(a=>Object.hasOwn(a,'demoValue')));
  return {fr:'Le champ de démonstration a été renseigné.',en:'The demonstration field is filled.'};
 }},send:async()=>assert.fail()});
});
test('targeted manual recapture keeps zero automation proof under the original production policy',()=>{
 const b:any=bundle(),scene=b.scenes[0];
 scene.actions=[{phase:'given',kind:'verify',target:'Form',instruction:'visible',hasDemoValue:false},{phase:'when',kind:'fill',target:'Name',instruction:'Fill demo name',hasDemoValue:true},{phase:'then',kind:'verify',target:'Name',instruction:'value',hasDemoValue:true}];
 const proof={automaticCount:0,automaticVerificationCount:0,automaticInputCount:0,automaticFieldCheckCount:0};
 Object.assign(scene,proof);
 const target={...run,id:id(22),leaseId:id(23),automation:{routes:[],verifyVisible:true,formRoutes:['/properties/new']},captureSegments:[{...segment,...proof}]};
 assert.doesNotThrow(()=>validateFunctionalNarration(b,target,base));
 assert.throws(()=>validateFunctionalNarration(b,{...target,captureSegments:[segment]},base));
 assert.throws(()=>validateFunctionalNarration({...b,scenes:[{...scene,id:id(99)}]},target,base));
 assert.throws(()=>validateFunctionalNarration({...b,scenes:[scene,{...scene,id:id(99)}]},target,base));
});
test('generated script uses clip-specific spoken word targets and one concise retry',async()=>{
 const {narrationBudget,narrationWordCount,generateFunctionalScript}=await import('../src/agent/functional-narration.mjs');
 assert.ok(narrationBudget(6,'fr').maxWords<narrationBudget(18,'fr').maxWords);
 assert.equal(narrationWordCount("L'utilisateur ouvre l’écran d’accueil."),4);
 assert.throws(()=>narrationBudget(0,'fr'));
 let calls=0;
 const first={fr:'Nous allons maintenant découvrir ensemble comment ouvrir la liste des biens de démonstration depuis le tableau de bord.',en:'We are now going to discover together how to open the demonstration property list from the dashboard.'};
 const shorter={fr:'Depuis le tableau de bord, ouvrez la liste des biens.',en:'Open the property list from the dashboard.'};
 const result=await generateFunctionalScript(bundle(),{models:async()=>['qwen:4b'],chat:async(_model:string,prompt:string,input:any)=>{
  assert.equal(input.spokenWordBudget.fr.targetWords,narrationBudget(6,'fr').targetWords);
  if(++calls===1){assert.match(prompt,/chronology/);return first;}
  assert.match(prompt,/Concision pass/);assert.deepEqual(input.previousNarration,first);return shorter;
 }},signal);
 assert.equal(calls,2);assert.equal(result[0].fr,shorter.fr);
});
test('failed or expanding concision pass keeps the first valid draft, never truncates',async()=>{
 const {generateFunctionalScript}=await import('../src/agent/functional-narration.mjs');
 const first={fr:'Nous ouvrons maintenant la liste des biens de démonstration depuis le tableau de bord pour observer son contenu.',en:'We now open the demonstration property list from the dashboard to observe its contents.'};
 for(const retry of [null,{fr:'<invalid>',en:'Invalid'},{fr:'Oui.',en:first.en+' More unnecessary words.'}]){
  let calls=0;
  const result=await generateFunctionalScript(bundle(),{models:async()=>['qwen:4b'],chat:async()=>{if(++calls===1)return first;if(retry===null)throw Error('model unavailable');return retry;}},signal);
  assert.equal(calls,2);assert.equal(result[0].fr,first.fr);assert.equal(result[0].en,first.en);
 }
});
test('translated script preserves the saved source verbatim and targets spoken delivery',async()=>{
 const {translateFunctionalScript}=await import('../src/agent/functional-narration.mjs');
 const b:any=bundle();b.version=2;b.mode='translate';b.sourceLanguage='fr';b.languages=['en'];b.scenes[0].fr='Depuis le tableau de bord, ouvrez la liste des biens.';
 const result=await translateFunctionalScript(b,{models:async()=>['qwen:4b'],chat:async(_model:string,prompt:string,input:any)=>{assert.match(prompt,/preserve all source facts/);assert.equal(input.text,b.scenes[0].fr);assert.ok(input.spokenWordBudget.en);return {en:'Open the property list from the dashboard.'};}},signal);
 assert.equal(result[0].fr,b.scenes[0].fr);
});

test('authored narration blocks are ordered editorial hints, never capture proof',async()=>{
 const b:any=bundle();b.scenes[0].authoredFr='Premier paragraphe.\n\nDeuxième paragraphe.';b.scenes[0].authoredEn='English draft.';b.scenes[0].editorialTransition='fade';
 const texts=await produceFunctionalNarration({bundle:b,run,base,key:'test',signal,client:{models:async()=>['qwen:4b'],chat:async(_model:string,prompt:string,input:any)=>{
  assert.match(prompt,/optional editorial drafts, not proof/);
  assert.equal(input.authoredNarration.fr,b.scenes[0].authoredFr);
  assert.equal(input.authoredNarration.en,'English draft.');
  assert.equal(input.editorialTransition,'fade');
  assert.equal(input.confirmedVerificationCount,2);
  return {fr:'La liste apparaît.',en:'The list appears.'};
 }},send:async()=>assert.fail()});
 assert.equal(texts[0].fr,'La liste apparaît.');
 b.scenes[0].authoredFr='x'.repeat(4001);
 assert.throws(()=>validateFunctionalNarration(b,run,base));
});

test('style and continuity are bounded editorial context, not evidence',async()=>{
 const b:any=bundle();b.editorialStyle='Training';b.scenes.push({...b.scenes[0],id:id(8),title:'Next section'});
 const r={...run,captureSegments:[segment,{...segment,stepId:id(8)}]};
 let i=0;
 const texts=await produceFunctionalNarration({bundle:b,run:r,base,key:'test',signal,client:{models:async()=>['qwen:4b'],chat:async(_model:string,prompt:string,input:any)=>{
  assert.match(prompt,/Pedagogical/);assert.match(prompt,/not evidence/);assert.equal(input.scenePosition.index,++i);
  if(i===1)assert.equal(input.previousSceneNarration,undefined);else assert.equal(input.previousSceneNarration.fr,'Ouvrez la liste.\nConsultez son contenu.');
  return {fr:'Ouvrez la liste.\nConsultez son contenu.',en:'Open the list.\nReview its contents.'};
 }}});
 assert.equal(texts.length,2);assert.equal(i,2);
 b.editorialStyle='arbitrary instruction';assert.throws(()=>validateFunctionalNarration(b,r,base));
});
test('translation keeps blocks and never shortens a longer saved text by retry',async()=>{
 const {translateFunctionalScript}=await import('../src/agent/functional-narration.mjs');
 const b:any=bundle();b.version=2;b.mode='translate';b.sourceLanguage='fr';b.languages=['en'];b.scenes[0].fr='Bonjour.\nVoici la liste.';
 let calls=0;
 const result=await translateFunctionalScript(b,{models:async()=>['qwen:4b'],chat:async()=>{calls++;return {en:'Welcome to the recorded demonstration of this application.\nHere is the list that appears on the screen after opening the corresponding section.'};}},signal);
 assert.equal(calls,1);assert.equal(result[0].fr,b.scenes[0].fr);assert.match(result[0].en,/\n/);
 await assert.rejects(()=>translateFunctionalScript(b,{models:async()=>['qwen:4b'],chat:async()=>({en:'Welcome. Here is the list.'})},signal));
});
