import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateFunctionalPlan, normalizePlan, planningInput, planSchema} from '../src/ollama/functional-plan.mjs';
import {pollJob} from '../src/agent/jobs.ts';
const id='11111111-1111-1111-1111-111111111111',sceneId='22222222-2222-2222-2222-222222222222';
const request={projectId:id,scenarioId:id,sceneId,revision:2,model:'qwen:4b',source:{applicationName:'LocaGuest',appOrigin:'https://demo.example.test',authentication:'Assisted',prerequisites:'Compte de démonstration',scene:{id:sceneId,title:'Ouvrir une fiche',prerequisites:'Un bien existe',given:'Tableau de bord',when:'Ouvrir un bien',then:'Fiche visible'}}};
const content={actions:[{phase:'given',kind:'verify',target:'Tableau de bord',instruction:'Vérifier le contexte'},{phase:'when',kind:'click',target:'Liste des biens',instruction:'Ouvrir le bien de démonstration'},{phase:'then',kind:'verify',target:'Fiche du bien',instruction:'Vérifier que la fiche est affichée'}],blockers:[]};
test('semantic source remains one scene, local model input excludes IDs and unknown payload fields',()=>{
 const input=planningInput({...request,secret:'ignored'});assert.equal(input.scene.title,request.source.scene.title);assert.equal(input.scene.then,request.source.scene.then);assert.equal(input.prerequisites,request.source.prerequisites);assert.ok(!JSON.stringify(input).includes(id));assert.ok(!JSON.stringify(input).includes('secret'));
 assert.throws(()=>planningInput({...request,source:{...request.source,appOrigin:'https://user:pass@demo.example.test/'}}));
 assert.throws(()=>planningInput({...request,source:{...request.source,scene:{...request.source.scene,id}}}));
});
test('model is selected from actual inventory and uses constrained JSON',async()=>{
 let called=0;
 const plan=await generateFunctionalPlan({models:async()=>['qwen:4b'],chat:async(model:string,prompt:string,input:unknown,schema:unknown)=>{
  called++;assert.equal(model,request.model);assert.match(prompt,/untrusted author data/);assert.match(prompt,/never assertions of success/);assert.deepEqual(schema,planSchema);assert.deepEqual(input,planningInput(request));return content;
 }},request,new AbortController().signal);
 assert.equal(called,1);assert.deepEqual(plan,content);
 await assert.rejects(generateFunctionalPlan({models:async()=>[],chat:async()=>assert.fail()},request),{code:'model_unavailable'});
});
test('strict semantic plan validation rejects missing phases, reordered phases, unexpected fields and executable action kinds',()=>{
 for(const bad of [{...content,actions:content.actions.slice(1)},{...content,actions:[content.actions[1],content.actions[0],content.actions[2]]},{...content,actions:[...content.actions.slice(0,2),{...content.actions[2],kind:'click'}]},{...content,actions:[...content.actions.slice(0,2),{...content.actions[2],kind:'shell'}]},{...content,code:'do thing'},{...content,blockers:['']},{...content,actions:content.actions.map(a=>({...a,target:'\0target'}))}])assert.throws(()=>normalizePlan(bad),{code:'invalid_plan'});
 assert.deepEqual(normalizePlan({...content,blockers:['  Démo indisponible  ']}).blockers,['Démo indisponible']);
});
test('agent claims planning capability and reports plan through dedicated authenticated endpoint',async()=>{
 const target=new URL(`https://example.test/api/v1/agent-heartbeat/${id}/${id}`),key='A'.repeat(64),signal=new AbortController().signal;
 let calls=0;
 const response=await pollJob(target,key,signal,async()=>assert.fail(),async(url,init)=>{
  assert.equal(new Headers(init?.headers).get('X-Agent-Key'),key);assert.equal(init?.redirect,'error');
  if(++calls===1){assert.match(String(url),/supportsPlanning=true/);return Response.json({job:{id,leaseId:id,kind:'functional_planning',state:'running',planning:request}});}
  assert.match(String(url),/planning-complete$/);assert.deepEqual(JSON.parse(String(init?.body)),{leaseId:id,success:true,content,failure:null});return new Response(null,{status:204});
 },()=>{},undefined,undefined,async(input)=>{assert.deepEqual(input,request);return content;});
 assert.equal(response,204);assert.equal(calls,2);
});
test('agent never claims without support; failures redact exceptions, cancellation suppresses completion',async()=>{
 const target=new URL(`https://example.test/api/v1/agent-heartbeat/${id}/${id}`),key='A'.repeat(64);
 const job={id,leaseId:id,kind:'functional_planning',state:'running',planning:request};
 await assert.rejects(pollJob(target,key,new AbortController().signal,async()=>assert.fail(),async()=>Response.json({job})));
 let calls=0;
 await pollJob(target,key,new AbortController().signal,async()=>assert.fail(),async(_url,init)=>{
  if(++calls===1)return Response.json({job});
  assert.deepEqual(JSON.parse(String(init?.body)),{leaseId:id,success:false,content:null,failure:'planning_failed'});return new Response(null,{status:204});
 },m=>assert.ok(!m.includes(key)),undefined,undefined,async()=>{throw Error(key);});assert.equal(calls,2);
 const c=new AbortController();calls=0;
 await pollJob(target,key,c.signal,async()=>assert.fail(),async()=>{calls++;return Response.json({job});},()=>{},undefined,undefined,async()=>{c.abort();return content;});
 assert.equal(calls,1);
});

test('invalid AI plan is retried once with a fixed hint, without leaking previous output',async()=>{
 const logs:string[]=[];let calls=0;
 const plan=await generateFunctionalPlan({models:async()=>[request.model],chat:async(_model:string,prompt:string)=>{
  calls++;
  if(calls===1)return {...content,actions:[...content.actions.slice(0,2),{...content.actions[2],kind:'click',target:'private output'}]};
  assert.match(prompt,/previous response was rejected/);assert.match(prompt,/then must contain verify only/);assert.doesNotMatch(prompt,/private output/);
  return content;
 }},request,undefined,m=>logs.push(m));
 assert.equal(calls,2);assert.deepEqual(plan,content);assert.ok(logs.some(m=>m.includes('phase_or_kind')));assert.ok(logs.every(m=>!m.includes('private output')));
});
test('invalid JSON retries once, invalid response stays rejected, no fallback plan',async()=>{
 let calls=0;
 const client={models:async()=>[request.model],chat:async()=>{calls++;throw Object.assign(Error('private raw content'),{code:'ollama_invalid_json'});}};
 await assert.rejects(generateFunctionalPlan(client,request),{code:'invalid_plan',reason:'json'});
 assert.equal(calls,2);
});
test('transport errors and cancellations are not retried',async()=>{
 let calls=0;const c=new AbortController();
 await assert.rejects(generateFunctionalPlan({models:async()=>[request.model],chat:async()=>{calls++;throw Error('HTTP');}},request),{code:'planning_failed'});
 assert.equal(calls,1);
 await assert.rejects(generateFunctionalPlan({models:async()=>[request.model],chat:async()=>{calls++;c.abort();return {}; }},request,c.signal));
 assert.equal(calls,2);
});

test('preparation rejects invented explicit routes and accepts the exact authored same-origin route',async()=>{
 const source={...request.source,scene:{...request.source.scene,when:'Ouvrir https://demo.example.test/connexion.'}};
 let calls=0;
 const plan=await generateFunctionalPlan({models:async()=>[request.model],chat:async()=>({...content,actions:[content.actions[0],{...content.actions[1],kind:'navigate',target:++calls===1?'/invented':'/connexion'},content.actions[2]]})},{...request,source});
 assert.equal(calls,2);assert.equal(plan.actions[1].target,'/connexion');
});
test('preparation rejects protected context actions or missing return instead of guessing',async()=>{
 const source={...request.source,identityOrigin:'https://identity.example.test'};
 const switchTo={phase:'when',kind:'switch_context',target:'AuthGate',instruction:'Ouvrir'};
 const back={...switchTo,target:'Application'};
 const protectedAction={phase:'when',kind:'authenticate',target:'SSO',instruction:'Intervention locale'};
 for(const actions of [[content.actions[0],switchTo,protectedAction,content.actions[2]],[content.actions[0],switchTo,content.actions[1],back,content.actions[2]]]){
  await assert.rejects(generateFunctionalPlan({models:async()=>[request.model],chat:async()=>({actions,blockers:[]})},{...request,source}),{reason:'context_plan'});
 }
 const actions=[content.actions[0],switchTo,protectedAction,back,content.actions[2]];
 assert.deepEqual((await generateFunctionalPlan({models:async()=>[request.model],chat:async()=>({actions,blockers:[]})},{...request,source})).actions,actions);
});

test('objective-only scene uses explicit instructions and observable outcome; narration never authorizes a route',async()=>{
 const source={...request.source,scene:{...request.source.scene,given:'',when:'',then:'',objective:'Discover reports',instructions:'Click Reports',expected:'Reports heading visible',narrationFr:'Open /private'}};
 const req={...request,source};
 const input=planningInput(req);
 assert.equal(input.scene.objective,'Discover reports');assert.equal(input.scene.expected,'Reports heading visible');
 assert.ok(!JSON.stringify(input).includes('/private'));
 const fabricated={...content,actions:[content.actions[0],{phase:'when',kind:'navigate',target:'/private',instruction:'navigate'},content.actions[2]]};
 await assert.rejects(generateFunctionalPlan({models:async()=>['qwen:4b'],chat:async()=>fabricated},req,new AbortController().signal),{reason:'unauthored_route'});
 assert.throws(()=>planningInput({...req,source:{...source,scene:{...source.scene,expected:''}}}));
});
