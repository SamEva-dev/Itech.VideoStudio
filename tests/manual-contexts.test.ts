import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {validatedContexts,classifyContext,createManualContexts} from '../src/agent/manual-contexts.mjs';
const primary={origin:'https://demo.test',url:'https://demo.test/connexion'};
const identity={role:'identity',origin:'https://id.test',url:'https://id.test/login'};
const mail={role:'mail',origin:'https://mail.test',url:'https://mail.test/inbox'};
function fixture(){
 let active='',counter=0,failNavigation=false;const pages=new Map(),events=[];
 const session={
  list:()=>[...pages.keys()].map(id=>({id})),activeId:()=>active,adoptActive:id=>active=id,
  page:id=>pages.get(id),activate:async id=>{active=id;},closeTab:async id=>{pages.delete(id);if(active===id)active='';},
  open:async()=>{const id=String(++counter),p=new EventEmitter();p.current='about:blank';p.url=()=>p.current;p.mainFrame=()=>p;p.evaluate=async()=>active===id;pages.set(id,p);active=id;return id;},
  navigate:async(id,url)=>{if(failNavigation)throw Error('offline');const p=pages.get(id);p.current=url;p.emit('framenavigated',p);}
 };
 const controller=createManualContexts({session,primary,contexts:[identity,mail],attach:async()=>{},record:(kind,target)=>events.push({kind,target}),signal:new AbortController().signal});
 return {session,controller,events,fail:()=>failNavigation=true,restore:()=>failNavigation=false};
}
test('only registered distinct auxiliary roles and exact safe origins are accepted',()=>{
 assert.deepEqual(validatedContexts(primary.origin,[identity,mail]),[identity,mail]);
 for(const x of [[identity,identity],[identity,{...mail,origin:identity.origin}],[{...identity,url:identity.url+'?code=x'}],[{...identity,role:'other'}],[{...identity,origin:primary.origin}]])assert.equal(validatedContexts(primary.origin,x),null);
 assert.equal(classifyContext(identity.url+'?code=secret',primary.origin,[identity,mail]),'identity');
 assert.equal(classifyContext(primary.url+'?code=secret',primary.origin,[identity,mail]),'protected');
 assert.equal(classifyContext('https://outside.test/',primary.origin,[identity,mail]),'protected');
});
test('tabs stay isolated from preview and returning to application requires explicit review',async()=>{
 const {controller,events}=fixture();
 assert.ok(await controller.open('application'));assert.ok(controller.safePrimary());
 assert.equal(await controller.command('tab-identity'),'applied');assert.equal(controller.safePrimary(),false);
 assert.deepEqual(controller.state(),{activeTab:'identity',activeContext:'identity',openTabs:['application','identity'],reviewRequired:true});
 assert.equal(await controller.command('review-context'),'rejected');
 assert.equal(await controller.command('tab-mail'),'applied');assert.equal(controller.state().activeContext,'mail');
 assert.equal(await controller.command('tab-application'),'applied');assert.equal(controller.safePrimary(),false);
 assert.equal(await controller.command('review-context'),'applied');assert.ok(controller.safePrimary());
 assert.ok(events.every(e=>['application','identity','mail','protected'].includes(e.target)));
});
test('same-tab authentication and callback parameters suppress preview until reviewed',async()=>{
 const {controller,session}=fixture();await controller.open('application');
 const id=controller.primaryTab();await session.navigate(id,identity.url+'?token=hidden');await controller.refresh();
 assert.equal(controller.state().activeTab,'application');assert.equal(controller.state().activeContext,'identity');assert.equal(controller.safePrimary(),false);
 await session.navigate(id,primary.url+'?code=hidden');await controller.refresh();assert.equal(await controller.command('review-context'),'rejected');
 await session.navigate(id,primary.url);await controller.refresh();assert.equal(controller.safePrimary(),false);
 assert.equal(await controller.command('review-context'),'applied');assert.ok(controller.safePrimary());
});
test('failed auxiliary open is cleaned up; unmanaged popup denies capture',async()=>{
 const {controller,session,fail,restore}=fixture();await controller.open('application');
 fail();assert.equal(await controller.command('tab-mail'),'rejected');assert.equal(session.list().length,1);
 restore();assert.equal(await controller.command('tab-mail'),'applied');
 await session.open();await assert.rejects(controller.refresh(),/MANUAL_CONTEXT_INVALID/);assert.equal(controller.safePrimary(),false);
});

import {pollManualRecorder} from '../src/agent/manual-recorder.mjs';
test('agent exchanges role-only observations, never screenshots auxiliary pages, resumes only after review',async()=>{
 const context:any=new EventEmitter(),pages:any[]=[],bodies:any[]=[],shots:string[]=[];
 let active:any;
 Object.assign(context,{route:async()=>{},routeWebSocket:async()=>{},close:async()=>{for(const p of pages)await p.close();},
  newPage:async()=>{const p:any=new EventEmitter();p.current='about:blank';p.closed=false;
   Object.assign(p,{url:()=>p.current,mainFrame:()=>p,isClosed:()=>p.closed,bringToFront:async()=>{active=p;},
    exposeBinding:async(_name,fn)=>{p.binding=fn;},addInitScript:async()=>{},
    goto:async u=>{p.current=u;p.emit('framenavigated',p);if(u.startsWith(identity.origin))p.binding({page:p,frame:p},'input','never-transfer-otp');},
    close:async()=>{p.closed=true;p.emit('close');},locator:s=>s,
    evaluate:async(_fn,...args)=>args.length?{viewport:{width:1920,height:1080,path:'/connexion'},targets:[]}:active===p,
    screenshot:async()=>{shots.push(p.current);const b=Buffer.alloc(33);Buffer.from('89504e470d0a1a0a','hex').copy(b);b.writeUInt32BE(1920,16);b.writeUInt32BE(1080,20);return b;}
   });pages.push(p);context.emit('page',p);return p;}
 });
 const browser={newContext:async()=>context,close:async()=>context.close()};
 const id='12345678-1234-1234-1234-123456789012',leaseId='87654321-4321-4321-4321-210987654321';
 const cmd=(kind,n)=>({id:'11111111-2222-3333-4444-55555555555'+n,kind,status:'dispatched',expiresAtUtc:new Date(Date.now()+60000).toISOString()});
 const send=async(url,options)=>{
  if(url.pathname.endsWith('/claim'))return Response.json({id,leaseId,...primary,controlProtocol:true,remoteControl:true,contexts:[identity,mail]});
  const data=JSON.parse(options.body);bodies.push(data);
  switch(bodies.length){
   case 1:return Response.json({state:'recording'});
   case 2:return Response.json({state:'recording',command:cmd('tab-identity',1)});
   case 3:return Response.json({state:'recording',command:cmd('tab-application',2)});
   case 4:return Response.json({state:'recording',command:cmd('review-context',3)});
   case 5:return Response.json({state:'stopping'});
   default:return Response.json({state:'stopped'});
  }
 };
 await pollManualRecorder(new URL('https://api.test/api/v1/agent-heartbeat/w/a'),'key',new AbortController().signal,{send,launch:async()=>browser,log:()=>{},delayMs:0,controlOptIn:true,contextsOptIn:true});
 assert.equal(bodies.length,6);assert.ok(bodies[1].frame);assert.equal(bodies[2].contextState.activeTab,'identity');assert.equal(bodies[2].frame,null);
 assert.equal(bodies[3].contextState.reviewRequired,true);assert.equal(bodies[3].frame,null);
 assert.equal(bodies[4].contextState.reviewRequired,false);assert.equal(bodies[4].ackStatus,'applied');assert.ok(bodies[4].frame);
 assert.ok(shots.every(s=>s===primary.url));assert.ok(!JSON.stringify(bodies).includes('never-transfer-otp'));assert.ok(!JSON.stringify(bodies).includes(identity.url));
 assert.ok(pages.every(p=>p.closed));
});
