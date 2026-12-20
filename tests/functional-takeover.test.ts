import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {runPausedBrowser,takeoverRoutes,sampleWhileWaiting} from '../src/agent/functional-takeover.mjs';
import {createCapturePauseGate} from '../src/agent/capture-pause.mjs';
const origin='https://demo.test',anchor='/dashboard',next='/properties';
const signal=new AbortController().signal;
const frameId=randomUUID(),sceneId=randomUUID(),commandId=randomUUID();
function fixture(){
 const frame={},pageEvents=new EventEmitter();
 let url=origin+anchor,scrolls=0,gets=0,clicks=0,active='tab';
 const target={route:next,label:'Biens',rect:[10,20,100,100]};
 const projection=()=>({viewport:{width:1920,height:1080,x:0,y:0,path:new URL(url).pathname},targets:[target]});
 const page=Object.assign(pageEvents,{url:()=>url,mainFrame:()=>frame,evaluate:async()=>({viewport:projection().viewport,target}),goto:async(dest:string)=>{gets++;url=dest;pageEvents.emit('framenavigated',frame);return{ok:()=>true};}});
 const session={page:()=>page,activeId:()=>active,list:()=>[{}]};
 const snapshotProvider=async()=>({id:frameId,hash:'fake',frame:'masked',url,projection:projection()});
 const execute=async({command}:any)=>{if(command.kind==='click')await page.goto(origin+next);else scrolls++;return 'applied';};
 const opts={session,tab:'tab',origin,automation:{routes:[anchor,next]},sceneId,actionIndex:0,signal,snapshotProvider,execute};
 return {opts,counts:()=>({gets,scrolls,clicks}),url:()=>url,navigate:(dest:string)=>{url=dest;page.emit('framenavigated',frame);},switchTab:()=>{active='other';},target};
}
const command=(kind:string,extra:any={})=>({id:commandId,kind,status:'dispatched',frameId,expiresAtUtc:new Date(Date.now()+10000).toISOString(),...extra});
test('takeover does not authorize sensitive, numeric or foreign routes',()=>{
 assert.deepEqual(takeoverRoutes([anchor,next,'/connexion','/checkout','/delete','/properties/33','https://evil.test','/api/x','/authorize']),[anchor,next]);
});
test('paused browser scrolls, acknowledges, then resumes without replaying an action',async()=>{
 const f=fixture();let calls=0;
 await runPausedBrowser({...f.opts,exchange:async u=>{assert.equal(u.sceneId,sceneId);assert.equal(u.actionIndex,0);assert.equal(u.atAnchor,true);if(++calls===1)return {state:'paused',command:command('scroll-down')};assert.equal(u.ackId,commandId);assert.equal(u.ackStatus,'applied');return {state:'running'};}});
 assert.deepEqual(f.counts(),{gets:0,scrolls:1,clicks:0});
});
test('authorized click can explore; returning to anchor is required before resume',async()=>{
 const f=fixture();let calls=0;
 await runPausedBrowser({...f.opts,exchange:async u=>{
  calls++;if(calls===1)return {state:'paused',command:command('click',{x:50,y:50})};
  if(calls===2){assert.equal(u.atAnchor,false);assert.equal(f.url(),origin+next);return {state:'paused',command:command('return',{id:randomUUID()})};}
  assert.equal(u.atAnchor,true);return{state:'running'};
 }});
 assert.deepEqual(f.counts(),{gets:2,scrolls:0,clicks:0});assert.equal(f.url(),origin+anchor);
 const g=fixture();let n=0;
 await assert.rejects(runPausedBrowser({...g.opts,exchange:async()=>++n===1?{state:'paused',command:command('click',{x:50,y:50})}:{state:'running'}}),/TARGET_CHANGED/);
});
test('unsolicited navigation, wrong frame, and sensitive target fail closed',async()=>{
 const f=fixture();await assert.rejects(runPausedBrowser({...f.opts,exchange:async()=>{f.navigate(origin+next);return{state:'running'};}}),/TARGET_CHANGED/);
 const g=fixture();await assert.rejects(runPausedBrowser({...g.opts,exchange:async()=>({state:'paused',command:command('scroll-down',{frameId:randomUUID()})})}),/PAUSE_FAILED/);
 const h=fixture();h.target.label='Connexion via SSO';let n=0;
 await runPausedBrowser({...h.opts,exchange:async u=>{if(++n===1)return{state:'paused',command:command('click',{x:50,y:50})};assert.equal(u.ackStatus,'rejected');return{state:'running'};}});
 assert.equal(h.counts().gets,0);
});
test('takeover exchange starts only after acknowledged pause and carries exact lease',async()=>{
 const calls:any[]=[];
 const gate=createCapturePauseGate({runId:'r',leaseId:'l',signal,wait:async()=>{},post:async(path:string,body:any)=>{calls.push([path,body]);return Response.json({captureBundle:{state:path.endsWith('gate')?'paused':'running'}});}});
 await gate(async exchange=>assert.equal((await exchange({sessionId:'s',sceneId,actionIndex:0})).state,'running'));
 assert.deepEqual(calls,[['/r/capture-pause-gate',{leaseId:'l'}],['/r/takeover-exchange',{leaseId:'l',update:{sessionId:'s',sceneId,actionIndex:0}}]]);
});
test('live approval sampler stops and is awaited before action is released',async()=>{
 let samples=0;let release!:()=>void;
 const pending=new Promise<void>(r=>{release=r;});
 const result=sampleWhileWaiting({request:()=>pending,sample:async()=>{samples++;release();},signal,interval:1});
 await result;const n=samples;await new Promise(r=>setTimeout(r,10));assert.equal(n,1);assert.equal(samples,n);
});
test('configured menu only uses a unique observed target and its exact rule index',async()=>{
 const f=fixture(),rule={kind:'button',route:anchor,label:'Filtres'};
 Object.assign(f.target,{...rule});
 let commands=0,calls=0;
 await runPausedBrowser({...f.opts,automation:{routes:[anchor],takeoverRules:[rule]},execute:async ({command,rules}:any)=>{commands++;assert.equal(command.kind,'click');assert.equal(rules[0].label,'Filtres');return 'applied';},exchange:async u=>{
  assert.deepEqual(u.ruleIndices,[0]);
  if(++calls===1)return {state:'paused',command:command('rule',{ruleIndex:7})};
  if(calls===2){assert.equal(u.ackStatus,'rejected');return {state:'paused',command:command('rule',{ruleIndex:0})};}
  assert.equal(u.ackStatus,'applied');return {state:'running'};
 }});
 assert.equal(commands,1);
});
test('reviewed field applies only its pinned value and subsequent pause frames are removed',async()=>{
 const f=fixture(),rule={kind:'field',route:anchor,label:'Recherche'};
 Object.assign(f.target,rule);let calls=0,protectedCalls=0,executed=0;
 await runPausedBrowser({...f.opts,automation:{routes:[anchor],formRoutes:[anchor],takeoverRules:[rule]},action:{kind:'fill',target:'Recherche',demoValue:'Demo'},onProtected:()=>protectedCalls++,execute:async ({rules,protect}:any)=>{executed++;assert.equal(rules[0].value,'Demo');protect();return 'applied';},exchange:async u=>{
  if(++calls===1){assert.deepEqual(u.ruleIndices,[0]);assert.equal(u.canClick,false);return {state:'paused',command:command('rule',{ruleIndex:0})};}
  assert.equal(u.ackStatus,'applied');assert.equal(u.protected,true);assert.equal(u.frame,null);assert.deepEqual(u.ruleIndices,[]);return {state:'running'};
 }});
 assert.equal(executed,1);assert.equal(protectedCalls,1);
});
test('back forward refresh are exact GETs in this pause history only and report an observed route',async()=>{
 const f=fixture();let calls=0;
 await runPausedBrowser({...f.opts,exchange:async u=>{
  calls++;
  if(calls===1){assert.equal(u.route,anchor);assert.equal(u.canBack,false);return{state:'paused',command:command('back')};}
  if(calls===2){assert.equal(u.ackStatus,'rejected');return{state:'paused',command:command('click',{x:50,y:50})};}
  if(calls===3){assert.equal(u.route,next);assert.equal(u.canBack,true);return{state:'paused',command:command('back')};}
  if(calls===4){assert.equal(u.route,anchor);assert.equal(u.canForward,true);return{state:'paused',command:command('forward')};}
  if(calls===5){assert.equal(u.route,next);return{state:'paused',command:command('refresh')};}
  if(calls===6){assert.equal(u.ackStatus,'applied');return{state:'paused',command:command('return')};}
  assert.equal(u.route,anchor);assert.equal(u.canForward,false);assert.equal(u.atAnchor,true);return {state:'running'};
 }});
 assert.equal(f.counts().gets,5);
});
test('a protected field pause exposes no route or browser history command',async()=>{
 const f=fixture(),rule={kind:'field',route:anchor,label:'Recherche'};Object.assign(f.target,rule);let calls=0;
 await runPausedBrowser({...f.opts,automation:{routes:[anchor],formRoutes:[anchor],takeoverRules:[rule]},action:{kind:'fill',target:'Recherche',demoValue:'Demo'},exchange:async u=>{
  assert.equal(u.route,undefined);assert.equal(u.canBack,undefined);
  if(++calls===1)return{state:'paused',command:command('refresh')};assert.equal(u.ackStatus,'rejected');return{state:'running'};
 }});
 assert.equal(f.counts().gets,0);
});
