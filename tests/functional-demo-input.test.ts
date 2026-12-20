import test from 'node:test';
import assert from 'node:assert/strict';
import {validDemoValue,validActionValue,inspectDemoInput,matchingDemoField,demoDecision} from '../src/agent/functional-demo-input.mjs';
import {validateAutomation,acceptsAutomationProof} from '../src/agent/functional-automation.mjs';
import {inspectCandidate,performAction,resolveCandidate} from '../src/agent/functional-capture.mjs';
import {normalizePlan,generateFunctionalPlan} from '../src/ollama/functional-plan.mjs';
import {randomUUID} from 'node:crypto';
const origin='http://localhost:4200',url=origin+'/properties/new',policy=validateAutomation({routes:[],verifyVisible:false,formRoutes:['/properties/new']});
const value='Appartement Démo 42',action={phase:'when',kind:'fill',target:'Nom',instruction:'Saisir le nom',demoValue:value};
const signal=new AbortController().signal;
test('demo literals are bounded plain values or reserved example emails, never markup, control characters or real email addresses',()=>{
 for(const v of [value,'2026-12-18','19.99','Meublé','demo@example.com','test@example.invalid'])assert.equal(validDemoValue(v),true,v);
 for(const v of ['', ' ', 'demo@real-domain.test','<script>','x\ny','https://example.com','a/b','a\\b','💡','a'.repeat(121)])assert.equal(validDemoValue(v),false,v);
 assert.equal(validActionValue(action),true);assert.equal(validActionValue({...action,kind:'click'}),false);assert.equal(validActionValue({...action,kind:'verify',instruction:'value',demoValue:null}),false);
});
test('policy requires distinct exact form paths and only opts into form-capable actions',()=>{
 assert.deepEqual(policy.formRoutes,['/properties/new']);
 for(const formRoutes of [['/a','/a'],['/a?x'],['https://example.com'],['/*'],['/a/../b']])assert.throws(()=>validateAutomation({routes:[],verifyVisible:false,formRoutes}),/POLICY/);
 for(const meta of [null,{kind:'field',label:'Other',type:'text',empty:true,matching:false,valid:true}])assert.equal(demoDecision(policy,action,{kind:'field',label:'Nom'},meta,url,origin),null);
 assert.equal(demoDecision(policy,action,{kind:'field',label:'Nom'},{kind:'field',label:'Nom',type:'text',empty:false,matching:false,valid:true},url,origin),null);
});
function fixture({initial='',tag='field',label='Nom',route=url,changed=false,wrongWrite=false,invalid=false,optionIndex=2,duplicate=false,manualValue}:any={}){
 let current=initial,location=route,filled=0,selected=0,approvals=0,reads=0,modelInput:any;
 const handle={
  evaluate:async(fn:any,args:any)=>{
   if(fn===inspectCandidate)return {kind:tag,label};
   if(fn===inspectDemoInput){reads++;return {kind:tag,label:changed&&reads>1?'Changed':label,type:tag==='select'?'select-one':'text',empty:current==='',matching:current===args.expected,valid:!invalid,...(tag==='select'?{optionIndex}:{})};}
   return !!current;
  },
  fill:async(v:string)=>{filled++;current=wrongWrite?'Incorrect':v;},
  selectOption:async(v:any)=>{assert.deepEqual(v,{index:optionIndex});selected++;current=wrongWrite?'Incorrect':'Meublé';},
  click:async()=>assert.fail('automatic form must not invoke click'),
  dispose:async()=>{}
 };
 const page={url:()=>location,locator:()=>({elementHandles:async()=>duplicate?[handle,handle]:[handle]})};
 const session={page:()=>page,activeId:()=> 'tab-1',list:()=>[{}]};
 return {session,client:{chat:async(_m:any,_s:any,input:any)=>{modelInput=input;return {id:'c1'};}},approve:async()=>{approvals++;if(manualValue!==undefined)current=manualValue;return true;},stats:()=>({current,filled,selected,approvals}),modelInput:()=>modelInput};
}
const run=(f:any,a:any=action,p:any=policy)=>performAction({session:f.session,tab:'tab-1',origin,action:a,client:f.client,model:'fixture',approve:f.approve,signal,automation:p});
test('automatic fill uses exact reviewed value on approved page; never exposes it to target-selection model',async()=>{
 const f=fixture();assert.equal(await run(f),'automatic-input');assert.deepEqual(f.stats(),{current:value,filled:1,selected:0,approvals:0});
 assert.equal(f.modelInput(),undefined); // exact target: no model call
 const semantic=fixture();
 const chosen=await resolveCandidate(semantic.session.page(),{...action,target:'Nom du bien'},semantic.client,'fixture',signal);
 await chosen.release();
 assert.equal(semantic.modelInput().action.demoValue,undefined);assert.ok(!JSON.stringify(semantic.modelInput()).includes(value));
 const same=fixture({initial:value});assert.equal(await run(same),'automatic-input');assert.equal(same.stats().filled,0);
});
test('native select uses only the observed matching option index, then reads back selected label',async()=>{
 const f=fixture({tag:'select',label:'Type'});assert.equal(await run(f,{...action,kind:'select',target:'Type',demoValue:'Meublé'}),'automatic-input');
 assert.deepEqual(f.stats(),{current:'Meublé',filled:0,selected:1,approvals:0});
});
test('nonempty different field or unapproved route requires operator; assisted typed value is also verified',async()=>{
 for(const f of [fixture({initial:'Existing',manualValue:value}),fixture({route:origin+'/other',manualValue:value})]){
  assert.equal(await run(f),'manual');assert.equal(f.stats().approvals,1);assert.equal(f.stats().filled,0);
 }
 const f=fixture({manualValue:'Incorrect'});await assert.rejects(run(f,action,null),/VALUE_MISMATCH/);
});
test('exact field-value check is observed, mismatch is not converted into success',async()=>{
 const check={...action,phase:'then',kind:'verify',instruction:'value'};
 const f=fixture({initial:value});assert.equal(await run(f,check),'automatic-field-check');assert.equal(f.stats().approvals,0);
 await assert.rejects(run(fixture({initial:'Different'}),check),/VALUE_MISMATCH/);
 for(const opts of [{wrongWrite:true},{invalid:true},{changed:true},{duplicate:true}])await assert.rejects(run(fixture(opts)),/VALUE_MISMATCH|TARGET_CHANGED|TARGET_UNRESOLVED/);
});
test('form proof cannot claim inputs or field checks beyond the reviewed actions or without explicit policy',()=>{
 const plan={actions:[{kind:'verify',instruction:'visible'},action,{...action,kind:'verify',instruction:'value'}]},step={actionCount:3,verificationCount:2,automaticCount:2,automaticVerificationCount:1,automaticInputCount:1,automaticFieldCheckCount:1};
 assert.ok(acceptsAutomationProof(policy,plan,step));
 for(const changes of [{automaticInputCount:2},{automaticFieldCheckCount:2},{automaticCount:3},{automaticInputCount:null}])assert.ok(!acceptsAutomationProof(policy,plan,{...step,...changes}));
 assert.ok(!acceptsAutomationProof(validateAutomation({routes:[],verifyVisible:true}),plan,step));
});
test('plan supports reviewed literal values without changing old plan shape; generated values must be explicitly authored',async()=>{
 const given={phase:'given',kind:'verify',target:'Formulaire',instruction:'visible'},then={...action,phase:'then',kind:'verify',instruction:'value'};
 const plan={actions:[given,action,then],blockers:[]};
 assert.equal(normalizePlan(plan).actions[1].demoValue,value);
 assert.throws(()=>normalizePlan({...plan,actions:[given,{...action,demoValue:'real@company.com'},then]}),/invalid_plan/);
 const id=randomUUID(),request={projectId:randomUUID(),scenarioId:randomUUID(),sceneId:id,revision:1,model:'qwen:4b',source:{applicationName:'Demo',appOrigin:origin,authentication:'None',prerequisites:'',scene:{id,title:'Demo',given:'Form',when:'Saisir '+value,then:'Le champ contient '+value}}};
 const client={models:async()=>['qwen:4b'],chat:async()=>plan};
 assert.equal((await generateFunctionalPlan(client,request,signal)).actions[1].demoValue,value);
 await assert.rejects(generateFunctionalPlan(client,{...request,source:{...request.source,scene:{...request.source.scene,when:'Saisir',then:'Contrôler'}}},signal),/invalid_plan/);
});
test('Chromium fixture: actual native input/select and exact readback on an isolated form',{skip:!process.env.IVS_TEST_PLAYWRIGHT_MODULE},async()=>{
 const {createServer}=await import('node:http'),{createNavigationSession}=await import('../src/core/navigation.mjs'),{chromium}=await import(process.env.IVS_TEST_PLAYWRIGHT_MODULE!);
 const server=createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<form><label>Nom <input type="text"></label><label>Type <select><option value="">Choisir</option><option value="furnished">Meublé</option></select></label><button type="submit">Enregistrer</button></form>');});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',()=>r()));const demo='http://127.0.0.1:'+server.address().port;
 let browser,session;
 try{
  browser=await chromium.launch({headless:true,...(process.env.IVS_TEST_CHROMIUM?{executablePath:process.env.IVS_TEST_CHROMIUM}:{})});session=await createNavigationSession(browser,{origins:[demo],allowLoopbackHttp:true});
  const tab=await session.open(demo+'/properties/new'),client={chat:async(_m:any,_s:any,input:any)=>({id:input.candidates.find(c=>c.label===input.action.target)?.id??null})};
  const go=(a:any)=>performAction({session,tab,origin:demo,action:a,client,model:'fixture',approve:async()=>assert.fail('Unexpected prompt'),signal,automation:policy});
  assert.equal(await go(action),'automatic-input');assert.equal(await go({...action,kind:'select',target:'Type',demoValue:'Meublé'}),'automatic-input');
  assert.equal(await go({...action,phase:'then',kind:'verify',instruction:'value'}),'automatic-field-check');
  assert.equal(session.page(tab).url(),demo+'/properties/new');
 }finally{await session?.close();await browser?.close();await new Promise<void>(r=>server.close(()=>r()));}
});
test('page inspector returns comparison metadata without exposing live values and rejects sensitive/unsupported/ambiguous controls',()=>{
 const globals=['document','getComputedStyle','innerWidth','innerHeight'];const desc=globals.map(k=>Object.getOwnPropertyDescriptor(globalThis,k));
 let current:any;
 function field(extra:any={}){
  const attrs={'aria-label':'Nom',...(extra.attrs??{})};delete extra.attrs;
  const el:any={isConnected:true,tagName:'INPUT',type:'text',disabled:false,readOnly:false,multiple:false,maxLength:120,value:'Existing private data',validity:{valid:true},id:'name',parentElement:null,getClientRects:()=>[{}],getBoundingClientRect:()=>({width:100,height:20,left:10,top:10,right:110,bottom:30,x:10,y:10}),closest:()=>null,matches:()=>false,getAttribute:(k:string)=>attrs[k]??null,contains:(x:any)=>x===el,...extra};
  current=el;return el;
 }
 try{
  Object.defineProperties(globalThis,{document:{configurable:true,value:{elementFromPoint:()=>current,getElementById:()=>null}},getComputedStyle:{configurable:true,value:()=>({visibility:'visible',display:'block',opacity:'1'})},innerWidth:{configurable:true,value:800},innerHeight:{configurable:true,value:600}});
  const m=inspectDemoInput(field(),{expected:value});assert.ok(m);assert.equal(m.matching,false);assert.equal(m.empty,false);assert.ok(!JSON.stringify(m).includes('Existing private data'));
  for(const extra of [{type:'password'},{type:'tel'},{type:'file'},{type:'checkbox'},{type:'email',attrs:{'aria-label':'Email'},value:''},{attrs:{'aria-label':'IBAN'}},{readOnly:true},{disabled:true},{closest:()=>({querySelector:()=>({})})}])assert.equal(inspectDemoInput(field(extra),{expected:value}),null);
  const option=(label:string,value:string,disabled=false)=>({label,value,disabled,closest:()=>null});
  const select=field({tagName:'SELECT',type:'select-one',attrs:{'aria-label':'Type'},options:[option('Choisir',''),option('Meublé','private-id')],selectedIndex:0});
  assert.equal(inspectDemoInput(select,{expected:'Meublé'}).optionIndex,1);
  select.options.push(option('Meublé','other-id'));assert.equal(inspectDemoInput(select,{expected:'Meublé'}),null);
 }finally{globals.forEach((k,i)=>{if(desc[i])Object.defineProperty(globalThis,k,desc[i]!);else delete (globalThis as any)[k];});}
});
test('worker advertises reviewed values for updated capture, form capability only with explicit local flags',async()=>{
 const {runAgent}=await import('../src/agent/worker.ts');
 const descriptors=[Object.getOwnPropertyDescriptor(process.stdin,'isTTY'),Object.getOwnPropertyDescriptor(process.stdout,'isTTY')];
 try{
  for(const [enabled,auto,interactive] of [[true,true,true],[false,true,true],[true,false,true],[true,true,false]]){
   for(const stream of [process.stdin,process.stdout])Object.defineProperty(stream,'isTTY',{configurable:true,value:interactive});
   const ac=new AbortController();let tools:string[]=[];
   await runAgent({IVS_API_ORIGIN:'https://example.com',IVS_WORKSPACE_ID:randomUUID(),IVS_AGENT_ID:randomUUID(),IVS_AGENT_KEY:'A'.repeat(64),IVS_PRODUCTION_ENABLED:'1',IVS_FUNCTIONAL_CAPTURE_ENABLED:'1',IVS_FUNCTIONAL_AUTOMATION_ENABLED:auto?'1':'0',IVS_FUNCTIONAL_DEMO_INPUT_ENABLED:enabled?'1':'0'},ac.signal,{enableJobs:true,collect:async()=>({version:'1',tools:['ollama','ffmpeg','ffprobe','playwright:package'],ollamaModels:['qwen:4b'],hardware:{platform:'win32',architecture:'x64',logicalCpus:8,memoryMiB:1024}}),send:async(url,init)=>{if(String(url).includes('agent-heartbeat')){tools=JSON.parse(String(init?.body)).tools;ac.abort();}return new Response(null,{status:204});},log:()=>{}});
   assert.equal(tools.includes('functional-reviewed-values:v1'),interactive);assert.equal(tools.includes('functional-demo-input:v1'),enabled&&auto&&interactive);
  }
 }finally{[process.stdin,process.stdout].forEach((stream,i)=>{if(descriptors[i])Object.defineProperty(stream,'isTTY',descriptors[i]!);else delete (stream as any).isTTY;});}
});

test('recorder command uses reviewed field value only with local input authorization and no overwrite',async()=>{
 const command={approved:true,command:'apply-demo-value'};
 const execute=(f:any,a:any=action,allow=true)=>performAction({session:f.session,tab:'tab-1',origin,action:a,client:f.client,model:'fixture',approve:f.approve,signal,automation:null,approveManual:async()=>command,allowRecorderInput:allow});
 const f=fixture();assert.equal(await execute(f),'manual');assert.equal(f.stats().filled,1);assert.equal(f.stats().current,value);
 const selected=fixture({tag:'select',label:'Type'});assert.equal(await execute(selected,{...action,kind:'select',target:'Type',demoValue:'Meublé'}),'manual');assert.equal(selected.stats().selected,1);
 for(const opts of [{initial:'Existing'},{wrongWrite:true},{invalid:true},{duplicate:true}]){const bad=fixture(opts);await assert.rejects(execute(bad),/VALUE_MISMATCH|TARGET_CHANGED|TARGET_UNRESOLVED/);if(opts.initial)assert.equal(bad.stats().filled,0);}
 const denied=fixture();await assert.rejects(execute(denied,action,false),/DECLINED/);assert.equal(denied.stats().filled,0);
});
