import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readdir, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {runPublicTour,validatePublicTour} from '../src/core/public-tour.mjs';
const profile={version:1,environment:'isolated-test',origins:['https://demo.test'],publicationApproved:false,steps:[{id:'home',url:'https://demo.test/',seconds:1,fps:1},{id:'help',url:'https://demo.test/help',seconds:1,fps:1}]};
const fixture=()=>{let url='',closed=false;const services={navigation:async()=>({open:async()=> 'tab',navigate:async(_t,u)=>{url=u;},page:()=>({url:()=>url}),activeId:()=> 'tab',list:()=>[{}],close:async()=>{closed=true;}}),capture:async o=>{assert.equal(await o.approve(),true);assert.equal(await o.review([]),true);const dir=await mkdtemp(join(o.outputRoot,'seg-'));return {dir,timestampsMs:[0]};},encode:async o=>{assert.equal(await o.approve(),true);const file=join(o.segment.dir,'clip.mp4');await writeFile(file,'test-only');return {file,frames:30,durationSeconds:1};}};return {services,closed:()=>closed};};
async function root(fn){const r=await mkdtemp(join(tmpdir(),'ivs-tour-'));try{await fn(r);}finally{await rm(r,{recursive:true,force:true});}}
test('tour profile rejects unsafe origins, query and duplicate steps',()=>{for(const url of ['https://other.test/','https://demo.test/?token=secret'])assert.throws(()=>validatePublicTour({...profile,steps:[{...profile.steps[0],url}]}));assert.throws(()=>validatePublicTour({...profile,steps:[profile.steps[0],profile.steps[0]]}));});
test('tour orders reviewed segments and hashes local outputs',()=>root(async outputRoot=>{const f=fixture();const r=await runPublicTour({profile,browser:null,approve:()=>true,review:()=>true,outputRoot,services:f.services});assert.deepEqual(r.steps.map(s=>s.stepId),['home','help']);assert.match(r.steps[0].sha256,/^[a-f0-9]{64}$/);assert.equal(r.publicationApproved,false);assert.ok(f.closed());}));
test('tour removes incomplete output on denied second navigation',()=>root(async outputRoot=>{const f=fixture();await assert.rejects(runPublicTour({profile,browser:null,approve:(kind,s)=>!(kind==='navigate'&&s.id==='help'),review:()=>true,outputRoot,services:f.services}),/TOUR_NOT_APPROVED/);assert.deepEqual(await readdir(outputRoot),[]);assert.ok(f.closed());}));
test('tour refuses unapproved environment before opening browser',()=>root(async outputRoot=>{await assert.rejects(runPublicTour({profile,browser:null,approve:()=>false,review:()=>true,outputRoot}),/TOUR_NOT_APPROVED/);assert.deepEqual(await readdir(outputRoot),[]);}));
test('tour report preserves source revision without approving publication',()=>root(async outputRoot=>{const f=fixture();const source={workspaceId:'workspace',projectId:'project',scenarioId:'scenario',revision:7};const r=await runPublicTour({profile,source,browser:null,approve:()=>true,review:()=>true,outputRoot,services:f.services});assert.deepEqual(r.source,source);assert.equal(r.publicationApproved,false);}));
test('tour integrates locally approved interaction and captures its resulting page',()=>root(async outputRoot=>{const f=fixture();let url='',clicked=0;const locator={waitFor:async()=>{},count:async()=>1,evaluate:async()=>true,click:async()=>{clicked++;url='https://demo.test/help';}};const session={open:async()=> 'tab',navigate:async(_t,u)=>{url=u;},page:()=>({url:()=>url,getByTestId:()=>locator,waitForURL:async(u)=>assert.equal(url,u)}),activeId:()=> 'tab',list:()=>[{}],close:async()=>{}};const p={...profile,steps:[profile.steps[0],{id:'click-help',action:'click',target:'testid:help',expectedUrl:'https://demo.test/help',timeoutSeconds:5,seconds:1,fps:1}]};const services={...f.services,navigation:async()=>session};await assert.rejects(runPublicTour({profile:p,browser:null,approve:kind=>kind!=='interaction',review:()=>true,outputRoot,services}),/TOUR_NOT_APPROVED/);assert.equal(clicked,0);assert.deepEqual(await readdir(outputRoot),[]);const r=await runPublicTour({profile:p,browser:null,approve:()=>true,review:()=>true,outputRoot,services});assert.equal(clicked,1);assert.deepEqual(r.steps.map(s=>s.action),['navigate','click']);}));

test('capture reports failing step and phase without exposing a URL or error payload',()=>root(async outputRoot=>{const f=fixture();let calls=0;const diagnostics:unknown[]=[];const services={...f.services,navigation:async()=>({open:async()=> 'tab',navigate:async()=>{if(++calls===2)throw Error('private https://demo.test/?token=secret');},page:()=>({url:()=>profile.steps[0].url}),activeId:()=> 'tab',list:()=>[{}],close:async()=>{}})};await assert.rejects(runPublicTour({profile,browser:null,approve:()=>true,review:()=>true,outputRoot,services,onFailure:d=>diagnostics.push(d)}));assert.deepEqual(diagnostics,[{code:'CAPTURE_STEP_FAILED',step:2,phase:'navigate'}]);assert.deepEqual(await readdir(outputRoot),[]);}));
test('unexpected same-origin redirect is diagnosed and remains refused',()=>root(async outputRoot=>{const f=fixture();const diagnostics:unknown[]=[];const services={...f.services,navigation:async()=>({open:async()=> 'tab',navigate:async()=>{},page:()=>({url:()=> 'https://demo.test/register/redirect'}),close:async()=>{}})};await assert.rejects(runPublicTour({profile,browser:null,approve:()=>true,review:()=>true,outputRoot,services,onFailure:d=>diagnostics.push(d)}),/TOUR_UNEXPECTED_PAGE/);assert.deepEqual(diagnostics,[{code:'TOUR_UNEXPECTED_PAGE',step:1,phase:'navigate'}]);assert.deepEqual(await readdir(outputRoot),[]);}));

test('late navigation while approving an interaction or capture cannot change the approved page',()=>root(async outputRoot=>{
 for(const boundary of ['capture','interaction']){
  const f=fixture();let url='',clicked=0;
  const locator={waitFor:async()=>{},count:async()=>1,evaluate:async()=>true,click:async()=>{clicked++;}};
  const session={open:async()=> 'tab',navigate:async(_t,u)=>{url=u;},page:()=>({url:()=>url,getByTestId:()=>locator}),activeId:()=> 'tab',list:()=>[{}],close:async()=>{}};
  const p={...profile,steps:[profile.steps[0],{id:'click-help',action:'click',target:'testid:help',timeoutSeconds:5,seconds:1,fps:1}]};
  await assert.rejects(runPublicTour({profile:p,browser:null,approve:kind=>{if(kind===boundary)url='https://demo.test/unexpected';return true;},review:()=>true,outputRoot,services:{...f.services,navigation:async()=>session}}),/TOUR_UNEXPECTED_PAGE/);
  assert.equal(clicked,0);assert.deepEqual(await readdir(outputRoot),[]);
 }
}));

test('CLI/agent diagnostics preserve known segment error without exposing details',()=>root(async outputRoot=>{const f=fixture();const diagnostics=[];await assert.rejects(runPublicTour({profile,browser:null,approve:()=>true,review:()=>true,outputRoot,services:{...f.services,capture:async()=>{throw Error('SEGMENT_REVIEW_DISPLAY_FAILED');}},onFailure:d=>diagnostics.push(d)}),{message:'SEGMENT_REVIEW_DISPLAY_FAILED'});assert.deepEqual(diagnostics,[{code:'SEGMENT_REVIEW_DISPLAY_FAILED',step:1,phase:'capture'}]);assert.deepEqual(await readdir(outputRoot),[]);}));

function redirectFixture(outcome='success'){
 const f=fixture();let url='',waited=false;const expected='https://demo.test/login';
 const session={open:async()=> 'tab',navigate:async(_t,u)=>{url=u;},page:()=>({url:()=>url,waitForURL:async(predicate,options)=>{assert.equal(options.timeout,15000);assert.equal(predicate(new URL(expected)),true);assert.equal(predicate(new URL(expected+'?token=secret')),false);waited=true;if(outcome==='timeout')throw Error('private token');url=expected;}}),activeId:()=> 'tab',list:()=>[{}],close:async()=>{}};
 return {services:{...f.services,navigation:async()=>session},expected,waited:()=>waited,setUrl:u=>{url=u;}};
}
test('declared redirect waits for exact destination before capture approval',()=>root(async outputRoot=>{const f=redirectFixture();const p={...profile,steps:[{...profile.steps[0],expectedUrl:f.expected}]};const result=await runPublicTour({profile:p,browser:null,approve:kind=>{if(kind==='capture')assert.ok(f.waited());return true;},review:()=>true,outputRoot,services:f.services});assert.equal(result.steps.length,1);assert.equal(result.publicationApproved,false);}));
test('declared redirect timeout never captures or logs raw error',()=>root(async outputRoot=>{const f=redirectFixture('timeout');const diagnostics=[];let captured=false;await assert.rejects(runPublicTour({profile:{...profile,steps:[{...profile.steps[0],expectedUrl:f.expected}]},browser:null,approve:()=>true,review:()=>true,outputRoot,services:{...f.services,capture:async()=>{captured=true;}},onFailure:d=>diagnostics.push(d)}),/TOUR_EXPECTED_DESTINATION_TIMEOUT/);assert.equal(captured,false);assert.deepEqual(diagnostics,[{code:'TOUR_EXPECTED_DESTINATION_TIMEOUT',step:1,phase:'navigate'}]);assert.deepEqual(await readdir(outputRoot),[]);}));
test('declared redirect still refuses late navigation during approval',()=>root(async outputRoot=>{const f=redirectFixture();await assert.rejects(runPublicTour({profile:{...profile,steps:[{...profile.steps[0],expectedUrl:f.expected}]},browser:null,approve:kind=>{if(kind==='capture')f.setUrl('https://demo.test/other');return true;},review:()=>true,outputRoot,services:f.services}),/TOUR_UNEXPECTED_PAGE/);assert.deepEqual(await readdir(outputRoot),[]);}));
test('declared redirect cannot cross even another allowlisted origin',()=>{assert.throws(()=>validatePublicTour({...profile,origins:['https://demo.test','https://other.test'],steps:[{...profile.steps[0],expectedUrl:'https://other.test/login'}]}),/TOUR_STEP_INVALID/);});

test('same URL reload retries capture once with new approval, not navigation',()=>root(async outputRoot=>{
 const f=fixture();let captures=0,navigations=0;const approvals=[];const capture=f.services.capture;
 const nav=f.services.navigation;f.services.navigation=async()=>{const s=await nav();const n=s.navigate;s.navigate=async(...args)=>{navigations++;return n(...args);};return s;};
 f.services.capture=async o=>{if(++captures===1){assert.equal(await o.approve(),true);throw Error('CAPTURE_MAIN_FRAME_NAVIGATED');}return capture(o);};
 const r=await runPublicTour({profile:{...profile,steps:[profile.steps[0]]},browser:null,approve:(kind,s,meta)=>{if(kind==='capture')approvals.push(meta.attempt);return true;},review:()=>true,outputRoot,services:f.services});
 assert.equal(navigations,1);assert.equal(captures,2);assert.deepEqual(approvals,[1,2]);assert.equal(r.steps.length,1);
}));
test('reload retry is bounded and does not retry after review or a different URL',()=>root(async outputRoot=>{
 for(const variant of ['repeated','review','different','refused']){
  const f=fixture();let attempts=0;const nav=f.services.navigation;let override;
  f.services.navigation=async()=>{const s=await nav();const p=s.page;s.page=()=>({url:()=>override??p().url()});return s;};
  f.services.capture=async o=>{attempts++;await o.approve();if(variant==='review')await o.review([]);if(variant==='different')override='https://demo.test/other';throw Error('CAPTURE_MAIN_FRAME_NAVIGATED');};
  await assert.rejects(runPublicTour({profile:{...profile,steps:[profile.steps[0]]},browser:null,approve:k=>!(variant==='refused'&&k==='capture'),review:()=>true,outputRoot,services:f.services}));
  assert.equal(attempts,variant==='repeated'?2:1);assert.deepEqual(await readdir(outputRoot),[]);
 }
}));
