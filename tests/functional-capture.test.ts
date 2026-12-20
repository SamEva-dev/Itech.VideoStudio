import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {validateFunctionalBundle,resolveCandidate,performAction,inspectCandidate,functionalBrowserHeadless} from '../src/agent/functional-capture.mjs';
import {verifyTour} from '../src/core/verify-tour.mjs';
import {uploadVerifiedCapture} from '../src/agent/capture-upload.mjs';
const signal=new AbortController().signal;
const action=(phase:string,kind:string):{phase:string;kind:string;target:string;instruction:string;demoValue?:string}=>({phase,kind,target:'Dashboard',instruction:'Observe the dashboard'});
function bundle(){
 const origin='http://localhost:4200';
 return {version:2,scenario:{id:randomUUID(),workspaceId:randomUUID(),projectId:randomUUID(),revision:4,appOrigin:origin,mode:'assisted'},application:{url:origin+'/home',environment:'Local',allowedOrigins:[origin,'http://localhost:5000']},model:'qwen:4b',scenes:[{id:randomUUID(),title:'Dashboard',plan:{actions:[action('given','verify'),action('when','click'),action('then','verify')],blockers:[]}}]};
}
test('functional bundle accepts only assisted, authorized, reviewed-shaped local/staging scenes',()=>{
 const b=bundle();const v=validateFunctionalBundle(b);assert.deepEqual(v.navigationOrigins,[b.scenario.appOrigin]);assert.equal(v.origins.length,2);
 for(const modify of [(x:any)=>x.application.environment='Production',(x:any)=>x.scenario.mode='dry-run',(x:any)=>x.scenes[0].plan.blockers=['missing'],(x:any)=>x.scenes[0].plan.actions[2].kind='click',(x:any)=>x.application.allowedOrigins=[],(x:any)=>x.application.url='https://evil.test']){
  const copy=bundle();modify(copy);assert.throws(()=>validateFunctionalBundle(copy));
 }
});
function handles(labels:string[]){return labels.map(label=>({evaluate:async()=>({kind:'button',label}),dispose:async()=>{},click:async()=>assert.fail('Unapproved click')}));}
test('model can select only an observed candidate, no selector or arbitrary payload',async()=>{
 const hs=handles(['Dashboard','Settings']),page={locator:()=>({elementHandles:async()=>hs})};const a={...action('when','click'),target:'Open dashboard'};
 const client={chat:async(_model:any,_system:any,input:any)=>{assert.deepEqual(input.candidates,[{id:'c1',kind:'button',label:'Dashboard'},{id:'c2',kind:'button',label:'Settings'}]);return {id:'c1'};}};
 const result=await resolveCandidate(page,a,client,'qwen:4b',signal);assert.equal(result.chosen.handle,hs[0]);await result.release();
 for(const bad of [{id:'button:nth-child(1)'},{id:'c1',command:'click'},{id:null}])await assert.rejects(resolveCandidate(page,a,{chat:async()=>bad},'qwen:4b',signal),/UNRESOLVED/);
});
test('ambiguous observed label is rejected even when model chooses an ID',async()=>{
 const page={locator:()=>({elementHandles:async()=>handles(['Dashboard','Dashboard'])})};
 await assert.rejects(resolveCandidate(page,action('when','click'),{chat:async()=>({id:'c1'})},'qwen:4b',signal),/UNRESOLVED/);
});
test('operator refusal prevents action and no verification is fabricated',async()=>{
 const origin='http://localhost:4200',page={url:()=>origin+'/home',locator:()=>({elementHandles:async()=>handles(['Dashboard'])})},session={page:()=>page,activeId:()=> 'tab-1',list:()=>[{}]};
 await assert.rejects(performAction({session,tab:'tab-1',origin,action:action('when','click'),client:{chat:async()=>({id:'c1'})},model:'qwen:4b',approve:async()=>false,signal}),/DECLINED/);
});
let ffmpeg=true;try{execFileSync('ffmpeg',['-version'],{stdio:'ignore'});execFileSync('ffprobe',['-version'],{stdio:'ignore'});}catch{ffmpeg=false;}
test('functional scene MP4 is probed, proof is bound to the reviewed plan, and upload uses the scene GUID',{skip:!ffmpeg},async()=>{
 const b=bundle(),root=await mkdtemp(join(tmpdir(),'ivs-functional-'));
 try{
  const id=b.scenes[0].id,folder='scene-'+id,clip=folder+'/segment-'+randomUUID()+'.mp4',path=join(root,clip);await mkdir(join(root,folder));
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=1920x1080:r=30:d=6','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',path],{timeout:30000});
  const bytes=await readFile(path),sha256=createHash('sha256').update(bytes).digest('hex'),reportPath=join(root,'report.json');
  const report:{version:number;status:string;publicationApproved:boolean;humanFinalReviewRequired:boolean;source:any;steps:{stepId:string;action:string;clip:string;sha256:string;frames:number;durationSeconds:number;actionCount:number;verificationCount:number;automaticCount?:number;automaticVerificationCount?:number;automaticInputCount?:number;automaticFieldCheckCount?:number}[]}={version:2,status:'functional-tour-captured',publicationApproved:false,humanFinalReviewRequired:true,source:{workspaceId:b.scenario.workspaceId,projectId:b.scenario.projectId,scenarioId:b.scenario.id,revision:b.scenario.revision},steps:[{stepId:id,action:'functional-scene',clip,sha256,frames:180,durationSeconds:6,actionCount:3,verificationCount:2}]};
  const save=()=>writeFile(reportPath,JSON.stringify(report));await save();assert.equal((await verifyTour(reportPath)).steps[0].actionCount,3);
  const opts={reportPath,bundle:b,base:new URL('https://localhost/api/worker'),runId:randomUUID(),leaseId:randomUUID(),key:'key',signal};
  let calls=0;await uploadVerifiedCapture({...opts,send:async(url:URL,init:any)=>{calls++;assert.ok(url.pathname.endsWith('/segments/'+id));assert.equal(url.searchParams.get('durationSeconds'),'6');assert.equal(url.searchParams.get('verificationCount'),'2');assert.deepEqual(init.body,bytes);return Response.json({mediaId:randomUUID()},{status:201});}});assert.equal(calls,1);
  report.steps[0].verificationCount=1;await save();await assert.rejects(uploadVerifiedCapture({...opts,send:async()=>assert.fail()}),/PROOF/);
  report.steps[0].durationSeconds=3;await save();await assert.rejects(verifyTour(reportPath),/STEP/);
  // The actual MP4 remains unchanged; automatic evidence is separately checked and transferred.
  const autoBundle={...b,automation:{routes:['/properties'],verifyVisible:true}};
  b.scenes[0].plan.actions[0].instruction='visible';b.scenes[0].plan.actions[1].kind='navigate';
  report.steps[0]={...report.steps[0],durationSeconds:6,verificationCount:2,automaticCount:2,automaticVerificationCount:1};
  await save();
  await uploadVerifiedCapture({...opts,bundle:autoBundle,send:async(url:URL)=>{assert.equal(url.searchParams.get('automaticCount'),'2');assert.equal(url.searchParams.get('automaticVerificationCount'),'1');return Response.json({mediaId:randomUUID()},{status:201});}});
  await assert.rejects(uploadVerifiedCapture({...opts,send:async()=>assert.fail()}),/PROOF/);
  report.steps[0].automaticVerificationCount=2;await save();await assert.rejects(uploadVerifiedCapture({...opts,bundle:autoBundle,send:async()=>assert.fail()}),/PROOF/);
  const formsBundle={...b,automation:{routes:[],verifyVisible:true,formRoutes:['/properties/new']}};
  b.scenes[0].plan.actions[1]={...b.scenes[0].plan.actions[1],kind:'fill',demoValue:'Démo 42'};
  b.scenes[0].plan.actions[2]={...b.scenes[0].plan.actions[2],instruction:'value',demoValue:'Démo 42'};
  report.steps[0]={...report.steps[0],automaticCount:3,automaticVerificationCount:2,automaticInputCount:1,automaticFieldCheckCount:1};
  await save();
  await uploadVerifiedCapture({...opts,bundle:formsBundle,send:async(url:URL)=>{assert.equal(url.searchParams.get('automaticInputCount'),'1');assert.equal(url.searchParams.get('automaticFieldCheckCount'),'1');return Response.json({mediaId:randomUUID()},{status:201});}});
  report.steps[0].automaticFieldCheckCount=2;await save();await assert.rejects(uploadVerifiedCapture({...opts,bundle:formsBundle,send:async()=>assert.fail()}),/PROOF/);


 }finally{await rm(root,{recursive:true,force:true});}
});
test('real Chromium fixture: DOM target resolution, actual click, observed result and masked sampled capture',{skip:!process.env.IVS_TEST_PLAYWRIGHT_MODULE},async()=>{
 const {createServer}=await import('node:http');
 const {createNavigationSession}=await import('../src/core/navigation.mjs');
 const {captureSegment,encodeSegment}=await import('../src/core/segment-capture.mjs');
 const {chromium}=await import(process.env.IVS_TEST_PLAYWRIGHT_MODULE!);
 const server=createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(req.url==='/property'?'<h1>Property details</h1><label>Demo field<input value="DEMO-PRIVATE"></label>':'<h1>Dashboard</h1><a href="/property">Properties</a><button type="button" style="display:none">Hidden</button><button type="button" data-private>Secret action</button>');});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',()=>r()));const origin='http://127.0.0.1:'+server.address().port;
 const root=await mkdtemp(join(tmpdir(),'ivs-functional-browser-'));let browser,session;
 try{
  browser=await chromium.launch({headless:true,...(process.env.IVS_TEST_CHROMIUM?{executablePath:process.env.IVS_TEST_CHROMIUM}:{})});
  session=await createNavigationSession(browser,{origins:[origin],allowLoopbackHttp:true});const tab=await session.open(origin);
  const names:string[]=[];const client={chat:async(_model:any,_system:any,input:any)=>{for(const c of input.candidates)names.push(c.label);return {id:input.candidates.find(c=>c.label===input.action.target||input.action.target==='Open Properties'&&c.label==='Properties')?.id??null};}};
  const approve=async()=>true;
  await performAction({session,tab,origin,action:{...action('when','click'),target:'Open Properties'},client,model:'fixture',approve,signal});
  assert.equal(session.page(tab).url(),origin+'/property');
  await performAction({session,tab,origin,action:{...action('then','verify'),target:'Property details'},client,model:'fixture',approve,signal});
  assert.ok(names.includes('Properties'));assert.ok(!names.includes('Hidden'));assert.ok(!names.includes('DEMO-PRIVATE'));assert.ok(!names.includes('Secret action'));
  let count=0;const segment=await captureSegment({session,stage:'demo-content',approve,review:async frames=>{count=frames.length;return frames.every(b=>b.length>24);},seconds:2,fps:2,signal,expectedUrl:origin+'/property',expectedTab:tab,outputRoot:root});
  assert.equal(count,4);const encoded=await encodeSegment({segment,approve});assert.equal(encoded.frames,60);assert.equal(encoded.durationSeconds,2);
 }finally{await session?.close();await browser?.close();await new Promise<void>(r=>server.close(()=>r()));await rm(root,{recursive:true,force:true});}
});

test('checkpoint transfer preserves the first verified scene if the next scene fails, and final transfer is not repeated',{skip:!ffmpeg,timeout:60000},async()=>{
 const {pollProduction}=await import('../src/agent/production.ts');
 const b=bundle(),root=await mkdtemp(join(tmpdir(),'ivs-functional-checkpoint-'));
 try{
  b.scenes.push({...b.scenes[0],id:randomUUID(),title:'Second'});
  const steps:any[]=[];
  for(const scene of b.scenes){
   const folder='scene-'+scene.id,clip=folder+'/segment-'+randomUUID()+'.mp4',path=join(root,clip);await mkdir(join(root,folder));
   if(!steps.length)execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=1920x1080:r=30:d=6','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',path],{timeout:30000});
   else await writeFile(path,await readFile(join(root,steps[0].clip)));
   const bytes=await readFile(path);steps.push({stepId:scene.id,action:'functional-scene',clip,sha256:createHash('sha256').update(bytes).digest('hex'),frames:180,durationSeconds:6,actionCount:3,verificationCount:2});
  }
  const header={version:2,status:'functional-tour-captured',publicationApproved:false,humanFinalReviewRequired:true,source:{workspaceId:b.scenario.workspaceId,projectId:b.scenario.projectId,scenarioId:b.scenario.id,revision:b.scenario.revision}};
  const checkpointPaths=await Promise.all(steps.map(async (step,i)=>{const path=join(root,'checkpoint-'+i+'.json');await writeFile(path,JSON.stringify({...header,steps:[step]}));return path;}));
  const reportPath=join(root,'report.json');await writeFile(reportPath,JSON.stringify({...header,steps}));
  for(const interrupt of [true,false]){
   const run={id:randomUUID(),leaseId:randomUUID(),stage:'preflight',state:'running',functionalCapture:true};
   const transfers:string[]=[],completed:string[]=[];
   const target=new URL('https://localhost/api/v1/agent-heartbeat/'+b.scenario.workspaceId+'/'+randomUUID());
   const send:typeof fetch=async(url,init)=>{
    const path=new URL(String(url)).pathname;
    if(path.endsWith('/claim-functional'))return Response.json({run});
    if(path.endsWith('/begin-capture'))return Response.json({captureBundle:b});
    if(path.includes('/segments/')){transfers.push(path.split('/').at(-1)!);return Response.json({mediaId:randomUUID()},{status:201});}
    if(path.endsWith('/complete-capture')||path.endsWith('/complete-upload')){completed.push(path.split('/').at(-1)!);return new Response(null,{status:204});}
    assert.fail('Unexpected endpoint '+path);
   };
   const status=await pollProduction(target,'test',signal,()=>true,send,30000,async(_bundle,_signal,_runId,checkpoint)=>{
    assert.ok(checkpoint);await checkpoint(checkpointPaths[0],steps[0].stepId);
    assert.deepEqual(transfers,[steps[0].stepId]);
    if(interrupt)throw Error('FUNCTIONAL_CAPTURE_FAILED');
    await checkpoint(checkpointPaths[1],steps[1].stepId);return reportPath;
   },undefined,false,true);
   assert.equal(status,204);assert.deepEqual(transfers,interrupt?[steps[0].stepId]:steps.map(s=>s.stepId));
   assert.deepEqual(completed,[interrupt?'complete-capture':'complete-upload']);
  }
 }finally{await rm(root,{recursive:true,force:true});}
});

test('DOM inspection is bounded, preserves candidate IDs and disposes handles on cancellation',async()=>{
 let active=0,peak=0,disposed=0;
 const hs=Array.from({length:19},(_,i)=>({evaluate:async()=>{active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,19-i));active--;return {kind:'button',label:'Button '+i};},dispose:async()=>{disposed++;}}));
 const page={locator:()=>({elementHandles:async()=>hs})};
 const chosen=await resolveCandidate(page,{...action('when','click'),target:'Other'}, {chat:async(_m:any,_s:any,input:any)=>{assert.deepEqual(input.candidates.map((c:any)=>c.label),hs.map((_,i)=>'Button '+i));return {id:'c19'};}},'fixture',signal);
 assert.equal(peak,8);assert.equal(chosen.chosen.handle,hs[18]);await chosen.release();assert.equal(disposed,19);
 const controller=new AbortController();disposed=0;let evaluated=0;
 const cancelled=hs.map(h=>({...h,evaluate:async()=>{evaluated++;controller.abort();return {kind:'button',label:'Dashboard'};}}));
 await assert.rejects(resolveCandidate({locator:()=>({elementHandles:async()=>cancelled})},action('when','click'),{chat:async()=>assert.fail()},'fixture',controller.signal),{name:'AbortError'});
 assert.equal(evaluated,8);assert.equal(disposed,19);
});

test('real Chromium: visible disabled and enabled form buttons may be verified but never clicked by the visibility assertion',{skip:!process.env.IVS_TEST_PLAYWRIGHT_MODULE},async()=>{
 const {chromium}=await import(process.env.IVS_TEST_PLAYWRIGHT_MODULE!);
 const browser=await chromium.launch({headless:true,...(process.env.IVS_TEST_CHROMIUM?{executablePath:process.env.IVS_TEST_CHROMIUM}:{})});
 try{
  const page=await browser.newPage();await page.route('https://fixture.test/**',r=>r.fulfill({contentType:'text/html',body:`<h1>Bienvenue</h1><form><input type="email"><button disabled>Continuer</button><button type="submit">Valider</button><button data-private>Privé</button><button style="opacity:0">Invisible</button><button aria-label="Autre">Texte</button></form><button aria-disabled="true">Désactivé</button><button type="button" onclick="window.clicked=true">Ordinaire</button><script>window.clicked=false;document.querySelector('form').addEventListener('submit',e=>{e.preventDefault();window.clicked=true;});</script>`}));
  await page.goto('https://fixture.test/connexion');
  const origin='https://fixture.test',session={page:()=>page,activeId:()=> 'tab-1',list:()=>[{}]};
  const client={chat:async()=>assert.fail('literal verification must not call AI')};
  const visible=(target:string)=>({...action('then','verify'),target,instruction:'visible'});
  for(const target of ['Continuer','Valider','Désactivé']){
   let approvals=0;await performAction({session,tab:'tab-1',origin,action:visible(target),client,model:'fixture',approve:async()=>{approvals++;return true;},signal});assert.equal(approvals,1);
   await assert.rejects(performAction({session,tab:'tab-1',origin,action:{...visible(target),kind:'click',phase:'when'},client:{chat:async()=>({id:null})},model:'fixture',approve:async()=>assert.fail('blocked click'),signal}),/UNRESOLVED|NO_TARGET/);
  }
  for(const target of ['Privé','Invisible','Autre'])await assert.rejects(resolveCandidate(page,visible(target),client,'fixture',signal),/NO_TARGET/);
  await assert.rejects(performAction({session,tab:'tab-1',origin,action:visible('Continuer'),client,model:'fixture',approve:async()=>{await page.evaluate(()=>{const h=document.createElement('h2');h.textContent='Continuer';document.body.append(h);});return true;},signal}),/TARGET_CHANGED/);
  assert.equal(await page.evaluate(()=>window.clicked),false);
  assert.equal(page.url(),origin+'/connexion');
 }finally{await browser.close();}
});

test('literal visibility admits read-only form buttons and rechecks them without allowing clicks',async()=>{
 const original=globalThis.getComputedStyle;
 Object.defineProperty(globalThis,'getComputedStyle',{configurable:true,value:(el:any)=>({visibility:'visible',opacity:el.opacity??'1'})});
 try{
  const make=(label:string,opts:any={})=>({
   tagName:opts.tag??'BUTTON',innerText:label,isConnected:true,disabled:!!opts.disabled,parentElement:null,opacity:opts.opacity,
   getClientRects:()=>[{}],getAttribute:(key:string)=>key==='aria-disabled'&&opts.ariaDisabled?'true':null,
   closest:(selector:string)=>selector==='form'?opts.form?{}:null:opts.private?{}:null,
   querySelector:()=>null,matches:(selector:string)=>selector===':disabled'&&!!opts.disabled
  });
  const button=make('Continuer',{form:true,disabled:true});
  assert.equal(inspectCandidate(button),null);
  assert.deepEqual(inspectCandidate(button,true),{kind:'button',label:'Continuer'});
  assert.equal(inspectCandidate(make('Continuer',{form:true,opacity:'0'}),true),null);
  assert.equal(inspectCandidate(make('Continuer',{form:true,private:true}),true),null);
  assert.equal(inspectCandidate(make('Mot de passe',{form:true}),true),null);
  assert.equal(inspectCandidate(make('Continuer',{form:true})),null);
  assert.equal(inspectCandidate(make('Continuer',{ariaDisabled:true})),null);
  const elements=[button];let approvals=0,clicks=0;
  const page={url:()=>origin+'/connexion',locator:()=>({elementHandles:async()=>elements.map(el=>({evaluate:async(fn:any,arg:any)=>fn(el,arg),dispose:async()=>{},click:async()=>{clicks++;}}))})};
  const origin='https://fixture.test',session={page:()=>page,activeId:()=> 'tab-1',list:()=>[{}]};
  const a={...action('then','verify'),target:'Continuer',instruction:'visible'};
  const common={session,tab:'tab-1',origin,client:{chat:async()=>assert.fail('no AI')},model:'fixture',signal};
  await performAction({...common,action:a,approve:async()=>{approvals++;return true;}});
  assert.equal(approvals,1);assert.equal(clicks,0);
  await assert.rejects(performAction({...common,action:{...a,phase:'when',kind:'click'},approve:async()=>assert.fail('no click approval')}),/NO_TARGET/);
  await assert.rejects(performAction({...common,action:a,approve:async()=>{elements.push(make('Continuer',{tag:'H2'}));return true;}}),/TARGET_CHANGED/);
  assert.equal(clicks,0);
 }finally{if(original===undefined)delete globalThis.getComputedStyle;else Object.defineProperty(globalThis,'getComputedStyle',{configurable:true,value:original});}
});

test('supervised literal capture uses invisible Chromium; protected or local plans retain local browser requirement',()=>{
 const b={...bundle(),remoteReview:true,uiApprovals:true};
 b.scenes[0].plan.actions=[{phase:'given',kind:'verify',target:'Bienvenue',instruction:'visible'},{phase:'when',kind:'navigate',target:'https://fixture.test/connexion',instruction:'navigate'},{phase:'then',kind:'verify',target:'Continuer',instruction:'visible'}];
 assert.equal(functionalBrowserHeadless(b),true);
 assert.equal(functionalBrowserHeadless({...b,remoteReview:false}),false);
 assert.equal(functionalBrowserHeadless({...b,contexts:[{}]}),false);
 for(const kind of ['authenticate','request_input','switch_context','fill','select','scroll','wait'])assert.equal(functionalBrowserHeadless({...b,scenes:[{...b.scenes[0],plan:{...b.scenes[0].plan,actions:[{kind,target:'Demo',instruction:'manual'}]}}]}),false);
 assert.equal(functionalBrowserHeadless({...b,scenes:[{...b.scenes[0],plan:{...b.scenes[0].plan,actions:[{kind:'click',target:'Connexion via SSO',instruction:'open'}]}}]}),false);
});
test('literal verification uses UI action approval with no click and no private manual intervention',async()=>{
 const origin='https://fixture.test',page={url:()=>origin+'/connexion',locator:()=>({elementHandles:async()=>handles(['Continuer'])})},session={page:()=>page,activeId:()=> 'tab-1',list:()=>[{}]};
 let called=0;
 await performAction({session,tab:'tab-1',origin,action:{phase:'then',kind:'verify',target:'Continuer',instruction:'visible'},client:{chat:async()=>assert.fail()},model:'fixture',approve:async()=>assert.fail(),approveManual:async()=>assert.fail(),approveAction:async(label)=>{assert.equal(label,'Continuer');called++;return true;},signal});
 assert.equal(called,1);
});

test('bounded sampled state is restricted to headless literal checks and exact GET destinations; diagnostics redact raw browser errors',async()=>{
 const {usesSampledState,functionalCaptureDiagnostic}=await import('../src/agent/functional-capture.mjs');
 const origin='https://demo.test';
 assert.equal(usesSampledState(true,{kind:'verify',instruction:'visible',target:'Bienvenue'},origin),true);
 assert.equal(usesSampledState(true,{kind:'navigate',target:origin+'/connexion'},origin),true);
 for(const a of [{kind:'verify',instruction:'value',target:'Nom'},{kind:'click',target:'Continuer'},{kind:'navigate',target:'Menu'}])assert.equal(usesSampledState(true,a,origin),false);
 assert.equal(usesSampledState(false,{kind:'verify',instruction:'visible',target:'Bienvenue'},origin),false);
 assert.equal(functionalCaptureDiagnostic(Error('SEGMENT_CAPTURE_TOO_SLOW')),'SEGMENT_CAPTURE_TOO_SLOW');
 assert.equal(functionalCaptureDiagnostic(Error('private token=secret URL')),'UNCLASSIFIED');
});
