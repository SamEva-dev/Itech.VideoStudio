import test from 'node:test';
import assert from 'node:assert/strict';
import {createManualLog,safeRecordedRoute,safeLabel,pollManualRecorder} from '../src/agent/manual-recorder.mjs';
const origin='https://demo.example.test';
test('observed routes and labels never retain query, fragments, external origins, IDs or email-like labels',()=>{
 assert.equal(safeRecordedRoute(origin+'/connexion',origin),'/connexion');
 for(const url of [origin+'/x?token=abc',origin+'/x#token',origin+'/user/123','https://foreign.example.test/x',origin+'/a%40b',origin+'/x/'+ 'a'.repeat(130)])assert.equal(safeRecordedRoute(url,origin),null);
 assert.equal(safeLabel('Connexion via SSO'),'Connexion via SSO');
 for(const x of ['hello@example.test','Secret 123','<script>','x'.repeat(101)])assert.equal(safeLabel(x),'Control');
});
test('manual action log is ordered, bounded, and never saves typed values',()=>{
 const log=createManualLog(origin);
 log.navigate(origin+'/connexion');log.event('click','Se connecter');log.event('scroll','down',1000);log.event('scroll','down',1100);
 log.event('input','private-password');log.event('input','secret2');log.event('click','name from typed content');log.navigate(origin+'/dashboard');
 assert.deepEqual(log.actions(),[
  {kind:'navigate',target:'/connexion'},{kind:'click',target:'Se connecter'},{kind:'scroll',target:'down'},{kind:'private',target:'protected'},{kind:'input',target:'field'},{kind:'click',target:'Control'}
 ]);
 assert.equal(log.private(),true);
 for(let i=0;i<150;i++)log.event('click','OK');
 assert.equal(log.actions().length,100);assert.equal(log.full(),true);
});
test('agent honors stopped claim before launching and reports completion with the same lease',async()=>{
 const target=new URL('https://api.example.test/api/v1/agent-heartbeat/workspace/agent');
 const id='12345678-1234-1234-1234-123456789012',leaseId='87654321-4321-4321-4321-210987654321',headers:string[]=[],bodies:any[]=[],paths:string[]=[];
 let launched=false;
 const send=async(url:URL,options:any)=>{paths.push(url.pathname);headers.push(options.headers['X-Agent-Key']);bodies.push(options.body?JSON.parse(options.body):null);
  if(paths.length===1)return Response.json({id,leaseId,url:origin+'/connexion',origin});
  return Response.json({state:paths.length===2?'stopping':'stopped'});
 };
 const status=await pollManualRecorder(target,'not-a-real-key',new AbortController().signal,{send,launch:async()=>{launched=true;throw Error('must not launch');},log:()=>{}});
 assert.equal(status,200);assert.equal(launched,false);assert.equal(paths[0],'/api/v1/agent-manual-recorder/workspace/agent/claim');
 assert.ok(paths[1].endsWith(id+'/exchange'));assert.deepEqual(bodies[2],{leaseId,actions:[],frame:null,terminal:'stopped'});assert.ok(headers.every(k=>k==='not-a-real-key'));
});
test('no pending recording means no browser launch',async()=>{
 const target=new URL('https://api.example.test/api/v1/agent-heartbeat/workspace/agent');
 assert.equal(await pollManualRecorder(target,'local-key',new AbortController().signal,{send:async()=>new Response(null,{status:204}),launch:async()=>{throw Error('must not launch');}}),204);
});
test('headed browser lifecycle sends observed actions and masked frame and closes before final acknowledgment',async()=>{
 const {EventEmitter}=await import('node:events');
 const id='12345678-1234-1234-1234-123456789012',leaseId='87654321-4321-4321-4321-210987654321';
 const page:any=new EventEmitter(),context:any=new EventEmitter();const main={};let current='about:blank',closed=false,binding:any,launchCount=0,screenshots=0;
 Object.assign(page,{url:()=>current,mainFrame:()=>main,isClosed:()=>closed,bringToFront:async()=>{},
  exposeBinding:async(name:string,fn:any)=>{assert.equal(name,'__ivsManualEvent');binding=fn;},
  addInitScript:async(fn:any)=>assert.equal(typeof fn,'function'),
  goto:async(url:string)=>{current=url;page.emit('framenavigated',main);binding({page,frame:main},'click','Bienvenue');},
  close:async()=>{closed=true;page.emit('close');},locator:(s:string)=>s,
  screenshot:async(opts:any)=>{screenshots++;assert.ok(opts.mask.includes('iframe'));assert.ok(opts.mask.some((s:string)=>s.includes('input')));const b=Buffer.alloc(33);Buffer.from('89504e470d0a1a0a','hex').copy(b);b.writeUInt32BE(1920,16);b.writeUInt32BE(1080,20);return b;}
 });
 Object.assign(context,{route:async()=>{},routeWebSocket:async()=>{},newPage:async()=>{context.emit('page',page);return page;},close:async()=>{await page.close();}});
 const browser={newContext:async(opts:any)=>{assert.equal(opts.acceptDownloads,false);return context;},close:async()=>{await context.close();}};
 const bodies:any[]=[];
 const send=async(url:URL,options:any)=>{if(url.pathname.endsWith('/claim'))return Response.json({id,leaseId,url:origin+'/connexion',origin});const data=JSON.parse(options.body);bodies.push(data);if(data.terminal){assert.equal(closed,true);return Response.json({state:'stopped'});}return Response.json({state:bodies.length===1?'recording':'stopping'});};
 const code=await pollManualRecorder(new URL('https://api.example.test/api/v1/agent-heartbeat/w/a'),'key',new AbortController().signal,{send,launch:async()=>{launchCount++;return browser;},log:()=>{}});
 assert.equal(code,200);assert.equal(launchCount,1);assert.equal(screenshots,1);
 assert.deepEqual(bodies[1].actions,[{kind:'navigate',target:'/connexion'},{kind:'click',target:'Bienvenue'}]);assert.ok(bodies[1].frame);assert.equal(bodies[2].terminal,'stopped');assert.equal(bodies[2].frame,null);
});
test('controlled recording pauses until correlated resume and protects observations made locally during pause',async()=>{
 const {EventEmitter}=await import('node:events');
 const id='12345678-1234-1234-1234-123456789012',leaseId='87654321-4321-4321-4321-210987654321';
 const pauseId='11111111-2222-3333-4444-555555555555',resumeId='22222222-3333-4444-5555-666666666666';
 const page:any=new EventEmitter(),context:any=new EventEmitter(),main={};let current='about:blank',closed=false,binding:any,shots=0;
 Object.assign(page,{url:()=>current,mainFrame:()=>main,isClosed:()=>closed,bringToFront:async()=>{},exposeBinding:async(_name:string,fn:any)=>{binding=fn;},addInitScript:async()=>{},
  goto:async(u:string)=>{current=u;page.emit('framenavigated',main);},close:async()=>{closed=true;page.emit('close');},locator:(s:string)=>s,
  screenshot:async()=>{shots++;const b=Buffer.alloc(33);Buffer.from('89504e470d0a1a0a','hex').copy(b);b.writeUInt32BE(1920,16);b.writeUInt32BE(1080,20);return b;}});
 Object.assign(context,{route:async()=>{},routeWebSocket:async()=>{},newPage:async()=>{context.emit('page',page);return page;},close:async()=>page.close()});
 const browser={newContext:async()=>context,close:async()=>context.close()};
 const bodies:any[]=[];const expiresAtUtc=new Date(Date.now()+60000).toISOString();
 const send=async(url:URL,options:any)=>{
  if(url.pathname.endsWith('/claim'))return Response.json({id,leaseId,url:origin+'/connexion',origin,controlProtocol:true,remoteControl:false});
  const body=JSON.parse(options.body);bodies.push(body);
  switch(bodies.length){
   case 1:return Response.json({state:'recording'});
   case 2:return Response.json({state:'recording',command:{id:pauseId,kind:'pause',status:'dispatched',expiresAtUtc}});
   case 3:binding({page,frame:main},'input','never send this');return Response.json({state:'paused'});
   case 4:return Response.json({state:'paused',command:{id:resumeId,kind:'resume',status:'dispatched',expiresAtUtc}});
   case 5:return Response.json({state:'stopping'});
   default:return Response.json({state:'stopped'});
  }
 };
 await pollManualRecorder(new URL('https://api.example.test/api/v1/agent-heartbeat/w/a'),'key',new AbortController().signal,{send,launch:async()=>browser,log:()=>{},delayMs:0,controlOptIn:true});
 assert.equal(shots,1);assert.ok(bodies[1].frame);assert.ok(bodies[1].frameId);
 assert.equal(bodies[2].ackId,pauseId);assert.equal(bodies[2].ackStatus,'applied');assert.equal(bodies[2].frame,null);
 assert.equal(bodies[3].frame,null);assert.equal(bodies[4].ackId,resumeId);assert.equal(bodies[4].ackStatus,'applied');assert.equal(bodies[4].frame,null);
 assert.deepEqual(bodies[4].actions,[{kind:'navigate',target:'/connexion'},{kind:'private',target:'protected'}]);assert.ok(!JSON.stringify(bodies).includes('never send this'));assert.equal(closed,true);
});
