import test from 'node:test';
import assert from 'node:assert/strict';
import {automaticDecision,validateAutomation,validAutoRoute,acceptsAutomationProof,inspectAutomationElement} from '../src/agent/functional-automation.mjs';
import {performAction,inspectCandidate} from '../src/agent/functional-capture.mjs';
const origin='http://localhost:4200',policy=validateAutomation({routes:['/properties'],verifyVisible:true});
const action={kind:'navigate',phase:'when',target:'Properties',instruction:'Open the property list'};
const chosen={kind:'link',label:'Properties'};
const meta={kind:'link',text:'Properties',href:origin+'/properties'};
const signal=new AbortController().signal;
test('policy validates exact relative paths, including root, never URLs, wildcards or traversal',()=>{
 for(const route of ['/','/properties','/admin/my-list_1','/x/v1.2'])assert.ok(validAutoRoute(route),route);
 for(const route of ['//evil','https://evil','/../home','/./a','/a//b','/a?x=1','/a#x','/a%2fb','/a\\b','/*','/a b'])assert.equal(validAutoRoute(route),false,route);
 for(const p of [{routes:['/a','/a'],verifyVisible:true},{routes:[],verifyVisible:false},{routes:['/a?x'],verifyVisible:true},{routes:['/a'],verifyVisible:'yes'},{routes:['/a'],verifyVisible:true,extra:true}])assert.throws(()=>validateAutomation(p),/POLICY/);
 assert.equal(validateAutomation(null),null);
});
test('automatic navigation uses only matching observed label and exact preauthorized path; clicks/fills are assisted',()=>{
 assert.deepEqual(automaticDecision(policy,action,chosen,meta,origin),{kind:'navigate',url:meta.href});
 for(const href of [origin+'/properties/42',origin+'/properties?x=1',origin+'/properties#item','https://evil.test/properties',origin+'/other'])assert.equal(automaticDecision(policy,action,chosen,{...meta,href},origin),null);
 for(const kind of ['click','fill','select','authenticate','scroll','wait','verify'])assert.equal(automaticDecision(policy,{...action,kind},chosen,meta,origin),null);
 assert.equal(automaticDecision(policy,action,{...chosen,label:'Other'},meta,origin),null);
 assert.equal(automaticDecision(null,action,chosen,meta,origin),null);
});
test('literal assertion only checks the visible text of exact target, not arbitrary business results',()=>{
 const a={kind:'verify',phase:'then',target:'Properties',instruction:'visible'},c={kind:'text',label:'Properties'},m={kind:'text',text:'Properties'};
 assert.deepEqual(automaticDecision(policy,a,c,m,origin),{kind:'verify'});
 assert.equal(automaticDecision(policy,{...a,instruction:'Check record was saved'},c,m,origin),null);
 assert.equal(automaticDecision(policy,a,c,{...m,text:'Properties saved'},origin),null);
 assert.equal(automaticDecision({routes:['/properties'],verifyVisible:false},a,c,m,origin),null);
});
function fixture({changed=false,redirect=false,badStatus=false,duplicate=false,kind='link',label='Properties'}={}){
 let url=origin+'/home',reads=0,navs=0,clicks=0,approvals=0;
 const handle={evaluate:async(fn:any)=>fn===inspectCandidate?{kind,label}:fn===inspectAutomationElement?{kind,text:label,href:origin+(changed&&++reads>1?'/other':'/properties')}:false,dispose:async()=>{},click:async()=>{clicks++;}};
 const page={url:()=>url,locator:()=>({elementHandles:async()=>duplicate?[handle,handle]:[handle]}),goto:async(dest:string)=>{navs++;url=redirect?origin+'/unexpected':dest;return {ok:()=>!badStatus};},waitForLoadState:async()=>{}};
 const session={page:()=>page,activeId:()=> 'tab-1',list:()=>[{}]};
 return {session,page,approve:async()=>{approvals++;return true;},stats:()=>({navs,clicks,approvals})};
}
const client={chat:async()=>({id:'c1'})};
const run=(f:any,a:any,p:any=policy)=>performAction({session:f.session,tab:'tab-1',origin,action:a,client,model:'fixture',approve:f.approve,signal,automation:p});
test('automatic route performs real navigation operation without invoking link click handlers; manual fallback retains review',async()=>{
 const f=fixture();assert.equal(await run(f,action),'automatic-navigation');assert.equal(f.page.url(),meta.href);assert.deepEqual(f.stats(),{navs:1,clicks:0,approvals:0});
 const manual=fixture();assert.equal(await run(manual,{...action,kind:'click'}),'manual');assert.deepEqual(manual.stats(),{navs:0,clicks:1,approvals:1});
});
test('changed link, duplicate target, redirect and failed HTTP response stop the capture',async()=>{
 for(const [opts,pattern] of [[{changed:true},/TARGET_CHANGED/],[{duplicate:true},/TARGET_UNRESOLVED/],[{redirect:true},/AUTO_NAVIGATION_FAILED/],[{badStatus:true},/AUTO_NAVIGATION_FAILED/]] as const)await assert.rejects(run(fixture(opts),action),pattern);
});
test('explicit verification is automatic but semantic result still needs user approval',async()=>{
 const f=fixture({kind:'text'});const a={kind:'verify',phase:'then',target:'Properties',instruction:'visible'};
 assert.equal(await run(f,a),'automatic-verify');assert.deepEqual(f.stats(),{navs:0,clicks:0,approvals:0});
 assert.equal(await run(f,{...a,instruction:'Record saved'}),'manual');assert.equal(f.stats().approvals,1);
});
test('proof counters cannot exceed the reviewed automatic actions or claim automation for historical capture',()=>{
 const plan={actions:[{kind:'verify',instruction:'visible'},action,{kind:'verify',instruction:'review business result'}]},step={actionCount:3,verificationCount:2,automaticCount:2,automaticVerificationCount:1};
 assert.ok(acceptsAutomationProof(policy,plan,step));assert.ok(!acceptsAutomationProof(policy,plan,{...step,automaticCount:3}));assert.ok(!acceptsAutomationProof(policy,plan,{...step,automaticVerificationCount:2}));assert.ok(!acceptsAutomationProof(null,plan,step));assert.ok(!acceptsAutomationProof(policy,plan,{actionCount:3,verificationCount:2}));
});
test('Chromium fixture: automatic GET does not trigger click JavaScript, label check observes the destination',{skip:!process.env.IVS_TEST_PLAYWRIGHT_MODULE},async()=>{
 const {createServer}=await import('node:http');
 const {createNavigationSession}=await import('../src/core/navigation.mjs');
 const {chromium}=await import(process.env.IVS_TEST_PLAYWRIGHT_MODULE!);
 let clicks=0;const server=createServer((req,res)=>{res.setHeader('content-type','text/html');if(req.url==='/clicked')clicks++;res.end(req.url==='/properties'?'<h1>Properties</h1>':'<h1>Dashboard</h1><a href="/properties" onclick="fetch(\'/clicked\')">Properties</a>');});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',()=>r()));const demo='http://127.0.0.1:'+server.address().port;
 let browser,session;
 try{
  browser=await chromium.launch({headless:true,...(process.env.IVS_TEST_CHROMIUM?{executablePath:process.env.IVS_TEST_CHROMIUM}:{})});
  session=await createNavigationSession(browser,{origins:[demo],allowLoopbackHttp:true});const tab=await session.open(demo);
  const local={chat:async(_m:any,_s:any,input:any)=>({id:input.candidates.find(c=>c.label===input.action.target)?.id??null})};
  const go=(a:any)=>performAction({session,tab,origin:demo,action:a,client:local,model:'fixture',approve:async()=>assert.fail('Unexpected prompt'),signal,automation:policy});
  assert.equal(await go(action),'automatic-navigation');assert.equal(session.page(tab).url(),demo+'/properties');assert.equal(clicks,0);
  assert.equal(await go({kind:'verify',phase:'then',target:'Properties',instruction:'visible'}),'automatic-verify');
 }finally{await session?.close();await browser?.close();await new Promise<void>(r=>server.close(()=>r()));}
});
test('worker advertises automatic capture only with local opt-in, capture capability and TTY',async()=>{
 const {runAgent}=await import('../src/agent/worker.ts');
 const descriptors=[Object.getOwnPropertyDescriptor(process.stdin,'isTTY'),Object.getOwnPropertyDescriptor(process.stdout,'isTTY')];
 try{
  for(const [enabled,interactive,hasBrowser] of [[true,true,true],[false,true,true],[true,false,true],[true,true,false]]){
   for(const stream of [process.stdin,process.stdout])Object.defineProperty(stream,'isTTY',{configurable:true,value:interactive});
   const ac=new AbortController();let advertised=false;
   await runAgent({IVS_API_ORIGIN:'https://example.com',IVS_WORKSPACE_ID:'00000000-0000-4000-8000-000000000001',IVS_AGENT_ID:'00000000-0000-4000-8000-000000000002',IVS_AGENT_KEY:'A'.repeat(64),IVS_PRODUCTION_ENABLED:'1',IVS_FUNCTIONAL_CAPTURE_ENABLED:'1',IVS_FUNCTIONAL_AUTOMATION_ENABLED:enabled?'1':'0'},ac.signal,{enableJobs:true,collect:async()=>({version:'1',tools:['ollama','ffmpeg','ffprobe',...(hasBrowser?['playwright:package']:[])],ollamaModels:['qwen:4b'],hardware:{platform:'win32',architecture:'x64',logicalCpus:8,memoryMiB:1024}}),send:async(url,init)=>{if(String(url).includes('agent-heartbeat')){advertised=JSON.parse(String(init?.body)).tools.includes('functional-automation:v1');ac.abort();}return new Response(null,{status:204});},log:()=>{}});
   assert.equal(advertised,enabled&&interactive&&hasBrowser);
  }
 }finally{[process.stdin,process.stdout].forEach((stream,i)=>{if(descriptors[i])Object.defineProperty(stream,'isTTY',descriptors[i]!);else delete (stream as any).isTTY;});}
});

test('explicit reviewed URL or route navigates directly without asking the model for a DOM target',async()=>{
 for(const target of ['/properties',origin+'/properties']){
  const f=fixture({kind:'button',label:'Connexion via SSO'});
  assert.equal(await performAction({session:f.session,tab:'tab-1',origin,action:{...action,target},client:{chat:async()=>assert.fail('Explicit route must not use AI resolver')},model:'fixture',approve:f.approve,signal,automation:policy}),'automatic-navigation');
  assert.equal(f.page.url(),origin+'/properties');assert.deepEqual(f.stats(),{navs:1,clicks:0,approvals:0});
 }
});
test('explicit unapproved route requires exact GET confirmation; malformed or foreign destinations never navigate',async()=>{
 const f=fixture();
 const execute=(target:string,approve:()=>Promise<boolean>=f.approve)=>performAction({session:f.session,tab:'tab-1',origin,action:{...action,target},client:{chat:async()=>assert.fail()},model:'fixture',approve,signal,automation:policy});
 await assert.rejects(execute('/connexion',async()=>false),/DECLINED/);assert.equal(f.stats().navs,0);
 assert.equal(await execute('/connexion'),'manual');assert.equal(f.page.url(),origin+'/connexion');
 for(const target of ['https://evil.test/properties','//evil.test','/a/../properties','/properties?secret=1','/properties#fragment','/a%2fb','javascript:alert(1)'])await assert.rejects(execute(target),/TARGET_UNRESOLVED/);
 assert.equal(f.stats().navs,1);
});
test('semantic navigation never substitutes an SSO button or link for a named page',async()=>{
 for(const kind of ['button','link']){
  const f=fixture({kind,label:'Connexion via SSO'});
  await assert.rejects(run(f,{...action,target:'Page de connexion'}),/NO_TARGET/);
  assert.deepEqual(f.stats(),{navs:0,clicks:0,approvals:0});
 }
});
test('literal visible verification cannot silently substitute a different heading',async()=>{
 const f=fixture({kind:'text',label:'Bienvenue'});
 await assert.rejects(run(f,{...action,phase:'then',kind:'verify',target:"Formulaire d’authentification",instruction:'visible'}),/NO_TARGET/);
 assert.equal(f.stats().approvals,0);
});
test('explicit route rejects redirection and failed status without fallback click',async()=>{
 for(const opts of [{redirect:true},{badStatus:true}]){
  const f=fixture(opts);
  await assert.rejects(run(f,{...action,target:'/properties'}),/AUTO_NAVIGATION_FAILED/);
  assert.equal(f.stats().clicks,0);
 }
});

test('one exact visible label is checked without a model substitution; duplicate labels are rejected',async()=>{
 const a={...action,phase:'then',kind:'verify',target:'Properties',instruction:'visible'};
 const verify=(f:any)=>performAction({session:f.session,tab:'tab-1',origin,action:a,client:{chat:async()=>assert.fail('Literal verification is deterministic')},model:'fixture',approve:f.approve,signal,automation:policy});
 assert.equal(await verify(fixture({kind:'text'})),'automatic-verify');
 await assert.rejects(verify(fixture({kind:'text',duplicate:true})),/TARGET_UNRESOLVED/);
});

test('remote click approval is correlated to observed label and denial prevents click; explicit SSO click remains local',async()=>{
 const click={...action,kind:'click'};
 const f=fixture();let remote=0;
 const exec=(x:any,a:any,allow:boolean)=>performAction({session:x.session,tab:'tab-1',origin,action:a,client,model:'fixture',approve:x.approve,signal,automation:policy,approveAction:async(label:string)=>{remote++;assert.equal(label,'Properties');return allow;}});
 await assert.rejects(exec(f,click,false),/FUNCTIONAL_DECLINED/);assert.deepEqual(f.stats(),{navs:0,clicks:0,approvals:0});
 assert.equal(await exec(f,click,true),'manual');assert.deepEqual(f.stats(),{navs:0,clicks:1,approvals:0});assert.equal(remote,2);
 const sso=fixture({kind:'button',label:'Connexion via SSO'});
 assert.equal(await exec(sso,{...click,target:'Connexion via SSO'},true),'manual');assert.deepEqual(sso.stats(),{navs:0,clicks:1,approvals:1});assert.equal(remote,2);
});

test('takeover rules contain no arbitrary input values and require exact safe authorised routes',()=>{
 const base={routes:['/dashboard'],verifyVisible:true,formRoutes:['/dashboard']};
 const rule={kind:'field',route:'/dashboard',label:'Recherche'};
 assert.deepEqual(validateAutomation({...base,takeoverRules:[rule]})?.takeoverRules,[rule]);
 for(const invalid of [{...rule,value:'Demo'},{...rule,route:'/other'},{...rule,label:'Mot de passe'},{...rule,label:'Connexion SSO'}]){
  assert.throws(()=>validateAutomation({...base,takeoverRules:[invalid]}),/FUNCTIONAL_AUTOMATION_POLICY/);
 }
 assert.throws(()=>validateAutomation({...base,formRoutes:[],takeoverRules:[rule]}));
 assert.throws(()=>validateAutomation({...base,takeoverRules:[rule,rule]}));
});
