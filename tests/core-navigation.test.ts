import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createOriginPolicy,createNavigationSession} from '../src/core/navigation.mjs';
const A='https://app.example.test', B='https://auth.example.test', M='https://mail.example.test';
class Page extends EventEmitter {
  address='about:blank'; ended=false; frame={};
  url(){return this.address;} mainFrame(){return this.frame;} isClosed(){return this.ended;}
  async goto(url){this.address=url;this.emit('framenavigated',this.frame);}
  async bringToFront(){} async close(){this.ended=true;this.emit('close');}
}
class Context extends EventEmitter {
  handler:any; ws:any; ended=false;
  async route(_pattern,handler){this.handler=handler;} async routeWebSocket(_pattern,handler){this.ws=handler;}
  async newPage(){const p=new Page();this.emit('page',p);return p;}
  async close(){this.ended=true;}
}
async function setup(){const ctx=new Context(); const session=await createNavigationSession({newContext:async options=>{assert.equal(options.serviceWorkers,'block');assert.equal(options.acceptDownloads,false);return ctx;}},{origins:[A,B,M]});return {ctx,session};}
test('exact origins, ports, credentials and schemes',()=>{const p=createOriginPolicy([A,B]); for(const x of [A+'/login',B+'/sso?state=x'])assert.ok(p.allows(x)); for(const x of [A+'.evil.test','https://'+'user:pass@app.example.test','http://app.example.test',A+':444','file:///tmp/x','javascript:alert(1)'])assert.equal(p.allows(x),false);assert.throws(()=>createOriginPolicy([A+'/path']));});
test('HTTP only for explicitly enabled loopback',()=>{assert.throws(()=>createOriginPolicy(['http://localhost:3000']));assert.ok(createOriginPolicy(['http://localhost:3000'],{allowLoopbackHttp:true}).allows('http://localhost:3000/a'));assert.throws(()=>createOriginPolicy(['http://example.test'],{allowLoopbackHttp:true}));});
test('app auth mailbox tabs and no query in list',async()=>{const {session}=await setup();const a=await session.open(A);await session.navigate(a,B+'/sso?token=private');const b=await session.open(M);assert.equal(session.activeId(),b);await session.activate(a);assert.deepEqual(session.list(),[{id:a,active:true,origin:B},{id:b,active:false,origin:M}]);await session.closeTab(a);assert.equal(session.activeId(),null);await session.close();assert.throws(()=>session.list(),/SESSION_CLOSED/);});
test('popup registration and closed tabs',async()=>{const {ctx,session}=await setup();await session.open(A);const p=await ctx.newPage();await p.goto(B);assert.equal(session.list().length,2);await session.activate('tab-2');await p.close();await assert.rejects(session.activate('tab-2'),/TAB_NOT_FOUND/);await session.close();});
test('explicit forbidden navigation rejected before opening',async()=>{const {session}=await setup();await assert.rejects(session.open('https://outside.test'),/ORIGIN_DENIED/);assert.equal(session.list().length,0);await session.close();});
test('unexpected committed navigation poisons session',async()=>{const {session}=await setup();const id=await session.open(A);await session.page(id).goto('https://outside.test');assert.throws(()=>session.list(),/NAVIGATION_BLOCKED/);await session.close();});
test('route blocks outside navigation and websockets',async()=>{const {ctx,session}=await setup();let aborted=0,continued=0,wsClosed=0;const route=(url,nav)=>({request:()=>({url:()=>url,isNavigationRequest:()=>nav}),abort:async()=>{aborted++},continue:async()=>{continued++}});await ctx.handler(route(A,false));await ctx.handler(route('https://outside.test',false));assert.equal(session.list().length,0);await ctx.handler(route('https://outside.test',true));ctx.ws({close:()=>wsClosed++});assert.deepEqual([aborted,continued,wsClosed],[2,1,1]);assert.throws(()=>session.list(),/NAVIGATION_BLOCKED/);await session.close();});
test('unauthorized redirected subresource poisons session even without frame commit',async()=>{const {ctx,session}=await setup();ctx.emit('request',{redirectedFrom:()=>({}),url:()=>A+'/allowed'});assert.equal(session.list().length,0);ctx.emit('request',{redirectedFrom:()=>({}),url:()=>'https://outside.test/resource'});assert.throws(()=>session.list(),/NAVIGATION_BLOCKED/);await session.close();});
test('functional app permits registered API resources but denies top-level navigation to API',async()=>{
 const ctx=new Context(),session=await createNavigationSession({newContext:async()=>ctx},{origins:[A,B,M],navigationOrigins:[A,B]});
 let continued=0,aborted=0;const route=(url,nav)=>({request:()=>({url:()=>url,isNavigationRequest:()=>nav}),abort:async()=>{aborted++},continue:async()=>{continued++}});
 await ctx.handler(route(M+'/api',false));assert.equal(continued,1);
 await assert.rejects(session.open(M),/ORIGIN_DENIED/);
 await ctx.handler(route(M+'/api',true));assert.equal(aborted,1);assert.throws(()=>session.list(),/NAVIGATION_BLOCKED/);await session.close();
});
test('blocked dependency diagnostics are origin-only, bounded and do not authorize any traffic',async()=>{
 const {session,ctx}=await setup();let aborted=0;
 const req=(url:string,nav=false)=>({request:()=>({url:()=>url,isNavigationRequest:()=>nav}),abort:async()=>{aborted++},continue:async()=>assert.fail()});
 await ctx.handler(req('https://outside.test/private?token=hidden'));
 await ctx.handler(req('https://outside.test/other'));
 await ctx.handler(req('https://user:pass@outside.test/private'));
 assert.equal(aborted,3);assert.deepEqual(session.blockedOrigins(),[{kind:'resource',origin:'https://outside.test',count:2}]);
 for(let i=0;i<30;i++)await ctx.handler(req('https://blocked'+i+'.test'));
 assert.equal(session.blockedOrigins().length,20);await session.close();
});
