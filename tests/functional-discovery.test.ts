import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveCandidate,performAction,inspectCandidate} from '../src/agent/functional-capture.mjs';
import {inspectAutomationElement,validateAutomation} from '../src/agent/functional-automation.mjs';
import {targetReference} from '../src/agent/functional-targets.mjs';
const signal=new AbortController().signal;
const origin='https://fixture.test';
const policy=validateAutomation({routes:['/catalog'],verifyVisible:true,readOnlyLinkClicks:true});
const a={phase:'when',kind:'click',target:'menu « Catalogue »',instruction:'click'};
const noAI={chat:async()=>assert.fail('typed target must not use AI')};
function handles(...elements:{kind:string,label:string}[]){return elements.map(e=>({evaluate:async()=>e,dispose:async()=>{}}));}
test('typed reference selects a real link rather than identically named heading; no guess if absent or duplicate',async()=>{
 assert.deepEqual(targetReference(' Menu « Catalogue » '),{label:'Catalogue',typed:true});
 const hs=handles({kind:'text',label:'Catalogue'},{kind:'link',label:'Catalogue'});
 const get=(items:any[])=>({locator:()=>({elementHandles:async()=>items})});
 const resolved=await resolveCandidate(get(hs),a,noAI,'fixture',signal);
 assert.equal(resolved.chosen.handle,hs[1]);await resolved.release();
 await assert.rejects(resolveCandidate(get([hs[0]]),a,noAI,'fixture',signal),/NO_TARGET/);
 await assert.rejects(resolveCandidate(get([hs[1],hs[1]]),a,noAI,'fixture',signal),/UNRESOLVED/);
 await assert.rejects(resolveCandidate(get(hs),{...a,kind:'verify',instruction:'visible',target:'Catalogue'},noAI,'fixture',signal),/UNRESOLVED/);
});
test('exact target is resolved in a large but bounded DOM without sending labels to model',async()=>{
 const hs=handles(...Array.from({length:140},(_,i)=>({kind:'link',label:'Row '+i})),{kind:'link',label:'Catalogue'});
 const result=await resolveCandidate({locator:()=>({elementHandles:async()=>hs})},{...a,target:'Catalogue'},noAI,'fixture',signal);
 assert.equal(result.chosen.handle,hs.at(-1));await result.release();
});
test('automatic navigation rebinds a detached link only when identity and authorized destination remain unchanged',async()=>{
 for(const changed of [false,true]){
  let url=origin+'/home',detached=false,navs=0,disposed=0;
  const make=(old:boolean)=>({evaluate:async(fn:any)=>{
   if(fn===inspectCandidate)return old&&detached?null:{kind:'link',label:'Catalogue'};
   if(fn===inspectAutomationElement){if(old)detached=true;return {kind:'link',text:'Catalogue',href:origin+(!old&&changed?'/elsewhere':'/catalog')};}
  },dispose:async()=>{disposed++;}});
  const old=make(true),fresh=make(false),page={url:()=>url,locator:()=>({elementHandles:async()=>[detached?fresh:old]}),goto:async(dest:string)=>{navs++;url=dest;return {ok:()=>true};}};
  const session={page:()=>page,activeId:()=> 'tab-1',list:()=>[{}]};
  const run=()=>performAction({session,tab:'tab-1',origin,action:a,client:noAI,model:'fixture',approve:async()=>assert.fail('no approval'),signal,automation:policy});
  if(changed)await assert.rejects(run(),/TARGET_CHANGED/);else assert.equal(await run(),'automatic-navigation');
  assert.equal(navs,changed?0:1);assert.ok(disposed>=3);
 }
});
test('Chromium: discover a native collapsed menu and navigate, then verify actual heading; offscreen link is scrolled and checked',{skip:!process.env.IVS_TEST_PLAYWRIGHT_MODULE},async()=>{
 const {createServer}=await import('node:http');
 const {createNavigationSession}=await import('../src/core/navigation.mjs');
 const {chromium}=await import(process.env.IVS_TEST_PLAYWRIGHT_MODULE!);
 let clicks=0;
 const server=createServer((req,res)=>{res.setHeader('content-type','text/html');if(req.url==='/clicked')clicks++;
 res.end(req.url==='/catalog'?'<h1>Catalogue</h1><a style="display:block;margin-top:2500px" href="/home">Accueil</a>':'<h1>Accueil</h1><details><summary>Navigation</summary><a href="/catalog" onclick="fetch(\'/clicked\')">Catalogue</a></details>');});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',()=>r()));const demo='http://127.0.0.1:'+server.address().port;
 let browser,session;
 try{
  browser=await chromium.launch({headless:true,...(process.env.IVS_TEST_CHROMIUM?{executablePath:process.env.IVS_TEST_CHROMIUM}:{})});
  session=await createNavigationSession(browser,{origins:[demo],allowLoopbackHttp:true});
  const tab=await session.open(demo+'/home'),automation=validateAutomation({routes:['/catalog','/home'],verifyVisible:true,readOnlyLinkClicks:true});
  const go=(action:any)=>performAction({session,tab,origin:demo,action,client:noAI,model:'fixture',approve:async()=>assert.fail('no prompts'),signal,automation});
  assert.equal(await session.page(tab).locator('details').evaluate((e:any)=>e.open),false);
  assert.equal(await go(a),'automatic-navigation');
  assert.equal(session.page(tab).url(),demo+'/catalog');assert.equal(clicks,0);
  assert.equal(await go({kind:'verify',phase:'then',target:'Catalogue',instruction:'visible'}),'automatic-verify');
  assert.equal(await go({...a,target:'menu « Accueil »'}),'automatic-navigation');
  assert.equal(session.page(tab).url(),demo+'/home');
  await assert.rejects(go({...a,target:'menu « Absent »'}),/NO_TARGET/);
 }finally{await session?.close();await browser?.close();await new Promise<void>(r=>server.close(()=>r()));}
});
test('native disclosure is bounded to an exact authorized anchor, never a click or an unapproved route',async()=>{
 const {revealNativeMenu}=await import('../src/agent/functional-targets.mjs');
 const documentBefore=Object.getOwnPropertyDescriptor(globalThis,'document'),styleBefore=Object.getOwnPropertyDescriptor(globalThis,'getComputedStyle');
 try{
  const details={open:false,parentElement:{closest:()=>null},getClientRects:()=>[{}]};
  const link={textContent:'Catalogue',href:origin+'/catalog',target:'',closest:(x:string)=>x.startsWith('details')?details:null,querySelector:()=>null,hasAttribute:()=>false,getAttribute:()=>'/catalog'};
  let links=[link];
  Object.defineProperty(globalThis,'document',{configurable:true,value:{querySelectorAll:()=>links}});
  Object.defineProperty(globalThis,'getComputedStyle',{configurable:true,value:()=>({visibility:'visible'})});
  assert.equal(revealNativeMenu({label:'Catalogue',origin,routes:['/other']}),false);
  assert.equal(details.open,false);
  links=[link,link];assert.equal(revealNativeMenu({label:'Catalogue',origin,routes:['/catalog']}),false);
  links=[link];assert.equal(revealNativeMenu({label:'Catalogue',origin,routes:['/catalog']}),true);assert.equal(details.open,true);
 }finally{
  for(const [name,descriptor] of [['document',documentBefore],['getComputedStyle',styleBefore]] as const)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete (globalThis as any)[name];
 }
});
test('offscreen link scrolls only before authorized navigation and verifies fresh destination',async()=>{
 let url=origin+'/home',scrolled=false,navs=0;
 const handle={evaluate:async(fn:any,arg:any)=>fn===inspectCandidate?{kind:'link',label:'Catalogue'}:fn===inspectAutomationElement?(scrolled?{kind:'link',text:'Catalogue',href:origin+'/catalog'}:arg?{kind:'link',text:'Catalogue',href:origin+'/catalog',offscreen:true}:null):null,scrollIntoViewIfNeeded:async()=>{scrolled=true;},dispose:async()=>{}};
 const page={url:()=>url,locator:()=>({elementHandles:async()=>[handle]}),goto:async(dest:string)=>{navs++;url=dest;return {ok:()=>true};}};
 const session={page:()=>page,activeId:()=> 'tab-1',list:()=>[{}]};
 const common={session,tab:'tab-1',origin,action:a,client:noAI,model:'fixture',signal,approve:async()=>false};
 await assert.rejects(performAction({...common,automation:validateAutomation({routes:['/elsewhere'],verifyVisible:true,readOnlyLinkClicks:true})}),/DECLINED/);
 assert.equal(scrolled,false);assert.equal(navs,0);
 assert.equal(await performAction({...common,automation:policy}),'automatic-navigation');assert.equal(scrolled,true);assert.equal(navs,1);
});
