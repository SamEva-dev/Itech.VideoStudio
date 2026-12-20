import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateManagedConfiguration,resolveManagedEnvironment,fetchManagedConfiguration,reportedConfiguration} from '../src/agent/managed-configuration.mjs';
import {runAgent} from '../src/agent/worker.ts';
const id='11111111-1111-1111-1111-111111111111';
const base={IVS_API_ORIGIN:'https://example.com',IVS_WORKSPACE_ID:id,IVS_AGENT_ID:id,IVS_AGENT_KEY:'A'.repeat(64),IVS_AGENT_MANAGED_CONFIGURATION:'1',IVS_PRODUCTION_ENABLED:'1',IVS_FUNCTIONAL_AUTOMATION_ENABLED:'1',IVS_FUNCTIONAL_DEMO_INPUT_ENABLED:'1',IVS_REVIEWED_CAPTURE_ENABLED:'1'};
const settings={production:true,capture:true,automation:false,demoInput:false,script:true,translation:true,voice:false,render:true,voicePreview:false,applicationConnection:false,connectionOrigins:[] as string[]};
const configured=(revision=1,patch:Partial<typeof settings>={})=>({revision,settings:{...settings,...patch}});
const signal=new AbortController().signal;
test('managed contract rejects invalid dependency, private HTTP, arbitrary path and injected fields',()=>{
 assert.deepEqual(validateManagedConfiguration(configured()),configured());
 for(const patch of [{production:false},{capture:false,automation:true},{automation:false,demoInput:true},{applicationConnection:true,connectionOrigins:['http://127.0.0.1:4788']},{applicationConnection:true,connectionOrigins:['https://app.example.com/private']},{applicationConnection:true,connectionOrigins:['https://localhost']},{applicationConnection:true,connectionOrigins:['https://app.example.com:8443']},{voiceProfile:'C:/private/secret'}])assert.throws(()=>validateManagedConfiguration(configured(1,patch as any)));
 assert.deepEqual(validateManagedConfiguration(configured(1,{applicationConnection:true,connectionOrigins:['https://app.example.com']})).settings.connectionOrigins,['https://app.example.com']);
});
test('local denial disables automatic fields but independent connection remains available; consent is scoped to sensitive settings',async()=>{
 const requested=configured(2,{automation:true,demoInput:true,applicationConnection:true,connectionOrigins:['https://app.example.com']});
 const cache={};let confirmations=0;
 const deny=async()=>{confirmations++;return false;};
 const denied=await resolveManagedEnvironment(base,requested,cache,signal,deny);
 assert.equal(denied.env.IVS_FUNCTIONAL_AUTOMATION_ENABLED,'0');assert.equal(denied.env.IVS_FUNCTIONAL_DEMO_INPUT_ENABLED,'0');
 assert.equal(denied.env.IVS_APPLICATION_CONNECTION_ENABLED,'1');assert.equal(denied.env.IVS_APPLICATION_CONNECTION_ORIGINS,'');
 assert.equal(denied.env.IVS_REVIEWED_CAPTURE_ENABLED,'0');assert.equal(denied.env.IVS_FUNCTIONAL_CAPTURE_ENABLED,'1');
 assert.deepEqual(denied.report,{revision:2,state:'limited'});
 await resolveManagedEnvironment(base,requested,cache,signal,deny);assert.equal(confirmations,1);
 const sameScope=await resolveManagedEnvironment(base,{...requested,revision:3},cache,signal,async()=>assert.fail('unrelated revision must not prompt'));assert.equal(sameScope.env.IVS_FUNCTIONAL_DEMO_INPUT_ENABLED,'0');
 const allowed=await resolveManagedEnvironment(base,{...requested,revision:3},{},signal,async()=>true);
 assert.equal(allowed.env.IVS_FUNCTIONAL_DEMO_INPUT_ENABLED,'1');assert.equal(allowed.env.IVS_APPLICATION_CONNECTION_ORIGINS,'');
 assert.equal(allowed.report.state,'applied');
 const unavailable=await resolveManagedEnvironment(base,null,cache,signal,deny);
 assert.equal(unavailable.env.IVS_PRODUCTION_ENABLED,'0');assert.equal(unavailable.report,null);
 assert.equal(base.IVS_FUNCTIONAL_AUTOMATION_ENABLED,'1');
});
test('agent configuration fetch only to authenticated same agent endpoint, no remote redirection and status preserved',async()=>{
 const target=new URL('https://example.com/api/v1/agent-heartbeat/'+id+'/'+id);
 const response=await fetchManagedConfiguration(target,base.IVS_AGENT_KEY,signal,async(url,init)=>{
  assert.equal(String(url),target.href+'/configuration');assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(new Headers(init.headers).get('X-Agent-Key'),base.IVS_AGENT_KEY);
  return Response.json({configuration:configured()});
 });
 assert.equal(response.configuration.revision,1);
 assert.equal((await fetchManagedConfiguration(target,base.IVS_AGENT_KEY,signal,async()=>new Response(null,{status:401}))).status,401);
 assert.equal(reportedConfiguration({revision:1,state:'applied'},settings,['functional-production:v2']).state,'limited');
});
test('running managed worker applies revisions, reports actual capabilities, does not claim legacy production',async()=>{
 const c=new AbortController();let cycle=0;const heartbeats:any[]=[],paths:string[]=[];
 const descriptors=[Object.getOwnPropertyDescriptor(process.stdin,'isTTY'),Object.getOwnPropertyDescriptor(process.stdout,'isTTY')];
 try{
  for(const s of [process.stdin,process.stdout])Object.defineProperty(s,'isTTY',{configurable:true,value:true});
  await runAgent(base,c.signal,{enableJobs:true,confirmManaged:async()=>false,
   collect:async()=>({version:'1',tools:['ollama','ffmpeg','ffprobe','playwright:package'],ollamaModels:['qwen:4b'],hardware:{platform:'win32',architecture:'x64',logicalCpus:4,memoryMiB:4096}}),
   send:async(u,init)=>{
    const path=new URL(String(u)).pathname;paths.push(path);
    if(path.endsWith('/configuration'))return cycle===0?Response.json({configuration:configured(1,{automation:true,demoInput:true})}):Response.json({configuration:configured(2,{production:false,capture:false,script:false,translation:false,render:false})});
    if(path.includes('/agent-heartbeat/'))heartbeats.push(JSON.parse(String(init?.body)));
    return new Response(null,{status:204});
   },sleep:async()=>{if(++cycle===2)c.abort();},log:()=>{}});
  assert.equal(heartbeats.length,2);
  assert.deepEqual(heartbeats[0].configurationReport,{revision:1,state:'limited'});
  assert.ok(heartbeats[0].tools.includes('functional-capture:v1'));assert.ok(!heartbeats[0].tools.includes('functional-automation:v1'));
  assert.ok(heartbeats[0].tools.includes('agent-configuration:v1'));
  assert.deepEqual(heartbeats[1].configurationReport,{revision:2,state:'applied'});
  assert.ok(!heartbeats[1].tools.includes('functional-capture:v1'));
  assert.ok(!paths.some(x=>x.includes('/production-worker/')&&x.endsWith('/claim')));
 }finally{[process.stdin,process.stdout].forEach((s,i)=>{if(descriptors[i])Object.defineProperty(s,'isTTY',descriptors[i]!);else delete (s as any).isTTY;});}
});
test('managed settings fetch failure never enables inherited production flags',async()=>{
 const c=new AbortController();const paths:string[]=[];let body:any;
 await runAgent(base,c.signal,{enableJobs:true,collect:async()=>({version:'1',tools:['ollama','ffmpeg','ffprobe','playwright:package'],ollamaModels:['qwen:4b'],hardware:{platform:'linux',architecture:'x64',logicalCpus:4,memoryMiB:4096}}),
 send:async(u,init)=>{const path=new URL(String(u)).pathname;paths.push(path);if(path.endsWith('/configuration'))return new Response(null,{status:503});if(path.includes('/agent-heartbeat/'))body=JSON.parse(String(init?.body));return new Response(null,{status:204});},
 sleep:async()=>c.abort(),log:()=>{}});
 assert.equal(body.configurationReport,undefined);assert.ok(!body.tools.includes('functional-production:v2'));assert.ok(!paths.some(x=>x.includes('/production-worker/')));
});
test('affirmative local approval advertises both automatic capabilities in actual heartbeat and reports applied',async()=>{
 const c=new AbortController();let heartbeat:any;const logs:string[]=[];
 const descriptors=[Object.getOwnPropertyDescriptor(process.stdin,'isTTY'),Object.getOwnPropertyDescriptor(process.stdout,'isTTY')];
 try{
  for(const s of [process.stdin,process.stdout])Object.defineProperty(s,'isTTY',{configurable:true,value:true});
  await runAgent(base,c.signal,{enableJobs:true,confirmManaged:async()=>true,
   collect:async()=>({version:'1',tools:['ollama','ffmpeg','ffprobe','playwright:package'],ollamaModels:['qwen:4b'],hardware:{platform:'win32',architecture:'x64',logicalCpus:4,memoryMiB:4096}}),
   send:async(u,init)=>{const path=new URL(String(u)).pathname;if(path.endsWith('/configuration'))return Response.json({configuration:configured(1,{automation:true,demoInput:true})});if(path.includes('/agent-heartbeat/'))heartbeat=JSON.parse(String(init?.body));return new Response(null,{status:204});},
   sleep:async()=>c.abort(),log:m=>logs.push(m)});
  assert.deepEqual(heartbeat.configurationReport,{revision:1,state:'applied'});
  assert.ok(heartbeat.tools.includes('functional-automation:v1'));assert.ok(heartbeat.tools.includes('functional-demo-input:v1'));
  assert.ok(logs.some(m=>m.includes('navigation=active ; saisie=active ; état=applied')));
  assert.ok(logs.every(m=>!m.includes(base.IVS_AGENT_KEY)));
 }finally{[process.stdin,process.stdout].forEach((s,i)=>{if(descriptors[i])Object.defineProperty(s,'isTTY',descriptors[i]!);else delete (s as any).isTTY;});}
});

test('connection-only profile works without any terminal consent or manually entered origin',async()=>{
 const config=configured(1,{applicationConnection:true});
 assert.equal(validateManagedConfiguration(config).settings.applicationConnection,true);
 const r=await resolveManagedEnvironment(base,config,{},signal,async()=>assert.fail('HEAD requires no terminal consent'));
 assert.equal(r.env.IVS_APPLICATION_CONNECTION_ENABLED,'1');
 assert.equal(r.env.IVS_APPLICATION_CONNECTION_ORIGINS,'');
 assert.equal(r.report.state,'applied');
});
test('worker advertises registered application diagnostics even before first app registration',async()=>{
 const c=new AbortController();let heartbeat:any;const paths:string[]=[];
 await runAgent(base,c.signal,{enableJobs:true,confirmManaged:async()=>assert.fail('HEAD must not prompt'),
  collect:async()=>({version:'1',tools:['ollama','ffmpeg','ffprobe','playwright:package'],ollamaModels:['qwen:4b'],hardware:{platform:'linux',architecture:'x64',logicalCpus:4,memoryMiB:4096}}),
  send:async(u,init)=>{const path=new URL(String(u));paths.push(path.href);if(path.pathname.endsWith('/configuration'))return Response.json({configuration:configured(1,{production:false,capture:false,script:false,translation:false,render:false,applicationConnection:true})});if(path.pathname.includes('/agent-heartbeat/'))heartbeat=JSON.parse(String(init?.body));return new Response(null,{status:204});},
  sleep:async()=>c.abort(),log:()=>{}});
 assert.ok(heartbeat.tools.includes('application-connection:v1'));
 assert.equal(heartbeat.configurationReport.state,'applied');
 assert.ok(paths.some(p=>p.includes('supportsConnection=true')));
});
