import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,chmod,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {validateLocalAuthProfile,loadLocalAuthProfile,runLocalAuthentication,reserveRegistration,assertNoAuthEcho} from '../src/agent/functional-authentication.mjs';
const origin='https://demo.test',identity='https://identity.test';
const ids=['11111111-2222-3333-4444-555555555555','22222222-2222-3333-4444-555555555555','33333333-2222-3333-4444-555555555555','44444444-2222-3333-4444-555555555555','55555555-2222-3333-4444-555555555555'];
const [workspaceId,projectId,scenarioId,sceneId,attemptId]=ids;
const b={scenario:{workspaceId,projectId,id:scenarioId,revision:2,appOrigin:origin},application:{environment:'Staging',allowedOrigins:[origin,identity],identityOrigin:identity},scenes:[{id:sceneId,plan:{actions:[{kind:'verify'},{kind:'authenticate',target:'Demo session'},{kind:'verify'}]}}]};
const env={IVS_DEMO_SECRET_EMAIL:'test@example.invalid',IVS_DEMO_SECRET_PASSWORD:'FixtureOnly!93'};
const template=()=>({version:1,workspaceId,projectId,scenarioId,revision:2,environment:'Staging',origin,flows:[{sceneId,actionIndex:1,target:'Demo session',operation:'login',steps:[
 {origin,path:'/login',fields:[{label:'Email',type:'email',env:'IVS_DEMO_SECRET_EMAIL'}],submit:{role:'button',label:'Continue'}},
 {origin,path:'/login',fields:[{label:'Password',type:'password',env:'IVS_DEMO_SECRET_PASSWORD'}],submit:{role:'button',label:'Sign in'}},
 {origin,path:'/spaces',query:{returnUrl:'/home'},optional:true,choices:[{role:'button',label:'Space A'},{role:'button',label:'Space B'}]}
],success:{origin,path:'/home',marker:'Dashboard'},errors:['Invalid credentials'],challenges:['Verification required']}]});
test('local profile binds exact scope, environment, revision, action and routes; no literal secrets',()=>{
 const p=template();assert.deepEqual(validateLocalAuthProfile(p,b),p);
 for(const change of [p=>p.revision++,p=>p.workspaceId=ids[1],p=>p.origin=identity,p=>p.environment='Production',p=>p.flows[0].target='Other',p=>p.flows[0].actionIndex=0,p=>p.flows[0].steps[0].fields[0].env='PASSWORD',p=>p.flows[0].steps[0].fields[0].value='literal',p=>p.flows[0].steps[0].path='/login?token=123',p=>p.flows[0].steps[0].origin='https://else.test',p=>p.flows[0].steps[0].allowQuery=true,p=>p.flows[0].steps[0].query={token:'/home'},p=>p.flows[0].steps[0].query={returnUrl:'https://else.test'},p=>p.flows[0].success.marker='',p=>p.flows[0].operation='register']){
  const wrong=template();change(wrong);assert.throws(()=>validateLocalAuthProfile(wrong,b),/PROFILE_INVALID/);
 }
});
test('unconfigured mode stays assisted; opt-in validates local permissions and references',async()=>{
 const root=await mkdtemp(join(tmpdir(),'ivs-auth-profile-')),file=join(root,'local.json');try{
  await writeFile(file,JSON.stringify(template()),{mode:0o600});
  assert.equal(await loadLocalAuthProfile({},b),null);
  const local={...env,IVS_FUNCTIONAL_LOCAL_AUTH_ENABLED:'1',IVS_FUNCTIONAL_AUTOMATION_ENABLED:'1',IVS_FUNCTIONAL_DEMO_INPUT_ENABLED:'1',IVS_FUNCTIONAL_LOCAL_AUTH_PROFILE:file};
  assert.equal((await loadLocalAuthProfile(local,b)).profile.scenarioId,scenarioId);
  await assert.rejects(loadLocalAuthProfile({...local,IVS_DEMO_SECRET_PASSWORD:''},b),/SECRETS_MISSING/);
  await assert.rejects(loadLocalAuthProfile({...local,IVS_FUNCTIONAL_DEMO_INPUT_ENABLED:'0'},b),/PROFILE_INVALID/);
  if(process.platform!=='win32'){await chmod(file,0o644);await assert.rejects(loadLocalAuthProfile(local,b),/PROFILE_INVALID/);}
 }finally{await rm(root,{recursive:true,force:true});}
});
function fake(mode='direct'){
 let stage='email',url=origin+'/login',data='',tabs=1,echo=false;
 const clicks:string[]=[],fills:string[]=[];
 const present=()=>({email:['Email','Continue'],password:['Password','Sign in'],spaces:['Space A','Space B'],home:['Dashboard'],error:['Invalid credentials'],challenge:['Verification required'],other:[]}[stage]??[]);
 const loc=(name:string)=>({count:async()=>present().includes(name)?mode==='ambiguous'&&name==='Email'?2:1:0,isVisible:async()=>present().includes(name),elementHandle:async()=>({
  evaluate:async(fn:any,arg:any)=>typeof arg==='string'&&arg.startsWith('Fixture')||arg===env.IVS_DEMO_SECRET_EMAIL?true:true,
  fill:async(value:string)=>{fills.push(name);data=value;},
  click:async()=>{clicks.push(name);
   if(name==='Continue'){stage='password';data='';if(mode==='popup')tabs=2;}
   else if(name==='Sign in'){stage=mode==='wrong'?'error':mode==='challenge'?'challenge':mode==='unknown'?'other':mode==='choice'?'spaces':'home';url=origin+(stage==='spaces'?'/spaces?returnUrl=%2Fhome':stage==='home'?'/home':'/login');if(mode==='echo')echo=true;}
   else {stage='home';url=origin+'/home';}
  },dispose:async()=>{}
 })});
 const page={url:()=>url,getByLabel:loc,getByRole:(_:string,{name}:any)=>loc(name),getByText:loc,evaluate:async()=>!echo};
 const session={page:()=>page,activeId:()=> 'tab',list:()=>Array.from({length:tabs},()=>({}))};
 return {session,clicks,fills,page,getData:()=>data};
}
const signal=new AbortController().signal;
test('two-step login: password, optional organization, direct landing, same browser session',async()=>{
 for(const mode of ['direct','choice']){
  const {session,clicks,fills,page}=fake(mode);
  assert.equal(await runLocalAuthentication({session,tab:'tab',flow:template().flows[0],env,signal,timeoutMs:30,pollMs:1,ledger:''}),'automatic-authentication');
  assert.deepEqual(fills,['Email','Password']);assert.deepEqual(clicks,mode==='choice'?['Continue','Sign in','Space A']:['Continue','Sign in']);assert.equal(page.url(),origin+'/home');
 }
});
test('refusal, challenge, changed context, ambiguous target and visible echo stop without retry',async()=>{
 for(const [mode,code,n] of [['wrong','REJECTED',2],['challenge','CHALLENGE_REQUIRED',2],['unknown','STATE_UNEXPECTED',2],['popup','STATE_UNEXPECTED',1],['ambiguous','TARGET_AMBIGUOUS',0],['echo','SECRET_VISIBLE',2]] as const){
  const {session,clicks}=fake(mode);
  await assert.rejects(runLocalAuthentication({session,tab:'tab',flow:template().flows[0],env,signal,timeoutMs:25,pollMs:1,ledger:''}),new RegExp('FUNCTIONAL_AUTH_'+code));
  assert.equal(clicks.length,n);
 }
});
test('registration attempt claims atomically across independent calls, failures do not remove journal',async()=>{
 const root=await mkdtemp(join(tmpdir(),'ivs-auth-ledger-')),ledger=join(root,'ledger');
 try{
  const result=await Promise.allSettled([reserveRegistration(ledger,attemptId),reserveRegistration(ledger,attemptId)]);
  assert.equal(result.filter(x=>x.status==='fulfilled').length,1);assert.deepEqual(await readdir(ledger),[attemptId+'.attempt']);
  const flow={...template().flows[0],operation:'register',attemptId},f=fake();
  await assert.rejects(runLocalAuthentication({session:f.session,tab:'tab',flow,env,signal,ledger,timeoutMs:30}),/REGISTRATION_RECONCILE/);
  assert.deepEqual(f.fills,[]);assert.deepEqual(f.clicks,[]);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('registration outcome uncertain after one submit stays blocked on a new run',async()=>{
 const root=await mkdtemp(join(tmpdir(),'ivs-auth-reg-')),ledger=join(root,'ledger');
 try{
  const flow={...template().flows[0],operation:'register',attemptId},f=fake('unknown');
  await assert.rejects(runLocalAuthentication({session:f.session,tab:'tab',flow,env,signal,ledger,timeoutMs:20,pollMs:1}),/STATE_UNEXPECTED/);
  assert.equal(f.clicks.length,2);
  const again=fake();
  await assert.rejects(runLocalAuthentication({session:again.session,tab:'tab',flow,env,signal,ledger,timeoutMs:20,pollMs:1}),/REGISTRATION_RECONCILE/);
  assert.equal(again.clicks.length,0);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('echo probe never returns DOM or raw exception',async()=>{
 await assert.rejects(assertNoAuthEcho({evaluate:async()=>{throw Error('private password');}},['private password']),e=>e.message==='FUNCTIONAL_AUTH_STATE_UNEXPECTED');
 await assert.rejects(assertNoAuthEcho({evaluate:async()=>false},['private password']),/SECRET_VISIBLE/);
});
test('Chromium fixture: standard two-step login, managed organization selection and session navigation',{skip:!process.env.IVS_TEST_PLAYWRIGHT_MODULE},async()=>{
 const {createServer}=await import('node:http');
 const {createNavigationSession}=await import('../src/core/navigation.mjs');
 const {chromium}=await import(process.env.IVS_TEST_PLAYWRIGHT_MODULE!);
 const server=createServer((req,res)=>{
  res.setHeader('content-type','text/html');
  const loggedIn=req.headers.cookie?.includes('fixture=ok');
  if(req.url==='/login')res.end(`<label>Email<input type="email" id="email"></label><button id="next">Continue</button><script>document.getElementById('next').onclick=()=>{const email=document.getElementById('email').value;document.body.innerHTML='<form method="post" action="/signin"><input type="hidden" name="email"><label>Password<input type="password" name="password"></label><button>Sign in</button></form>';document.querySelector('[name=email]').value=email;};</script>`);
  else if(req.url==='/signin'&&req.method==='POST'){
   let body='';req.on('data',x=>body+=x);req.on('end',()=>{const data=new URLSearchParams(body);
    if(data.get('email')!==env.IVS_DEMO_SECRET_EMAIL||data.get('password')!==env.IVS_DEMO_SECRET_PASSWORD){res.end('<h1>Invalid credentials</h1>');return;}
    res.writeHead(303,{'set-cookie':'fixture=ok; HttpOnly; SameSite=Lax','location':'/spaces?returnUrl=%2Fhome'});res.end();
   });
  }else if(!loggedIn){res.writeHead(302,{location:'/login'});res.end();}
  else if(req.url?.startsWith('/spaces'))res.end(`<button onclick="location.href='/home'">Space A</button><button onclick="location.href='/home'">Space B</button>`);
  else res.end('<h1>Dashboard</h1><a href="/catalog">Catalogue</a>');
 });
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',()=>r()));const demo='http://127.0.0.1:'+server.address().port;
 let browser,session;
 try{
  browser=await chromium.launch({headless:true,...(process.env.IVS_TEST_CHROMIUM?{executablePath:process.env.IVS_TEST_CHROMIUM}:{})});
  session=await createNavigationSession(browser,{origins:[demo],allowLoopbackHttp:true});
  const tab=await session.open(demo+'/login');const flow=template().flows[0];for(const s of [...flow.steps,flow.success])s.origin=demo;
  await runLocalAuthentication({session,tab,flow,env,signal,ledger:''});
  assert.equal(session.page(tab).url(),demo+'/home');await session.page(tab).getByRole('link',{name:'Catalogue'}).click();assert.equal(session.page(tab).url(),demo+'/catalog');
 }finally{await session?.close();await browser?.close();await new Promise<void>(r=>server.close(()=>r()));}
});
